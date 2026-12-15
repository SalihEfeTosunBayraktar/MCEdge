// Q463: how long "Run server" and "Run client" take to be ready, per engine, on a COPY of the real project (the generated
// engine folder must exist: run tools/perf/q463/gradle.ts or `mcedge build --no-gradle` first). Uses runGradle with the
// same task lists as the app (serverTasks / clientTasks), sound off. Marks: first Gradle output, first game log line, ready line.
// usage: ENGINES=neoforge-26.3 CLIENT=1 node tools/perf/q463/runs.ts <project copy dir>
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { listEngines } from "../../../src/engines/registry.ts";
import { engineSetup, runGradle } from "../../../src/build/gradle.ts";
import { clientTasks, muteClient, serverTasks, useFreeServerPort } from "../../../src/build/runs.ts";

const project = process.argv[2];
const only = process.env.ENGINES?.split(",");
const withClient = process.env.CLIENT === "1";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function measure(label: string, setup: ReturnType<typeof engineSetup>, task: string[], marks: [string, RegExp][], capMs: number, readyName: string) {
  const t0 = performance.now();
  const seen = new Map<string, number>();
  let first: number | undefined;
  const run = runGradle(setup, task, join(setup.projectDir, `q463-${label}.log`), (line) => {
    const t = performance.now() - t0;
    first ??= t;
    for (const [name, re] of marks) if (!seen.has(name) && re.test(line)) seen.set(name, t);
  });
  let exited = false;
  void run.done.then(() => { exited = true; });
  while (!exited && !seen.has(readyName) && performance.now() - t0 < capMs) await sleep(250);
  const out = [`first gradle output ${((first ?? 0) / 1000).toFixed(1)} s`, ...[...seen].map(([k, v]) => `${k} ${(v / 1000).toFixed(1)} s`)];
  if (!seen.has(readyName)) out.push(`NOT READY (${exited ? "exited" : "cap"} at ${((performance.now() - t0) / 1000).toFixed(0)} s)`);
  console.log(`${label.padEnd(26)} ${out.join(" | ")}`);
  run.stop();
  await run.done.catch(() => 0);
  await sleep(3000);
}

for (const engine of listEngines()) {
  if (only && !only.includes(engine.id)) continue;
  const setup = engineSetup(engine, join(project, "out", engine.id));
  mkdirSync(join(setup.projectDir, "run"), { recursive: true });
  const restore = await useFreeServerPort(setup.projectDir);
  try {
    await measure(`${engine.id} server`, setup, serverTasks(setup), [["gradle configured", /Starting Daemon|> Task :|Configuration on demand|> Configure/], ["JVM log", /Starting minecraft server|Loading for game|ModLauncher|Environment:/i], ["Done", /Done \(/]], 240_000, "Done");
  } finally { restore(); }
  if (withClient) {
    muteClient(setup.projectDir);
    await measure(`${engine.id} client`, setup, clientTasks(setup, engine.minecraft), [["gradle task", /> Task :/], ["JVM log", /Setting user|Loading for game|ModLauncher|Environment:/i], ["ready", /Sound engine started|Created: .*atlas|Narrator|Stopping!|Backend library/]], 300_000, "ready");
  }
}
