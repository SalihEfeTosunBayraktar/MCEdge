// Q406: a vehicle living entity gets its hull, seat slots and boarding from fields only (no java_code), on every engine:
// hull boxes along modelLength (clickable, solid, stopping at walls) and a culling box over the model, seat slots kept per
// rider (the clicked seat, else the first free one; no overflow, even forced; nobody moves up), only a player in seat 1
// steers, riders face the vehicle, a per-seat exit side, egg placement facing the player and off them, breaking into the
// egg, "show vehicle health", "hide other riders", and the four seat procedure blocks.
// Generated code on every engine (no Gradle). `--run [engine...]` also runs a scenario on a headless dedicated server per
// engine (heavy: Gradle + server).
// usage: node tools/codegen-test/q406-vehicle-hull-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "hulls";
const dir = makeTempDir("mcedge-q406-");
const pkg = "dev.mcedge.hulls";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Hulls", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q406", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/mob.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
const mob = { mobModelTexture: "textures/mob.png", mobModelName: "Cow", spawnThisMob: false, ridable: true, health: 40, modelWidth: 1.4, modelHeight: 1.2 };
// Facing south: seat 1 in front (gets out on the left, east), seat 2 in the middle, seat 3 at the back (right, west).
const seats = [{ x: 0, y: 1, z: 1.5, exit: "left" }, { x: 0, y: 1, z: 0, exit: "auto" }, { x: 0, y: 1, z: -1.5, exit: "right" }];
write("living_entity", "bus", {
  ...mob, mobName: "Bus", vehicle: true, hasAI: false, canControlForward: true, movementSpeed: 0.3, seats, modelLength: 5,
  hasSpawnEgg: true, showVehicleHealth: true, breaksIntoItem: true, hideRidersInFirstPerson: true,
});
// A vehicle with its own box list and no seats: one driver, a wide hull.
write("living_entity", "raft", { ...mob, mobName: "Raft", vehicle: true, hullBoxes: [{ x: 1, y: 0, z: 0, width: 1, height: 0.5 }, { x: -1, y: 0, z: 0, width: 1, height: 0.5 }] });
write("living_entity", "horse", { ...mob, mobName: "Horse", canControlForward: true });

