// Q520: entity_to_dimension moves an entity to a place in another dimension, with its riders seated on arrival, and the
// blocks after it use the entity that arrived; entity_current finds one that was made anew.
// Generated code on every engine (no Gradle); `--run [engine...]` also builds the mod and runs a scenario per engine on a
// headless dedicated server, with fake players: from a command-like call, from the vehicle's, a rider's and the player's
// own tick, nested riders, seats, alone, same dimension, a place never loaded, an own dimension, items, two moves in a row.
// Not verified (needs a game client): the loading screen and what the rider sees on arrival.
// usage: node tools/codegen-test/q520-dimension-move-check.ts [--run [neoforge-26.3 ...]]
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { generatedBlocks } from "../../src/procedures/analyze.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { add, arena, b, blockProject, call, dep, get, local, read, runEngines, set, setLocal, spawn, wait, when } from "./block-kit.ts";

const MOD = "travelq", MOON = `${MOD}:moon`;
const vars = ["go_mob", "go_rider", "go_player", "rockets", "riders", "rider_seat", "pig_seat", "nested", "players", "named", "waited", "old_named", "ticks_there", "left", "items", "alone_left", "alone_here", "stayed", "chained", "back", "current", "kept_speed", "pig_named"];
const p = blockProject(MOD, vars);
p.write("dimension", "moon", { enablePortal: false, worldGenType: "Void gen", biomesInDimension: [{ biome: "minecraft:the_void" }] });
const mob = { mobModelTexture: "textures/mob.png", mobBehaviourType: "Creature", spawnThisMob: false, doesDespawnWhenIdle: false, hasAI: false, mobModelName: "Pig", aixml: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }] }] } };
// Three seats: the riders keep theirs, though not the first ones.
p.write("living_entity", "rocket", { ...mob, mobName: "Rocket", ridable: true, seats: [{ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: -1 }, { x: 0, y: 1, z: -2 }], onMobTickUpdate: "rocket_tick" });
p.write("living_entity", "passenger", { ...mob, mobName: "Passenger", onMobTickUpdate: "passenger_tick" });

const e = dep(), rocket = local("rocket"), pig = local("pig");
const move = (entity: unknown, dimension: string, x: number, y: number, z: number, who = "riders") => b("entity_to_dimension", { entity, dimension, x, y, z }, { who });
const isType = (entity: unknown, type: string) => b("entity_type_is", { entity }, { type });
const inMoon = (...blocks: unknown[]) => b("in_dimension", { do: blocks }, { dimension: MOON });
const near = (x: number, y: number, z: number, name: string, ...blocks: unknown[]) => b("for_each_entity", { x, y, z, range: 6, do: blocks }, { var: name });
/** Builds the crew: a rocket, a passenger in seat 3 with a chicken on it, the player (when given) in seat 2. */
const crew = (z: number) => [
  setLocal("rocket", spawn(`${MOD}:rocket`, 4.5, z)), setLocal("pig", spawn(`${MOD}:passenger`, 4.5, z)), setLocal("hen", spawn("minecraft:chicken", 4.5, z)),
  b("entity_board_seat", { entity: pig, vehicle: rocket, seat: 3 }), b("entity_ride", { entity: local("hen"), vehicle: pig }), b("entity_board_seat", { entity: e, vehicle: rocket, seat: 2 }),
];
/** Counts who is at a place of the moon and how they sit there. */
const look = (x: number, y: number, z: number, player = "p") => [set("rockets", 0), set("riders", 0), set("rider_seat", 0), set("pig_seat", 0), set("nested", 0), set("players", 0), set("named", 0), set("pig_named", 0),
  inMoon(near(x, y, z, "seen",
    when(isType(local("seen"), `${MOD}:rocket`), [add("rockets"), when(b("text_compare", { a: b("entity_name", { entity: local("seen") }), b: "arrived" }, { op: "EQUALS" }), [set("named", 1)])]),
    when(isType(local("seen"), `${MOD}:passenger`), [add("riders"), set("pig_seat", b("entity_seat_of", { entity: local("seen") })), when(b("text_compare", { a: b("entity_name", { entity: local("seen") }), b: "came along" }, { op: "EQUALS" }), [set("pig_named", 1)])]),
    when(b("entity_is_player", { entity: local("seen") }), [add("players"), set("rider_seat", b("entity_seat_of", { entity: local("seen") }))]),
    when(isType(local("seen"), "minecraft:chicken"), [when(isType(b("entity_vehicle", { entity: local("seen") }), `${MOD}:passenger`), [set("nested", 1)])])))];
const leftBehind = (z: number) => [set("left", 0), near(4.5, 100, z, "seen", add("left"))];

