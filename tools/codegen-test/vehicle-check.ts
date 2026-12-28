// Q369: a ridable living entity can be a vehicle: several seats with their own places, the misc category (stays in
// Peaceful, never despawns, no goals), fuel from its inventory or by right-click, and plane flight.
// Generated code on every engine (no Gradle). `--run [engine...]` also runs a scenario on a headless dedicated server
// per engine (heavy: Gradle + server): three riders, seat places, take-off with fuel, no thrust without it, the fuel burnt.
// usage: node tools/codegen-test/vehicle-check.ts [--run neoforge-26.3 fabric-1.21.5]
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

const MOD = "vehicles";
const dir = makeTempDir("mcedge-q369-");
const pkg = "dev.mcedge.vehicles";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Vehicles", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q369", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/mob.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
write("gui", "tank", { title: "Tank", type: 1, width: 176, height: 166, components: [{ kind: "slot", x: 8, y: 20, id: 0 }] });
const mob = { mobModelTexture: "textures/mob.png", mobModelName: "Cow", spawnThisMob: false, ridable: true, health: 40, modelWidth: 1, modelHeight: 1 };
const seats = [{ x: 0, y: 1, z: 1 }, { x: 0.75, y: 1, z: -1 }, { x: -0.75, y: 1, z: -1 }];
// hasAI false is what people set on a vehicle; it still has to move.
write("living_entity", "plane", { ...mob, mobName: "Plane", vehicle: true, hasAI: false, flight: true, flightSpeed: 20, stallSpeed: 8, seats, fuel: [{ item: "minecraft:coal", seconds: 30 }] });
write("living_entity", "car", { ...mob, mobName: "Car", vehicle: true, canControlForward: true, movementSpeed: 0.3, guiBoundTo: "tank", inventorySize: 1, fuel: [{ item: "#minecraft:coals", seconds: 5 }] });
write("living_entity", "old", { ...mob, mobName: "Old", canControlForward: true });

