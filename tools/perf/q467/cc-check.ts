// Q467: per engine, does the configuration cache work with the engine's plugin for build, runServer and runClient (with
// the client init script), and does a run on the daemon still find and stop its game? Uses a project copy (generated first).
// usage: ENGINES=neoforge-26.3 RUNS=server,client node tools/perf/q467/cc-check.ts <project copy>
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { listEngines } from "../../../src/engines/registry.ts";
import { engineSetup, logPath, ownGradleDaemons, runGradle, stopGradleDaemons, type GradleSetup } from "../../../src/build/gradle.ts";
import { clientTasks, muteClient, serverTasks, useFreeServerPort } from "../../../src/build/runs.ts";

const project = resolve(process.argv[2]);
const only = process.env.ENGINES?.split(",");
const runs = (process.env.RUNS ?? "server,client").split(",").filter(Boolean);
const ROOT = join(import.meta.dirname, "../../..");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
ownGradleDaemons("mcp");

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function go(setup: GradleSetup, tasks: string[], name: string, ready?: RegExp): Promise<void> {
  const lines: string[] = [];
  const t0 = performance.now();
  let readyAt: number | undefined;
  const run = runGradle(setup, tasks, logPath(setup, `q467-cc-${name.replace(/ /g, "-")}.log`), (l) => {
    lines.push(l);
    if (ready && !readyAt && ready.test(l)) readyAt = performance.now() - t0;
  });
  let exited = false;
  void run.done.then(() => (exited = true));
  if (ready) {
    while (!exited && !readyAt && performance.now() - t0 < 300_000) await sleep(250);
    await sleep(1500);
    const game = run.pid;
    const cmd = game ? spawnSync("powershell", ["-NoProfile", "-Command", `(Get-CimInstance Win32_Process -Filter "ProcessId=${game}").CommandLine`], { encoding: "utf8" }).stdout : "";
    run.stop();
    const code = await run.done;
    await sleep(1000);
    console.log(`${name}: ready ${readyAt ? (readyAt / 1000).toFixed(1) + " s" : "NO"}; pid ${game} is game: ${/mcedge\.run=/.test(cmd)}; after stop alive: ${game ? alive(game) : "?"}; exit ${code}`);
  } else {
    const code = await run.done;
    console.log(`${name}: exit ${code} in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  }
  for (const l of lines) if (/[Cc]onfiguration cache|problems? (was|were) found|\[mcedge\]|FAILURE|What went wrong/.test(l)) console.log(`   | ${l}`);
}

for (const engine of listEngines()) {
  if (only && !only.includes(engine.id)) continue;
  const dir = join(project, "out", engine.id);
  const r = spawnSync(process.execPath, ["src/cli.ts", "build", project, "--target", engine.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stdout + r.stderr);
  const setup = { ...engineSetup(engine, dir), configurationCache: true };
  console.log(`== ${engine.id}`);
  await go(setup, ["build"], `${engine.id} build 1`);
  await go(setup, ["build"], `${engine.id} build 2`);
  mkdirSync(join(dir, "run"), { recursive: true });
  if (runs.includes("server")) {
    const restore = await useFreeServerPort(dir);
    try {
      await go(setup, serverTasks(setup), `${engine.id} server 1`, /Done \(/);
      await go(setup, serverTasks(setup), `${engine.id} server 2`, /Done \(/);
    } finally {
      restore();
    }
  }
  if (runs.includes("client")) {
    muteClient(dir);
    await go(setup, clientTasks(setup, engine.minecraft), `${engine.id} client 1`, /Sound engine started|Created: .*atlas/);
    await go(setup, clientTasks(setup, engine.minecraft), `${engine.id} client 2`, /Sound engine started|Created: .*atlas/);
  }
  await go(setup, ["build"], `${engine.id} build after runs`);
}
await stopGradleDaemons();
