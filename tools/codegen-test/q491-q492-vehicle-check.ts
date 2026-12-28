// Q491: a vehicle's hull boxes are not entities to procedures: for_each_entity, world_entity_count and
// world_nearest_entity find the vehicle once (before, each box came back as a second entity of the vehicle's type
// without its data). Q492: a hover vehicle resting where it was placed counts as landed, so the first sneak lets the
// driver out (before, it only counted after its first move down).
// Generated code on every engine (no Gradle). `--run [engine...]` also runs a scenario on a headless dedicated server per
// engine (heavy: Gradle + server; no game client).
// usage: node tools/codegen-test/q491-q492-vehicle-check.ts [--run neoforge-26.3 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "sleds";
const dir = makeTempDir("mcedge-q491-");
const pkg = "dev.mcedge.sleds";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Sleds", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q491-Q492", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/mob.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
// A hover sled with two hull boxes beside its hitbox (one in front, one behind).
write("living_entity", "sled", {
  mobModelTexture: "textures/mob.png", mobName: "Sled", mobModelName: "Cow", spawnThisMob: false, ridable: true, vehicle: true, canControlForward: true, health: 40,
  vehicleMovement: "hover", flightSpeed: 10, climbSpeed: 8, acceleration: 0, seats: [{ x: 0, y: 0.8, z: 0, exit: "left" }], modelWidth: 1, modelHeight: 1, modelLength: 3,
});

const proc = (id: string, returnType: string, blocks: unknown[], variables: unknown[] = []) =>
  write("procedure", id, { title: id, returnType, globalTrigger: "no_ext_trigger", program: { format: 1, variables, stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
const dep = (name: string) => ({ block: "dep_number", fields: { dep: name } });
const here = { x: dep("x"), y: dep("y"), z: dep("z") };
proc("count", "number", [{ block: "return_number", inputs: { value: { block: "world_entity_count", inputs: { ...here, range: 3 } } } }]);
proc("loop_count", "number", [
  { block: "local_number_set", fields: { var: "n" }, inputs: { value: 0 } },
  { block: "for_each_entity", fields: { var: "e" }, inputs: { ...here, range: 3, do: [{ block: "local_number_change", fields: { var: "n" }, inputs: { amount: 1 } }] } },
  { block: "return_number", inputs: { value: { block: "local_number_get", fields: { var: "n" } } } },
], [{ name: "n", type: "number" }, { name: "e", type: "entity" }]);
// Q507: once two were counted instead of one; this names what is counted, right after the count.
proc("who", "string", [
  ...["1.16.5", "1.21.1", "1.21.5", "26.3"].map((gen) => ({ block: "java_code", fields: { gen, loader: "any", deps: "world x y z", imports: "", code: 'StringBuilder found = new StringBuilder(); for (Object e : ProcedureHelpers.entitiesInRange(world, x, y, z, 3)) found.append(e).append("; "); if (true) return found.toString();' } })),
  { block: "return_text", inputs: { value: "" } },
]);
proc("seat", "number", [{ block: "return_number", inputs: { value: { block: "entity_seat_of", inputs: { entity: { block: "dep_entity", fields: { dep: "entity" } } } } } }]);

const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const read = (path: string) => readFileSync(join(dir, "out", e.id, base, path), "utf8");
  const sled = read("entity/SledLivingEntity.java"), helpers = read("procedures/ProcedureHelpers.java");
  assert.match(sled, /mcedgeHull/, `${e.id}: the sled has a hull`);
  assert.match(helpers, /entitiesInRange[\s\S]*?&& !\(e\.getVehicle\(\) == null && e\.getRootVehicle\(\) != e\)\);/, `${e.id}: Q491 hull boxes left out of entity queries`);
  assert.match(sled, /if \(rise == 0\.0 && \(this\.onGround(\(\))? \|\| !this\.level(\(\))?\.noCollision\(this, this\.getBoundingBox\(\)\.move\(0\.0, -0\.04, 0\.0\)\)\)\) rise = -0\.04;/, `${e.id}: Q492 resting on a block counts as landed`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
  const wait = (ticks: number) => ({ op: "wait", ticks });
  const call = (label: string, procedure: string, extra: Record<string, unknown> = {}, expect?: unknown) => ({ label, op: "call", procedure, ...extra, ...(expect === undefined ? {} : { expect }) });
  const at = [20.5, 100, 5.5];
  const steps = [
    command("chunks", "forceload add -16 -16 47 47"),
    wait(40),
    command("floor", "fill -10 99 -10 40 99 40 minecraft:stone"),
    // The block at the corner keeps the fill from failing on a world that is already clear there.
    { op: "setblock", label: "corner", pos: [40, 111, 40], block: "minecraft:stone" },
    command("air", "fill -10 100 -10 40 111 40 minecraft:air"),
    wait(10),
    // Placed on the floor, never moved by a driver.
    command("place the sled", `summon ${MOD}:sled ${at.join(" ")}`),
    wait(10),
    // ---- Q491: the sled and its two hull boxes are within 3 blocks; only the sled counts.
    call("world_entity_count finds the sled once", "count", { pos: at }, 1),
    call("what was counted (Q507)", "who", { pos: at }),
    call("for_each_entity runs once", "loop_count", { pos: at }, 1),
    // ---- Q492
    { op: "player", name: "Dev", pos: [20.5, 100, 3.5], rider: true },
    { op: "useEntity", label: "Dev gets in", player: "Dev", target: { type: `${MOD}:sled`, pos: at, radius: 3 } },
    wait(5),
    call("Dev drives", "seat", {}, 1),
    { op: "input", label: "sneak", sneak: true, yaw: 0 },
    wait(5),
    call("the first sneak lets Dev out of the just placed sled", "seat", {}, 0),
    { op: "removePlayer", name: "Dev" },
  ];
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q491-Q492", steps }, freshWorld: true, timeoutSeconds: 1500 });
    await mcp.close();
    if (result.log && existsSync(result.log)) copyFileSync(result.log, join(dir, `server-${engine}.log`));
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${s.error ? `ERROR ${s.error}` : JSON.stringify(s.value)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    const errors = (result.steps ?? []).filter((s: any) => s.error);
    assert.ok(!result.fatal && result.failed === 0 && !errors.length, `${engine}: Q491-Q492 failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 1500)}`);
    console.log(`${engine}: Q491-Q492 OK (${result.passed} passed)`);
  }
}
console.log(`q491-q492-vehicle-check OK (${dir})`);
