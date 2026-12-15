// Q413: acceptance of the vehicle work (Q406-Q412) on the episode-3 mod rebuilt by q413-tasit-convert.ts (no custom element,
// no locked code, no java_code). Static: what the copy no longer has. `--run <engine...>`: one headless dedicated server per
// engine (run_scenario; fake players, no game client) goes through the episode-3 checks for all 10 vehicles: placed from the
// egg facing the player and off them, fuel by right click (truck: cargo slot through the sneaking GUI click), boarding the
// clicked seat, driving and reversing (speed, fuel burnt), the HUD procedures of the overlay, the seat key (G), getting out
// beside the seat, standing on the hull, the hull stopping at a wall, breaking into the egg; tractor ploughing, combine
// harvest-only, seeder planting, boat on water and on land, plane and helicopter flight; and a multiplayer sanity part on
// the same server (two players and mob riders on the bus: seats kept, only the player in seat 1 steers, riders face it,
// forced riding past the last seat refused, a flooded engine).
// The check runs on a temporary copy with a few test-only procedures (seat number, seat key, get out, body yaw).
// usage: node tools/codegen-test/q413-tasit-check.ts <converted tasit_modu> [--run neoforge-26.3 ...] [--log <file>]
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { blocksPerSecond } from "../../src/elements/speed.ts";
import { makeTempDir } from "../test-temp.ts";

const args = process.argv.slice(2);
const project = args[0];
const runAt = args.indexOf("--run");
const logAt = args.indexOf("--log");
const runEngines = runAt < 0 ? [] : args.slice(runAt + 1).filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--log");
const logFile = logAt < 0 ? "" : args[logAt + 1];
assert.ok(project && existsSync(join(project, "mcedge.json")), "usage: q413-tasit-check.ts <converted tasit_modu> [--run engine...]");
const lines: string[] = [];
const log = (s: string) => { lines.push(s); console.log(s); };

// ---- Static: nothing hand-written left.
const files = (sub: string) => (existsSync(join(project, sub)) ? readdirSync(join(project, sub), { recursive: true }).map(String) : []);
assert.deepEqual(files("elements/custom_elements"), [], "no custom element");
assert.deepEqual(files("locked-code").filter((f) => f.endsWith(".java")), [], "no locked code");
assert.deepEqual(files("code-edits").filter((f) => f.endsWith(".json")), [], "no code edits");
const procs = files("elements/procedures");
assert.deepEqual(procs.filter((f) => readFileSync(join(project, "elements/procedures", f), "utf8").includes('"java_code"')), [], "no java_code");
const overlay = JSON.parse(readFileSync(join(project, "elements/overlays/arac_gostergesi.json"), "utf8"));
assert.ok(overlay.components.some((w: { kind: string; stateProcedure?: string }) => w.kind === "state_image" && w.stateProcedure), "gauge is one state image");
log(`[q413] static: no custom element, no locked code, no code edits, ${procs.length} procedures all blocks, HUD overlay with a state-image gauge`);
// Towing (G11): a trailer element towed by the tractor and the truck, the hitch key's procedure from the towing blocks.
const element = (id: string) => JSON.parse(readFileSync(join(project, "elements/living_entities", `${id}.json`), "utf8"));
const romork = element("romork");
assert.ok(romork.canBeTowed && romork.vehicle && !romork.canControlForward && romork.seats.length === 0, "the trailer can be towed and is not driven");
assert.ok(element("traktor").canTow && element("tir").canTow && !element("araba").canTow, "the tractor and the truck tow, the car does not");
const hitchBlocks = readFileSync(join(project, "elements/procedures/romork_bagla.json"), "utf8");
for (const b of ["entity_hitch_trailer", "entity_unhitch", "entity_trailer_of", "entity_tower_of"]) assert.ok(hitchBlocks.includes(`"${b}"`), `hitch key uses ${b}`);
assert.ok(overlay.components.some((w: { textProcedure?: string }) => w.textProcedure === "hud_romork_yazi"), "the HUD shows the trailer");
log("[q413] static: trailer (canBeTowed, cargo, own model) towed by the tractor and the truck; hitch key from the hitch/unhitch/trailer of/tower of blocks; HUD trailer line");

interface Vehicle { id: string; seats: { x: number; y: number; z: number }[]; hull: { x: number; y: number; z: number; width: number; height: number }[]; width: number; height: number;
  speed: number; movement: string; fuel: boolean; gui: boolean; flightSpeed: number; waterSpeed: number; step: number }
const IDS = ["araba", "motosiklet", "traktor", "ekim_makinesi", "tekne", "bicerdover", "tir", "otobus", "ucak", "helikopter"];
const V: Vehicle[] = IDS.map((id) => {
  const e = JSON.parse(readFileSync(join(project, "elements/living_entities", `${id}.json`), "utf8"));
  return { id, seats: e.seats, hull: e.hullBoxes, width: e.modelWidth, height: e.modelHeight, speed: e.movementSpeed, movement: e.vehicleMovement,
    fuel: (e.fuel ?? []).length > 0, gui: !!e.guiBoundTo, flightSpeed: e.flightSpeed, waterSpeed: e.waterSpeed, step: e.stepHeight };
});
// Reach of the hull from the feet: to the front and to the back (the hitbox is a square of modelWidth).
const front = (v: Vehicle) => Math.max(v.width / 2, ...v.hull.map((b) => b.z + b.width / 2));
// The front of the boxes that reach above the step height: the generated wall test (mcedgeHullFits) skips lower boxes, so
// a vehicle can climb a step; those low boxes (a car's bonnet) are reported apart.
const wallFront = (v: Vehicle) => Math.max(v.width / 2, ...v.hull.filter((b) => b.y + b.height - Math.max(b.y, v.step + 0.01) >= 0.05).map((b) => b.z + b.width / 2));
const back = (v: Vehicle) => Math.max(v.width / 2, ...v.hull.map((b) => -b.z + b.width / 2));

if (!runEngines.length) {
  console.log("q413-tasit-check static OK (pass --run <engine> for the server run)");
  process.exit(0);
}

