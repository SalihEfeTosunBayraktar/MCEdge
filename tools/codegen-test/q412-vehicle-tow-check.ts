// Q412: linked vehicles, a trailer hitch, from fields and procedure blocks only (no java_code in the mod), on every engine:
// - `canTow` + tow hitch (`towHitchX/Y/Z`, 0 Z: just behind the hull) + `towableEntities` (types or #tags, empty: any);
// - `canBeTowed` + trailer hitch (`trailerHitchX/Y/Z`) + `hitchItem` (a click hitches to the nearest free hitch in reach,
//   a second click lets go) + `hitchReach` (comes loose when left further behind, e.g. the tower teleports);
// - the trailer turns about its feet toward the tower's hitch (articulated turning), a trailer that can tow pulls the next
//   one (a road train), towed vehicles do not drive themselves, linked vehicles do not collide or push each other;
// - the link is saved (the tower's UUID) and found again after a restart; it ends when the tower dies;
// - procedure blocks: hitch (changes a trailer over, puts a far one behind the tower, refuses a tower that cannot tow it),
//   unhitch, trailer of, tower of.
// Generated code on every engine (no Gradle). `--run [engine...]` also builds the mod (Gradle) and runs two scenarios per
// engine on a headless dedicated server, the second after a restart of the same world (save and reload).
// usage: node tools/codegen-test/q412-vehicle-tow-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement, withDefaults } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "tows";
const dir = makeTempDir("mcedge-q412-");
const pkg = "dev.mcedge.tows";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Tows", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q412", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/mob.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));

// ---- Elements (all face south at yaw 0, +Z forward)
const vehicle = { mobModelTexture: "textures/mob.png", mobModelName: "Cow", spawnThisMob: false, ridable: true, vehicle: true, health: 40, modelWidth: 1.4, modelHeight: 1.2 };
const SPEED = 0.3;
// A truck 4 blocks long (hull boxes): its tow hitch just behind the hull, 2.25 behind the feet.
write("living_entity", "truck", { ...vehicle, mobName: "Truck", canControlForward: true, movementSpeed: SPEED, acceleration: 1, braking: 0.5, modelLength: 4, seats: [{ x: 0, y: 0.8, z: 1, exit: "left" }], canTow: true });
// A trailer 3 blocks long that is towed (hitch 1.75 in front of its feet) and tows the next one (1.75 behind).
write("living_entity", "trailer", { ...vehicle, mobName: "Trailer", modelLength: 3, canBeTowed: true, canTow: true });
// A small wagon without a hull: hitch 0.75 in front of its feet.
write("living_entity", "wagon", { ...vehicle, mobName: "Wagon", modelWidth: 1.0, canBeTowed: true, hitchItem: "" });
// A car that tows only wagons; its hitch 0.95 behind its feet.
write("living_entity", "car", { ...vehicle, mobName: "Car", canTow: true, towableEntities: [{ entity: `${MOD}:wagon` }] });
// A ridable mob that is not a vehicle and a vehicle without towing: unchanged.
write("living_entity", "horse", { mobModelTexture: "textures/mob.png", mobModelName: "Cow", spawnThisMob: false, ridable: true, canControlForward: true, mobName: "Horse", canTow: true });
write("living_entity", "jeep", { ...vehicle, mobName: "Jeep", canControlForward: true });

// Defaults of a new element: no towing, the tripwire hook hitches, reach 3.
const defaults = withDefaults(typeRegistry().byId.get("living_entity")!, { id: "x" } as never) as Record<string, unknown>;
assert.deepEqual([defaults.canTow, defaults.canBeTowed, defaults.hitchItem, defaults.hitchReach, defaults.towHitchZ, defaults.trailerHitchZ], [false, false, "minecraft:tripwire_hook", 3, 0, 0], "field defaults");

