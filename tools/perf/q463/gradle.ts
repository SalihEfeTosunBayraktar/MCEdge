// Q463: Gradle wall time of "build" per engine and per setting, on a COPY of the real ETREconomy-MCEdge project.
// Stage 1: `mcedge build` as the app runs it (--no-daemon), twice per engine (second run = nothing changed).
// Stage 2 (ENGINES_VARIANTS): the same generated project with other Gradle settings, on the exact launcher and JDK MCEdge uses.
// Daemons started here are found with `--status` before/after and killed by pid (a daemon of the user is never touched).
// usage: node tools/perf/q463/gradle.ts <project copy dir>
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { listEngines } from "../../../src/engines/registry.ts";
import { engineSetup } from "../../../src/build/gradle.ts";

const project = process.argv[2];
if (!project) throw new Error("usage: gradle.ts <project copy>");
const ROOT = join(import.meta.dirname, "../../..");
const engines = listEngines();
const variantEngines = (process.env.VARIANT_ENGINES ?? "neoforge-26.3,fabric-1.21.5").split(",");
const only = process.env.ENGINES?.split(",");
const sec = (ms: number) => (ms / 1000).toFixed(1).padStart(6) + " s";

function timed(command: string, args: string[], env: NodeJS.ProcessEnv = {}, cwd = ROOT) {
  const t = performance.now();
  const r = spawnSync(command, args, { cwd, encoding: "utf8", windowsHide: true, maxBuffer: 1 << 28, env: { ...process.env, ...env }, shell: false });
  return { ms: performance.now() - t, out: (r.stdout ?? "") + (r.stderr ?? ""), code: r.status ?? -1 };
}
const daemonPids = (setup: ReturnType<typeof engineSetup>): Set<number> => {
  const r = timed("cmd.exe", ["/d", "/c", setup.launcher, "--status", "--console=plain"], { JAVA_HOME: setup.javaHome }, setup.projectDir);
  return new Set([...r.out.matchAll(/^\s*(\d{3,})\s+(?:IDLE|BUSY|STOPPED)/gm)].map((m) => Number(m[1])));
};

for (const engine of engines) {
  if (only && !only.includes(engine.id)) continue;
  console.log(`\n== ${engine.id} (Gradle ${engine.gradle.version}, JDK ${engine.gradle.jdk} / game JDK ${engine.java})`);
  const gen = timed(process.execPath, ["src/cli.ts", "build", project, "--target", engine.id, "--no-gradle"]);
  console.log(`generate only (mcedge build --no-gradle)      ${sec(gen.ms)}`);
  const c1 = timed(process.execPath, ["src/cli.ts", "build", project, "--target", engine.id]);
  console.log(`mcedge build, as the app (1st, --no-daemon)   ${sec(c1.ms)} exit ${c1.code}`);
  if (c1.code !== 0) console.log(c1.out.split("\n").filter((l) => !/warning:|not generated/.test(l)).slice(-15).join("\n"));
  const c2 = timed(process.execPath, ["src/cli.ts", "build", project, "--target", engine.id]);
  console.log(`mcedge build, nothing changed (2nd)           ${sec(c2.ms)} exit ${c2.code}`);
  if (!variantEngines.includes(engine.id)) continue;

  const setup = engineSetup(engine, join(project, "out", engine.id));
  const base = ["build", "--console=plain", `-Dorg.gradle.java.installations.paths=${setup.installations.join(",")}`];
  const opts = "-Duser.language=en -Duser.country=US -Dfile.encoding=UTF-8";
  const gradle = (label: string, extra: string[], times = 1) => {
    for (let i = 1; i <= times; i++) {
      const r = timed("cmd.exe", ["/d", "/c", setup.launcher, ...base, ...extra], { JAVA_HOME: setup.javaHome, GRADLE_OPTS: opts }, setup.projectDir);
      const built = /BUILD (SUCCESSFUL|FAILED) in ([\dhms ]+)/.exec(r.out);
      if (r.code !== 0) console.log(r.out.split("\n").slice(-12).join("\n"));
      console.log(`${label.padEnd(46)}${times > 1 ? ` #${i}` : "   "} ${sec(r.ms)} (gradle says ${built?.[2]?.trim() ?? "?"}) exit ${r.code}`);
    }
  };
  const before = daemonPids(setup);
  gradle("V0 --no-daemon (what MCEdge passes)", ["--no-daemon"], 2);
  gradle("V1 --no-daemon --offline", ["--no-daemon", "--offline"]);
  gradle("V2 --no-daemon --build-cache", ["--no-daemon", "--build-cache"], 2);
  gradle("V3 --no-daemon --configuration-cache", ["--no-daemon", "--configuration-cache"], 2);
  gradle("V4 --no-daemon --parallel", ["--no-daemon", "--parallel"]);
  gradle("V5 --no-daemon -Xmx1g", ["--no-daemon", "-Dorg.gradle.jvmargs=-Xmx1g"]);
  gradle("V6 --no-daemon -Xmx6g", ["--no-daemon", "-Dorg.gradle.jvmargs=-Xmx6g"]);
  gradle("V7 daemon (1st start + build)", ["--daemon", "-Dorg.gradle.daemon=true"]);
  gradle("V8 daemon (reused)", ["--daemon", "-Dorg.gradle.daemon=true"], 2);
  gradle("V9 daemon + build-cache + parallel + cfg-cache", ["--daemon", "-Dorg.gradle.daemon=true", "--build-cache", "--parallel", "--configuration-cache"], 3);
  for (const pid of daemonPids(setup)) if (!before.has(pid)) spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
}
