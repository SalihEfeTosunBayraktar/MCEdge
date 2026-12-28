// Q409: a vehicle living entity drives from fields only (no java_code), on every engine: land, boat and plane movement
// (`vehicleMovement`; the old `flight` checkbox still loads as a plane), steering by the driver's look or the left and
// right keys at a turn rate scaled by speed (no strafing, no turning while standing), acceleration, braking and reverse
// speed, a flooded engine in water deeper than `maxWaterDepth` (no thrust, no fuel use, the driver is told), a boat that
// floats at the surface and does not move on land, a plane that does not pivot on the ground, the driver's own client
// moving the vehicle too (its interpolation keeps its own place), and a lean into turns (`bankAngle`).
// Generated code on every engine (no Gradle). `--run [engine...]` also runs a scenario per mode on a headless dedicated
// server per engine (heavy: Gradle + server). The client side (the driver's own client moving the vehicle, the lean) is
// checked as generated code only: no game client runs in tests.
// usage: node tools/codegen-test/q409-vehicle-drive-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement, withDefaults } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { blocksPerSecond } from "../../src/elements/speed.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "drives";
const dir = makeTempDir("mcedge-q409-");
const pkg = "dev.mcedge.drives";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Drives", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q409", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const type = typeRegistry().byId.get("living_entity")!;
const write = (id: string, values: Record<string, unknown>) => {
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/mob.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
const vehicle = { mobModelTexture: "textures/mob.png", mobModelName: "Cow", spawnThisMob: false, ridable: true, vehicle: true, canControlForward: true, health: 40, modelWidth: 1.4, modelHeight: 1.2, seats: [{ x: 0, y: 0.8, z: 0, exit: "left" }] };
const SPEED = 0.3;
// A car: keys steering, one second to top speed and to a stop, half speed backward, fuel, a lean.
write("car", { ...vehicle, mobName: "Car", movementSpeed: SPEED, steering: "keys", turnRate: 8, acceleration: 1, braking: 1, reverseSpeed: 50, maxWaterDepth: 1, fuel: [{ item: "minecraft:coal", seconds: 60 }], bankAngle: 10 });
// A jeep: the driver's look steers (the default), no fuel.
write("jeep", { ...vehicle, mobName: "Jeep", movementSpeed: SPEED, turnRate: 10, acceleration: 1 });
// A boat: floats, 10 blocks a second on water.
write("boat", { ...vehicle, mobName: "Boat", vehicleMovement: "boat", waterSpeed: 10, acceleration: 1 });
// A plane with keys steering and a lean, and one stored before Q409 (the `flight` checkbox, no vehicleMovement).
write("plane", { ...vehicle, mobName: "Plane", vehicleMovement: "plane", flightSpeed: 20, stallSpeed: 8, acceleration: 2, bankAngle: 20 });
const old = { ...newElement(type, "old_plane"), ...vehicle, mobName: "Old Plane", flight: true } as Record<string, unknown>;
delete old.vehicleMovement;
writeFileSync(join(dir, "elements", type.folder, "old_plane.json"), JSON.stringify(old, null, 2));
// A ridable mob that is not a vehicle keeps the old riding.
write("horse", { mobModelTexture: "textures/mob.png", mobModelName: "Cow", spawnThisMob: false, ridable: true, canControlForward: true, mobName: "Horse" });

// The old checkbox loads as the plane movement, and a land vehicle without it stays on land.
assert.equal(withDefaults(type, old as never).vehicleMovement, "plane", "flight: true loads as a plane");
assert.ok(!("flight" in withDefaults(type, old as never)), "the old key is gone after loading");
assert.equal(withDefaults(type, { id: "x", ridable: true, vehicle: true } as never).vehicleMovement, "land", "default land");

const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const read = (path: string) => readFileSync(join(dir, "out", e.id, base, path), "utf8");
  const car = read("entity/CarLivingEntity.java");
  const jeep = read("entity/JeepLivingEntity.java");
  const boat = read("entity/BoatLivingEntity.java");
  const plane = read("entity/PlaneLivingEntity.java");
  const oldPlane = read("entity/OldPlaneLivingEntity.java");
  const horse = read("entity/HorseLivingEntity.java");
  const carRenderer = read("client/CarLivingEntityRenderer.java");
  const jeepRenderer = read("client/JeepLivingEntityRenderer.java");
  const legacy = e.id === "forge-1.16.5";
  const old = e.minecraft === "1.21.1";
  const v26 = e.id.endsWith("26.3");
  for (const [name, src] of [["car", car], ["jeep", jeep], ["boat", boat], ["plane", plane], ["old plane", oldPlane]] as const) {
    assert.match(src, /private void mcedgeDrive\(\)/, `${e.id}: ${name} drives`);
    assert.match(src, /public void travel\([\w.]+ direction\) \{[\s\S]*?this\.mcedgeDrive\(\);/, `${e.id}: ${name}: the server drives in travel`);
    // The driver's client moves it too, as the authoritative side for that move, and keeps its own place.
    assert.match(src, /public void aiStep\(\) \{\s*if \(this\.mcedgeDrivenHere\(\)\) \{\s*(\/\/[^\n]*\s*)?this\.mcedgeDrivingHere = true;\s*this\.mcedgeDrive\(\);/, `${e.id}: ${name}: the driver's client drives`);
    assert.match(src, legacy || old ? /public boolean isControlledByLocalInstance\(\) \{\s*return this\.mcedgeDrivingHere/ : /protected boolean isLocalClientAuthoritative\(\) \{\s*return this\.mcedgeDrivingHere/, `${e.id}: ${name}: authoritative while it drives`);
    assert.match(src, v26 ? /createInterpolationHandler\(\)[\s\S]*mcedgeKeepsOwnPlace/ : legacy || old ? /public void lerpTo\([\s\S]*?mcedgeKeepsOwnPlace/ : /this\.interpolation = new net\.minecraft\.world\.entity\.InterpolationHandler\(this\)[\s\S]*?mcedgeKeepsOwnPlace/, `${e.id}: ${name}: keeps its own place`);
    assert.match(src, /lerpMotion\(/, `${e.id}: ${name}: no server motion while it drives here`);
    assert.ok(!/\bfly\(|planeSpeed|getLastClientInput\(\)\.left\(\) == [^;]*\? 0\.0F : \(passenger/.test(src), `${e.id}: ${name}: no old flight or strafing code`);
  }
  // Steering: keys at the turn rate times the speed share (backward turns the other way), or toward the look.
  assert.match(car, /float turn = -mcedgeSteer\(driver\) \* 8F \* \(float\) share \* \(backward \? -1\.0F : 1\.0F\);/, `${e.id}: keys steering`);
  assert.match(jeep, /float turn = [\w.]+\.clamp\([\w.]+\.wrapDegrees\(/, `${e.id}: look steering`);
  assert.ok(!/mcedgeSteer/.test(jeep), `${e.id}: look steering reads no turn keys`);
  assert.match(car, /this\.mcedgeTurn\(driver, Math\.min\(1\.0, Math\.abs\(speed\)\), speed < 0\.0\);/, `${e.id}: turns with the speed`);
  // Acceleration 1 s (0.05 a tick), braking 1 s, rolling out 4 times slower, reverse to half speed.
  assert.match(car, /speed \+ 0\.05\)|speed \+ throttle \* 0\.05\)/, `${e.id}: acceleration`);
  assert.match(car, /Math\.max\(-0\.5, Math\.min\(1\.0, speed \+ throttle \* 0\.05\)\)/, `${e.id}: reverse speed`);
  assert.match(car, /speed - 0\.0125/, `${e.id}: rolling out`);
  assert.match(car, /super\.travel\(new [\w.]+\(0\.0, 0\.0, speed\)\)/, `${e.id}: never sideways`);
  // Flooding and fuel.
  assert.match(car, /getFluidHeight\(net\.minecraft\.tags\.FluidTags\.WATER\) <= 1\) return false;/, `${e.id}: flooded deeper than 1 block`);
  assert.match(car, new RegExp(`vehicle\\.${MOD}\\.flooded`), `${e.id}: the driver is told`);
  assert.match(car, /DATA_MCEDGE_NO_FUEL/, `${e.id}: the client knows when the fuel ran out`);
  assert.match(car, /else if \(throttle != 0\.0F && this\.mcedgeFuel\(\)\)/, `${e.id}: thrust burns fuel`);
  assert.match(car, /if \(this\.mcedgeFlooded\(driver\)\) speed = 0\.0;\s*else if/, `${e.id}: a flooded engine gives no thrust and burns nothing`);
  const lang = JSON.parse(readFileSync(join(dir, "out", e.id, "src/main/resources/assets", MOD, "lang/en_us.json"), "utf8"));
  assert.ok(lang[`vehicle.${MOD}.flooded`], `${e.id}: flooded text in en_us`);
  // Boat: floats at the surface, does not move on land, no flooding.
  assert.match(boat, /if \(depth <= 0\.0\) \{[\s\S]*?super\.travel\([\w.]+\.ZERO\);\s*return;/, `${e.id}: a boat does not move on land`);
  assert.match(boat, /\(depth - 0\.3\) \* 0\.1/, `${e.id}: buoyancy`);
  assert.match(boat, /nose\.x \* speed \* 0\.5/, `${e.id}: water speed 10 blocks a second`);
  assert.ok(!/mcedgeFlooded/.test(boat), `${e.id}: a boat does not flood`);
  // Plane: turns with its speed (Q422: also before it has touched the ground), the old checkbox makes a plane too.
  assert.match(plane, /this\.mcedgeTurn\(driver, Math\.min\(1\.0, speed \/ 0\.4\), false\);/, `${e.id}: no pivoting on the spot`);
  assert.match(oldPlane, /Math\.min\(1\.0, speed \/ 0\.4\)/, `${e.id}: flight: true is a plane`);
  assert.match(plane, /if \(throttle > 0\.0F && !flooded\) speed \+= 0\.025;/, `${e.id}: plane acceleration from the field`);
  // Lean: the entity smooths it on the client, the renderer rolls the model.
  assert.match(car, /public float mcedgeBank;/, `${e.id}: lean`);
  assert.match(carRenderer, /setupRotations\([\s\S]*?ZP\.rotationDegrees\(-/, `${e.id}: the renderer leans the model`);
  assert.ok(!/setupRotations/.test(jeepRenderer), `${e.id}: no lean when the field is 0`);
  // Other ridable mobs keep the old path.
  assert.ok(!/mcedgeDrive|mcedgeSpeed/.test(horse), `${e.id}: other ridable mobs are unchanged`);
  assert.match(horse, /public void travel\(/, `${e.id}: the horse still travels`);
  console.log(`${e.id}: generated code OK`);
}

// The km/h shown beside the speed field: 0.3 is about 13 blocks a second on the ground.
const groundBps = blocksPerSecond("attribute", SPEED);
assert.ok(groundBps > 12 && groundBps < 14, `ground speed ${groundBps}`);

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
    const wait = (ticks: number) => ({ op: "wait", ticks });
    const one = (id: string, tag: string) => `@e[type=${MOD}:${id},tag=${tag},limit=1]`;
    // A command's result is a whole number: positions are read in thousandths of a block, angles in hundredths of a degree.
    const scaleOf = (path: string) => (path.startsWith("Pos") ? 1000 : path.startsWith("Rotation") ? 100 : 1);
    const scaled = (expect: unknown, k: number): unknown => typeof expect === "number" ? expect * k
      : expect && typeof expect === "object" ? Object.fromEntries(Object.entries(expect).map(([m, v]) => [m, Math.round((v as number) * k)])) : expect;
    const get = (label: string, target: string, path: string, expect?: unknown) => command(label, `data get entity ${target} ${path} ${scaleOf(path)}`, scaled(expect, scaleOf(path)));
    const pos = (label: string, target: string) => [0, 1, 2].map((i) => get(`${label} [${i}]`, target, `Pos[${i}]`));
    const input = (label: string, player: string, keys: Record<string, boolean>, yaw: number, pitch = 0) => ({ label, op: "input", player, ...keys, yaw, pitch });
    const board = (label: string, player: string, id: string, at: number[]) => ({ label, op: "useEntity", player, target: { type: `${MOD}:${id}`, pos: at, radius: 2 } });
    const summon = (id: string, tag: string, at: number[], yaw = 0) => command(`summon the ${tag}`, `summon ${MOD}:${id} ${at.join(" ")} {Rotation:[${yaw}f,0f],Tags:["${tag}"]}`);
    const player = (name: string, at: number[]) => ({ op: "player", name, pos: at, rider: true });
    const car = one("car", "car");
    const jeep = one("jeep", "jeep");
    const boat = one("boat", "boat");
    const shore = one("boat", "shore");
    const wet = one("car", "wet");
    const plane = one("plane", "plane");
    const steps = [
      { op: "command", command: "difficulty peaceful" },
      { op: "command", command: "forceload add -32 -32 95 191" },
      wait(100),
      // A stone floor at y 99 from x -24 to 88, z -24 to 184, air above; a pool (water from y 96 to 99) at x 30..50.
      // The world is random: sand and gravel over the cleared air would fall in for many ticks and land on the runway (a
      // block there keeps the plane on the ground, Q430). A barrier ceiling holds them up, over the plane's climb (y 119).
      command("ceiling", "fill -24 128 -24 88 128 184 minecraft:barrier"),
      ...Array.from({ length: 28 }, (_, i) => command("clear the air", `fill -24 ${100 + i} -24 88 ${100 + i} 184 minecraft:air`)),
      command("floor", "fill -24 99 -24 88 99 184 minecraft:stone"),
      command("pool floor", "fill 28 95 -12 52 95 40 minecraft:stone"),
      command("pool", "fill 30 96 -10 50 99 38 minecraft:water"),
      // ---- Land, keys steering (car): fuel by right click, acceleration, top speed, no turn while standing.
      summon("car", "car", [0.5, 100, 0.5]),
      player("Dev", [2.5, 100, 0.5]),
      { op: "give", player: "Dev", item: "minecraft:coal", count: 4, hold: true },
      board("Dev loads coal", "Dev", "car", [0.5, 100, 0.5]),
      get("fuel loaded", car, "RideFuel", 1200),
      { op: "give", player: "Dev", item: "minecraft:stick", count: 1, hold: true },
      board("Dev gets in", "Dev", "car", [0.5, 100, 0.5]),
      wait(5),
      input("Dev turns right standing", "Dev", { right: true }, 0),
      wait(10),
      get("a standing car does not turn", car, "Rotation[0]", { min: -0.01, max: 0.01 }),
      input("Dev holds forward and looks aside", "Dev", { forward: true }, 90),
      wait(5),
      ...pos("after 5 ticks", car),
      wait(35),
      ...pos("after 40 ticks", car),
      wait(20),
      ...pos("after 60 ticks", car),
      get("keys steering ignores the look", car, "Rotation[0]", { min: -0.01, max: 0.01 }),
      get("fuel burnt while driving", car, "RideFuel", { max: 1199 }),
      // Keys steering at full speed: right turns the yaw up by at most 8 degrees a tick.
      input("Dev holds forward and right", "Dev", { forward: true, right: true }, 0),
      wait(5),
      get("turned right", car, "Rotation[0]", { min: 20, max: 41 }),
      // Brake, then reverse.
      ...pos("brake start", car),
      input("Dev brakes", "Dev", { backward: true }, 0),
      wait(20),
      ...pos("braked", car),
      wait(30),
      ...pos("reversing", car),
      wait(20),
      ...pos("reversing + 20", car),
      get("yaw while reversing", car, "Rotation[0]"),
      input("Dev lets go", "Dev", {}, 0),
      // ---- Land, look steering (jeep): no turn while standing, toward the look while driving.
      summon("jeep", "jeep", [-10.5, 100, 0.5]),
      player("Jo", [-8.5, 100, 0.5]),
      board("Jo gets in", "Jo", "jeep", [-10.5, 100, 0.5]),
      wait(5),
      input("Jo looks right standing", "Jo", {}, 60),
      wait(10),
      get("a standing jeep does not turn", jeep, "Rotation[0]", { min: -0.01, max: 0.01 }),
      input("Jo drives looking right", "Jo", { forward: true }, 60),
      wait(40),
      get("the jeep turned toward the look", jeep, "Rotation[0]", { min: 59, max: 61 }),
      input("Jo lets go", "Jo", {}, 60),
      // ---- Flooded engine: a fuelled car in 4 blocks of water does not move and burns nothing.
      summon("car", "wet", [40.5, 96, 30.5]),
      player("Diver", [40.5, 96, 32.5]),
      { op: "give", player: "Diver", item: "minecraft:coal", count: 1, hold: true },
      board("Diver loads coal", "Diver", "car", [40.5, 96, 30.5]),
      { op: "give", player: "Diver", item: "minecraft:stick", count: 1, hold: true },
      board("Diver gets in", "Diver", "car", [40.5, 96, 30.5]),
      wait(20),
      ...pos("wet car before", wet),
      input("Diver holds forward", "Diver", { forward: true }, 0),
      { label: "flooded for 2 s", op: "wait", ticks: 40 },
      ...pos("wet car after", wet),
      get("no fuel used under water", wet, "RideFuel", 1200),
      input("Diver lets go", "Diver", {}, 0),
      // ---- Boat: floats up to the surface (water top at y 100), moves on water, not on land.
      summon("boat", "boat", [40.5, 97, 0.5]),
      wait(80),
      get("the boat floats at the surface", boat, "Pos[1]", { min: 99.5, max: 99.95 }),
      player("Sailor", [42.5, 100, 0.5]),
      board("Sailor gets in", "Sailor", "boat", [40.5, 99.7, 0.5]),
      wait(5),
      ...pos("boat start", boat),
      input("Sailor holds forward", "Sailor", { forward: true }, 0),
      wait(60),
      ...pos("boat after 60 ticks", boat),
      get("still afloat", boat, "Pos[1]", { min: 99.4, max: 100.1 }),
      // `execute on` is not in 1.16.5; there the boat having sailed shows the driver stayed.
      ...(engine === "forge-1.16.5" ? [] : [command("the sailor still rides", `execute as ${boat} on passengers if entity @s`, 1)]),
      input("Sailor lets go", "Sailor", {}, 0),
      summon("boat", "shore", [10.5, 100, -10.5]),
      player("Walker", [12.5, 100, -10.5]),
      board("Walker gets in", "Walker", "boat", [10.5, 100, -10.5]),
      wait(5),
      input("Walker holds forward", "Walker", { forward: true }, 0),
      wait(40),
      get("a boat on land stays", shore, "Pos[2]", { min: -10.6, max: -10.4 }),
      input("Walker lets go", "Walker", {}, 0),
      // ---- Plane: no pivoting on the ground, take-off, turning in the air.
      summon("plane", "plane", [70.5, 100, 0.5]),
      get("plane yaw at summon", plane, "Rotation[0]"),
      player("Pilot", [72.5, 100, 0.5]),
      // Q422: the pilot boards a plane that has not ticked yet (not on the ground yet) while looking aside.
      input("Pilot looks aside before boarding", "Pilot", {}, 90),
      board("Pilot gets in", "Pilot", "plane", [70.5, 100, 0.5]),
      get("the fresh plane is not on the ground yet", plane, "OnGround"),
      wait(5),
      get("plane yaw before the look", plane, "Rotation[0]"),
      input("Pilot looks aside on the ground", "Pilot", {}, 90),
      wait(20),
      get("a standing plane does not pivot", plane, "Rotation[0]"),
      input("Pilot opens the throttle", "Pilot", { forward: true }, 0),
      wait(60),
      input("Pilot pulls up", "Pilot", { forward: true }, 0, -25),
      wait(30),
      get("the plane climbed", plane, "Pos[1]", { min: 104 }),
      input("Pilot turns right in the air", "Pilot", { forward: true }, 90, -10),
      wait(5),
      get("turned at the full rate in the air", plane, "Rotation[0]", { min: 30, max: 51 }),
      input("Pilot lets go", "Pilot", {}, 90),
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q409 vehicle driving", steps }, timeoutSeconds: 1200 });
    await mcp.close();
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}${s.messages ? ` messages ${JSON.stringify(s.messages)}` : ""}`);
    const value = (label: string) => result.steps.find((s: any) => s.label === label)?.value;
    const vec = (label: string): number[] => [0, 1, 2].map((i) => {
      const v = value(`${label} [${i}]`);
      assert.equal(typeof v, "number", `${engine}: ${label} [${i}]: a position, got ${v}`);
      return v / 1000;
    });
    const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[2] - b[2]);
    // Acceleration: slow at first, then the top speed (blocks a tick) the km/h readout shows.
    const top = blocksPerSecond("attribute", SPEED) / 20;
    const at5 = vec("after 5 ticks"), at40 = vec("after 40 ticks"), at60 = vec("after 60 ticks");
    const start = [0.5, 100, 0.5];
    const cruise = dist(at40, at60) / 20;
    console.log(`  ${engine} car: ${dist(start, at5).toFixed(2)} blocks in 5 ticks, cruise ${(cruise * 20).toFixed(2)} b/s (readout ${(top * 20).toFixed(2)} b/s)`);
    assert.ok(dist(start, at5) < top * 5 * 0.6, `${engine}: the car speeds up gradually (${dist(start, at5)} in 5 ticks)`);
    assert.ok(Math.abs(cruise - top) / top < 0.12, `${engine}: top speed ${cruise * 20} b/s vs the readout ${top * 20}`);
    assert.ok(Math.abs(at60[0] - start[0]) < 0.05, `${engine}: no sideways drift (x ${at60[0]})`);
    // Braking over a second covers about half the distance of a second at full speed; then backward at half the top speed.
    const braking = dist(vec("brake start"), vec("braked"));
    console.log(`  ${engine} car: ${braking.toFixed(2)} blocks while braking for 20 ticks (full speed: ${(top * 20).toFixed(2)})`);
    assert.ok(braking > top * 20 * 0.35 && braking < top * 20 * 0.7, `${engine}: braked over a second (${braking} blocks)`);
    const rev = vec("reversing"), rev20 = vec("reversing + 20");
    const yawRad = (Number(value("yaw while reversing")) / 100) * Math.PI / 180;
    assert.ok((rev20[0] - rev[0]) * -Math.sin(yawRad) + (rev20[2] - rev[2]) * Math.cos(yawRad) < 0, `${engine}: the car drives backward`);
    const back = dist(rev, rev20) / 20;
    assert.ok(back > top * 0.35 && back < top * 0.6, `${engine}: reverse speed ${back * 20} b/s vs half of ${top * 20}`);
    // A plane standing on the ground keeps its heading while the pilot looks aside.
    const planeYaw = ["plane yaw at summon", "plane yaw before the look", "a standing plane does not pivot"].map((l) => Number(value(l)) / 100);
    console.log(`  ${engine} plane yaw: ${planeYaw.join(" -> ")}`);
    assert.ok(Math.abs(planeYaw[2] - planeYaw[1]) < 0.02, `${engine}: a standing plane pivoted (${planeYaw})`);
    assert.ok(Math.abs(planeYaw[1] - planeYaw[0]) < 0.02, `${engine}: a freshly summoned plane pivoted toward its pilot (${planeYaw}) (Q422)`);
    // Flooded: no move.
    assert.ok(dist(vec("wet car before"), vec("wet car after")) < 0.3, `${engine}: a flooded car does not drive`);
    // The driver is told (the probe captures action-bar messages on every engine, Q423).
    assert.match(JSON.stringify(result.steps.find((s: any) => s.label === "flooded for 2 s")?.messages ?? {}), /vehicle\.drives\.flooded/, `${engine}: the driver is told the engine is flooded`);
    // Boat: about 10 blocks a second after a second of speeding up.
    const sailed = dist(vec("boat start"), vec("boat after 60 ticks"));
    console.log(`  ${engine} boat: ${sailed.toFixed(2)} blocks in 60 ticks`);
    assert.ok(sailed > 18 && sailed < 30, `${engine}: the boat sailed ${sailed} blocks in 3 s`);
    const errors = (result.steps ?? []).filter((s: any) => s.error && s.label !== "clear the air");
    assert.ok(!result.fatal && result.failed === 0 && !errors.length, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`q409-vehicle-drive-check OK (${dir})`);
