// Q410: a vehicle living entity's fuel tank, HUD readings, camera distance, tracking range and engine sound from fields
// and procedure blocks only (no java_code in the mod), on every engine:
// - fuel: a tank size (`fuelTank`), the fuel left synced to clients, right click loads it also with a bound GUI (a sneaking
//   click opens the GUI), a tank that already holds fuel refuses an item that would overfill it ("tank full");
// - procedure blocks on both sides: fuel (percent, seconds, ticks), fuel gauge step, runs on fuel, speed in km/h, seat
//   number and "is driver"; an overlay built from them alone (labels with text procedures, a gauge state image);
// - `cameraDistance` (26.3: the vehicle's camera distance attribute; NeoForge 1.21.5: its camera event; Fabric 1.21.5: a
//   camera mixin; Forge 1.16.5: the camera setup event), the tracking range (a plane's default 64 becomes 160), and
//   `engineSound` (a client loop pitched by the speed).
// Generated code on every engine (no Gradle). `--run [engine...]` also builds the mod (Gradle, which compiles the client
// classes too) and runs a scenario on a headless dedicated server per engine. Camera, overlay drawing and the engine
// sound are client-side and are checked as generated, compiled code only: no game client runs in tests.
// usage: node tools/codegen-test/q410-vehicle-hud-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { blocksPerSecond } from "../../src/elements/speed.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "huds";
const dir = makeTempDir("mcedge-q410-");
const pkg = "dev.mcedge.huds";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Huds", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q410", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/mob.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
writeFileSync(join(dir, "textures/gauge.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));

// ---- Elements
write("gui", "trunk", { title: "Trunk", type: 1, width: 176, height: 166, components: [{ kind: "slot", x: 8, y: 20, id: 0 }] });
const vehicle = { mobModelTexture: "textures/mob.png", mobModelName: "Cow", spawnThisMob: false, ridable: true, vehicle: true, canControlForward: true, health: 40, modelWidth: 1.4, modelHeight: 1.2 };
const SPEED = 0.3;
// A car with a 90 second tank, a trunk (bound GUI), two seats, a camera 12 blocks back and an engine sound.
write("living_entity", "car", {
  ...vehicle, mobName: "Car", movementSpeed: SPEED, acceleration: 1, fuel: [{ item: "minecraft:coal", seconds: 60 }], fuelTank: 90,
  guiBoundTo: "trunk", inventorySize: 1, seats: [{ x: 0, y: 0.8, z: 0.5, exit: "left" }, { x: 0, y: 0.8, z: -0.5, exit: "right" }],
  cameraDistance: 12, engineSound: "minecraft:entity.minecart.riding",
});
// A plane with the default tracking range (seen from 160 blocks) and a jet with its own (96: 6 chunks); no fuel, no camera, no sound.
write("living_entity", "plane", { ...vehicle, mobName: "Plane", vehicleMovement: "plane", seats: [{ x: 0, y: 0.8, z: 0 }] });
write("living_entity", "jet", { ...vehicle, mobName: "Jet", vehicleMovement: "plane", trackingRange: 96, seats: [{ x: 0, y: 0.8, z: 0 }] });
// A ridable mob that is not a vehicle: unchanged.
write("living_entity", "horse", { mobModelTexture: "textures/mob.png", mobModelName: "Cow", spawnThisMob: false, ridable: true, canControlForward: true, mobName: "Horse" });

// ---- Procedures from blocks only: the HUD readings.
const dep = { block: "dep_entity", fields: { dep: "entity" } };
const text = (value: string) => ({ block: "text", fields: { value } });
const join2 = (a: unknown, b: unknown) => ({ block: "text_join", inputs: { a, b } });
const numText = (value: unknown) => ({ block: "text_from_number", inputs: { value } });
const round = (value: unknown) => ({ block: "math_round_to", inputs: { value, decimals: 0 } });
const fuel = (unit: string) => ({ block: "entity_vehicle_fuel", fields: { unit }, inputs: { entity: dep } });
const seat = { block: "entity_seat_of", inputs: { entity: dep } };
const speed = { block: "entity_speed_kmh", inputs: { entity: dep } };
const isDriver = { block: "entity_is_driver", inputs: { entity: dep } };
const returns = { number: "return_number", logic: "return_logic", string: "return_text" } as const;
const proc = (id: string, returnType: keyof typeof returns, value: unknown) =>
  write("procedure", id, { title: id, returnType, globalTrigger: "no_ext_trigger", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, { block: returns[returnType], inputs: { value } }] }] } });