// Procedures with the four seat blocks; the scenario calls them with a fake player as `entity`.
const dep = { block: "dep_entity", fields: { dep: "entity" } };
const vehicleOf = (entity: unknown) => ({ block: "entity_vehicle", inputs: { entity } });
const nearest = (x: number, y: number, z: number, range: number) => ({ block: "world_nearest_entity", inputs: { x, y, z, range } });
const proc = (id: string, returnType: string, blocks: unknown[]) =>
  write("procedure", id, { title: id, returnType, globalTrigger: "no_ext_trigger", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
proc("seat_of", "number", [{ block: "return_number", inputs: { value: { block: "entity_seat_of", inputs: { entity: dep } } } }]);
proc("driver_seat", "number", [{ block: "return_number", inputs: { value: { block: "entity_seat_of", inputs: { entity: { block: "entity_vehicle_driver", inputs: { vehicle: vehicleOf(dep) } } } } } }]);
proc("switch_seat", "none", [{ block: "entity_switch_seat", inputs: { entity: dep } }]);
proc("back_to_three", "none", [{ block: "entity_board_seat", inputs: { entity: dep, vehicle: vehicleOf(dep), seat: 3 } }]);
proc("get_out", "none", [{ block: "entity_dismount", inputs: { entity: dep } }]);
// The villagers stand still at their summon places; the bus at 0.5 100 0.5 is the entity nearest its own feet.
proc("villager_to_two", "none", [{ block: "entity_board_seat", inputs: { entity: nearest(-5.5, 100, 0.5, 1), vehicle: nearest(0.5, 100, 0.5, 0.3), seat: 2 } }]);
proc("villager_to_one", "none", [{ block: "entity_board_seat", inputs: { entity: nearest(-5.5, 100, 4.5, 1), vehicle: nearest(0.5, 100, 0.5, 0.3), seat: 1 } }]);

const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const read = (path: string) => readFileSync(join(dir, "out", e.id, base, path), "utf8");
  const bus = read("entity/BusLivingEntity.java");
  const raft = read("entity/RaftLivingEntity.java");
  const horse = read("entity/HorseLivingEntity.java");
  const helper = read("entity/HullsModVehicles.java");
  const fabric = e.id.startsWith("fabric");
  const legacy = e.id === "forge-1.16.5";
  // Hull: two boxes each side of the 1.4 wide hitbox along 5 blocks (the last one ending at the hull's end).
  assert.match(bus, /HULL = \{\{0, 0, 1\.4, 1\.4, 1\.2\}, \{0, 0, -1\.4, 1\.4, 1\.2\}, \{0, 0, 1\.8, 1\.4, 1\.2\}, \{0, 0, -1\.8, 1\.4, 1\.2\}\}/, `${e.id}: hull along modelLength`);
  assert.match(raft, /HULL = \{\{-1, 0, 0, 1, 0\.5\}, \{1, 0, 0, 1, 0\.5\}\}/, `${e.id}: hull from the box list (x is to the right)`);
  assert.match(helper, fabric ? /class Hull extends net\.minecraft\.world\.entity\.Entity/ : legacy ? /class Hull extends net\.minecraftforge\.entity\.PartEntity/ : /class Hull extends net\.neoforged\.neoforge\.entity\.PartEntity/, `${e.id}: hull box entity`);
  if (legacy) assert.match(helper, /public boolean isAlive\(\) \{\s*return this\.level\.isClientSide && super\.isAlive\(\);/, `${e.id}: selectors skip the hull boxes (Q418)`);
  assert.match(helper, /getRootVehicle\(\) \{\s*return [\w.()]+\.getRootVehicle\(\);/, `${e.id}: riders do not collide with their own hull`);
  assert.match(bus, fabric ? /public [\w.]+\.Hull\[\] mcedgeHull\(\)/ : /public boolean isMultipartEntity\(\)/, `${e.id}: the level knows the hull`);
  assert.match(bus, /mcedgeHullFits/, `${e.id}: the hull stops at walls`);
  assert.match(bus, /if \(!this\.level(\(\))?\.isClientSide(\(\))?\) this\.setId\(this\.getId\(\)\);/, `${e.id}: the constructor numbers the boxes on the server only (a 26.3 client has no id yet, Q413)`);
  assert.match(bus, /public [\w.]+ mcedgeCullingBox\(/, `${e.id}: a culling box over the model`);
  // Seats.
  assert.match(bus, /SEATS = \{new [\w.]+\(0, 1, 1\.5\), new [\w.]+\(0, 1, 0\), new [\w.]+\(0, 1, -1\.5\)\}/, `${e.id}: seat places`);
  assert.match(bus, /SEAT_EXITS = \{1, 0, 2\}|SEAT_EXITS = \{"left", "auto", "right"\}|SEAT_EXITS/, `${e.id}: exit sides`);
  assert.match(bus, /mcedgeBoardClicked\(player\)/, `${e.id}: a click boards the clicked seat`);
  assert.match(bus, legacy ? /positionRider/ : /getPassengerAttachmentPoint/, `${e.id}: riders sit at their own seat`);
  if (!legacy) assert.match(bus, /couldAcceptPassenger\(\)/, `${e.id}: no forced overflow`);
  assert.match(bus, /McedgeSeats/, `${e.id}: seats are saved`);
  assert.match(bus, /implements [^{]*Seated/, `${e.id}: seated`);
  // Steering, health, breaking, placing.
  assert.match(bus, /mcedgeDriver\(\)/, `${e.id}: the driver steers`);
  assert.ok(!/showVehicleHealth\(\) \{\s*return false/.test(bus), `${e.id}: shows its health`);
  assert.match(raft, /showVehicleHealth\(\) \{\s*return false/, `${e.id}: keeps the food bar`);
  assert.match(bus, /mcedgePlaceFacing/, `${e.id}: placed facing the player`);
  assert.match(bus, /SpawnEgg/, `${e.id}: breaks into its egg`);
  assert.match(bus, /mcedgeHidesRiders\(\) \{\s*return true/, `${e.id}: hides other riders`);
  // Other ridable mobs keep the old path.
  assert.ok(!/HULL|mcedgeSeat|Seated/.test(horse), `${e.id}: other ridable mobs are unchanged`);
  // Runtime pieces: Fabric's level mixins, the render mixin (Forge 1.16.5: events), the procedure blocks.
  const mixins = (name: string) => existsSync(join(dir, "out", e.id, base, `mixin/${name}.java`));
  assert.equal(mixins("VehicleHullMixin") && mixins("VehicleHullServerMixin"), fabric, `${e.id}: hull mixins only on Fabric`);
  assert.equal(mixins("VehicleRidersMixin"), !legacy, `${e.id}: hide riders mixin`);
  const proc = (name: string) => read(`procedures/${name}Procedure.java`);
  assert.match(proc("SeatOf"), /HullsModVehicles\.seatOf\(/, `${e.id}: seat of block`);
  assert.match(proc("DriverSeat"), /HullsModVehicles\.driverOf\(/, `${e.id}: driver block`);
  assert.match(proc("SwitchSeat"), /HullsModVehicles\.switchSeat\(/, `${e.id}: switch seat block`);
  assert.match(proc("BackToThree"), /HullsModVehicles\.board\(/, `${e.id}: board seat block`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const legacy = engine === "forge-1.16.5";
    // Fabric's fake player cannot ride (its startRiding refuses): there villagers ride.
    const rides = !engine.startsWith("fabric");
    const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
    const wait = (ticks: number) => ({ op: "wait", ticks });
    const main = `@e[type=${MOD}:bus,tag=main,limit=1]`;
    const wall = `@e[type=${MOD}:bus,tag=wall,limit=1]`;
    const placed = `@e[type=${MOD}:bus,limit=1,sort=nearest,x=29,y=100,z=0]`;
    // Q418: @e[type=<vehicle>] finds the vehicle only, never its hull boxes (Forge 1.16.5 keeps its part entities in the
    // entity list). A selector limited to a box or distance asks the level for the entities there, which lists part
    // entities on NeoForge and Fabric too (as the game does for the ender dragon): not checked here.
    const buses = (label: string, n: number) => [command(label, `execute if entity @e[type=${MOD}:bus]`, n)];
    const click = (label: string, player: string, at?: number[]) => ({ label, op: "useEntity", player, target: { type: `${MOD}:bus`, pos: [0.5, 100, 0.5], radius: 1 }, ...(at ? { at } : {}) });
    const call = (label: string, procedure: string, player: string, expect?: unknown) => ({ label, op: "call", procedure, player, ...(expect === undefined ? {} : { expect }) });
    const get = (label: string, what: string, path: string, expect?: unknown) => command(label, `data get entity ${what} ${path}`, expect);
    const villager = (x: number, z: number, tag: string) => command(`villager ${tag}`, `summon minecraft:villager ${x} 100 ${z} {NoAI:1b,Tags:["${tag}"]}`);
    const steps = [
      { op: "command", command: "difficulty peaceful" },
      { op: "command", command: "forceload add -16 -16 47 47" },
      wait(100),
      // The world is random: sand and gravel over the cleared air would fall into the arena and block the vehicles (Q430, Q458). A barrier
      // ceiling over the air holds them up.
      command("ceiling", "fill -12 116 -12 40 116 30 minecraft:barrier"),
      ...[100, 108].map((y) => command("clear the air", `fill -12 ${y} -12 40 ${y + 7} 30 minecraft:air`)),
      command("floor", "fill -12 99 -12 40 99 30 minecraft:stone"),
      command("summon the bus", `summon ${MOD}:bus 0.5 100 0.5 {Rotation:[0f,0f],Tags:["main"]}`),
      villager(-5.5, 0.5, "v1"),
      villager(-5.5, 4.5, "v2"),
      ...["Dev", "Two", "Three", "Four"].map((name, i) => ({ op: "player", name, pos: [3.5, 100, -3.5 + i * 2] })),
      wait(20),
      ...buses("one bus, no hull boxes", 1),
      // Seat slots.
      ...(rides ? [
        click("Dev clicks the back seat", "Dev", [0.5, 101, -1]),
        call("Dev sits in seat 3", "seat_of", "Dev", 3),
        click("Two clicks the front seat", "Two", [0.5, 101, 2]),
        call("Two sits in seat 1", "seat_of", "Two", 1),
        call("Two drives", "driver_seat", "Dev", 1),
        call("Two gets out", "get_out", "Two"),
        wait(2),
        { label: "Two got out on the left (east)", op: "read", what: "position", player: "Two" },
        call("Dev keeps seat 3", "seat_of", "Dev", 3),
        call("nobody moved up to drive", "driver_seat", "Dev", 0),
        call("Dev switches seat", "switch_seat", "Dev"),
        { label: "Dev sits elsewhere", op: "call", procedure: "seat_of", player: "Dev", expect: { min: 1, max: 2 } },
        call("Dev goes back to seat 3", "back_to_three", "Dev"),
        call("Dev is in seat 3 again", "seat_of", "Dev", 3),
      ] : []),
      { label: "a villager boards seat 2", op: "call", procedure: "villager_to_two" },
      get("it sits in seat 2 (index 1)", main, `McedgeSeats[${rides ? 1 : 0}]`, 1),
      ...(rides ? [
        click("Three clicks anywhere: the free seat 1", "Three"),
        call("Three sits in seat 1", "seat_of", "Three", 1),
        click("Four finds it full", "Four"),
        call("Four stays outside", "seat_of", "Four", 0),
        // Only the player in seat 1 steers.
        { label: "Dev (seat 3) holds forward", op: "input", player: "Dev", forward: true, yaw: 0, pitch: 0 },
        wait(30),
        get("the bus stands", main, "Pos[2] 10", { max: 6 }),
        { label: "Three (seat 1) holds forward", op: "input", player: "Three", forward: true, yaw: 0, pitch: 0 },
        wait(30),
        get("the bus drives", main, "Pos[2] 10", { min: 15 }),
        { label: "Three lets go", op: "input", player: "Three", yaw: 0, pitch: 0 },
        call("Three gets out", "get_out", "Three"),
        // Without a driver it rolls out (Q409: at a quarter of the braking, up to 8 s with the default 2 s braking) and a
        // /tp does not take its speed away (Q426): the mob part starts only once it stands.
        wait(170),
        get("where it stopped", main, "Pos[2] 10"),
        wait(20),
        get("it stands", main, "Pos[2] 10"),
        command("back to the start", `tp ${main} 0.5 100 0.5 0 0`),
        wait(5),
        { label: "a villager takes seat 1", op: "call", procedure: "villager_to_one" },
        get("the villager in seat 1", main, "McedgeSeats[2]", 0),
        wait(30),
        get("a mob in seat 1 does not drive (Dev still holds forward)", main, "Pos[2] 10", { max: 6 }),
      ] : []),
      // Forced riding past the last seat is refused: summoned with four passengers, /ride.
      command("summon a full bus", `summon ${MOD}:bus 20.5 100 0.5 {Tags:["full"],Passengers:[${[1, 2, 3, 4].map(() => '{id:"minecraft:villager",NoAI:1b,Tags:["over"]}').join(",")}]}`),
      wait(5),
      command("only three got in", "execute if entity @e[type=minecraft:villager,tag=over]", 3),
      ...(legacy ? [] : [
        command("the riders", `execute as @e[type=${MOD}:bus,tag=full] on passengers if entity @s`, 3),
        villager(24.5, 0.5, "extra"),
        command("/ride is refused", `ride @e[tag=extra,limit=1] mount @e[type=${MOD}:bus,tag=full,limit=1]`),
        command("still three", `execute as @e[type=${MOD}:bus,tag=full] on passengers if entity @s`, 3),
        ...(rides ? [
          command("v1 gets out of seat 2", "ride @e[tag=v1,limit=1] dismount"),
          command("one gets in by /ride", `ride @e[type=minecraft:villager,tag=extra,limit=1] mount ${main}`),
          get("it took the first free seat, 2", main, "McedgeSeats[2]", 1),
        ] : [
          command("one gets in by /ride", `ride @e[type=minecraft:villager,tag=extra,limit=1] mount ${main}`),
          get("it took the first free seat, 1", main, "McedgeSeats[1]", 0),
          command("the driver gets out", "ride @e[type=minecraft:villager,tag=extra,limit=1] dismount"),
          get("the villager keeps seat 2", main, "McedgeSeats[0]", 1),
        ]),
      ]),
      // Solid hull: an armor stand dropped over the front box stays on it.
      command("a second bus", `summon ${MOD}:bus 10.5 100 0.5 {Rotation:[0f,0f],Tags:["wall"]}`),
      wait(10),
      command("an armor stand over its front", "summon minecraft:armor_stand 10.5 103 2.3 {Tags:[\"stand\"]}"),
      wait(40),
      get("it stands on the hull", "@e[tag=stand,limit=1]", "Pos[1] 10", { min: 1011, max: 1013 }),
      command("away with it", "kill @e[tag=stand]"),
      // Wall: the hull's front stops at a wall, not the hitbox.
      command("a wall", "fill 8 100 6 13 102 6 minecraft:stone"),
      ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap(() => [command("push", `data merge entity ${wall} {Motion:[0.0,0.0,1.0]}`), wait(2)]),
      wait(20),
      get("it stopped with its front at the wall", wall, "Pos[2] 10", { min: 15, max: 36 }),
      // Breaks into its egg.
      command("break it", `kill ${wall}`),
      wait(5),
      command("its egg dropped", `execute if entity @e[type=minecraft:item,nbt={Item:{id:"${MOD}:bus_spawn_egg"}}]`, 1),
      command("and it is gone", `execute unless entity @e[type=${MOD}:bus,tag=wall]`, 1),
      // Placed from the egg: facing the way the player looks, stepped off them.
      { op: "player", name: "Placer", pos: [30.5, 100, 0.5] },
      { label: "Placer looks west", op: "input", player: "Placer", yaw: 90, pitch: 30 },
      { op: "give", player: "Placer", item: `${MOD}:bus_spawn_egg`, count: 1, hold: true },
      { label: "Placer uses the egg", op: "useBlock", player: "Placer", pos: [29, 99, 0], face: "up" },
      wait(5),
      get("it faces west", placed, "Rotation[0]", 90),
      get("and stands off the player", placed, "Pos[0] 10", { max: 282 }),
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q406 vehicle hull and seats", steps }, timeoutSeconds: 900 });
    await mcp.close();
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    if (rides) {
      const value = (label: string) => result.steps.find((s: any) => s.label === label)?.value;
      const two = value("Two got out on the left (east)");
      const x = Array.isArray(two) ? two[0] : two?.x;
      assert.ok(x > 1.2, `${engine}: seat 1 exits on the left (east of the bus): x ${x}`);
      assert.equal(value("it stands"), value("where it stopped"), `${engine}: the bus has rolled out before the mob part`);
    }
    // Nothing to clear in an already empty place, and a refused /ride, are answers, not failures.
    const errors = (result.steps ?? []).filter((s: any) => s.error && s.label !== "clear the air" && s.label !== "/ride is refused");
    assert.ok(!result.fatal && result.failed === 0 && !errors.length, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`q406-vehicle-hull-check OK (${dir})`);