// ---- Test copy with test-only procedures.
const dir = join(makeTempDir("mcedge-q413-"), "tasit_modu");
cpSync(project, dir, { recursive: true, filter: (p) => !/[\\/](out|\.mcedge)([\\/]|$)/.test(p.slice(project.length)) });
const reg = typeRegistry();
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = reg.byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
const ent = { block: "dep_entity", fields: { dep: "entity" } };
const program = (blocks: unknown[]) => ({ format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] });
const tproc = (id: string, returnType: string, blocks: unknown[]) => write("procedure", id, { title: id, returnType, globalTrigger: "no_ext_trigger", program: program(blocks) });
tproc("t_seat", "number", [{ block: "return_number", inputs: { value: { block: "entity_seat_of", inputs: { entity: ent } } } }]);
// What the seat key's server packet runs (koltuk_degistir is a client procedure: its run_on_server part).
tproc("t_switch", "none", [{ block: "entity_switch_seat", inputs: { entity: ent } }]);
tproc("t_out", "none", [{ block: "entity_dismount", inputs: { entity: ent } }]);
const body = (gen: string) => ({ block: "java_code", fields: { code: "return entity.getVehicle() instanceof net.minecraft.world.entity.LivingEntity v ? (double) v.yBodyRot : -999.0;", deps: "entity", imports: "", gen } });
tproc("t_body", "number", [body("26.3"), body("1.21.5"), { block: "return_number", inputs: { value: -999 } }]);
// Towing: the type of the trailer the rider's vehicle tows ("" for none), and the hitch key's server part (romork_bagla
// is a client procedure: its run_on_server body, the same blocks, with its variables).
tproc("t_trailer", "string", [{ block: "return_text", inputs: { value: { block: "entity_type_id", inputs: { entity: { block: "entity_trailer_of", inputs: { vehicle: { block: "entity_vehicle", inputs: { entity: ent } } } } } } } }]);
const hitchKey = JSON.parse(readFileSync(join(project, "elements/procedures/romork_bagla.json"), "utf8")).program;
const serverPart = hitchKey.stacks[0].blocks.find((b: { block: string }) => b.block === "run_on_server").inputs.do;
write("procedure", "t_hitch", { title: "t_hitch", returnType: "none", globalTrigger: "no_ext_trigger", program: { ...hitchKey, stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...serverPart] }] } });

