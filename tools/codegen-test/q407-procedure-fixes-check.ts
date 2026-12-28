// Q407: procedure and overlay fixes found by the vehicle mod. Generated code on all 5 engines (no Gradle):
//  G32  a java_code block inside run_on_server carries its declared dependencies into the segment's method;
//  G17  a server-home tick procedure with server-only blocks returns at once on a client world;
//  G33  an overlay state_image with a numeric state procedure has `mc` in its static state method;
//  G7   entity_harvest_crops / entity_plant_seeds generate their helpers.
// `--run [engine...]` also runs a scenario on a headless dedicated server per engine (heavy: Gradle + server): a cart with a
// bound inventory harvests the ripe wheat in front of it (not the unripe, not behind it, not beside it), sends the loot to its
// own inventory, and sows the seeds back on the freed farmland; turned by 90 degrees it works the cells in front of its new side.
// usage: node tools/codegen-test/q407-procedure-fixes-check.ts [--run neoforge-26.3 fabric-1.21.5]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "farmq";
const dir = makeTempDir("mcedge-q407-");
const pkg = "dev.mcedge.farmq";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Farm Q", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q407", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
for (const name of ["cart", "gauge"]) writeFileSync(join(dir, `textures/${name}.png`), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
const entity = { block: "dep_entity", fields: { dep: "entity" } };
const program = (blocks: unknown[], variables: unknown[] = []) => ({ format: 1, variables, stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] });

// G7 + G17: the cart's tick. It harvests into its own inventory (no replant) and sows from it.
write("procedure", "farm_tick", { title: "Farm tick", returnType: "none", program: program([
  { block: "entity_harvest_crops", fields: { replant: false, collect: "inventory", tag: "minecraft:crops", property: "age" }, inputs: { entity, forward: 1, width: 3, depth: 1 } },
  { block: "entity_plant_seeds", fields: { from: "inventory", item: "" }, inputs: { entity, forward: 1, width: 3, depth: 1 } },
]) });
// The rider-collecting variants only have to generate.
write("procedure", "rider_tick", { title: "Rider tick", returnType: "none", program: program([
  { block: "entity_harvest_crops", fields: { replant: true, collect: "rider", tag: "minecraft:crops", property: "age" }, inputs: { entity, forward: 2, width: 5, depth: 2 } },
  { block: "entity_harvest_crops", fields: { replant: true, collect: "ground", tag: "minecraft:crops", property: "age" }, inputs: { entity, forward: 2, width: 5, depth: 2 } },
  { block: "entity_plant_seeds", fields: { from: "rider", item: "minecraft:wheat_seeds" }, inputs: { entity, forward: -2, width: 3, depth: 1 } },
]) });
// G32: a client procedure (key press) whose only server block is java_code that reads `entity`.
const javaLine = (gen: string) => ({ block: "java_code", fields: { code: `System.out.println("seat for " + entity);`, deps: "entity", imports: "", gen, loader: "any" } });
write("procedure", "seat_switch", { title: "Seat switch", returnType: "none", program: program([{ block: "run_on_server", inputs: { do: ["1.16.5", "1.21.1", "1.21.5", "26.3"].map(javaLine) } }]) });
write("key_binding", "seat_key", { triggerKey: "G", keyBindingName: "Switch seat", keyBindingCategoryKey: "misc", onKeyPressed: "seat_switch" });
// G33: a gauge of three pictures driven by one number.
write("procedure", "gauge_step", { title: "Gauge step", returnType: "number", program: program([
  { block: "return_number", inputs: { value: { block: "entity_air", inputs: { entity } } } },
]) });
write("overlay", "gauge_hud", { overlayTarget: "Ingame", displayCondition: "", components: [
  { kind: "state_image", name: "gauge", x: 4, y: 4, width: 16, height: 16, stateProcedure: "gauge_step", stateValue: "percent", states: [{ image: "textures/gauge.png" }, { image: "textures/gauge.png" }, { image: "textures/gauge.png" }] },
] });
const slots = Array.from({ length: 9 }, (_, id) => ({ kind: "slot", x: 8 + 18 * id, y: 20, id }));
write("gui", "cart_gui", { title: "Cart", type: 1, width: 176, height: 166, components: slots });
write("living_entity", "farm_cart", {
  mobName: "Farm Cart", mobModelTexture: "textures/cart.png", spawnThisMob: false, doesDespawnWhenIdle: false, ridable: true,
  guiBoundTo: "cart_gui", inventorySize: 9, inventoryStackSize: 64, onMobTickUpdate: "farm_tick",
});
write("living_entity", "rider_cart", { mobName: "Rider Cart", mobModelTexture: "textures/cart.png", spawnThisMob: false, ridable: true, onMobTickUpdate: "rider_tick" });