const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const read = (path: string) => readFileSync(join(dir, "out", e.id, base, path), "utf8");
  const plane = read("entity/PlaneLivingEntity.java");
  const car = read("entity/CarLivingEntity.java");
  const old = read("entity/OldLivingEntity.java");
  assert.match(plane, /getPassengers\(\)\.size\(\) < SEATS\.length/, `${e.id}: three seats`);
  assert.match(plane, /SEATS = \{new [\w.]+\(0, 1, 1\), new [\w.]+\(-0\.75, 1, -1\), new [\w.]+\(0\.75, 1, -1\)\}/, `${e.id}: seat places`);
  assert.match(plane, /extends [\w.]+\.(CreatureEntity|PathfinderMob)/, `${e.id}: a vehicle is no monster`);
  assert.ok(!/setNoAi\(true\)/.test(plane) && !/addGoal\(/.test(plane), `${e.id}: no goals, but it moves`);
  assert.match(plane, /setPersistenceRequired\(\)/, `${e.id}: a vehicle stays`);
  assert.match(plane, /throttle > 0\.0F && !flooded && this\.mcedgeFuel\(\)/, `${e.id}: thrust burns fuel (Q409)`);
  assert.match(plane, /if \(fuelTicks\(itemstack\) > 0\) \{/, `${e.id}: right-click loads fuel`);
  assert.match(car, /this\.inventory\.items\) \{\s*int ticks = /, `${e.id}: fuel comes from the inventory`);
  assert.ok(!/double lift = /.test(car) && /double lift = /.test(plane), `${e.id}: only planes fly`);
  assert.match(car, /else if \(throttle != 0\.0F && this\.mcedgeFuel\(\)\) speed = /, `${e.id}: a car without fuel gets no thrust (Q409)`);
  assert.ok(!/SEATS|rideFuel|void fly\(/.test(old), `${e.id}: other ridable mobs are unchanged`);
  const types = read("init/VehiclesModMobs.java");
  assert.match(types, /PlaneLivingEntity::new, [\w.]+\.MISC\)/, `${e.id}: misc category`);
  assert.match(types, /OldLivingEntity::new, [\w.]+\.MONSTER\)/, `${e.id}: other mobs keep their category`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
    const wait = (ticks: number) => ({ op: "wait", ticks });
    const plane = `@e[type=${MOD}:plane,limit=1]`;
    const car = `@e[type=${MOD}:car,limit=1]`;
    const click = (label: string, player: string, entity: string, x: number, z: number) => ({ label, op: "useEntity", player, target: { type: `${MOD}:${entity}`, pos: [x, 100, z], radius: 6 } });
    const position = (label: string, player: string, expect?: unknown) => ({ label, op: "read", what: "position", player, ...(expect === undefined ? {} : { expect }) });
    const get = (label: string, what: string, path: string, expect?: unknown) => command(label, `data get entity ${what} ${path}`, expect);
    const steps = [
      { op: "command", command: "difficulty peaceful" },
      { op: "command", command: "forceload add -16 -16 31 160" },
      wait(100),
      ...["Dev", "Two", "Three", "Four"].map((name, i) => ({ op: "player", name, pos: [-3 + i, 100, -4], rider: true })),
      // The world is random: the air over the runway is cleared; sand and gravel above would fall onto it (Q430, Q458), so a barrier
      // ceiling over the air holds them up (the plane climbs only a few blocks).
      command("ceiling", "fill -8 124 -16 8 124 150 minecraft:barrier"),
      ...[100, 108, 116].map((y) => command("clear the air", `fill -8 ${y} -16 8 ${y + 7} 150 minecraft:air`)),
      command("runway", "fill -8 99 -16 8 99 150 minecraft:stone"),
      // Facing south (yaw 0): its driver's seat is one block in front of its feet, at z 1.5.
      command("summon the plane", `summon ${MOD}:plane 0.5 100 0.5 {Rotation:[0.0f,0.0f]}`),
      command("summon the car", `summon ${MOD}:car 6.5 100 0.5`),
      wait(60),
      command("both stay in Peaceful", `execute if entity @e[type=${MOD}:plane]`, 1),
      // Fabric's fake player cannot ride: `rider` makes a server player on its fake connection there (Q409, Q424).
      ...[
        // Since Q406 a click boards the free seat nearest to the clicked point: Dev clicks the driver's seat.
        { ...click("Dev gets in", "Dev", "plane", 0.5, 0.5), at: [0.5, 101, 1.5] },
        click("Two gets in", "Two", "plane", 0.5, 0.5),
        click("Three gets in", "Three", "plane", 0.5, 0.5),
        click("Four finds it full", "Four", "plane", 0.5, 0.5),
        wait(5),
        position("the driver's seat", "Dev"),
        position("the right seat", "Two"),
        position("the left seat", "Three"),
        position("Four stays outside", "Four"),
        { label: "full throttle without fuel", op: "input", player: "Dev", forward: true, yaw: 0, pitch: -20 },
        wait(40),
        get("it stands still", plane, "Pos[2]", { max: 1 }),
      ],
      { op: "give", player: "Four", item: "minecraft:coal", count: 2, hold: true },
      click("Four loads a coal", "Four", "plane", 0.5, 0.5),
      { label: "one coal is left", op: "read", what: "count", player: "Four", item: "minecraft:coal", expect: 1 },
      get("the fuel of one coal", plane, "RideFuel", { min: 500, max: 600 }),
      command("the plane keeps its fuel when loaded again", `data merge entity ${plane} {CustomNameVisible:0b}`),
      get("still there", plane, "RideFuel", { min: 500, max: 600 }),
      ...[
        wait(80),
        get("it took off", plane, "Pos[1]", { min: 103 }),
        get("and went forward", plane, "Pos[2]", { min: 15 }),
        get("burning fuel", plane, "RideFuel", { max: 530 }),
        position("the driver flies along", "Dev"),
        { label: "look down, engine off", op: "input", player: "Dev", yaw: 0, pitch: 30 },
        wait(100),
        get("it came down", plane, "Pos[1]", { max: 101 }),
        // A click with fuel in hand would fill the car's tank instead (Q410), so Four boards empty-handed.
        command("Four puts the coal away", "clear Four minecraft:coal", 1),
        { label: "Four gets into the car", op: "useEntity", player: "Four", target: { type: `${MOD}:car`, pos: [6.5, 100, 0.5], radius: 4 } },
        { label: "drive without fuel", op: "input", player: "Four", forward: true, yaw: 0, pitch: 0 },
        wait(20),
        get("it stands", car, "Pos[2]", { max: 1 }),
        command("put a charcoal in its inventory", `data merge entity ${car} {InventoryCustom:{Items:[{Slot:0b,id:"minecraft:charcoal",${engine === "forge-1.16.5" ? "Count:1b" : "count:1"}}]}}`),
        wait(40),
        get("it drives", car, "Pos[2]", { min: 2 }),
        command("the charcoal was used", `execute unless data entity ${car} InventoryCustom.Items[0]`, 1),
      ],
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q369 vehicles", steps }, timeoutSeconds: 900 });
    await mcp.close();
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    {
      // The seats: one block in front of the plane's feet, and behind to its right (west of a plane facing south) and left.
      const at = (label: string) => (result.steps.find((s: any) => s.label === label).value as number[] | { x: number; y: number; z: number });
      const xz = (v: any) => Array.isArray(v) ? [v[0], v[2]] : [v.x, v.z];
      const [dx, dz] = xz(at("the driver's seat")), [rx, rz] = xz(at("the right seat")), [lx, lz] = xz(at("the left seat"));
      // Distances between the seats do not depend on the yaw the plane was summoned with.
      const dist = (a: number, b: number) => Math.round(Math.hypot(a, b) * 100) / 100;
      assert.equal(dist(rx - lx, rz - lz), 1.5, `${engine}: right and left seat are 1.5 apart`);
      assert.equal(dist(dx - rx, dz - rz), dist(0.75, 2), `${engine}: the driver sits 2 in front of the right seat`);
    }
    // Nothing to clear in an already empty place is an answer, not a failure.
    const errors = (result.steps ?? []).filter((s: any) => s.error && s.label !== "clear the air");
    assert.ok(!result.fatal && result.failed === 0 && !errors.length, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`vehicle-check OK (${dir})`);
