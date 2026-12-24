// Server behaviour of Q484-Q489 on a headless dedicated server per engine (heavy: Gradle + server; no game client):
//  - Q486: a tameable living entity that cannot breed is tamed with its item and never falls in love; a tameable and
//    breedable one does;
//  - Q484: a hover vehicle rises with jump, holds its height without a key, sinks with sneak and keeps its rider until
//    it has landed and sneak is pressed again;
//  - Q487: entity_aim_at turns an arrow and its flight, entity_aim_at_entity sends it into a player;
//  - Q488: a click on any part of a multi-block acts on its origin;
//  - Q489: an arrow passes a plain fake player and hurts a `damageable` one; `freshWorld` removes the last run's world
//    (checked with a second and third run on the first engine given).
// usage: node tools/codegen-test/q486-q489-runtime-check.ts <engine> [engine...]
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const engines = process.argv.slice(2).filter((a) => a !== "--run");
assert.ok(engines.length, "name at least one engine");

const MOD = "holiday";
const dir = makeTempDir("mcedge-q489-");
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Holiday", version: "0.1.0", package: "dev.mcedge.holiday", authors: ["MCEdge"], description: "Q484-Q489", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
for (const name of ["mob", "tree"]) writeFileSync(join(dir, `textures/${name}.png`), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));

const mob = { mobModelTexture: "textures/mob.png", mobModelName: "Cow", mobBehaviourType: "Creature", spawnThisMob: false, breedTriggerItems: [{ item: "minecraft:wheat" }] };
write("living_entity", "pet", { ...mob, mobName: "Pet", tameable: true });
write("living_entity", "dog", { ...mob, mobName: "Dog", tameable: true, breedable: true });
write("living_entity", "drone", { ...mob, breedTriggerItems: [], mobName: "Drone", ridable: true, vehicle: true, canControlForward: true, health: 40, vehicleMovement: "hover", flightSpeed: 10, climbSpeed: 8, acceleration: 0, seats: [{ x: 0, y: 0.8, z: 0, exit: "left" }] });
write("block", "tree", { name: "Tree", texture: "textures/tree.png", multiBlock: true, boundingBoxes: [{ mx: 0, my: 0, mz: 0, Mx: 16, My: 48, Mz: 16, subtract: false }], onRightClicked: "mark_origin" });