proc("fuel_percent", "number", fuel("percent"));
proc("fuel_seconds", "number", fuel("seconds"));
proc("fuel_ticks", "number", fuel("ticks"));
proc("fuel_step", "number", { block: "entity_vehicle_fuel_step", inputs: { entity: dep, steps: 10 } });
proc("has_fuel", "logic", { block: "entity_vehicle_has_fuel", inputs: { entity: dep } });
proc("speed_kmh", "number", speed);
proc("is_driver", "logic", isDriver);
proc("seat_number", "number", seat);
// The overlay's texts and conditions.
proc("hud_visible", "logic", { block: "logic_compare", fields: { op: "GT" }, inputs: { a: seat, b: 0 } });
proc("hud_speed", "string", join2(numText(round(speed)), text(" km/h")));
proc("hud_seat", "string", { block: "logic_ternary_text", inputs: { cond: isDriver, a: text("Driver"), b: join2(text("Seat "), numText(seat)) } });
proc("hud_fuel", "string", join2(text("Fuel "), join2(numText(round(fuel("percent"))), text(" %"))));
// Test only (the mod itself has no java_code): the tracking range of the vehicle a player rides.
const tracking = (gen: string) => ({ block: "java_code", fields: { code: "return (double) entity.getVehicle().getType().clientTrackingRange();", deps: "entity", imports: "", gen } });
write("procedure", "tracking", { title: "tracking", returnType: "number", globalTrigger: "no_ext_trigger", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...["1.16.5", "1.21.1", "1.21.5", "26.3"].map(tracking), { block: "return_number", inputs: { value: 0 } }] }] } });
write("overlay", "vehicle_hud", {
  overlayTarget: "Ingame", displayCondition: "hud_visible", components: [
    { kind: "label", name: "speed", x: 310, y: 196, text: "", color: "#ffffff", textProcedure: "hud_speed", anchor: "bottom_right", textScale: 1.5 },
    { kind: "label", name: "seat", x: 416, y: 197, text: "", color: "#c9d3dc", textProcedure: "hud_seat", anchor: "bottom_right", align: "right" },
    { kind: "label", name: "fuel", x: 310, y: 212, text: "", color: "#e8e3c8", textProcedure: "hud_fuel", condition: "has_fuel", anchor: "bottom_right" },
    { kind: "state_image", name: "gauge", x: 321, y: 224, width: 92, height: 8, stateProcedure: "fuel_step", condition: "has_fuel", anchor: "bottom_right",
      states: Array.from({ length: 11 }, () => ({ image: "textures/gauge.png" })) },
  ],
});