p.procedure("rocket_tick", [
  when(b("logic_compare", { a: get("go_mob"), b: 1 }, { op: "EQ" }), [set("go_mob", 0), move(e, MOON, 2000.5, 200, 2000.5), b("entity_set_name", { entity: e, name: "arrived" })]),
  inMoon(near(2000.5, 200, 2000.5, "seen", when(isType(local("seen"), `${MOD}:rocket`), [add("ticks_there")]))),
]);
p.procedure("passenger_tick", [when(b("logic_compare", { a: get("go_rider"), b: 1 }, { op: "EQ" }), [set("go_rider", 0), move(e, MOON, 3000.5, 200, 3000.5, "all"), b("entity_set_name", { entity: e, name: "came along" })])]);
p.procedure("player_tick", [when(b("logic_compare", { a: get("go_player"), b: 1 }, { op: "EQ" }), [set("go_player", 0), move(e, MOON, 4000.5, 200, 4000.5, "all")])], { globalTrigger: "player_ticks" });
// Called: into a chunk nobody ever loaded; the next block names the rocket that arrived, a later one too.
p.procedure("launch", [...crew(4.5), b("entity_set_velocity", { entity: rocket, vx: 0, vy: 0.25, vz: 0 }), move(rocket, MOON, 1000.5, 200, 1000.5), b("entity_set_name", { entity: rocket, name: "arrived" }),
  set("kept_speed", b("entity_velocity_y", { entity: rocket })), set("current", 0), when(isType(b("entity_vehicle", { entity: b("entity_current", { entity: pig }) }), `${MOD}:rocket`), [set("current", 1)]),
  b("wait", { ticks: 10, do: [set("waited", 0), when(b("text_compare", { a: b("entity_name", { entity: rocket }), b: "arrived" }, { op: "EQUALS" }), [set("waited", b("entity_y", { entity: rocket }))]) ] })]);
p.procedure("look_called", [...look(1000.5, 200, 1000.5), ...leftBehind(4.5)]);
p.procedure("prepare", crew(4.5));
p.procedure("look_mob", [...look(2000.5, 200, 2000.5), ...leftBehind(4.5)]);
p.procedure("look_rider", [...look(3000.5, 200, 3000.5), ...leftBehind(4.5)]);
p.procedure("look_player", [...look(4000.5, 200, 4000.5), ...leftBehind(4.5)]);
p.procedure("go_mob_now", [set("go_mob", 1)]);
p.procedure("go_rider_now", [set("go_rider", 1)]);
p.procedure("go_player_now", [set("go_player", 1)]);
// Without riders: they stay; the event's own entity is the one that arrived for the blocks after it, also after a Wait.
p.procedure("alone", [...crew(4.5), move(rocket, MOON, 5000.5, 200, 5000.5, "alone"), set("alone_left", 0),
  when(b("logic_negate", { value: b("entity_exists", { entity: b("entity_vehicle", { entity: pig }) }) }), [set("alone_left", 1)])]);
// Same dimension, riders seated; then an unknown dimension and one that is not a number: nothing moves.
p.procedure("hop", [...crew(4.5), move(rocket, "", 8.5, 120, 40.5), set("stayed", b("entity_z", { entity: pig })), move(rocket, "travelq:nowhere", 0, 200, 0), set("chained", b("entity_z", { entity: rocket }))]);
p.procedure("look_alone", [...look(5000.5, 200, 5000.5), set("alone_here", get("rockets"))]);
p.procedure("hop_seat", [set("rider_seat", b("entity_seat_of", { entity: e })), set("back", b("entity_z", { entity: b("entity_vehicle", { entity: e }) }))]);
// A dropped item to the nether, and on from there at once; a short name is one of the mod's dimensions.
p.procedure("item", [b("world_drop_item", { x: 1.5, y: 101, z: 13.5, itemstack: b("item_stack", { count: 1 }, { item: "minecraft:diamond" }) }), setLocal("rocket", b("world_nearest_entity", { x: 1.5, y: 101, z: 13.5, range: 2 })), move(rocket, "minecraft:the_nether", 10.5, 100, 10.5), move(rocket, "moon", 6000.5, 200, 6000.5), b("entity_set_no_gravity", { entity: rocket, value: true }), b("entity_set_velocity", { entity: rocket, vx: 0, vy: 0, vz: 0 }), set("items", 0),
  b("wait", { ticks: 40, do: [inMoon(near(6000.5, 200, 6000.5, "seen", when(isType(local("seen"), "minecraft:item"), [add("items")])))] })]);
p.procedure("home", [b("entity_dismount", { entity: e }), move(e, "minecraft:overworld", 8.5, 100, 8.5), b("in_dimension", { do: [set("back", 0), b("for_each_player", { do: [add("back")] }, { var: "seen", scope: "dimension" })] }, { dimension: "minecraft:overworld" })]);
p.procedure("clear", [near(4.5, 100, 4.5, "seen", when(b("logic_negate", { value: b("entity_is_player", { entity: local("seen") }) }), [b("entity_discard", { entity: local("seen") })]))]);

