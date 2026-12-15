// Q467: Gradle wall times the user waits for, per engine, on a COPY of a real project, the way the app calls Gradle:
// buildTarget (Build button / MCP build / CLI) and runGradle with serverTasks / clientTasks (Run server / Run client).
//   up-to-date   build again with nothing changed (generated files keep their mtimes, Q460)
//   changed      one item's stackSize toggled, regenerated, built
//   server/client ready time (first Gradle line, game JVM line, "Done" / sound engine)
// It writes the jar's entries (name -> CRC) to <out>/<label>-<engine>-jar.json so two runs can be compared (compare.ts).
// usage: LABEL=before ENGINES=neoforge-26.3 RUNS=server,client node tools/perf/q467/measure.ts <project copy> <out dir>
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { listEngines } from "../../../src/engines/registry.ts";
import { buildTarget, engineSetup, logPath, runGradle } from "../../../src/build/gradle.ts";
import { clientTasks, muteClient, serverTasks, useFreeServerPort } from "../../../src/build/runs.ts";
import { jarEntries } from "./jar.ts";

const [project, outDir] = process.argv.slice(2).map((p) => p && resolve(p));
if (!project || !outDir) throw new Error("usage: measure.ts <project copy> <out dir>");
mkdirSync(outDir, { recursive: true });
const ROOT = join(import.meta.dirname, "../../..");
const label = process.env.LABEL ?? "run";
const only = process.env.ENGINES?.split(",");
const runs = (process.env.RUNS ?? "server,client").split(",").filter(Boolean);
const ITEM = join(project, "elements", "items", "adminkey.json");
const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const report: string[] = [];
const say = (line: string) => (console.log(line), report.push(line));

function generate(engine: string): number {
  const t = performance.now();
  const r = spawnSync(process.execPath, ["src/cli.ts", "build", project, "--target", engine, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true, maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`generate ${engine} failed:\n${(r.stdout + r.stderr).slice(-2000)}`);
  return performance.now() - t;
}

async function build(engine: ReturnType<typeof listEngines>[number], dir: string): Promise<{ ms: number; ok: boolean; jar?: string }> {
  const t = performance.now();
  const lines: string[] = [];
  const r = await buildTarget(engine, dir, (l) => lines.push(l));
  if (!r.ok) console.log(lines.slice(-25).join("\n"));
  return { ms: performance.now() - t, ok: r.ok, jar: r.jar };
}

function toggleStack(): void {
  const json = JSON.parse(readFileSync(ITEM, "utf8"));
  json.stackSize = json.stackSize === 1 ? 2 : 1;
  writeFileSync(ITEM, JSON.stringify(json, null, 2) + "\n");
}

async function ready(name: string, setup: ReturnType<typeof engineSetup>, task: string[], marks: [string, RegExp][], readyName: string, capMs: number): Promise<string> {
  const t0 = performance.now();
  const seen = new Map<string, number>();
  let first: number | undefined;
  const run = runGradle(setup, task, logPath(setup, `q467-${name}.log`), (line) => {
    const t = performance.now() - t0;
    first ??= t;
    for (const [k, re] of marks) if (!seen.has(k) && re.test(line)) seen.set(k, t);
  });
  let exited = false;
  void run.done.then(() => (exited = true));
  while (!exited && !seen.has(readyName) && performance.now() - t0 < capMs) await sleep(200);
  const parts = [`first line ${sec(first ?? 0)}`, ...[...seen].map(([k, v]) => `${k} ${sec(v)}`)];
  if (!seen.has(readyName)) parts.push(`NOT READY (${exited ? "exited" : "cap"})`);
  const tStop = performance.now();
  run.stop();
  const code = await run.done.catch(() => -1);
  parts.push(`stop->done ${sec(performance.now() - tStop)} exit ${code}`);
  await sleep(2000);
  return parts.join(" | ");
}

for (const engine of listEngines()) {
  if (only && !only.includes(engine.id)) continue;
  if (existsSync("C:/BrainOS/.ingame")) { say("game mode on: stopped"); break; }
  const dir = join(project, "out", engine.id);
  say(`\n== ${label} ${engine.id}`);
  if (process.env.BUILDS !== "0") {
  say(`generate                ${sec(generate(engine.id))}`);
  const first = await build(engine, dir);
  say(`build (first/warm-up)   ${sec(first.ms)} ok=${first.ok}`);
  const up1 = await build(engine, dir);
  const up2 = await build(engine, dir);
  say(`build up-to-date        ${sec(up1.ms)} / ${sec(up2.ms)} ok=${up1.ok && up2.ok}`);
  if (up2.jar) writeFileSync(join(outDir, `${label}-${engine.id}-jar.json`), JSON.stringify(jarEntries(up2.jar), null, 1));
  toggleStack();
  const g = generate(engine.id);
  const changed = await build(engine, dir);
  say(`build one item changed  ${sec(changed.ms)} (+ generate ${sec(g)}) ok=${changed.ok}`);
  toggleStack();
  generate(engine.id);
  const back = await build(engine, dir);
  say(`build changed back      ${sec(back.ms)} ok=${back.ok}`);
  }
  const setup = engineSetup(engine, dir);
  mkdirSync(join(dir, "run"), { recursive: true });
  if (runs.includes("server")) {
    const restore = await useFreeServerPort(dir);
    try {
      say(`server  ${await ready(`${engine.id}-server`, setup, serverTasks(setup), [["task", /> Task :\S*runServer/], ["JVM", /Starting minecraft server|Loading for game|ModLauncher|Environment:/i], ["Done", /Done \(/]], "Done", 240_000)}`);
    } finally {
      restore();
    }
  }
  if (runs.includes("client")) {
    muteClient(dir);
    say(`client  ${await ready(`${engine.id}-client`, setup, clientTasks(setup, engine.minecraft), [["task", /> Task :\S*runClient/], ["JVM", /Setting user|Loading for game|ModLauncher|Environment:/i], ["ready", /Sound engine started|Created: .*atlas|Narrator|Backend library/]], "ready", 300_000)}`);
  }
}
writeFileSync(join(outDir, `${label}-${Date.now()}.txt`), report.join("\n") + "\n");