const proc = (id: string, returnType: string, blocks: unknown[], variables: unknown[] = []) =>
  write("procedure", id, { title: id, returnType, program: { format: 1, variables, stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
const dep = (name: string) => ({ block: "dep_number", fields: { dep: name } });
const here = { x: dep("x"), y: dep("y"), z: dep("z") };
const entity = { block: "dep_entity", fields: { dep: "entity" } };
const origin = (axis: string) => ({ block: "multiblock_origin", fields: { axis }, inputs: here });
const plus = (a: unknown, b: number) => ({ block: "math_arithmetic", fields: { op: "ADD" }, inputs: { a, b } });
// A click on any part puts gold east of the origin.
proc("mark_origin", "none", [{ block: "block_place", fields: { block: "minecraft:gold_block" }, inputs: { x: plus(origin("X"), 1), y: origin("Y"), z: origin("Z") } }]);
proc("seat", "number", [{ block: "return_number", inputs: { value: { block: "entity_seat_of", inputs: { entity } } } }]);
/** Runs a block on the entities within a block of the procedure's position (an arrow just summoned there). */
const near = (block: (arrow: unknown) => unknown) => ({
  block: "for_each_entity", fields: { var: "e" }, inputs: { x: dep("x"), y: dep("y"), z: dep("z"), range: 1, do: [block({ block: "local_entity_get", fields: { var: "e" } })] },
});
const aimPoint = (id: string, dx: number, dz: number, speed: number) =>
  proc(id, "none", [near((e) => ({ block: "entity_aim_at", inputs: { entity: e, x: plus(dep("x"), dx), y: dep("y"), z: plus(dep("z"), dz), speed } }))], [{ name: "e", type: "entity" }]);
aimPoint("aim_south", 0, 10, 0.5);
aimPoint("aim_east", 10, 0, 0);
proc("aim_player", "none", [near((e) => ({ block: "entity_aim_at_entity", inputs: { entity: e, target: entity, speed: 1.5 } }))], [{ name: "e", type: "entity" }]);

const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
const wait = (ticks: number) => ({ op: "wait", ticks });
const read = (label: string, what: string, extra: Record<string, unknown>, expect?: unknown) => ({ label, op: "read", what, ...extra, ...(expect === undefined ? {} : { expect }) });
const call = (label: string, procedure: string, extra: Record<string, unknown> = {}, expect?: unknown) => ({ label, op: "call", procedure, ...extra, ...(expect === undefined ? {} : { expect }) });
const one = (id: string) => `@e[type=${MOD}:${id},limit=1]`;
const nbt = (label: string, id: string, path: string, expect?: unknown, scale = 1) => command(label, `data get entity ${one(id)} ${path} ${scale}`, expect);
const click = (label: string, id: string, at: number[]) => ({ label, op: "useEntity", player: "Dev", target: { type: `${MOD}:${id}`, pos: at, radius: 3 } });

const steps = [
  command("chunks", "forceload add -16 -16 47 47"),
  wait(40),
  command("floor", "fill -10 99 -10 40 99 40 minecraft:stone"),
  { op: "setblock", label: "clear marker", pos: [0, 101, 0], block: "minecraft:stone" },
  command("air", "fill -10 100 -10 40 111 40 minecraft:air"),
  { op: "setblock", label: "marker for the next runs", pos: [0, 90, 0], block: "minecraft:diamond_block" },
  wait(10),

  // ---- Q486
  command("summon the pet", `summon ${MOD}:pet 3.5 100 3.5 {NoAI:1b}`),
  command("summon the dog", `summon ${MOD}:dog 8.5 100 3.5 {NoAI:1b}`),
  { op: "player", name: "Dev", pos: [3.5, 100, 1.5], rider: true },
  { op: "give", item: "minecraft:wheat", count: 64, hold: true },
  ...Array.from({ length: 30 }, () => click("feed the pet", "pet", [3.5, 100, 3.5])),
  command("the pet is tamed", `execute if data entity ${one("pet")} Owner`, 1),
  nbt("a tamed pet that cannot breed does not fall in love", "pet", "InLove", 0),
  { op: "give", item: "minecraft:wheat", count: 64, hold: true },
  ...Array.from({ length: 30 }, () => click("feed the dog", "dog", [8.5, 100, 3.5])),
  command("the dog is tamed", `execute if data entity ${one("dog")} Owner`, 1),
  nbt("a tamed dog that can breed falls in love", "dog", "InLove", { min: 1 }),

  // ---- Q484
  { op: "removePlayer", name: "Dev" },
  { op: "player", name: "Dev", pos: [20.5, 100, 3.5], rider: true },
  command("summon the drone", `summon ${MOD}:drone 20.5 100 5.5`),
  wait(10),
  click("Dev gets in", "drone", [20.5, 100, 5.5]),
  wait(5),
  call("Dev drives", "seat", {}, 1),
  { op: "input", label: "jump", jump: true, yaw: 0 },
  wait(20),
  { op: "input", label: "let go", yaw: 0 },
  wait(3),
  nbt("rose (tenths of a block)", "drone", "Pos[1]", { min: 1055, max: 1120 }, 10),
  wait(30),
  nbt("holds its height without a key", "drone", "Pos[1]", { min: 1055, max: 1120 }, 10),
  { op: "input", label: "forward", forward: true, yaw: 0 },
  wait(10),
  { op: "input", label: "stop", backward: true, yaw: 0 },
  wait(5),
  nbt("flew forward", "drone", "Pos[2]", { min: 80 }, 10),
  { op: "input", label: "sneak", sneak: true, yaw: 0 },
  wait(10),
  call("sneaking in the air keeps the rider", "seat", {}, 1),
  wait(50),
  nbt("sank to the floor", "drone", "Pos[1]", { min: 998, max: 1002 }, 10),
  call("still riding with sneak held from the way down", "seat", {}, 1),
  { op: "input", label: "release", yaw: 0 },
  wait(3),
  { op: "input", label: "sneak again", sneak: true, yaw: 0 },
  wait(5),
  call("got out on the ground", "seat", {}, 0),
  { op: "removePlayer", name: "Dev" },

  // ---- Q487
  command("summon an arrow", "summon minecraft:arrow 10.5 110 20.5 {NoGravity:1b}"),
  call("aim it south", "aim_south", { pos: [10.5, 110, 20.5] }),
  command("flies south", "data get entity @e[type=minecraft:arrow,limit=1] Motion[2] 100", { min: 40, max: 50 }),
  command("faces south (arrow yaw 0)", "data get entity @e[type=minecraft:arrow,limit=1] Rotation[0]", { min: -1, max: 1 }),
  command("remove it", "kill @e[type=minecraft:arrow]"),
  command("another arrow, flying south", "summon minecraft:arrow 10.5 110 20.5 {NoGravity:1b,Motion:[0.0,0.0,0.4]}"),
  call("turn it east, keeping its speed", "aim_east", { pos: [10.5, 110, 20.5] }),
  command("remove it", "kill @e[type=minecraft:arrow]"),

  // ---- Q489 (and aim at an entity)
  { op: "player", name: "Plain", pos: [30.5, 100, 20.5] },
  command("an arrow in front of the plain player", "summon minecraft:arrow 30.5 101 16.5 {NoGravity:1b}"),
  call("aim at the plain player", "aim_player", { pos: [30.5, 101, 16.5] }),
  wait(20),
  read("a plain fake player is not hit", "health", { player: "Plain" }, 20),
  command("remove arrows", "kill @e[type=minecraft:arrow]"),
  { op: "removePlayer", name: "Plain" },
  { op: "player", name: "Victim", pos: [30.5, 100, 20.5], damageable: true },
  read("full health", "health", { player: "Victim" }, 20),
  command("an arrow in front of the damageable player", "summon minecraft:arrow 30.5 101 16.5 {NoGravity:1b}"),
  call("aim at the damageable player", "aim_player", { pos: [30.5, 101, 16.5] }),
  wait(20),
  read("the arrow hurt it", "health", { player: "Victim" }, { max: 19 }),
  { op: "removePlayer", name: "Victim" },

  // ---- Q488
  { op: "setblock", label: "the tree", pos: [5, 100, 30], block: `${MOD}:tree` },
  wait(5),
  read("its top part", "block", { pos: [5, 102, 30] }, { contains: "part=" }),
  { op: "player", name: "Clicker", pos: [5.5, 100, 27.5] },
  { op: "useBlock", label: "click the top part", pos: [5, 102, 30], face: "north", player: "Clicker" },
  wait(5),
  read("the click acted on the origin", "block", { pos: [6, 100, 30] }, "minecraft:gold_block"),
  read("not beside the clicked part", "block", { pos: [6, 102, 30] }, "minecraft:air"),
  command("save", "save-all flush"),
];

const marker = (expect: unknown) => [wait(40), read("the marker of the first run", "block", { pos: [0, 90, 0] }, expect)];

const { connect } = await import("../mcp-test/client.ts");
for (const [index, engine] of engines.entries()) {
  const run = async (name: string, list: unknown[], freshWorld: boolean) => {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name, steps: list }, freshWorld, timeoutSeconds: 1500 });
    await mcp.close();
    // The server log stays with the temp project (printed at the end) for a failed run.
    if (result.log && existsSync(result.log)) copyFileSync(result.log, join(dir, `server-${engine}.log`));
    for (const s of result.steps ?? []) if ((s.label && !s.label.startsWith("feed")) || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${s.error ? `ERROR ${s.error}` : JSON.stringify(s.value)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    const errors = (result.steps ?? []).filter((s: any) => s.error && !String(s.label).startsWith("feed"));
    assert.ok(!result.fatal && result.failed === 0 && !errors.length, `${engine}: ${name} failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 1500)}`);
    console.log(`${engine}: ${name} OK (${result.passed} passed)`);
  };
  await run("Q484-Q489", steps, true);
  if (index === 0) {
    await run("the world stays without freshWorld", marker("minecraft:diamond_block"), false);
    await run("freshWorld removes it", marker({ not: "minecraft:diamond_block" }), true);
  }
}
console.log(`q486-q489-runtime-check OK (${dir})`);
