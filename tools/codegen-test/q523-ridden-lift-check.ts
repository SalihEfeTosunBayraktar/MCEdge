// Q523: a mob without AI is lifted by a procedure while someone rides it: entity_teleport in the mob's own tick moves it and
// its riders (its speed alone does not: the game moves no mob without AI by it), and entity_lock_riders keeps a sneaking rider on.
// Generated code on every engine (no Gradle); `--run [engine...]` also runs a scenario per engine on a headless dedicated server.
// Not verified (needs a game client): how smooth the lift looks, and on 1.16.5 that the rider's own client stays seated.
// usage: node tools/codegen-test/q523-ridden-lift-check.ts [--run [neoforge-26.3 ...]]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { add, arena, b, blockProject, call, dep, get, local, math, read, runEngines, set, setLocal, spawn, wait, when } from "./block-kit.ts";

const MOD = "liftq";
const p = blockProject(MOD, ["lift", "ticks", "rocket_y", "rider_y", "rider_dy", "seat", "pig_seat", "pig_dy", "speed_y"]);
const mob = { mobModelTexture: "textures/mob.png", mobBehaviourType: "Creature", spawnThisMob: false, doesDespawnWhenIdle: false, hasAI: false, mobModelName: "Pig", aixml: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }] }] } };
p.write("living_entity", "rocket", { ...mob, mobName: "Rocket", ridable: true, seats: [{ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: -1 }], onMobTickUpdate: "rocket_tick" });
const e = dep(), y = (entity: unknown) => b("entity_y", { entity }), is = (name: string, n: number) => b("logic_compare", { a: get(name), b: n }, { op: "EQ" });
p.procedure("rocket_tick", [
  when(is("lift", 1), [add("ticks"), b("entity_teleport", { entity: e, x: b("entity_x", { entity: e }), y: math("ADD", y(e), 0.25), z: b("entity_z", { entity: e }) })]),
  when(is("lift", 2), [add("ticks"), b("entity_set_velocity", { entity: e, vx: 0, vy: 0.25, vz: 0 })]),
  set("rocket_y", y(e)),
]);
p.procedure("board", [setLocal("rocket", spawn(`${MOD}:rocket`, 4.5, 4.5)), setLocal("pig", spawn("minecraft:pig", 4.5, 4.5)), b("entity_board_seat", { entity: e, vehicle: local("rocket"), seat: 1 }), b("entity_board_seat", { entity: local("pig"), vehicle: local("rocket"), seat: 2 })]);
p.procedure("lift_on", [set("ticks", 0), set("lift", 1)]);
p.procedure("speed_on", [set("ticks", 0), set("lift", 2)]);
p.procedure("lift_off", [set("lift", 0)]);
p.procedure("look", [set("seat", b("entity_seat_of", { entity: e })), set("rider_dy", math("MINUS", y(e), y(b("entity_vehicle", { entity: e })))), set("rider_y", y(b("entity_vehicle", { entity: e }))),
  set("pig_seat", 0), set("pig_dy", 0), b("for_each_entity", { x: 4.5, y: y(e), z: 4.5, range: 5, do: [when(b("entity_type_is", { entity: local("seen") }, { type: "minecraft:pig" }), [set("pig_seat", b("entity_seat_of", { entity: local("seen") })), set("pig_dy", math("MINUS", y(local("seen")), y(e)))])] }, { var: "seen" })]);
// How far it rose, against a quarter block for each of its ticks.
p.procedure("rose", [set("speed_y", math("MINUS", math("MINUS", get("rocket_y"), 100), math("MULTIPLY", get("ticks"), 0.25)))]);
p.procedure("lock", [b("entity_lock_riders", { entity: b("entity_vehicle", { entity: e }), value: true })]);
p.procedure("unlock", [b("entity_lock_riders", { entity: b("entity_vehicle", { entity: e }), value: false })]);
p.procedure("get_off", [b("entity_dismount", { entity: e })]);
p.procedure("seat_only", [set("seat", b("entity_seat_of", { entity: e }))]);

const near = (label: string, name: string, min: number, max: number) => ({ label, op: "read", what: "var", name, expect: { min, max } });
const sneak = (on: boolean) => ({ label: on ? "sneak" : "stand", op: "input", player: "Rider", sneak: on, yaw: 0 });
const steps = () => [...arena("Rider").slice(0, 3), { op: "player", name: "Rider", pos: [8.5, 100, 8.5], damageable: true, ticking: true, rider: true }, wait(5),
  call("board"), wait(2), call("look"), read("seated", "seat", 1), read("the pig too", "pig_seat", 2),
  call("lift_on"), wait(40), call("lift_off"), call("look"), call("rose"), near("it rose a quarter block a tick", "speed_y", -0.01, 0.01), near("that is 10 blocks", "rocket_y", 109, 111.5),
  read("still seated", "seat", 1), read("the pig too", "pig_seat", 2), near("the player sits on it", "rider_dy", 0.2, 1.2), near("the pig beside", "pig_dy", -0.8, 0.8),
  wait(40), call("look"), near("it stays up there: no gravity without AI", "rider_y", 109, 111.5),
  call("lock"), sneak(true), wait(5), call("seat_only"), read("locked: sneaking keeps the rider on", "seat", 1), call("get_off"), call("seat_only"), read("the get off block still works while sneaking", "seat", 0), sneak(false),
  call("lift_off"), { label: "clear", op: "command", command: `kill @e[type=${MOD}:rocket]` }, { label: "clear", op: "command", command: "kill @e[type=minecraft:pig]" }, wait(25),
  call("board"), wait(2), call("speed_on"), wait(20), call("lift_off"), near("a speed does not move a mob without AI", "rocket_y", 99.9, 100.1),
  call("lock"), call("unlock"), sneak(true), wait(5), call("seat_only"), read("unlocked: sneaking lets the rider off", "seat", 0)];

const file = (engine: string, path: string) => readFileSync(join(p.dir, "out", engine, `src/main/java/dev/mcedge/${MOD}`, path), "utf8");
for (const engine of listEngines()) {
  const { text } = p.generate(engine.id);
  assert.ok(!/not generated|unknown/.test(text), `${engine.id}: no warnings\n${text}`);
  if (engine.minecraft === "1.16.5") {
    assert.match(file(engine.id, "procedures/LiftqModRiderLock.java"), /setCanceled\(true\)/);
    assert.match(file(engine.id, "procedures/client/LiftqModRiderLockClient.java"), /shiftKeyDown = false/);
  } else assert.match(file(engine.id, "mixin/RiderLockMixin.java"), new RegExp(engine.minecraft === "26.3" ? "entityTags" : "getTags"));
  console.log(`${engine.id}: generated code OK`);
}
const engines = runEngines();
if (engines.length) await p.run(engines, "Q523", steps);
console.log("q523 ok");