// 1.21.1 and later find an entity in a place nobody had loaded only some ticks after it arrived (the blocks that follow the
// move have it at once).
const LOADS = 40;
const steps = () => {
  const crewThere = (z: string) => [read(`${z}: the rocket is there`, "rockets", 1), read(`${z}: its rider too`, "riders", 1), read(`${z}: in seat 3`, "pig_seat", 3), read(`${z}: the rider's own rider`, "nested", 1), read(`${z}: the player`, "players", 1), read(`${z}: in seat 2`, "rider_seat", 2)];
  return [...arena("Rider").slice(0, 3), { op: "player", name: "Rider", pos: [8.5, 100, 8.5], damageable: true, ticking: true, rider: true }, wait(5),
    call("launch"), read("it kept its speed", "kept_speed", 0.25), read("entity_current finds the rider made anew", "current", 1),
    wait(LOADS), read("after a Wait too", "waited", 200), call("look_called"), ...crewThere("called"), read("the next block had the rocket that arrived", "named", 1), read("nobody left behind", "left", 0),
    call("home"), read("the player is home", "back", 1), wait(2),
    call("prepare"), call("go_mob_now"), wait(LOADS), call("look_mob"), ...crewThere("from its own tick"), read("named after it", "named", 1), read("nobody left behind", "left", 0), wait(20), call("ticks_enough"), read("it ticks there", "ticks_there", 1),
    call("home"), wait(2), call("prepare"), call("go_rider_now"), wait(LOADS), call("look_rider"), ...crewThere("from its rider's tick, all"), read("the next block had the rider that arrived", "pig_named", 1), read("nobody left behind", "left", 0),
    call("home"), wait(2), call("prepare"), call("go_player_now"), wait(LOADS), call("look_player"), ...crewThere("from the player's tick, all"), read("nobody left behind", "left", 0),
    call("home"), wait(2), call("alone"), wait(LOADS), call("look_alone"), read("alone: the rocket went", "alone_here", 1), read("alone: no player there", "players", 0), read("alone: the riders got off here", "alone_left", 1), call("clear"),
    call("hop"), read("same dimension: the rider's rider seat moved", "chained", 40.5), wait(3), call("hop_seat"), read("same dimension: still in seat 2", "rider_seat", 2), read("the vehicle is there", "back", 40.5),
    call("home"), wait(2), call("item"), wait(LOADS + 4), read("two moves in a row: one item there", "items", 1)];
};
p.procedure("ticks_enough", [b("if_else", { cond: b("logic_compare", { a: get("ticks_there"), b: 10 }, { op: "GTE" }), then: [set("ticks_there", 1)], else: [set("ticks_there", 0)] })]);

const main = (dir: string, engine: string, path: string) => readFileSync(join(dir, "out", engine, `src/main/java/dev/mcedge/${MOD}`, path), "utf8");
for (const engine of listEngines()) {
  const { text } = p.generate(engine.id);
  assert.ok(!/not generated|unknown/.test(text), `${engine.id}: no warnings\n${text}`);
  const travel = main(p.dir, engine.id, "procedures/TravelqModTravel.java");
  assert.equal(travel.includes("LATER"), engine.minecraft === "1.16.5", `${engine.id}: only 1.16.5 waits for the end of the tick`);
  assert.match(travel, /mcedgeSeatOf/, `${engine.id}: seats kept`);
  assert.match(main(p.dir, engine.id, "procedures/RocketTickProcedure.java"), /final Entity\[\] entityNow = \{entity\};[\s\S]*entityNow\[0\] = dev\.mcedge\.travelq\.procedures\.TravelqModTravel\.move\(/, `${engine.id}: the event's entity is the one that arrived`);
  assert.match(main(p.dir, engine.id, "procedures/LaunchProcedure.java"), /var_rocket(\[0\])? = dev\.mcedge\.travelq\.procedures\.TravelqModTravel\.move\(/, `${engine.id}: the local too`);
  assert.ok(generatedBlocks(engine.minecraft as never, engine.loader as never).has("entity_to_dimension"), engine.id);
  console.log(`${engine.id}: generated code OK`);
}
// Without the block nothing of it is generated and entities are read as before.
{
  const plain = blockProject("plaintravel", []);
  plain.procedure("nothing", [b("entity_heal", { entity: e, amount: 1 })]);
  const { java } = plain.generate("neoforge-26.3");
  assert.ok(!java("procedures/NothingProcedure").includes("entityNow"));
  assert.ok(!existsSync(join(plain.dir, "out/neoforge-26.3/src/main/java/dev/mcedge/plaintravel/procedures/PlaintravelModTravel.java")));
}
const engines = runEngines();
if (engines.length) await p.run(engines, "Q520", steps);
console.log("q520 ok");