const findFile = (root: string, suffix: string): string => {
  const hit = (function walk(d: string): string | undefined {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, f.name);
      if (f.isDirectory()) { const r = walk(p); if (r) return r; } else if (f.name.endsWith(suffix)) return p;
    }
  })(root);
  assert.ok(hit, `no ${suffix} under ${root}`);
  return hit;
};
const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const read = (path: string) => readFileSync(join(dir, "out", e.id, base, path), "utf8");
  // G32: the server method has the entity parameter, and the packet carries it.
  const seat = read("procedures/SeatSwitchProcedure.java");
  assert.match(seat, /public static void segment1\([^)]*Entity entity\)/, `${e.id}: G32 the server method of the segment has the entity parameter`);
  assert.match(seat, /System\.out\.println\("seat for " \+ entity\)/, `${e.id}: G32 the Java block is in it`);
  assert.match(read("procedures/FarmqModNetwork.java"), /SeatSwitchProcedureS1[\s\S]{0,300}entity/, `${e.id}: G32 the packet carries the entity`);
  // G17: a client world returns before any block runs (by the world dependency a server block gives).
  const tick = read("procedures/FarmTickProcedure.java");
  assert.match(tick, /if \(world == null \|\| entity == null\) return;\s*if \(world\.isClientSide\(\)\) return;\s*ProcedureHelpers\.harvestCrops/, `${e.id}: G17 the tick procedure returns on a client world`);
  assert.match(read("procedures/RiderTickProcedure.java"), /if \(world\.isClientSide\(\)\) return;\s*ProcedureHelpers\.harvestCrops/, `${e.id}: G17 the second tick procedure too`);
  assert.doesNotMatch(read("procedures/GaugeStepProcedure.java"), /isClientSide/, `${e.id}: G17 a procedure that returns a value is not guarded`);
  // G33: the static state method declares `mc` before the procedure call reads it.
  const overlays = readFileSync(findFile(join(dir, "out", e.id, base), "Overlays.java"), "utf8");
  assert.match(overlays, /private static int gauge_hud\d+State\(\) \{\s*net\.minecraft\.client\.Minecraft mc = net\.minecraft\.client\.Minecraft\.getInstance\(\);\s*long now/, `${e.id}: G33 the state method has mc`);
  assert.match(overlays, /GaugeStepProcedure\.execute\(mc\.player\)/, `${e.id}: G33 the numeric state procedure is called`);
  // G7: the helpers.
  const helpers = read("procedures/ProcedureHelpers.java");
  for (const name of ["frontCells", "harvestCrops", "plantSeeds", "storeStack", "ownItems", "riderPlayer"]) assert.match(helpers, new RegExp(`static [\\w.<>]+ ${name}\\(`), `${e.id}: helper ${name}`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const cart = (n: number) => `@e[type=${MOD}:farm_cart,tag=c${n},limit=1]`;
    const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
    const wait = (ticks: number) => ({ op: "wait", ticks });
    const crop = (x: number, z: number, age: number) => command(`wheat age ${age} at ${x} ${z}`, `setblock ${x} 101 ${z} minecraft:wheat[age=${age}]`);
    const isCrop = (label: string, x: number, z: number, age: number) => command(label, `execute if block ${x} 101 ${z} minecraft:wheat[age=${age}]`, 1);
    const steps = [
      { op: "command", command: "forceload add 0 0 40 40" },
      // Random ticks would grow a replanted seed to age 1 before the check reads it (flaked on fabric-26.3).
      command("no crop growth", `gamerule ${engine.endsWith("26.3") ? "random_tick_speed" : "randomTickSpeed"} 0`),
      { op: "wait", ticks: 20 },
      // The same place in every world: a lit room in rock. Where the land reached y 101 the crops stood in the dark, where
      // wheat breaks and no seed can be sown (Q525).
      command("rock", "fill 0 95 0 40 110 40 minecraft:stone"),
      command("lamps", "fill 0 104 0 40 104 40 minecraft:glowstone"),
      command("room", "fill 0 101 0 40 103 40 minecraft:air"),
      wait(20),
      command("floor", "fill 0 100 0 40 100 40 minecraft:farmland[moisture=7]"),
      command("stone under the carts", "fill 4 100 4 4 100 4 minecraft:stone"),
      // Cart 1 stands at 4.5, 101, 4.5 facing south (+z): the cells 3..5, z 5 are in front of it.
      crop(3, 5, 7), crop(4, 5, 7), crop(5, 5, 3), crop(2, 5, 7), crop(4, 3, 7), crop(4, 7, 7),
      // Cart 2 at 14.5 facing west (-x, yaw 90): the cells x 13, z 13..15.
      crop(13, 13, 7), crop(13, 14, 7), crop(13, 15, 7), crop(15, 14, 7), crop(12, 14, 7),
      command("summon the cart facing south", `summon ${MOD}:farm_cart 4.5 101 4.5 {NoAI:1b,Tags:["c1"],Rotation:[0f,0f]}`),
      command("summon the cart facing west", `summon ${MOD}:farm_cart 14.5 101 14.5 {NoAI:1b,Tags:["c2"],Rotation:[90f,0f]}`),
      wait(60),
      isCrop("south: the ripe crop in front was harvested and its seed sown again", 3, 5, 0),
      isCrop("south: the second ripe crop likewise", 4, 5, 0),
      isCrop("south: the unripe crop stays", 5, 5, 3),
      isCrop("south: a ripe crop beside the area stays", 2, 5, 7),
      isCrop("south: a ripe crop behind stays", 4, 3, 7),
      isCrop("south: a ripe crop one row too far stays", 4, 7, 7),
      isCrop("west: the three cells in front of its side", 13, 13, 0),
      isCrop("west: middle", 13, 14, 0),
      isCrop("west: last", 13, 15, 0),
      isCrop("west: the cell behind it stays", 15, 14, 7),
      isCrop("west: the cell beside the area stays", 12, 14, 7),
      command("the cart collected wheat in its own inventory", `execute if data entity ${cart(1)} InventoryCustom.Items[{id:"minecraft:wheat"}]`, 1),
      command("the west cart too", `execute if data entity ${cart(2)} InventoryCustom.Items[{id:"minecraft:wheat"}]`, 1),
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q407 farming in front of a cart", steps }, timeoutSeconds: 900 });
    await mcp.close();
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    assert.ok(result.ok && result.failed === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`q407-procedure-fixes-check OK (${dir})`);
