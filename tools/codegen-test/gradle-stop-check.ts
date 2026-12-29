// Q509: stopping a Gradle run leaves no process behind, with a small Java program in place of Gradle (Windows, no game).
// Gradle 9's gradle.bat starts one more cmd.exe when its Java ends. Killing the run's tree ended Java first, so now and then
// that cmd.exe was created while its parent died: it stayed suspended for good, held the output pipes, and the run (and
// anything reading the app's output) never ended.
// usage: node tools/codegen-test/gradle-stop-check.ts [stops, default 40]    needs the toolchains of fabric-1.21.5
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sharedToolchains } from "../shared-toolchains.ts";
import { makeTempDir } from "../test-temp.ts";

const STOPS = Number(process.argv[2] ?? 40);
process.env.MCEDGE_TOOLCHAINS = sharedToolchains();
const { engineSetup, runGradle } = await import("../../src/build/gradle.ts");
const { listEngines } = await import("../../src/engines/registry.ts");
const { findToolchain } = await import("../../src/engines/toolchains.ts");
const engine = listEngines().find((e) => e.id === "fabric-1.21.5")!;
// engineSetup throws on a missing toolchain (a CI machine), so look before it.
if (process.platform !== "win32" || !findToolchain("gradle", engine.gradle.version) || !findToolchain("jdk", engine.gradle.jdk) || !findToolchain("jdk", engine.java)) {
  console.log("SKIP needs Windows and the toolchains of fabric-1.21.5");
  process.exit(0);
}
const dir = makeTempDir("mcedge stop check-"); // a space, as in a user name
const real = engineSetup(engine, dir);

// The real launcher script next to a jar of the same name that prints what it got, then waits or exits with a code.
const home = join(dir, "gradle");
for (const folder of ["bin", "lib/agents"]) mkdirSync(join(home, folder), { recursive: true });
const launcher = join(home, "bin", "gradle.bat");
copyFileSync(real.launcher, launcher);
const lib = join(real.launcher, "..", "..", "lib");
for (const agent of readdirSync(join(lib, "agents"))) copyFileSync(join(lib, "agents", agent), join(home, "lib", "agents", agent));
writeFileSync(join(dir, "Fake.java"), `public class Fake { public static void main(String[] a) throws Exception {
  System.out.println("ARGS " + String.join("|", a));
  System.out.println("PROPS " + System.getProperty("org.gradle.appname") + "|" + System.getProperty("user.language") + "|" + System.getProperty("q509"));
  System.out.println("PID " + ProcessHandle.current().pid());
  System.out.println("READY");
  if (a[0].startsWith("exit")) System.exit(Integer.parseInt(a[0].substring(4)));
  Thread.sleep(120000);
} }`);
const tool = (name: string, args: string[]) => {
  const r = spawnSync(join(real.javaHome, "bin", `${name}.exe`), args, { cwd: dir, encoding: "utf8", windowsHide: true });
  if (r.status !== 0) throw new Error(`${name}: ${r.stderr}`);
};
tool("javac", ["Fake.java"]);
const jar = readdirSync(lib).find((f) => /^gradle-gradle-cli-main-.*\.jar$/.test(f))!;
tool("jar", ["--create", "--file", join(home, "lib", jar), "--main-class", "Fake", "Fake.class"]);

const setup = { ...real, launcher, configurationCache: false };
let failed = 0;
const check = (ok: boolean, text: string) => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${text}`);
};
const start = (task: string[]) => {
  const lines: string[] = [];
  let ready = () => {};
  const up = new Promise<void>((resolve) => (ready = resolve));
  const run = runGradle(setup, task, join(dir, "run.log"), (line) => (lines.push(line), line === "READY" && ready()));
  return { run, lines, up };
};
const processes = (filter: string) => {
  const r = spawnSync("powershell", ["-NoProfile", "-Command", `Get-CimInstance Win32_Process | Where-Object { ${filter} } | ForEach-Object { "$($_.ProcessId) $($_.Name)" }`], { encoding: "utf8", windowsHide: true });
  return r.stdout.split(/\r?\n/).filter(Boolean).map((l) => ({ pid: Number(l.split(" ")[0]), name: l.split(" ")[1] }));
};

// The launcher's options, arguments and exit code arrive as through the script.
process.env.GRADLE_OPTS = `-Dq509="two words"`;
for (const code of [0, 3]) {
  const { run, lines } = start([`exit${code}`, "-Pname=a b"]);
  const got = await run.done;
  check(got === code, `exit code ${code}: ${got}`);
  check(lines.some((l) => l.startsWith(`ARGS exit${code}|-Pname=a b|--daemon|`)), `arguments: ${lines.find((l) => l.startsWith("ARGS"))?.slice(0, 60)}`);
  check(lines.includes("PROPS gradle|en|two words"), `Java options: ${lines.find((l) => l.startsWith("PROPS"))}`);
}

// No shell in a run's process tree: nothing is there to start another process while the run is being ended.
const first = start(["wait"]);
await first.up;
const root = processes(`$_.ProcessId -eq ${first.run.pid}`)[0];
check(root?.name === "java.exe", `the run's process is Java itself: ${root?.name}`);
first.run.stop();
await first.run.done;

// The order of taskkill /T, with the gap between Java and its shell swept over 0-12 ms: the case that left a cmd.exe behind.
const ended = (done: Promise<unknown>, ms: number) => Promise.race([done.then(() => true), new Promise<boolean>((r) => setTimeout(r, ms, false))]);
let stuck: number | undefined;
let kills = 0;
while (stuck === undefined && kills < 240) {
  const { run, lines, up } = start(["wait"]);
  await up;
  const shell = run.pid!;
  const java = Number(lines.find((l) => l.startsWith("PID "))!.slice(4));
  process.kill(java);
  for (const end = performance.now() + (kills++ % 60) / 5; performance.now() < end;);
  if (shell !== java) try { process.kill(shell); } catch { /* ended by itself */ }
  if (!(await ended(run.done, 3000))) stuck = shell;
  if (shell === java && kills >= 10) break; // no shell, no gap
}
check(stuck === undefined, `${kills} runs whose Java was ended first: ${stuck === undefined ? "all ended" : "the last one never ended"}`);
if (stuck !== undefined) {
  for (const p of processes(`$_.ParentProcessId -eq ${stuck} -and $_.Name -eq 'cmd.exe'`)) {
    console.log(`  left behind and ended now: ${p.name} ${p.pid}`);
    process.kill(p.pid); // the child of this test's own run
  }
}

const pids: number[] = [];
let open = 0;
const runs: Promise<unknown>[] = [];
for (let i = 0; i < STOPS; i++) {
  const { run, up } = start(["wait"]);
  await up;
  pids.push(run.pid!);
  open++;
  run.stop();
  runs.push(run.done.then(() => open--));
}
await ended(Promise.all(runs), 10_000);
const left = processes(`@(${pids.join(",")}) -contains $_.ParentProcessId -and $_.Name -eq 'cmd.exe'`);
check(open === 0, `${STOPS} stopped runs ended (${open} did not)`);
check(left.length === 0, `no process left behind: ${left.map((p) => `${p.name} ${p.pid}`).join(", ") || "none"}`);
for (const p of left) process.kill(p.pid); // children of this test's own runs
process.exit(failed ? 1 : 0);