const Y = 150; // the test floor is at Y - 1
const laneZ = (i: number) => i * 40;
const mpZ = 420;
const TOW_Z = 460; // the towing lane
const W = (v: Vehicle) => Math.floor(90.5 + front(v) + 6); // the wall in front of the wall station
for (const engine of runEngines) {
  if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
  const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
  const wait = (ticks: number) => ({ op: "wait", ticks });
  const tag = (id: string) => `@e[type=tasit:${id},tag=v_${id},limit=1]`;
  const scaleOf = (path: string) => (path.startsWith("Pos") ? 1000 : path.startsWith("Rotation") ? 100 : 1);
  const scaled = (expect: unknown, k: number): unknown => typeof expect === "number" ? expect * k
    : expect && typeof expect === "object" ? Object.fromEntries(Object.entries(expect).map(([m, x]) => [m, Math.round((x as number) * k)])) : expect;
  const get = (label: string, target: string, path: string, expect?: unknown) => command(label, `data get entity ${target} ${path} ${scaleOf(path)}`, scaled(expect, scaleOf(path)));
  const pos = (label: string, target: string) => [0, 1, 2].map((i) => get(`${label} [${i}]`, target, `Pos[${i}]`));
  const input = (label: string, player: string, keys: Record<string, boolean>, yaw: number, pitch = 0) => ({ label, op: "input", player, ...keys, yaw, pitch });
  const call = (label: string, procedure: string, player: string, expect?: unknown) => ({ label, op: "call", procedure, player, args: { entity: player }, ...(expect === undefined ? {} : { expect }) });
  const click = (label: string, player: string, id: string, at: number[], extra: Record<string, unknown> = {}) => ({ label, op: "useEntity", player, target: { type: `tasit:${id}`, pos: at, radius: 8 }, at, ...extra });
  const count = (label: string, player: string, item: string, expect?: unknown) => ({ label, op: "read", what: "count", player, item, ...(expect === undefined ? {} : { expect }) });
  const block = (label: string, at: number[], expect?: unknown) => ({ label, op: "read", what: "block", pos: at, ...(expect === undefined ? {} : { expect }) });
  // A seat's world point for a vehicle at (x, Y, z) facing +x (yaw -90): forward is +x, right is +z.
  const seatAt = (v: Vehicle, k: number, x: number, z: number) => [x + v.seats[k].z, Y + v.seats[k].y + 0.3, z + v.seats[k].x];
  const hud = (v: Vehicle, p: string, label: string) => [
    call(`${v.id} ${label} hud visible`, "hud_gorunur", p), call(`${v.id} ${label} hud speed`, "hud_hiz_yazi", p),
    call(`${v.id} ${label} hud seat`, "hud_koltuk_yazi", p), call(`${v.id} ${label} hud fuel shown`, "hud_yakitli", p),
    call(`${v.id} ${label} hud fuel`, "hud_yakit_yazi", p), call(`${v.id} ${label} hud gauge`, "hud_yakit_adim", p),
  ];

  const steps: unknown[] = [
    { op: "command", command: "difficulty peaceful" },
    { op: "command", command: "forceload add -16 -16 207 223" },
    { op: "command", command: "forceload add -16 224 207 447" },
    { op: "command", command: "forceload add -16 448 207 511" }, // the trailer lane
    // the plane and the helicopter fly out of their lanes and back
    { op: "command", command: "forceload add -208 296 -17 391" },
    { op: "command", command: "forceload add 208 296 415 391" },
    wait(100),
  ];
  // Lanes along +x: a stone floor (grass for the tractor, farmland and crops for the seeder and the combine, a pool for the boat).
  // The world is random: sand and gravel over the cleared air would fall into the lane (Q430, Q458), so a barrier ceiling holds them up.
  const lane = (z: number, floor: string) => [
    command("ceiling", `fill -8 ${Y + 12} ${z - 6} 200 ${Y + 12} ${z + 6} minecraft:barrier`),
    ...[0, 1].map((k) => command("clear the air", `fill -8 ${Y + k * 6} ${z - 6} 200 ${Y + k * 6 + 5} ${z + 6} minecraft:air`)),
    command("floor", `fill -8 ${Y - 1} ${z - 6} 200 ${Y - 1} ${z + 6} ${floor}`),
  ];
  V.forEach((v, i) => steps.push(...lane(laneZ(i), v.id === "traktor" ? "minecraft:grass_block" : "minecraft:stone")));
  steps.push(...lane(mpZ, "minecraft:stone"));
  const zs = laneZ(IDS.indexOf("ekim_makinesi")), zc = laneZ(IDS.indexOf("bicerdover")), zb = laneZ(IDS.indexOf("tekne"));
  steps.push(
    command("seeder: farmland strip", `fill 0 ${Y - 1} ${zs - 1} 80 ${Y - 1} ${zs + 1} minecraft:farmland[moisture=7]`),
    command("combine: farmland", `fill 0 ${Y - 1} ${zc - 3} 80 ${Y - 1} ${zc + 3} minecraft:farmland[moisture=7]`),
    command("combine: ripe wheat", `fill 14 ${Y} ${zc - 3} 80 ${Y} ${zc + 3} minecraft:wheat[age=7]`),
    command("combine: a row of young wheat", `fill 30 ${Y} ${zc - 3} 30 ${Y} ${zc + 3} minecraft:wheat[age=3]`),
    command("boat: pool floor", `fill -8 ${Y - 3} ${zb - 6} 200 ${Y - 3} ${zb + 6} minecraft:stone`),
    command("boat: pool", `fill -8 ${Y - 2} ${zb - 5} 200 ${Y - 1} ${zb + 5} minecraft:water`),
  );

  V.forEach((v, i) => {
    const z = laneZ(i) + 0.5;
    const p = `P${i}`;
    const boat = v.movement === "boat";
    const air = v.movement === "plane";
    const sy = boat ? Y - 0.3 : Y; // a boat floats with its feet below the surface
    const sx = 10.5; // the station the vehicle is moved to after placing
    const seat = (k: number) => { const s = seatAt(v, k, sx, z); return [s[0], s[1] - Y + sy, s[2]]; };
    steps.push(
      { op: "player", name: p, pos: [2.5, Y, z], rider: true },
      // Placed from the egg: faces the player's look and stands off them.
      input(`${v.id} ${p} looks east`, p, {}, -90, 30),
      { op: "give", player: p, item: `tasit:${v.id}_spawn_egg`, count: 1, hold: true },
      { label: `${v.id} place from egg`, op: "useBlock", player: p, pos: [5, boat ? Y - 3 : Y - 1, z - 0.5], face: "up" },
      wait(boat ? 60 : 10),
      command(`${v.id} tag`, `tag @e[type=tasit:${v.id},limit=1,sort=nearest,x=5,y=${Y},z=${z}] add v_${v.id}`),
      get(`${v.id} placed yaw`, tag(v.id), "Rotation[0]", -90),
      ...pos(`${v.id} placed`, tag(v.id)),
      count(`${v.id} eggs left`, p, `tasit:${v.id}_spawn_egg`, 0),
      command(`${v.id} to the station`, `tp ${tag(v.id)} ${sx} ${sy} ${z} -90 0`),
      { label: `${p} to the station`, op: "command", command: `tp ${p} ${sx - back(v) - 1.5} ${Y} ${z - 2.5}` },
      wait(10),
    );
    // Fuel: a can by right click at the rear (the truck: into its cargo slot through the sneaking GUI click).
    if (v.fuel && !v.gui) {
      steps.push(
        { op: "give", player: p, item: "tasit:benzin_bidonu", count: 2, hold: true },
        click(`${v.id} fuel by right click at the rear`, p, v.id, [sx - back(v) + 0.3, sy + 0.5, z]),
        get(`${v.id} fuel loaded`, tag(v.id), "RideFuel", 3600),
        count(`${v.id} cans left`, p, "tasit:benzin_bidonu", 1),
      );
    }
    if (v.gui) {
      steps.push(
        { op: "give", player: p, item: "minecraft:stick", count: 1, hold: true },
        click(`${v.id} sneaking click opens the cargo`, p, v.id, [sx, sy + 1, z], { sneak: true }),
        { label: `${v.id} cargo menu`, op: "read", what: "menu", player: p },
        ...(v.fuel ? [{ label: `${v.id} cans into cargo slot 0`, op: "setSlot", player: p, slot: 0, item: "tasit:benzin_bidonu", count: 2 }] : []),
        { op: "closeMenu", player: p },
        // With a bound GUI a plain right click with fuel still loads the tank (G20).
        ...(v.fuel ? [{ op: "give", player: p, item: "tasit:benzin_bidonu", count: 1, hold: true },
          click(`${v.id} fuel by right click despite the GUI`, p, v.id, [sx - back(v) + 0.3, sy + 0.5, z]),
          get(`${v.id} fuel loaded by click`, tag(v.id), "RideFuel", 3600)] : []),
      );
    }
    steps.push(
      { op: "give", player: p, item: "minecraft:stick", count: 1, hold: true },
      // after the stick: `hold` puts an item into the selected slot
      ...(v.id === "ekim_makinesi" ? [{ op: "give", player: p, item: "minecraft:wheat_seeds", count: 64 }] : []),
      click(`${v.id} board by click at seat 1`, p, v.id, seat(0)),
      wait(5),
      call(`${v.id} seat after click at seat 1`, "t_seat", p, 1),
      ...hud(v, p, "standing"),
      ...pos(`${v.id} drive start`, tag(v.id)),
      ...(v.fuel ? [get(`${v.id} fuel at start`, tag(v.id), "RideFuel")] : []),
    );
    if (air) {
      // Take-off run, climb, then throttle off and down to the ground.
      // A short climb, so it comes down again on its own lane (a glide from high up onto unknown ground is a crash).
      const climb = v.id === "ucak" ? 25 : 30;
      steps.push(
        // A plane standing on the ground does not pivot toward the pilot's look (G44).
        input(`${v.id} looks aside on the ground`, p, {}, 0, 0),
        wait(20),
        get(`${v.id} yaw after looking aside`, tag(v.id), "Rotation[0]"),
        input(`${v.id} throttle`, p, { forward: true }, -90, 0),
        wait(60),
        ...pos(`${v.id} taxi 60`, tag(v.id)),
        ...hud(v, p, "taxi"),
        input(`${v.id} pull up`, p, { forward: true }, -90, -20),
        wait(climb),
        ...pos(`${v.id} climbed`, tag(v.id)),
        ...hud(v, p, "flying"),
        get(`${v.id} fuel after flight`, tag(v.id), "RideFuel"),
        input(`${v.id} throttle off, nose down`, p, {}, -90, 10),
        wait(300),
        ...pos(`${v.id} down`, tag(v.id)),
        get(`${v.id} on the ground`, tag(v.id), "OnGround", 1),
        get(`${v.id} pilot unhurt`, p, "Health", 20),
        command(`${v.id} back to the station`, `tp ${tag(v.id)} ${sx} ${sy} ${z} -90 0`),
        input(`${v.id} let go`, p, {}, -90, 0),
        wait(10),
      );
    } else {
      steps.push(
        input(`${v.id} forward`, p, { forward: true }, -90, 0),
        wait(100),
        ...pos(`${v.id} drive 100`, tag(v.id)),
        wait(20),
        ...pos(`${v.id} drive 120`, tag(v.id)),
        command(`${v.id} entities near it`, `execute at ${tag(v.id)} if entity @e[distance=..8]`),
        ...hud(v, p, "driving"),
        // The farm machines go on over their field.
        ...(["traktor", "ekim_makinesi", "bicerdover"].includes(v.id) ? [wait(100), ...pos(`${v.id} drive 160`, tag(v.id))] : []),
        ...(v.fuel ? [get(`${v.id} fuel after driving`, tag(v.id), "RideFuel")] : []),
        // Braking takes up to `braking` seconds, then it reverses.
        input(`${v.id} backward`, p, { backward: true }, -90, 0),
        wait(100),
        ...pos(`${v.id} reverse 40`, tag(v.id)),
        wait(20),
        ...pos(`${v.id} reverse 60`, tag(v.id)),
        input(`${v.id} let go`, p, {}, -90, 0),
        wait(30),
      );
    }
    if (v.id === "traktor") steps.push(...[16, 24, 32].map((x) => block(`traktor ploughed x ${x}`, [x, Y - 1, z - 0.5])));
    if (v.id === "ekim_makinesi") steps.push(count("ekim_makinesi seeds left", p, "minecraft:wheat_seeds"), ...[12, 18, 24].flatMap((x) => [-1, 0, 1].map((s) => block(`ekim_makinesi planted x ${x} s ${s}`, [x, Y, z - 0.5 + s]))));
    if (v.id === "bicerdover") {
      steps.push(count("bicerdover wheat collected", p, "minecraft:wheat"), count("bicerdover seeds collected", p, "minecraft:wheat_seeds"),
        ...[16, 20, 24].flatMap((x) => [-2, 0, 2].map((s) => block(`bicerdover cell x ${x} s ${s}`, [x, Y, z - 0.5 + s]))),
        ...[-2, 0, 2].map((s) => block(`bicerdover young wheat s ${s}`, [30, Y, z - 0.5 + s])),
        block("bicerdover outside the cut", [26, Y, z - 0.5 + 3]));
    }
    if (boat) steps.push(get("tekne in water", tag(v.id), "Pos[1]", { min: Y - 1, max: Y + 0.2 }));
    // Seat key: to another seat, then on until seat 1 again.
    steps.push(command(`${v.id} back to the station (seat key)`, `tp ${tag(v.id)} ${sx} ${sy} ${z} -90 0`), wait(5),
      call(`${v.id} seat key`, "t_switch", p), call(`${v.id} seat after key`, "t_seat", p, v.seats.length > 1 ? 2 : 1),
      call(`${v.id} hud seat after key`, "hud_koltuk_yazi", p));
    // On round the seats: the key takes a seat looked at, else the next free one; seat 1 comes back within the seat count.
    for (let k = 2; k <= v.seats.length; k++) steps.push(call(`${v.id} seat key ${k}`, "t_switch", p), call(`${v.id} seat after key ${k}`, "t_seat", p));
    // Out beside the seat.
    steps.push(call(`${v.id} get out`, "t_out", p), wait(3), { label: `${v.id} out at`, op: "read", what: "position", player: p }, ...pos(`${v.id} vehicle at exit`, tag(v.id)));
    if (v.seats.length > 1) {
      steps.push(click(`${v.id} board by click at seat 2`, p, v.id, seat(1)), wait(3), call(`${v.id} seat after click at seat 2`, "t_seat", p, 2),
        call(`${v.id} out of seat 2`, "t_out", p), wait(3), { label: `${v.id} out of seat 2 at`, op: "read", what: "position", player: p });
    }
    // Solid hull: an armor stand dropped over the middle lands on top of it.
    if (!boat) {
      steps.push(command(`${v.id} stand over it`, `execute at ${tag(v.id)} run summon minecraft:armor_stand ~ ~${v.height + 3} ~ {Tags:["s_${v.id}"]}`), wait(40),
        ...pos(`${v.id} vehicle under the stand`, tag(v.id)),
        get(`${v.id} stand on the hull`, `@e[tag=s_${v.id},limit=1]`, "Pos[1]"),
        command(`${v.id} stand away`, `kill @e[tag=s_${v.id}]`));
    }
    // Wall: drive into a wall, the hull's front stops at it.
    const wx = W(v);
    steps.push(
      command(`${v.id} wall`, `fill ${wx} ${boat ? Y - 2 : Y} ${z - 5.5} ${wx} ${Y + 6} ${z + 4.5} minecraft:stone`),
      command(`${v.id} to the wall station`, `tp ${tag(v.id)} 90.5 ${sy} ${z} -90 0`),
      { label: `${p} to the wall station`, op: "command", command: `tp ${p} 90.5 ${Y} ${z - 3}` },
      wait(5),
      click(`${v.id} board for the wall`, p, v.id, seatAt(v, 0, 90.5, z).map((c, k) => (k === 1 ? c - Y + sy : c))),
      wait(3),
      call(`${v.id} seat for the wall`, "t_seat", p, 1),
      ...(v.fuel ? [get(`${v.id} fuel for the wall`, tag(v.id), "RideFuel")] : []),
      input(`${v.id} toward the wall`, p, { forward: true }, -90, 0),
      wait(80),
      ...pos(`${v.id} at the wall`, tag(v.id)),
      input(`${v.id} let go at the wall`, p, {}, -90, 0),
      call(`${v.id} out at the wall`, "t_out", p), wait(3),
      // Breaks into its egg (a hit by the player).
      command(`${v.id} hit`, `damage ${tag(v.id)} 1000 minecraft:player_attack by ${p}`),
      wait(5),
      command(`${v.id} gone`, `execute unless entity ${tag(v.id)}`, 1),
      command(`${v.id} egg dropped`, `execute if entity @e[type=minecraft:item,nbt={Item:{id:"tasit:${v.id}_spawn_egg"}}]`, 1),
      command(`${v.id} clean up`, "kill @e[type=minecraft:item]"),
    );
  });

  // ---- Multiplayer sanity on the dedicated server: two players and mob riders on a bus.
  const bus = "@e[type=tasit:otobus,tag=mp,limit=1]";
  const busV = V.find((v) => v.id === "otobus")!;
  const z = mpZ + 0.5;
  steps.push(
    command("mp bus", `summon tasit:otobus 20.5 ${Y} ${z} {Rotation:[-90f,0f],Tags:["mp"]}`),
    { op: "player", name: "Ali", pos: [17.5, Y, z - 3], rider: true },
    { op: "player", name: "Ayse", pos: [17.5, Y, z + 3], rider: true },
    { op: "give", player: "Ali", item: "tasit:benzin_bidonu", count: 1, hold: true },
    click("mp Ali fuels the bus", "Ali", "otobus", [20.5 - back(busV) + 0.3, Y + 0.5, z]),
    { op: "give", player: "Ali", item: "minecraft:stick", count: 1, hold: true },
    click("mp Ayse boards seat 3", "Ayse", "otobus", seatAt(busV, 2, 20.5, z)),
    click("mp Ali boards the driver's seat", "Ali", "otobus", seatAt(busV, 0, 20.5, z)),
    wait(5),
    call("mp Ali seat", "t_seat", "Ali", 1),
    call("mp Ayse seat", "t_seat", "Ayse", 3),
    ...Array.from({ length: busV.seats.length - 2 }, (_, k) => command("mp villager by /ride", `summon minecraft:villager 24.5 ${Y} ${z + 4} {NoAI:1b,Tags:["mp_v","mp_v${k}"]}`)),
    ...Array.from({ length: busV.seats.length - 2 }, (_, k) => command("mp /ride", `ride @e[tag=mp_v${k},limit=1] mount ${bus}`)),
    wait(5),
    command("mp riders", `execute as ${bus} on passengers if entity @s`, busV.seats.length),
    command("mp one more", `summon minecraft:villager 24.5 ${Y} ${z + 4} {NoAI:1b,Tags:["mp_x"]}`),
    command("mp /ride past the last seat is refused", `ride @e[tag=mp_x,limit=1] mount ${bus}`),
    command("mp still full", `execute as ${bus} on passengers if entity @s`, busV.seats.length),
    input("mp Ali drives", "Ali", { forward: true }, -90, 0),
    input("mp Ayse looks aside", "Ayse", {}, 0, 0),
    wait(60),
    ...pos("mp bus after driving", bus),
    get("mp bus yaw while driving", bus, "Rotation[0]", { min: -90.5, max: -89.5 }),
    call("mp body follows the yaw", "t_body", "Ali", { min: -90.5, max: -89.5 }),
    command("mp villagers face the bus", `execute if entity @e[tag=mp_v,y_rotation=-91..-89]`, busV.seats.length - 2),
    call("mp Ayse hud seat", "hud_koltuk_yazi", "Ayse"),
    call("mp Ayse hud speed", "hud_hiz_yazi", "Ayse"),
    call("mp Ali hud speed", "hud_hiz_yazi", "Ali"),
    call("mp Ayse is not the driver", "t_seat", "Ayse", 3),
    input("mp Ali lets go", "Ali", {}, -90, 0),
    wait(40),
    call("mp Ali gets out", "t_out", "Ali"),
    wait(300), // it rolls out
    call("mp Ayse keeps seat 3", "t_seat", "Ayse", 3),
    ...pos("mp bus without a driver", bus),
    input("mp Ayse holds forward (seat 3)", "Ayse", { forward: true }, -90, 0),
    wait(40),
    ...pos("mp bus still", bus),
    input("mp Ayse lets go", "Ayse", {}, -90, 0),
    command("mp tp the bus to yaw 90 with riders", `tp ${bus} 60.5 ${Y} ${z} 90 0`),
    wait(30),
    get("mp yaw after tp", bus, "Rotation[0]", { min: 89.5, max: 90.5 }),
    call("mp body after tp", "t_body", "Ayse", { min: 89.5, max: 90.5 }),
    // Flooded engine: a fuelled car in deep water does not drive.
    command("mp pond", `fill 120 ${Y - 4} ${mpZ - 4} 130 ${Y - 4} ${mpZ + 4} minecraft:stone`),
    command("mp water", `fill 120 ${Y - 3} ${mpZ - 3} 130 ${Y + 1} ${mpZ + 3} minecraft:water`),
    command("mp car in the pond", `summon tasit:araba 125.5 ${Y - 3} ${z} {Rotation:[-90f,0f],Tags:["wet"],RideFuel:1000}`),
    { op: "player", name: "Diver", pos: [125.5, Y - 3, z - 2], rider: true },
    command("mp Diver gets in", "ride Diver mount @e[tag=wet,limit=1]"),
    wait(20),
    ...pos("mp wet car before", "@e[tag=wet,limit=1]"),
    input("mp Diver holds forward", "Diver", { forward: true }, -90, 0),
    wait(40),
    ...pos("mp wet car after", "@e[tag=wet,limit=1]"),
    get("mp wet car fuel", "@e[tag=wet,limit=1]", "RideFuel", 1000),
    input("mp Diver lets go", "Diver", {}, -90, 0),
  );

  // ---- Towing (G11): the trailer behind the tractor (hook click, hitch key), behind the truck (hitch key), not behind the car.
  const tz = TOW_Z + 0.5;
  const vOf = (id: string) => V.find((v) => v.id === id)!;
  const pose = (label: string, target: string) => [...pos(label, target), get(`${label} yaw`, target, "Rotation[0]")];
  const both = (label: string, tower: string, trailer: string) => [...pose(`${label} tower`, tower), ...pose(`${label} trailer`, trailer)];
  const T = "@e[tag=tw_t,limit=1]", R = "@e[tag=tw_r,limit=1]", K = "@e[tag=tw_k,limit=1]", R2 = "@e[tag=tw_r2,limit=1]", R3 = "@e[tag=tw_r3,limit=1]";
  const summon = (id: string, x: number, tagName: string, nbt = "") => command(`tow summon ${tagName}`, `summon tasit:${id} ${x} ${Y} ${tz} {Rotation:[-90f,0f],Tags:["${tagName}"]${nbt}}`);
  const board = (label: string, id: string, x: number) => [
    command(`${label}: Tow walks over`, `tp Tow ${x - 1} ${Y} ${tz - 2.5}`),
    { op: "give", player: "Tow", item: "minecraft:stick", count: 1, hold: true },
    click(`${label}: Tow boards`, "Tow", id, seatAt(vOf(id), 0, x, tz)),
    wait(5),
    call(`${label}: Tow drives`, "t_seat", "Tow", 1),
  ];
  const stop = (label: string, yaw: number) => [input(`${label} brake`, "Tow", { backward: true }, yaw), wait(10), input(`${label} keys off`, "Tow", {}, yaw), wait(30)];
  steps.push(
    ...lane(TOW_Z, "minecraft:stone"),
    // the tractor turns toward +z: a wider floor there
    command("ceiling", `fill -8 ${Y + 12} ${TOW_Z + 7} 100 ${Y + 12} ${TOW_Z + 34} minecraft:barrier`),
    ...[0, 1].map((k) => command("clear the air", `fill -8 ${Y + k * 6} ${TOW_Z + 7} 100 ${Y + k * 6 + 5} ${TOW_Z + 34} minecraft:air`)),
    command("floor", `fill -8 ${Y - 1} ${TOW_Z + 7} 100 ${Y - 1} ${TOW_Z + 34} minecraft:stone`),
    summon("traktor", 20.5, "tw_t", ",RideFuel:3600"), summon("romork", 15.0, "tw_r"),
    summon("tir", 120.5, "tw_k", ",RideFuel:3600"), summon("romork", 110.8, "tw_r2"),
    summon("araba", 170.5, "tw_c", ",RideFuel:3600"), summon("romork", 165.5, "tw_r3"),
    wait(5),
    { op: "player", name: "Tow", pos: [15.0, Y, tz - 2.5], rider: true },
    // The hitch item (the tripwire hook) on the trailer: hitch, let go, hitch again.
    { op: "give", player: "Tow", item: "minecraft:tripwire_hook", count: 1, hold: true },
    click("tow hook click hitches", "Tow", "romork", [15.0, Y + 0.8, tz]),
    command("tow hitched: the link is saved", `execute if data entity ${R} McedgeTower`, 1),
    click("tow hook click lets go", "Tow", "romork", [15.0, Y + 0.8, tz]),
    command("tow let go", `execute unless data entity ${R} McedgeTower`, 1),
    click("tow hook click hitches again", "Tow", "romork", [15.0, Y + 0.8, tz]),
    command("tow hitched again", `execute if data entity ${R} McedgeTower`, 1),
    // Its cargo box: a sneaking click opens it.
    { op: "give", player: "Tow", item: "minecraft:stick", count: 1, hold: true },
    click("tow sneaking click opens the trailer's cargo", "Tow", "romork", [15.0, Y + 0.8, tz], { sneak: true }),
    { label: "tow trailer cargo menu", op: "read", what: "menu", player: "Tow" },
    { op: "closeMenu", player: "Tow" },
    // The tractor pulls it: straight, a turn, straight on in the new direction.
    ...board("tow tractor", "traktor", 20.5),
    call("tow tractor's trailer", "t_trailer", "Tow", "tasit:romork"),
    call("tow hud trailer shown", "hud_romorklu", "Tow", true),
    call("tow hud trailer text", "hud_romork_yazi", "Tow", "Trailer"),
    ...both("tow hitched", T, R),
    input("tow drive", "Tow", { forward: true }, -90), wait(80),
    ...both("tow straight", T, R),
    input("tow turn", "Tow", { forward: true }, -45), wait(6),
    ...both("tow turning", T, R),
    wait(80),
    ...both("tow after the turn", T, R),
    ...stop("tow stop", -45),
    ...both("tow stopped", T, R),
    // The hitch key (H): lets the trailer go; the tractor drives off without it; the key hitches it again.
    call("tow key lets go", "t_hitch", "Tow"),
    call("tow no trailer after the key", "t_trailer", "Tow", ""),
    call("tow hud trailer hidden", "hud_romorklu", "Tow", false),
    input("tow drive off", "Tow", { forward: true }, -45), wait(15),
    ...stop("tow stop again", -45),
    ...both("tow left behind", T, R),
    call("tow key hitches again", "t_hitch", "Tow"),
    call("tow trailer after the key", "t_trailer", "Tow", "tasit:romork"),
    wait(5),
    ...both("tow rehitched", T, R),
    call("tow Tow gets out of the tractor", "t_out", "Tow"), wait(5),
    // The truck: the hitch key takes the free trailer behind it (the tractor's is taken: tower of).
    ...board("tow truck", "tir", 120.5),
    call("tow truck key hitches", "t_hitch", "Tow"),
    call("tow truck's trailer", "t_trailer", "Tow", "tasit:romork"),
    command("tow the tractor keeps its trailer", `execute if data entity ${R} McedgeTower`, 1),
    wait(5), // the trailer follows on the next tick
    ...both("tow truck hitched", K, R2),
    input("tow truck drive", "Tow", { forward: true }, -90), wait(60),
    ...stop("tow truck stop", -90),
    ...both("tow truck pulled", K, R2),
    call("tow Tow gets out of the truck", "t_out", "Tow"), wait(5),
    // The car cannot tow: the key hitches nothing.
    ...board("tow car", "araba", 170.5),
    call("tow car key", "t_hitch", "Tow"),
    call("tow car has no trailer", "t_trailer", "Tow", ""),
    command("tow car's trailer stays free", `execute unless data entity ${R3} McedgeTower`, 1),
    call("tow Tow gets out of the car", "t_out", "Tow"), wait(5),
    // Broken, the trailer drops its egg; when its tower dies it lets go.
    command("tow trailer hit", `damage ${R3} 1000 minecraft:player_attack by Tow`),
    wait(10),
    command("tow trailer gone", `execute unless entity ${R3}`, 1),
    command("tow trailer egg dropped", `execute if entity @e[type=minecraft:item,nbt={Item:{id:"tasit:romork_spawn_egg"}}]`, 1),
    command("tow the tractor dies", `kill ${T}`),
    wait(40),
    command("tow the link is gone with the tower", `execute unless data entity ${R} McedgeTower`, 1),
  );

  const { connect } = await import("../mcp-test/client.ts");
  const mcp = await connect(dir);
  const started = Date.now();
  const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q413 episode-3 vehicles", steps }, timeoutSeconds: 1800 });
  await mcp.close();
  log(`[q413] ${engine}: scenario ${result.passed} passed, ${result.failed} failed, ${(result.steps ?? []).length} steps, ${Math.round((Date.now() - started) / 1000)} s (build included)`);
  for (const s of result.steps ?? []) if ((s.label && s.label !== "clear the air" && s.label !== "floor") || s.error) log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}${s.messages ? ` messages ${JSON.stringify(s.messages)}` : ""}`);
  const value = (label: string) => result.steps.find((s: any) => s.label === label)?.value;
  const vec = (label: string) => [0, 1, 2].map((i) => Number(value(`${label} [${i}]`)) / 1000);
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[2] - b[2]);
  const fails: string[] = [];
  const check = (ok: boolean, what: string) => { log(`[q413] ${engine} ${ok ? "OK  " : "FAIL"} ${what}`); if (!ok) fails.push(what); };
  for (const v of V) {
    const z = laneZ(IDS.indexOf(v.id)) + 0.5;
    const placed = vec(`${v.id} placed`);
    check(placed[0] - back(v) > 2.5 + 0.3 - 0.05, `${v.id} placed from egg facing -90, its back ${(placed[0] - back(v)).toFixed(2)} clear of the player at 2.80`);
    if (v.movement === "plane") {
      const s = vec(`${v.id} drive start`), t = vec(`${v.id} taxi 60`), c = vec(`${v.id} climbed`), d = vec(`${v.id} down`);
      if (v.id === "ucak") check(Math.abs(Number(value(`${v.id} yaw after looking aside`)) / 100 + 90) < 0.5, `ucak standing on the ground kept yaw ${Number(value(`${v.id} yaw after looking aside`)) / 100} while the pilot looked aside`);
      check(dist(s, t) > 5, `${v.id} taxied ${dist(s, t).toFixed(1)} blocks in 3 s, hud ${value(`${v.id} taxi hud speed`)}`);
      check(c[1] - s[1] > 3, `${v.id} climbed ${(c[1] - s[1]).toFixed(1)} blocks (flying hud ${value(`${v.id} flying hud speed`)}, ${value(`${v.id} flying hud fuel`)})`);
      check(value(`${v.id} on the ground`) === 1 && value(`${v.id} pilot unhurt`) === 20, `${v.id} landed (on ground ${value(`${v.id} on the ground`)}) at ${d.map((n) => n.toFixed(1))}, pilot health ${value(`${v.id} pilot unhurt`)}`);
    } else {
      const s = vec(`${v.id} drive start`), a = vec(`${v.id} drive 100`), b = vec(`${v.id} drive 120`), r40 = vec(`${v.id} reverse 40`), r60 = vec(`${v.id} reverse 60`);
      const cruise = dist(a, b); // blocks a second
      const top = v.movement === "boat" ? v.waterSpeed : blocksPerSecond("attribute", v.speed);
      check(Math.abs(cruise - top) / top < 0.2, `${v.id} drove ${dist(s, b).toFixed(1)} blocks in 6 s, cruise ${cruise.toFixed(2)} b/s (${(cruise * 3.6).toFixed(1)} km/h, field ${top.toFixed(2)} b/s), hud ${value(`${v.id} driving hud speed`)}`);
      check(Math.abs(b[2] - z) < 0.05, `${v.id} no sideways drift (z ${b[2].toFixed(3)})`);
      check(r60[0] < r40[0], `${v.id} reverses: ${(r40[0] - r60[0]).toFixed(2)} blocks backward in 1 s`);
    }
    if (v.fuel) {
      const f0 = Number(value(`${v.id} fuel at start`)), f1 = Number(value(`${v.id} fuel after ${v.movement === "plane" ? "flight" : "driving"}`));
      check(f0 > 0 && f1 < f0, `${v.id} fuel ${f0} -> ${f1} ticks (${v.gui ? "cans in the cargo slot and one by right click" : "loaded by right click"})`);
    }
    const hudStanding = ["visible", "seat", "fuel shown", "fuel", "gauge"].map((k) => JSON.stringify(value(`${v.id} standing hud ${k}`))).join(" | ");
    check(value(`${v.id} standing hud visible`) === true, `${v.id} HUD while seated: ${hudStanding}`);
    const out = value(`${v.id} out at`) as number[];
    const at = vec(`${v.id} vehicle at exit`);
    const beside = Array.isArray(out) && Math.abs(out[1] - at[1]) < 0.7 && Math.abs(out[2] - at[2]) > 0.4;
    // Open water has no dry spot beside a boat: it lets the rider out on top (the game's own fallback), as before.
    check(beside || (v.movement === "boat" && Array.isArray(out)), `${v.id} got out ${beside ? "beside the seat" : "on top (open water)"}: ${out?.map((n) => n.toFixed(2))} (vehicle ${at.map((n) => n.toFixed(2))})`);
    const wall = vec(`${v.id} at the wall`);
    const nose = wall[0] + wallFront(v);
    check(value(`${v.id} seat for the wall`) === 1 && nose <= W(v) + 0.15 && nose > W(v) - 2.5, `${v.id} stopped at the wall: front of the tall hull boxes ${nose.toFixed(2)}, wall face ${W(v)}${front(v) > wallFront(v) + 0.01 ? `; boxes lower than the step height (${v.step}) reach ${(wall[0] + front(v) - W(v)).toFixed(2)} into it` : ""}`);
    if (v.movement !== "boat") {
      const under = vec(`${v.id} vehicle under the stand`);
      const stand = Number(value(`${v.id} stand on the hull`)) / 1000;
      check(Math.abs(stand - under[1] - v.height) < 0.1, `${v.id} armor stand stands on the hull: ${(stand - under[1]).toFixed(2)} above its base (hitbox ${v.height})`);
    }
    if (v.seats.length > 1) {
      const seq = [value(`${v.id} seat after key`), ...Array.from({ length: v.seats.length - 1 }, (_, k) => value(`${v.id} seat after key ${k + 2}`))];
      // The key moves to the seat looked at, else the next free one; a fake player's look on a server is not a client's
      // camera, so here it must only move every time to another free seat (looking at a seat is a client-run item).
      check(seq[0] !== 1 && seq.every((x, k) => typeof x === "number" && x >= 1 && x <= v.seats.length && x !== (k ? seq[k - 1] : 1)), `${v.id} seat key (G): seats 1 -> ${seq.join(" -> ")}`);
    }
  }
  // Farming.
  const zt = laneZ(IDS.indexOf("traktor"));
  // The lane is grass: farmland, or dirt where dry farmland without a crop turned back on a random tick, was ploughed.
  check([16, 24, 32].every((x) => /^minecraft:(farmland|dirt)(\[|$)/.test(String(value(`traktor ploughed x ${x}`)))), `traktor ploughed behind it: ${[16, 24, 32].map((x) => value(`traktor ploughed x ${x}`)).join(", ")} (lane z ${zt})`);
  const planted = [12, 18, 24].flatMap((x) => [-1, 0, 1].map((s) => String(value(`ekim_makinesi planted x ${x} s ${s}`))));
  check(planted.every((b) => b.startsWith("minecraft:wheat")), `ekim_makinesi planted ${planted.filter((b) => b.startsWith("minecraft:wheat")).length}/9 sampled cells, seeds left ${value("ekim_makinesi seeds left")} of 64`);
  const cells = [16, 20, 24].flatMap((x) => [-2, 0, 2].map((s) => String(value(`bicerdover cell x ${x} s ${s}`))));
  const young = [-2, 0, 2].map((s) => String(value(`bicerdover young wheat s ${s}`)));
  check(cells.every((b) => b === "minecraft:air"), `bicerdover cut the ripe wheat in its path (no replanting): ${cells.join(", ")}`);
  // planted at age 3; random ticks may have grown it a little, but it is not ripe (7) and still stands
  check(young.every((b) => /wheat\[age=[3-6]\]/.test(b)), `bicerdover harvest-only: young wheat left standing: ${young.join(", ")}`);
  check(Number(value("bicerdover wheat collected")) > 0, `bicerdover driver collected ${value("bicerdover wheat collected")} wheat, ${value("bicerdover seeds collected")} seeds; outside the cut ${value("bicerdover outside the cut")}`);
  // Multiplayer sanity.
  const mpA = vec("mp bus without a driver"), mpB = vec("mp bus still");
  check(dist(mpA, mpB) < 0.3, `mp: a player in seat 3 does not drive the bus (moved ${dist(mpA, mpB).toFixed(2)})`);
  const wet = dist(vec("mp wet car before"), vec("mp wet car after"));
  check(wet < 0.5, `mp: flooded car moved ${wet.toFixed(2)} blocks, fuel kept ${value("mp wet car fuel")}`);
  // Towing: the hitches meet (tower's tow hitch and trailer's drawbar eye, both 0.5 up; X 0), the trailer swings into the turn.
  const towed = (label: string, kind: "tower" | "trailer") => ({ p: vec(`${label} ${kind}`), yaw: Number(value(`${label} ${kind} yaw`)) / 100 });
  const ahead = (o: { p: number[]; yaw: number }, forward: number) => { const r = (o.yaw * Math.PI) / 180; return [o.p[0] - forward * Math.sin(r), 0, o.p[2] + forward * Math.cos(r)]; };
  const TRACTOR_HITCH = -1.45, TRUCK_HITCH = -Math.round((back(V.find((v) => v.id === "tir")!) + 0.25) * 1000) / 1000, EYE = 2.625;
  const gapAt = (label: string, towZ: number) => dist(ahead(towed(label, "tower"), towZ), ahead(towed(label, "trailer"), EYE));
  for (const label of ["tow hitched", "tow straight", "tow turning", "tow after the turn", "tow stopped", "tow rehitched"])
    check(gapAt(label, TRACTOR_HITCH) < 0.1, `tow ${label.slice(4)}: tractor yaw ${towed(label, "tower").yaw.toFixed(1)}, trailer yaw ${towed(label, "trailer").yaw.toFixed(1)}, hitch gap ${gapAt(label, TRACTOR_HITCH).toFixed(3)}`);
  check(dist(towed("tow straight", "trailer").p, towed("tow hitched", "trailer").p) > 8, `tow: the tractor pulled the trailer ${dist(towed("tow straight", "trailer").p, towed("tow hitched", "trailer").p).toFixed(1)} blocks`);
  const turn = towed("tow turning", "tower").yaw - towed("tow turning", "trailer").yaw;
  check(Math.abs(turn) > 10, `tow: articulated turn, the trailer ${turn.toFixed(1)} degrees behind the tractor's yaw while turning`);
  check(Math.abs(towed("tow after the turn", "trailer").yaw + 45) < 3, `tow: the trailer straightened behind the tractor (yaw ${towed("tow after the turn", "trailer").yaw.toFixed(1)})`);
  check(dist(towed("tow left behind", "trailer").p, towed("tow stopped", "trailer").p) < 0.05 && dist(towed("tow left behind", "tower").p, towed("tow stopped", "tower").p) > 0.5,
    `tow: after the hitch key the tractor drove ${dist(towed("tow left behind", "tower").p, towed("tow stopped", "tower").p).toFixed(2)} blocks, the trailer stayed`);
  for (const label of ["tow truck hitched", "tow truck pulled"])
    check(gapAt(label, TRUCK_HITCH) < 0.1, `tow ${label.slice(4)}: truck yaw ${towed(label, "tower").yaw.toFixed(1)}, trailer yaw ${towed(label, "trailer").yaw.toFixed(1)}, hitch gap ${gapAt(label, TRUCK_HITCH).toFixed(3)} (truck hitch ${TRUCK_HITCH})`);
  check(dist(towed("tow truck pulled", "trailer").p, towed("tow truck hitched", "trailer").p) > 5, `tow: the truck pulled its trailer ${dist(towed("tow truck pulled", "trailer").p, towed("tow truck hitched", "trailer").p).toFixed(1)} blocks`);
  check(String(value("tow trailer cargo menu")).length > 0 && value("tow trailer cargo menu") !== null, `tow: the trailer's cargo menu ${JSON.stringify(value("tow trailer cargo menu")).slice(0, 120)}`);
  // The action bar texts, where the probe captures them (NeoForge 1.21.5, Forge 1.16.5).
  if (engine === "neoforge-1.21.5" || engine === "forge-1.16.5") {
    const said = (label: string) => JSON.stringify(result.steps.find((s: any) => s.label === label)?.messages ?? {});
    check(/vehicle\.tasit\.hitched/.test(said("tow hook click hitches")) && /vehicle\.tasit\.unhitched/.test(said("tow key lets go")) && /vehicle\.tasit\.hitched/.test(said("tow truck key hitches")) && /hud\.tasit\.romork_yok/.test(said("tow car key")),
      `tow: action bar texts ${said("tow key lets go")} ${said("tow car key")}`);
  }
  const errors = (result.steps ?? []).filter((s: any) => s.error && !["clear the air", "mp /ride past the last seat is refused"].includes(s.label));
  check(!result.fatal && result.failed === 0 && !errors.length, `scenario: ${result.failed} failed steps, ${errors.length} errors${errors.length ? ` ${JSON.stringify(errors.map((e: any) => [e.label, e.error])).slice(0, 1500)}` : ""}`);
  if (logFile) writeFileSync(logFile, lines.join("\n") + "\n");
  assert.equal(fails.length, 0, `${engine}: ${fails.length} checks failed`);
}
console.log("q413-tasit-check OK");
