// Q510: from 1.21.2 on a server without players pauses after 60 seconds (pause-when-empty-seconds), so a long scenario
// without a player nearly stopped. The scenario runner's own server does not pause; the user's server.properties is back as
// it was afterwards. `--run [engine...]` also runs a scenario of 80 seconds without a player (heavy: Gradle + server).
// usage: node tools/codegen-test/q510-pause-check.ts [--run neoforge-26.3 ...]
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { probeDir } from "../../src/build/scenario.ts";
import { runProbe, type ProbeHost } from "../../src/build/scenarioRun.ts";
import { makeTempDir } from "../test-temp.ts";

const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

// The runner with a server that answers at once: what its properties say while it runs, and after it.
const engineDir = makeTempDir("mcedge-q510-");
const properties = join(engineDir, "run", "server.properties");
mkdirSync(join(engineDir, "run"));
for (const original of ["motd=mine\npause-when-empty-seconds=30\nserver-port=25570\n", undefined]) {
  if (original !== undefined) writeFileSync(properties, original);
  let during = "";
  const host: ProbeHost = {
    running: () => false, exitCode: () => 0, tail: () => "", logFile: () => undefined, stop: async () => {},
    start: async () => {
      during = readFileSync(properties, "utf8");
      writeFileSync(join(probeDir(engineDir), "result.json"), JSON.stringify({ passed: 0, failed: 0, errors: 0, steps: [] }));
    },
  };
  await runProbe(host, engineDir, { steps: [{ op: "wait", ticks: 1 }] }, 10);
  assert.deepEqual(during.match(/^pause-when-empty-seconds=.*$/gm), ["pause-when-empty-seconds=0"], "the runner's server does not pause");
  if (original !== undefined) {
    assert.match(during, /^motd=mine$/m, "other properties stay");
    assert.equal(readFileSync(properties, "utf8"), original, "the user's file is back");
    rmSync(properties);
  } else assert.ok(!existsSync(properties), "no file is left where there was none");
}
console.log("runner properties OK");

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  const dir = makeTempDir("mcedge-q510r-");
  writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "pausetest", name: "Pause", version: "0.1.0", package: "dev.mcedge.pausetest", authors: ["MCEdge"], description: "Q510", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }));
  for (const engine of runEngines) {
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q510 pause", steps: [{ op: "wait", ticks: 1300 }, { op: "wait", ticks: 300 }] }, timeoutSeconds: 400 });
    await mcp.close();
    assert.equal(result.steps?.length, 2, `${engine}: ${JSON.stringify(result).slice(-1500)}`);
    const seconds = result.steps.map((s: any) => Math.round(s.ms / 100) / 10);
    assert.ok(seconds[1] < 25, `${engine}: 300 ticks after the first minute took ${seconds[1]} s`);
    console.log(`${engine}: 1300 ticks in ${seconds[0]} s, then 300 ticks in ${seconds[1]} s`);
  }
}
console.log("q510-pause-check OK");