// ---- Generated code
const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const read = (path: string) => readFileSync(join(dir, "out", e.id, base, path), "utf8");
  const has = (path: string) => existsSync(join(dir, "out", e.id, base, path));
  const legacy = e.id === "forge-1.16.5";
  const v26 = e.id.endsWith("26.3");
  const fabric = e.id.startsWith("fabric");
  const car = read("entity/CarLivingEntity.java");
  const plane = read("entity/PlaneLivingEntity.java");
  const horse = read("entity/HorseLivingEntity.java");
  const helper = read("entity/HudsModVehicles.java");
  // Fuel: tank, sync, loading by right click with a bound GUI (after the sneaking GUI click), tank full.
  assert.match(car, /private static final int TANK = 1800;/, `${e.id}: tank of 90 seconds`);
  assert.match(car, /DATA_MCEDGE_FUEL = [\w.]+\.defineId\(CarLivingEntity\.class, [\w.]+\.INT\)/, `${e.id}: synced fuel`);
  assert.match(car, /this\.rideFuel--;\s*this\.mcedgeSyncFuel\(\);/, `${e.id}: burning syncs`);
  assert.match(car, /if \(player\.isSecondaryUseActive\(\)\) \{[\s\S]*?return [\w.]+\.SUCCESS;\s*\}\s*if \(fuelTicks\(itemstack\) > 0\) \{/, `${e.id}: a sneaking click opens the GUI, a click with fuel loads it`);
  assert.match(car, /if \(this\.rideFuel > 0 && this\.rideFuel \+ ticks > TANK\) \{\s*[^\n]*"vehicle\.huds\.tank_full"/, `${e.id}: tank full refusal`);
  assert.match(car, /this\.rideFuel = tag\.getInt(Or)?\("RideFuel"(, 0)?\);\s*this\.mcedgeSyncFuel\(\);/, `${e.id}: loaded fuel is synced`);
  const lang = JSON.parse(readFileSync(join(dir, "out", e.id, "src/main/resources/assets", MOD, "lang/en_us.json"), "utf8"));
  assert.equal(lang[`vehicle.${MOD}.tank_full`], "The tank is full", `${e.id}: tank full text`);
  assert.match(plane, /public int mcedgeFuelTank\(\) \{\s*return 0;/, `${e.id}: no fuel system on the plane`);
  // Readings shared through <Mod>Vehicles.Driven.
  assert.match(car, /implements [^{]*HudsModVehicles\.Driven/, `${e.id}: the car is Driven`);
  assert.match(car, /this\.mcedgeKmh = this\.mcedgeKmh \* 0\.7 \+ moved \* 72\.0 \* 0\.3;/, `${e.id}: speed in km/h on both sides`);
  for (const name of ["fuel", "fuelStep", "hasFuelTank", "speedKmh", "isDriver", "cameraDistance"]) assert.match(helper, new RegExp(`public static \\w+ ${name}\\(`), `${e.id}: Vehicles.${name}`);
  assert.ok(!/Driven|mcedgeKmh|TANK/.test(horse), `${e.id}: other ridable mobs are unchanged`);
  // Procedure blocks.
  const procedure = (name: string) => read(`procedures/${name}Procedure.java`);
  assert.match(procedure("FuelPercent"), /HudsModVehicles\.fuel\(entity, "percent"\)/, `${e.id}: fuel percent block`);
  assert.match(procedure("FuelStep"), /HudsModVehicles\.fuelStep\(entity, 10(\.0)?\)/, `${e.id}: fuel step block`);
  assert.match(procedure("HudSeat"), /HudsModVehicles\.isDriver\(entity\) \? "Driver" : \(?"Seat " \+/, `${e.id}: seat text from blocks`);
  // The overlay reads them on the client.
  const overlays = read("client/HudsModOverlays.java");
  for (const p of ["HudVisible", "HudSpeed", "HudSeat", "HudFuel", "HasFuel", "FuelStep"]) assert.match(overlays, new RegExp(`${p}Procedure\\.execute\\(mc\\.player\\)`), `${e.id}: overlay calls ${p}`);
  // Camera distance.
  const client = read(`HudsModClient.java`);
  const cameraMixin = has("mixin/VehicleCameraMixin.java");
  if (v26) assert.match(car, /\.add\([\w.]+\.CAMERA_DISTANCE, 12\)/, `${e.id}: camera distance attribute`);
  else assert.ok(!/CAMERA_DISTANCE/.test(car), `${e.id}: no camera attribute before 26.3`);
  assert.equal(cameraMixin, e.id === "fabric-1.21.5", `${e.id}: camera mixin only on Fabric 1.21.5`);
  if (e.id === "neoforge-1.21.5") assert.match(client, /CalculateDetachedCameraDistanceEvent\.class, event -> \{\s*event\.setDistance\([\w.]*HudsModVehicles\.cameraDistance\(/, `${e.id}: camera event`);
  if (legacy) assert.match(client, /EntityViewRenderEvent\.CameraSetup\.class[\s\S]*func_216779_a[\s\S]*func_216782_a/, `${e.id}: camera setup event`);
  if (cameraMixin) {
    assert.match(read("mixin/VehicleCameraMixin.java"), /ModifyVariable\(method = "getMaxZoom"/, `${e.id}: mixin on getMaxZoom`);
    assert.match(readFileSync(join(dir, "out", e.id, "src/main/resources", `${MOD}.mixins.json`), "utf8"), /VehicleCameraMixin/, `${e.id}: mixin listed`);
  }
  // Tracking range: chunks (64 blocks: 4; a plane's default: 10; 96: 6).
  const types = read("init/HudsModMobs.java");
  const range = (cls: string) => new RegExp(`${cls}::new[^;]*?clientTrackingRange\\((\\d+)\\)`).exec(types)?.[1];
  assert.deepEqual([range("CarLivingEntity"), range("PlaneLivingEntity"), range("JetLivingEntity"), range("HorseLivingEntity")], ["4", "10", "6", "4"], `${e.id}: tracking ranges`);
  // Engine sound: a client class, started on the client while there is a driver.
  assert.ok(has("client/HudsModEngineSounds.java"), `${e.id}: engine sounds class`);
  const sounds = read("client/HudsModEngineSounds.java");
  assert.match(sounds, /this\.looping = true;/, `${e.id}: the engine loops`);
  assert.match(sounds, /this\.pitch = \(float\) \(0\.7 \+ 0\.8 \* share\);/, `${e.id}: pitch by speed`);
  assert.match(car, /if \([\w.()]+isClientSide[()]* && this\.mcedgeDriver\(\) != null && !dev\.mcedge\.huds\.client\.HudsModEngineSounds\.playing\(this\.mcedgeEngine\)\) this\.mcedgeEngine = dev\.mcedge\.huds\.client\.HudsModEngineSounds\.play\(this, /, `${e.id}: the car starts its engine on the client`);
  assert.ok(!/EngineSounds/.test(plane), `${e.id}: no engine sound without the field`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
    const wait = (ticks: number) => ({ op: "wait", ticks });
    const car = `@e[type=${MOD}:car,tag=car,limit=1]`;
    const get = (label: string, path: string, expect?: unknown) => command(label, `data get entity ${car} ${path}`, expect);
    const click = (label: string, player: string, id: string, at: number[], extra: Record<string, unknown> = {}) => ({ label, op: "useEntity", player, target: { type: `${MOD}:${id}`, pos: [at[0], 100, at[2]], radius: 2 }, at, ...extra });
    const call = (label: string, procedure: string, player: string, expect?: unknown) => ({ label, op: "call", procedure, player, args: { entity: player }, ...(expect === undefined ? {} : { expect }) });
    const coal = (label: string, expect: number) => ({ label, op: "read", what: "count", player: "Dev", item: "minecraft:coal", expect });
    const steps = [
      { op: "command", command: "difficulty peaceful" },
      { op: "command", command: "forceload add -32 -32 95 63" },
      wait(100),
      // The world is random: sand and gravel over the cleared air would fall into the arena and block the vehicles (Q430, Q458). A barrier
      // ceiling over the air holds them up.
      command("ceiling", "fill -24 108 -24 88 108 56 minecraft:barrier"),
      ...Array.from({ length: 8 }, (_, i) => command("clear the air", `fill -24 ${100 + i} -24 88 ${100 + i} 56 minecraft:air`)),
      command("floor", "fill -24 99 -24 88 99 56 minecraft:stone"),
      // The car faces south (yaw 0): its driver's seat is half a block in front of its feet, the back seat half behind.
      command("summon the car", `summon ${MOD}:car 0.5 100 0.5 {Rotation:[0.0f,0.0f],Tags:["car"]}`),
      command("summon the plane", `summon ${MOD}:plane 20.5 100 0.5 {Rotation:[0.0f,0.0f]}`),
      command("summon the jet", `summon ${MOD}:jet 30.5 100 0.5 {Rotation:[0.0f,0.0f]}`),
      { op: "player", name: "Dev", pos: [3.5, 100, 0.5], rider: true },
      // ---- Fuel: in no vehicle the readings are 0; one coal loads, a second would overfill the 90 s tank.
      call("no vehicle: no fuel", "fuel_percent", "Dev", 0),
      call("no vehicle: no fuel tank", "has_fuel", "Dev", false),
      call("no vehicle: not a driver", "is_driver", "Dev", false),
      { op: "give", player: "Dev", item: "minecraft:coal", count: 3, hold: true },
      click("Dev loads a coal (the car has a bound GUI)", "Dev", "car", [0.5, 100.6, 0.5]),
      get("60 seconds of fuel", "RideFuel", 1200),
      coal("one coal used", 2),
      click("a second coal would overfill the tank", "Dev", "car", [0.5, 100.6, 0.5]),
      get("the tank keeps 60 seconds", "RideFuel", 1200),
      coal("the coal stays in hand", 2),
      click("a sneaking click opens the trunk instead", "Dev", "car", [0.5, 100.6, 0.5], { sneak: true }),
      get("no fuel loaded by the sneaking click", "RideFuel", 1200),
      { label: "the trunk menu is open", op: "read", what: "menu", player: "Dev" },
      coal("still two coal", 2),
      { op: "closeMenu", player: "Dev" },
      // ---- Readings while riding.
      { op: "give", player: "Dev", item: "minecraft:stick", count: 1, hold: true },
      click("Dev takes the driver's seat", "Dev", "car", [0.5, 100.8, 1.0]),
      wait(5),
      call("Dev is the driver", "is_driver", "Dev", true),
      call("Dev's seat", "seat_number", "Dev", 1),
      call("fuel percent", "fuel_percent", "Dev", { min: 66.6, max: 66.7 }),
      call("fuel seconds", "fuel_seconds", "Dev", 60),
      call("fuel ticks", "fuel_ticks", "Dev", 1200),
      call("fuel gauge step of 10", "fuel_step", "Dev", 7),
      call("the car runs on fuel", "has_fuel", "Dev", true),
      call("standing still", "speed_kmh", "Dev", { max: 0.5 }),
      call("HUD shown", "hud_visible", "Dev", true),
      call("HUD seat text", "hud_seat", "Dev", "Driver"),
      call("HUD speed text", "hud_speed", "Dev", "0 km/h"),
      call("HUD fuel text", "hud_fuel", "Dev", "Fuel 67 %"),
      { op: "player", name: "Two", pos: [-2.5, 100, 0.5], rider: true },
      click("Two takes the back seat", "Two", "car", [0.5, 100.8, 0.0]),
      wait(5),
      call("Two is no driver", "is_driver", "Two", false),
      call("Two's seat", "seat_number", "Two", 2),
      call("HUD seat text of Two", "hud_seat", "Two", "Seat 2"),
      call("Two reads the car's fuel too", "fuel_ticks", "Two", 1200),
      { label: "Dev drives", op: "input", player: "Dev", forward: true, yaw: 0, pitch: 0 },
      wait(60),
      call("speed while driving", "speed_kmh", "Dev"),
      call("Two rides as fast", "speed_kmh", "Two"),
      call("HUD speed while driving", "hud_speed", "Dev"),
      call("fuel used", "fuel_ticks", "Dev", { max: 1199 }),
      { label: "Dev lets go", op: "input", player: "Dev", yaw: 0, pitch: 0 },
      // ---- Tracking range of what a player rides (chunks).
      { op: "player", name: "Pilot", pos: [22.5, 100, 0.5], rider: true },
      click("Pilot boards the plane", "Pilot", "plane", [20.5, 100.8, 0.5]),
      call("a plane is seen from 10 chunks", "tracking", "Pilot", 10),
      { op: "player", name: "Ace", pos: [32.5, 100, 0.5], rider: true },
      click("Ace boards the jet", "Ace", "jet", [30.5, 100.8, 0.5]),
      call("a jet with its own range", "tracking", "Ace", 6),
      call("the car keeps 4 chunks", "tracking", "Dev", 4),
      // ---- 26.3: the camera distance is the car's attribute.
      ...(engine.endsWith("26.3") ? [command("camera distance attribute", `attribute ${car} minecraft:camera_distance get`, 12)] : []),
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q410 vehicle HUD", steps }, timeoutSeconds: 1200 });
    await mcp.close();
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}${s.messages ? ` messages ${JSON.stringify(s.messages)}` : ""}`);
    const step = (label: string) => result.steps.find((s: any) => s.label === label);
    // The driver is told the tank is full (the probe captures action-bar messages on every engine, Q423).
    assert.match(JSON.stringify(step("a second coal would overfill the tank")?.messages ?? {}), /vehicle\.huds\.tank_full/, `${engine}: the player is told the tank is full`);
    assert.match(JSON.stringify(step("the trunk menu is open")?.value ?? ""), /Trunk/i, `${engine}: a sneaking click opened the trunk`);
    // Speed: the car's top speed in km/h after three seconds (one to speed up).
    const topKmh = blocksPerSecond("attribute", SPEED) * 3.6;
    const kmh = Number(step("speed while driving")?.value);
    console.log(`  ${engine} speed ${kmh.toFixed(1)} km/h (top ${topKmh.toFixed(1)})`);
    assert.ok(Math.abs(kmh - topKmh) / topKmh < 0.12, `${engine}: speed ${kmh} km/h vs the top speed ${topKmh}`);
    assert.ok(Math.abs(Number(step("Two rides as fast")?.value) - kmh) < 0.5, `${engine}: a passenger reads the car's speed`);
    assert.equal(step("HUD speed while driving")?.value, `${Math.round(kmh)} km/h`, `${engine}: the HUD speed text`);
    const errors = (result.steps ?? []).filter((s: any) => s.error && s.label !== "clear the air");
    assert.ok(!result.fatal && result.failed === 0 && !errors.length, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`q410-vehicle-hud-check OK (${dir})`);