// ---- Procedures from blocks only. The scenario calls them with a fake player as `entity`.
const dep = { block: "dep_entity", fields: { dep: "entity" } };
const nearest = (x: number, y: number, z: number, range: number) => ({ block: "world_nearest_entity", inputs: { x, y, z, range } });
const vehicleOf = (entity: unknown) => ({ block: "entity_vehicle", inputs: { entity } });
const trailerOf = (vehicle: unknown) => ({ block: "entity_trailer_of", inputs: { vehicle } });
const towerOf = (entity: unknown) => ({ block: "entity_tower_of", inputs: { entity } });
const typeOf = (entity: unknown) => ({ block: "entity_type_id", inputs: { entity } });
const hitch = (entity: unknown, tower: unknown) => ({ block: "entity_hitch_trailer", inputs: { entity, tower } });
const proc = (id: string, returnType: string, blocks: unknown[]) =>
  write("procedure", id, { title: id, returnType, globalTrigger: "no_ext_trigger", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
const text = (id: string, value: unknown) => proc(id, "string", [{ block: "return_text", inputs: { value } }]);
const TRUCK_AT = [0.5, 100, 10.5], TRAILER_AT = [0.5, 100, 6.0], WAGON_AT = [10.5, 100, -10.5], CAR_AT = [20.5, 100, 0.5];
// Where a hitched wagon stands behind the car: the car's hitch (0.95 behind) minus the wagon's (0.75 in front).
const WAGON_AT_CAR = [20.5, 100, 0.5 - 0.95 - 0.75];
const PARK_TRUCK = [40.5, 100, 40.5], PARK_TRAILER = [40.5, 100, 40.5 - 2.25 - 1.75];
const at = (p: number[], range = 0.5) => nearest(p[0], p[1], p[2], range);
text("tower_of_trailer", typeOf(towerOf(at(TRAILER_AT))));
proc("car_takes_trailer", "none", [hitch(at(TRAILER_AT), at(CAR_AT))]);
proc("car_takes_wagon", "none", [hitch(at(WAGON_AT), at(CAR_AT))]);
text("tower_of_wagon", typeOf(towerOf(at(WAGON_AT_CAR, 0.6))));
proc("wagon_to_trailer", "none", [hitch(at(WAGON_AT_CAR, 0.6), at(TRAILER_AT))]);
text("trailer_of_car", typeOf(trailerOf(at(CAR_AT))));
text("trailer_type", typeOf(trailerOf(vehicleOf(dep))));
text("second_type", typeOf(trailerOf(trailerOf(vehicleOf(dep)))));
text("trailer_tower_type", typeOf(towerOf(trailerOf(vehicleOf(dep)))));
proc("unhitch_wagon", "none", [{ block: "entity_unhitch", inputs: { entity: trailerOf(trailerOf(vehicleOf(dep))) } }]);
proc("get_out", "none", [{ block: "entity_dismount", inputs: { entity: dep } }]);
proc("rehitch", "none", [hitch(at(PARK_TRAILER, 0.6), vehicleOf(dep))]);
// Where the train stands, "truck x y z yaw;trailer ...;": in one call, because a vehicle that drives is elsewhere a tick later.
const each = { block: "local_entity_get", fields: { var: "e" } };
const joined = (...parts: unknown[]): unknown => parts.reduce((a, b) => ({ block: "text_join", inputs: { a, b } }));
const number = (block: string) => ({ block: "text_from_number", inputs: { value: { block, inputs: { entity: each } } } });
write("procedure", "poses", { title: "poses", returnType: "string", globalTrigger: "no_ext_trigger", program: { format: 1, variables: [{ name: "e", type: "entity" }, { name: "out", type: "text" }], stacks: [{ x: 40, y: 40, blocks: [
  { block: "start" },
  { block: "local_text_set", fields: { var: "out" }, inputs: { value: "" } },
  { block: "for_each_entity", fields: { var: "e" }, inputs: { x: 0, y: 100, z: 0, range: 300, do: [
    { block: "local_text_set", fields: { var: "out" }, inputs: { value: joined({ block: "local_text_get", fields: { var: "out" } }, typeOf(each), " ", number("entity_x"), " ", number("entity_y"), " ", number("entity_z"), " ", number("entity_yaw"), ";") } },
  ] } },
  { block: "return_text", inputs: { value: { block: "local_text_get", fields: { var: "out" } } } },
] }] } });
text("tower_parked", typeOf(towerOf(at(PARK_TRAILER, 0.6))));

// ---- Generated code
const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const read = (path: string) => readFileSync(join(dir, "out", e.id, base, path), "utf8");
  const truck = read("entity/TruckLivingEntity.java");
  const trailer = read("entity/TrailerLivingEntity.java");
  const wagon = read("entity/WagonLivingEntity.java");
  const car = read("entity/CarLivingEntity.java");
  const horse = read("entity/HorseLivingEntity.java");
  const jeep = read("entity/JeepLivingEntity.java");
  const helper = read("entity/TowsModVehicles.java");
  const legacy = e.id === "forge-1.16.5";
  // Hitch points: past the hull's end by default.
  assert.match(truck, /TOW_HITCH = new [\w.]+\(0, 0\.5, -2\.25\);/, `${e.id}: truck tow hitch`);
  assert.match(trailer, /TRAILER_HITCH = new [\w.]+\(0, 0\.5, 1\.75\);/, `${e.id}: trailer hitch`);
  assert.match(trailer, /TOW_HITCH = new [\w.]+\(0, 0\.5, -1\.75\);/, `${e.id}: a trailer that tows`);
  assert.match(wagon, /TRAILER_HITCH = new [\w.]+\(0, 0\.5, 0\.75\);/, `${e.id}: wagon hitch`);
  assert.match(car, /TOW_HITCH = new [\w.]+\(0, 0\.5, -0\.95\);/, `${e.id}: car tow hitch`);
  // Which entities a tower takes.
  assert.match(car, /return other != this && other instanceof [\w.]+Driven && \(\([\w.]+Driven\) other\)\.mcedgeTowable\(\) && \([\w.]+EntityType\.getKey\(other\.getType\(\)\)\.toString\(\)\.equals\("tows:wagon"\)\);/, `${e.id}: the car tows only wagons`);
  assert.match(truck, /return other != this && other instanceof [\w.]+Driven && \(\([\w.]+Driven\) other\)\.mcedgeTowable\(\);/, `${e.id}: the truck tows any trailer`);
  // The front of a chain pulls its trailers; trailers keep the link (saved, synced) and follow.
  assert.match(truck, /if \(this\.mcedgeTower\(\) == null && \(![\w.()]+isClientSide[()]* \|\| this\.mcedgeDrivenHere\(\)\) && this\.mcedgeTrailer\(\) instanceof [\w.]+Driven\) \(\([\w.]+Driven\) this\.mcedgeTrailer\(\)\)\.mcedgeFollow\(false\);/, `${e.id}: the truck pulls its trailer`);
  assert.match(trailer, /tag\.putString\("McedgeTower", this\.mcedgeTowerId\.toString\(\)\);/, `${e.id}: the link is saved`);
  assert.match(trailer, /this\.mcedgeTowerId = mcedgeTower\.isEmpty\(\) \? null : java\.util\.UUID\.fromString\(mcedgeTower\);/, `${e.id}: the link is loaded`);
  assert.match(trailer, /DATA_MCEDGE_TOWER = [\w.]+\.defineId\(TrailerLivingEntity\.class, [\w.]+\.INT\)/, `${e.id}: the tower is synced`);
  assert.match(trailer, /public void tick\(\) \{[\s\S]*?super\.tick\(\);[\s\S]*?this\.mcedgeKeepHitch\(\);/, `${e.id}: the trailer keeps its link each tick`);
  assert.match(trailer, /Math\.atan2\(-dx, dz\) - Math\.atan2\(-TRAILER_HITCH\.x, TRAILER_HITCH\.z\)/, `${e.id}: the trailer turns toward the hitch`);
  assert.match(trailer, /if \(delta\.lengthSqr\(\) > HITCH_REACH \* HITCH_REACH\) \{\s*[\w.]+\.unhitch\(this\);/, `${e.id}: a jump past the reach lets go`);
  assert.match(trailer, /if \(next instanceof [\w.]+Driven\) \(\([\w.]+Driven\) next\)\.mcedgeFollow\(snap\);/, `${e.id}: the next trailer follows`);
  // A towed vehicle does not drive itself, and moves on its tower's driver's client.
  assert.match(trailer, /boolean towed = this\.mcedgeTower\(\) != null;\s*[\w.]+ driver = towed \? null : this\.mcedgeDriver\(\);\s*if \(towed\) this\.mcedgeSpeed = 0\.0;/, `${e.id}: a towed trailer does not drive`);
  assert.match(trailer, /if \(this\.mcedgeTower\(\) instanceof [\w.]+Driven\) return \(\([\w.]+Driven\) this\.mcedgeTower\(\)\)\.mcedgeLocallyDriven\(\);/, `${e.id}: moves where its tower is driven`);
  // The hitch item click.
  assert.match(trailer, /if \(itemstack\.getItem\(\) == [^\n]*(TRIPWIRE_HOOK|tripwire_hook)[^\n]*\) \{\s*if \(![\w.()]+isClientSide\(\)\) [\w.]+TowsModVehicles\.hitchClick\(this, player\);\s*return result;/, `${e.id}: the hitch item click`);
  assert.ok(!/hitchClick/.test(wagon), `${e.id}: no click without a hitch item`);
  // Linked vehicles do not collide or push each other.
  for (const [name, src] of [["truck", truck], ["trailer", trailer], ["wagon", wagon], ["car", car]]) {
    assert.match(src, /public void push\([\w.]+ entity\) \{\s*if \(![\w.]+\.linked\(this, entity\)\) super\.push\(entity\);/, `${e.id}: ${name} does not push its link`);
    assert.match(src, /public boolean canCollideWith\([\w.]+ entity\) \{\s*return ![\w.]+\.linked\(this, entity\) && super\.canCollideWith\(entity\);/, `${e.id}: ${name} does not collide with its link`);
  }
  // <Mod>Vehicles: the shared towing code and the procedure blocks' entry points.
  for (const name of ["towerOf", "trailerOf", "linked", "hitch", "unhitch", "hitchClick"]) assert.match(helper, new RegExp(`public static \\w+(\\.\\w+)* ${name}\\(`), `${e.id}: Vehicles.${name}`);
  assert.match(helper, /for \([\w.]+ up = tower; up != null; up = [^\n]*\) if \(up == trailer\) return false;/, `${e.id}: no loop of vehicles`);
  assert.match(helper, /default void mcedgeFollow\(boolean snap\)/, `${e.id}: Driven has the towing defaults`);
  const procedure = (name: string) => read(`procedures/${name}Procedure.java`);
  assert.match(procedure("CarTakesTrailer"), /TowsModVehicles\.hitch\(/, `${e.id}: hitch block`);
  assert.match(procedure("UnhitchWagon"), /TowsModVehicles\.unhitch\([\w.]*TowsModVehicles\.trailerOf\([\w.]*TowsModVehicles\.trailerOf\(/, `${e.id}: unhitch and trailer-of blocks`);
  assert.match(procedure("TowerOfTrailer"), /TowsModVehicles\.towerOf\(/, `${e.id}: tower-of block`);
  const lang = JSON.parse(readFileSync(join(dir, "out", e.id, "src/main/resources/assets", MOD, "lang/en_us.json"), "utf8"));
  assert.deepEqual([lang[`vehicle.${MOD}.hitched`], lang[`vehicle.${MOD}.unhitched`], typeof lang[`vehicle.${MOD}.no_tower`]], ["Hitched", "Unhitched", "string"], `${e.id}: hitch texts`);
  // Unchanged: a ridable mob that is not a vehicle (its canTow is ignored) and a vehicle without towing.
  for (const [name, src] of [["horse", horse], ["jeep", jeep]]) assert.ok(!/TOW_HITCH|TRAILER_HITCH|mcedgeFollow|\.linked\(/.test(src), `${e.id}: ${name} unchanged`);
  if (legacy) assert.match(trailer, /String mcedgeTower = tag\.getString\("McedgeTower"\);/, `${e.id}: 1.16.5 reads the tag`);
  // 1.16.5 files a snapped trailer under its new chunk at once, so an area search in the same tick finds it.
  assert.equal(/updateChunkPos\(this\)/.test(trailer), legacy, `${e.id}: chunk filing after the snap on 1.16.5 only`);
  assert.equal(/this\.move\(this\.level\(\)\.isClientSide\(\) \? [\w.]+MoverType\.PLAYER : [\w.]+MoverType\.SELF, delta\)/.test(trailer), e.id.endsWith("26.3"), `${e.id}: the follow move counts as simulated on both sides on 26.3 only (a SELF move throws on its driver's client there, Q413)`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
    const wait = (ticks: number) => ({ op: "wait", ticks });
    const one = (tag: string) => `@e[tag=${tag},limit=1]`;
    const read = (label: string) => ({ label, op: "call", procedure: "poses" });
    const call = (label: string, procedure: string, expect?: unknown, player = "Dev") => ({ label, op: "call", procedure, player, args: { entity: player }, ...(expect === undefined ? {} : { expect }) });
    const input = (label: string, keys: Record<string, boolean>, yaw: number) => ({ label, op: "input", player: "Dev", ...keys, yaw, pitch: 0 });
    // Brakes (half a second from full speed) and lets go, so the train stands still.
    const stop = (label: string, yaw: number) => [input(label, { backward: true }, yaw), wait(10), input(`${label}, keys off`, {}, yaw), wait(20)];
    const click = (label: string, id: string, p: number[], hit: number[]) => ({ label, op: "useEntity", player: "Dev", target: { type: `${MOD}:${id}`, pos: p, radius: 1 }, at: hit });
    const summon = (id: string, p: number[]) => command(`summon the ${id}`, `summon ${MOD}:${id} ${p.join(" ")} {Rotation:[0f,0f],Tags:["${id}"]}`);
    const first = [
      { op: "command", command: "difficulty peaceful" },
      { op: "command", command: "forceload add -160 -48 95 95" },
      // Every chunk of the road ticks: in one that does not, a trailer stands still and comes loose.
      ...Array.from({ length: 15 * 8 }, (_, i) => ({ op: "setblock", pos: [Math.min(80, -150 + 16 * (i % 15)), 98, Math.min(80, -40 + 16 * Math.floor(i / 15))], block: "minecraft:stone" })),
      // The world is random: sand and gravel over the cleared air would fall in for many ticks and land on the road (a block
      // there stops the trailer, which then comes loose, Q430). A barrier ceiling over the air holds them up.
      command("ceiling", "fill -150 108 -40 80 108 80 minecraft:barrier"),
      // From the top down: sand and gravel over a cleared layer would fall onto the road.
      ...Array.from({ length: 8 }, (_, i) => command("clear the air", `fill -150 ${107 - i} -40 80 ${107 - i} 80 minecraft:air`)),
      command("floor", "fill -150 99 -40 80 99 80 minecraft:stone"),
      summon("truck", TRUCK_AT), summon("trailer", TRAILER_AT), summon("wagon", WAGON_AT), summon("car", CAR_AT),
      { op: "player", name: "Dev", pos: [3.5, 100, 6.0], rider: true },
      // ---- Procedure blocks: the car tows only wagons; a far wagon is put behind it.
      call("the car cannot take the trailer", "car_takes_trailer"),
      call("the trailer is not towed", "tower_of_trailer", ""),
      call("the car takes the wagon", "car_takes_wagon"),
      call("the car tows the wagon", "tower_of_wagon", `${MOD}:car`),
      read("wagon behind the car"),
      // ---- Clicks with the hitch item (the tripwire hook): hitch, let go, hitch again.
      { op: "give", player: "Dev", item: "minecraft:tripwire_hook", count: 1, hold: true },
      click("Dev hitches the trailer", "trailer", TRAILER_AT, [0.5, 100.6, 6.0]),
      call("the truck tows the trailer", "tower_of_trailer", `${MOD}:truck`),
      click("Dev lets the trailer go", "trailer", TRAILER_AT, [0.5, 100.6, 6.0]),
      call("let go", "tower_of_trailer", ""),
      click("Dev hitches it again", "trailer", TRAILER_AT, [0.5, 100.6, 6.0]),
      call("towed again", "tower_of_trailer", `${MOD}:truck`),
      // ---- The wagon changes over to the trailer (a road train).
      call("the wagon goes to the trailer", "wagon_to_trailer"),
      call("the car tows nothing now", "trailer_of_car", ""),
      read("hitched"),
      // ---- Drive: straight, a turn, straight on.
      { op: "give", player: "Dev", item: "minecraft:stick", count: 1, hold: true },
      click("Dev gets in", "truck", TRUCK_AT, [0.5, 100.8, 11.5]),
      wait(5),
      call("the truck's trailer", "trailer_type", `${MOD}:trailer`),
      call("the trailer's trailer", "second_type", `${MOD}:wagon`),
      call("the trailer's tower", "trailer_tower_type", `${MOD}:truck`),
      input("Dev drives south", { forward: true }, 0),
      wait(60),
      read("straight"),
      input("Dev turns west", { forward: true }, 90),
      wait(5),
      read("turning"),
      wait(80),
      read("after the turn"),
      ...stop("Dev stops", 90),
      read("stopped"),
      // ---- The wagon is let go: it stays, the trailer still follows.
      call("unhitch the wagon", "unhitch_wagon"),
      call("the trailer tows nothing", "second_type", ""),
      input("Dev drives on", { forward: true }, 90),
      wait(30),
      ...stop("Dev stops again", 90),
      read("wagon left"),
      // ---- Too far: the truck is teleported away, the trailer comes loose.
      call("Dev gets out", "get_out"),
      wait(5),
      command("the truck is teleported", `tp ${one("truck")} ${PARK_TRUCK.join(" ")} 0 0`),
      wait(10),
      read("teleported"),
      command("Dev walks over", "tp Dev 43.5 100 40.5"),
      wait(5),
      click("Dev gets in at the parking place", "truck", PARK_TRUCK, [40.5, 100.8, 41.5]),
      wait(5),
      call("the trailer came loose", "trailer_type", ""),
      // ---- Parked with the trailer hitched again (by the block, with the truck Dev rides), for the restart.
      command("the trailer is brought over", `tp ${one("trailer")} ${PARK_TRAILER.join(" ")} 0 0`),
      wait(5),
      call("hitch by procedure", "rehitch"),
      call("hitched for the restart", "trailer_type", `${MOD}:trailer`),
      call("Dev gets out at the parking place", "get_out"),
      wait(40),
      command("the link is in the trailer's data", `execute if data entity ${one("trailer")} McedgeTower`, 1),
      // The run ends by killing the server: the world is saved here, as a server stop would.
      command("save the world", "save-all flush"),
      wait(20),
    ];
    const second = [
      // The first server is killed, which loses its forced chunk marks before 1.21.5: the parking place and the road south load again.
      ...[24, 40, 56, 72].flatMap((z) => [24, 40, 56].map((x) => ({ op: "setblock", pos: [x, 98, z], block: "minecraft:stone" }))),
      wait(40),
      { op: "player", name: "Dev", pos: [43.5, 100, 40.5], rider: true },
      wait(10),
      call("the link survived the restart", "tower_parked", `${MOD}:truck`),
      read("reloaded"),
      { op: "give", player: "Dev", item: "minecraft:stick", count: 1, hold: true },
      click("Dev gets in after the restart", "truck", PARK_TRUCK, [40.5, 100.8, 41.5]),
      wait(5),
      call("the truck still tows it", "trailer_type", `${MOD}:trailer`),
      input("Dev drives after the restart", { forward: true }, 0),
      wait(40),
      ...stop("Dev stops after the restart", 0),
      read("driven after the restart"),
      call("Dev gets out before the break", "get_out"),
      wait(5),
      // ---- The tower dies: the trailer lets go.
      command("the truck dies", `kill ${one("truck")}`),
      wait(40),
      command("the link is gone", `execute unless data entity ${one("trailer")} McedgeTower`, 1),
    ];
    const run = async (name: string, steps: unknown[]) => {
      // One server at a time; game mode stops the run before Gradle starts.
      if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
      const mcp = await connect(dir);
      const result = await mcp.call<any>("run_scenario", { engine, scenario: { name, steps }, timeoutSeconds: 1500 });
      await mcp.close();
      // The server log outlives the temp project (next to the worktree) for a failed run.
      if (result.log && existsSync(result.log)) copyFileSync(result.log, join(ROOT, "..", `q412-${engine}-server.log`));
      for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}${s.messages ? ` messages ${JSON.stringify(s.messages)}` : ""}`);
      const errors = (result.steps ?? []).filter((s: any) => s.error && s.label !== "clear the air");
      assert.ok(!result.fatal && result.failed === 0 && !errors.length, `${engine}: ${name} failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
      return result;
    };
    const a = await run("Q412 towing", first);
    const b = await run("Q412 towing after a restart", second);
    const value = (result: any, label: string) => result.steps.find((s: any) => s.label === label)?.value;
    const pose = (result: any, label: string, tag: string) => {
      const [x, y, z, yaw] = (String(value(result, label)).split(";").find((e) => e.startsWith(`${MOD}:${tag} `)) ?? "").split(" ").slice(1).map(Number);
      const p = [x, y, z];
      assert.ok(p.every(Number.isFinite) && Number.isFinite(yaw), `${engine}: ${label} ${tag}: no position`);
      return { p, yaw };
    };
    // A point left, up and forward of the feet (the generated code's yRot), in the world.
    const point = (o: { p: number[]; yaw: number }, local: number[]) => {
      const r = (o.yaw * Math.PI) / 180;
      return [o.p[0] + local[0] * Math.cos(r) - local[2] * Math.sin(r), o.p[2] + local[0] * Math.sin(r) + local[2] * Math.cos(r)];
    };
    const gap = (front: { p: number[]; yaw: number }, towZ: number, back: { p: number[]; yaw: number }, hitchZ: number) => {
      const t = point(front, [0, 0, towZ]), h = point(back, [0, 0, hitchZ]);
      return Math.hypot(t[0] - h[0], t[1] - h[1]);
    };
    const flat = (u: number[], v: number[]) => Math.hypot(u[0] - v[0], u[2] - v[2]);
    const wagonAtCar = pose(a, "wagon behind the car", "wagon");
    assert.ok(flat(wagonAtCar.p, WAGON_AT_CAR) < 0.05, `${engine}: the far wagon was put behind the car (${wagonAtCar.p})`);
    for (const label of ["hitched", "straight", "turning", "after the turn", "stopped"]) {
      const truck = pose(a, label, "truck"), trailer = pose(a, label, "trailer"), wagon = pose(a, label, "wagon");
      const g1 = gap(truck, -2.25, trailer, 1.75), g2 = gap(trailer, -1.75, wagon, 0.75);
      console.log(`  ${engine} ${label}: yaw truck ${truck.yaw.toFixed(1)} trailer ${trailer.yaw.toFixed(1)} wagon ${wagon.yaw.toFixed(1)}; hitch gaps ${g1.toFixed(3)} ${g2.toFixed(3)}`);
      assert.ok(g1 < 0.1 && g2 < 0.1, `${engine}: ${label}: the hitches stay together (${g1}, ${g2})`);
    }
    // Straight: the train moved south as one.
    const straight = pose(a, "straight", "trailer"), hitched = pose(a, "hitched", "trailer");
    assert.ok(straight.p[2] - hitched.p[2] > 8, `${engine}: the trailer was pulled (${hitched.p[2]} -> ${straight.p[2]})`);
    assert.ok(Math.abs(straight.yaw) < 1 && Math.abs(pose(a, "straight", "wagon").yaw) < 1, `${engine}: straight on, no turn`);
    // Turning: the truck turns first; each trailer bends at its hitch, following the hitch in front (articulated).
    const turning = { truck: pose(a, "turning", "truck").yaw, trailer: pose(a, "turning", "trailer").yaw, wagon: pose(a, "turning", "wagon").yaw };
    assert.ok(turning.truck - turning.trailer > 10 && Math.abs(turning.trailer - turning.wagon) > 1, `${engine}: articulated turn ${JSON.stringify(turning)}`);
    // After the turn every vehicle faces west again (the trailers straightened behind the truck).
    for (const tag of ["truck", "trailer", "wagon"]) assert.ok(Math.abs(pose(a, "after the turn", tag).yaw - 90) < 3, `${engine}: ${tag} straightened (${pose(a, "after the turn", tag).yaw})`);
    // The wagon let go stays; the trailer still follows.
    const left = pose(a, "wagon left", "wagon"), stopped = pose(a, "stopped", "wagon");
    assert.ok(flat(left.p, stopped.p) < 0.05, `${engine}: the unhitched wagon stayed (${stopped.p} -> ${left.p})`);
    assert.ok(gap(pose(a, "wagon left", "truck"), -2.25, pose(a, "wagon left", "trailer"), 1.75) < 0.1, `${engine}: the trailer still follows`);
    assert.ok(flat(pose(a, "wagon left", "trailer").p, pose(a, "stopped", "trailer").p) > 3, `${engine}: the truck pulled the trailer on`);
    // After the restart the link still pulls the trailer.
    const before = pose(b, "reloaded", "trailer"), after = pose(b, "driven after the restart", "trailer");
    assert.ok(flat(before.p, PARK_TRAILER) < 0.1, `${engine}: the trailer was saved where it was parked (${before.p})`);
    assert.ok(after.p[2] - before.p[2] > 4, `${engine}: pulled after the restart (${before.p[2]} -> ${after.p[2]})`);
    assert.ok(gap(pose(b, "driven after the restart", "truck"), -2.25, after, 1.75) < 0.1, `${engine}: the hitches stay together after the restart`);
    // The click told the player (the probe captures action-bar messages on every engine, Q423).
    const said = (label: string) => JSON.stringify(a.steps.find((s: any) => s.label === label)?.messages ?? {});
    assert.match(said("Dev hitches the trailer"), /vehicle\.tows\.hitched/, `${engine}: hitched message`);
    assert.match(said("Dev lets the trailer go"), /vehicle\.tows\.unhitched/, `${engine}: unhitched message`);
    console.log(`${engine}: scenarios OK (${a.passed} + ${b.passed} passed)`);
  }
}
console.log(`q412-vehicle-tow-check OK (${dir})`);
