// Q427: probe servers (run_scenario, tick_profile) listen on a free loopback port of their own, so probe runs of parallel
// agents or worktrees, or a server already on the port of run/server.properties (25565 by default), no longer make them
// fail to bind. Two projects whose run/server.properties name a port this check holds run a scenario at the same time on
// one engine; both pass, each server bound another port, and each project's server.properties is back as it was.
// Heavy: Gradle + 2 dedicated servers, headless.
// usage: node tools/codegen-test/q427-probe-port-check.ts --run [engine]   (default neoforge-1.21.5); without --run it skips,
// so the Gradle-free check suite (CI) leaves it to the runtime matrix (Q472).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { connect } from "../mcp-test/client.ts";
import { makeTempDir } from "../test-temp.ts";

const runAt = process.argv.indexOf("--run");
if (runAt < 0) {
  console.log("SKIP heavy: Gradle and two dedicated servers; run with --run [engine]");
  process.exit(0);
}
const engine = process.argv[runAt + 1] ?? "neoforge-1.21.5";
if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");

// A port that is taken, as 25565 is when another server runs (25565 itself is left alone: other agents' runs may use it).
const busy = createServer();
await new Promise<void>((r) => busy.listen(0, "127.0.0.1", r));
const busyPort = (busy.address() as { port: number }).port;

const project = (n: number) => {
  const dir = makeTempDir(`mcedge-q427-${n}-`);
  writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: `portq${n}`, name: `Port Q${n}`, version: "0.1.0", package: `dev.mcedge.portq${n}`, authors: ["MCEdge"], description: "Q427", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
  mkdirSync(join(dir, "out", engine, "run"), { recursive: true });
  const props = join(dir, "out", engine, "run", "server.properties");
  writeFileSync(props, `#Minecraft server properties\nmotd=Q427 ${n}\nserver-port=${busyPort}\n`);
  return { dir, props, original: readFileSync(props, "utf8") };
};
const projects = [project(1), project(2)];

const steps = [
  { label: "stone placed", op: "setblock", pos: [0, 100, 0], block: "minecraft:stone", expect: "minecraft:stone" },
  { op: "wait", ticks: 20 },
  { label: "stone read back", op: "read", what: "block", pos: [0, 100, 0], expect: "minecraft:stone" },
];
const run = async ({ dir }: { dir: string }) => {
  const mcp = await connect(dir);
  try {
    return await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q427 port", steps }, timeoutSeconds: 1500 });
  } finally {
    await mcp.close();
  }
};
const started = Date.now();
const results = await Promise.all(projects.map(run));
busy.close();

const ports: number[] = [];
results.forEach((result, i) => {
  for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  run ${i + 1} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
  assert.ok(result.ok && !result.fatal && result.failed === 0 && result.errors === 0, `run ${i + 1} failed: ${JSON.stringify({ ...result, steps: undefined }).slice(0, 600)}`);
  // The server says where it listens: "Starting Minecraft server on 127.0.0.1:<port>".
  const log = readFileSync(result.log, "utf8");
  const port = Number(/Starting Minecraft server on [\d.*]*:(\d+)/.exec(log)?.[1]);
  assert.ok(port > 0, `run ${i + 1}: the server's port is in its log ${result.log}`);
  assert.notEqual(port, busyPort, `run ${i + 1}: the server did not take the busy port`);
  assert.doesNotMatch(log, /BindException|FAILED TO BIND/, `run ${i + 1}: no bind failure`);
  ports.push(port);
  assert.equal(readFileSync(projects[i].props, "utf8"), projects[i].original, `run ${i + 1}: server.properties is back as it was`);
});
assert.notEqual(ports[0], ports[1], "the two servers listened on different ports");
console.log(`${engine}: two parallel probe runs passed on ports ${ports.join(" and ")} (busy ${busyPort}) in ${Math.round((Date.now() - started) / 1000)} s`);
console.log("q427-probe-port-check OK");
