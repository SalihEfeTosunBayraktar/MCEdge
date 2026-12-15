/**
 * Q467: the app's Build uses a Gradle daemon of its own registry, reuses it for the next Build, and quitting the app
 * stops it. Real Gradle and toolchains (MCEDGE_TOOLCHAINS or the repo's .toolchains), hidden window, no game.
 * Windows only. Needs `npm run build:app`.
 *   node tools/ui-test/gradle-daemon-app.ts [engine]
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assert, exampleProject, launchApp } from "./cdp.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; the test must not start anything heavy");
const engine = process.argv[2] ?? "neoforge-26.3";
const base = join(tmpdir(), "mcedge-gradle-daemons");
const before = new Set(existsSync(base) ? readdirSync(base) : []);

/** Java processes that are Gradle daemons (GradleDaemon main class), by pid. */
function daemonPids(): number[] {
  const r = spawnSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name like 'java%' and CommandLine like '%GradleDaemon%'\" | ForEach-Object { $_.ProcessId }"], { encoding: "utf8", windowsHide: true });
  return r.stdout.split(/\s+/).filter(Boolean).map(Number);
}

const dir = exampleProject();
const info = JSON.parse(readFileSync(join(dir, "mcedge.json"), "utf8"));
info.mod.dependencies = [];
writeFileSync(join(dir, "mcedge.json"), JSON.stringify(info, null, 2));
const daemonsBefore = new Set(daemonPids());
const app = await launchApp({ project: dir });
let registry = "";
try {
  await app.waitFor(`document.querySelector(".tile, .rail")`, 60000);
  await app.eval(`(window.__events = [], window.mcedge.onBuildEvent((e) => window.__events.push(e)), 1)`);
  const build = async (label: string) => {
    await app.eval(`window.__events.length = 0`);
    const t = Date.now();
    await app.eval(`(window.mcedge.build(${JSON.stringify(dir)}, [${JSON.stringify(engine)}]), 1)`);
    await app.waitFor(`window.__events.some((e) => e.engineId === ${JSON.stringify(engine)} && e.type === "done")`, 600000);
    const ok = await app.eval<boolean>(`window.__events.find((e) => e.engineId === ${JSON.stringify(engine)} && e.type === "done").ok`);
    const lines = await app.eval<string[]>(`window.__events.filter((e) => e.line).map((e) => e.line)`);
    console.log(`${label}: ok=${ok} ${((Date.now() - t) / 1000).toFixed(1)} s; ${lines.filter((l) => /Configuration cache|daemon/i.test(l)).join(" / ")}`);
    assert(ok, `${label} failed: ${lines.slice(-20).join("\n")}`);
    return lines;
  };
  await build("Build 1");
  const lines = await build("Build 2 (nothing changed)");
  assert(lines.some((l) => /Configuration cache entry reused/.test(l)), "the second Build reuses the configuration cache");
  const created = readdirSync(base).filter((n) => !before.has(n) && n.startsWith("app-"));
  assert(created.length === 1, `one registry of the app: ${created.join(", ")}`);
  registry = join(base, created[0]);
  const logs = readdirSync(join(registry, "9.8.2")).filter((n) => n.endsWith(".out.log"));
  assert(logs.length === 1, `both Builds ran on one daemon of the app's registry: ${logs.join(", ")}`);
  const ours = daemonPids().filter((p) => !daemonsBefore.has(p));
  console.log(`app daemon(s): ${ours.join(", ")}; registry ${registry}`);
  assert(ours.some((p) => logs[0].includes(String(p))), "the daemon of the registry runs");
  await app.mainEval(`(() => { setTimeout(() => (process.mainModule ? process.mainModule.require : require)("electron").app.quit(), 100); return 1; })()`);
  const end = Date.now() + 30000;
  while (Date.now() < end && daemonPids().some((p) => ours.includes(p))) await new Promise((r) => setTimeout(r, 500));
  assert(!daemonPids().some((p) => ours.includes(p)), "quitting the app stopped its daemon");
  // Other programs' daemons may end on their own idle timeout meanwhile, so this is reported, not asserted.
  const stillThere = [...daemonsBefore].filter((p) => daemonPids().includes(p));
  console.log(`daemons running before the app: ${daemonsBefore.size}, still running after quit: ${stillThere.length}`);
} finally {
  await app.close();
}
console.log("PASS gradle-daemon-app");
