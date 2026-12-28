// Q439 + Q440: a comparator reads the stored energy of a block (`energyComparatorPower`, block_analog_output), and a
// block state override can make the block glow or not (`states.emissive`), on all 5 engines.
// Generated code and resources on every engine (no Gradle):
//  - `energyComparatorPower` makes the block an analog output whose signal is the block entity's `energyComparatorSignal()`
//    (0 empty .. 15 full); it wins over the item fill level of a block that has both; without it an energy block gives none;
//    a block with items only keeps the container signal; the signal is sent to neighbours when it changes;
//  - the glow predicate of a block with state overrides reads the state (`is(state, "lit", "true")`): "on"/"off" rows
//    decide, "inherit" keeps the block's own setting; the lit and unlit states have their own blockstate entry and model
//    (own texture), the unlit one is the block's own.
// `--run [engine...]` also builds the mod (Gradle) and runs a scenario on a headless dedicated server per engine:
//  - a comparator next to an energy block reads 0, 8 (500 of 1000), 15 and 0 again as energy comes and goes, with no tick
//    procedure; the same with items in the block (energy wins), items only (container signal), energy without the field
//    (no signal);
//  - the generated emissive predicate of the lit and unlit block states, asked on the server (a game client is not run:
//    that the client draws the lit state at full brightness is not verified).
// usage: node tools/codegen-test/q439-comparator-glow-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { generatedBlocks } from "../../src/procedures/analyze.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "analog";
const dir = makeTempDir("mcedge-q439-");
const pkg = "dev.mcedge.analog";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Analog", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q439", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/plain.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
// A second texture for the lit state: any other PNG of the examples.
writeFileSync(join(dir, "textures/lit.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));

const energy = { texture: "textures/plain.png", hasEnergyStorage: true, energyCapacity: 1000, energyInitial: 0, energyMaxReceive: 1000, energyMaxExtract: 1000 };
write("block", "cell", { ...energy, name: "Cell", energyComparatorPower: true });
write("block", "both", { ...energy, name: "Both", energyComparatorPower: true, hasInventory: true, inventorySize: 1, inventoryStackSize: 64, inventoryComparatorPower: true });
write("block", "plain", { ...energy, name: "Plain" });
write("block", "crate", { texture: "textures/plain.png", name: "Crate", hasInventory: true, inventorySize: 1, inventoryStackSize: 64, inventoryComparatorPower: true });
const lit = { name: "Lamp", texture: "textures/plain.png", customProperties: [{ name: "lit", type: "logic", value: "false" }] };
write("block", "lamp", { ...lit, states: [{ stateMap: { lit: "true" }, texture: "textures/lit.png", emissive: "on" }] });
write("block", "glower", { ...lit, name: "Glower", emissiveRendering: true, states: [{ stateMap: { lit: "true" }, texture: "textures/lit.png", emissive: "inherit" }, { stateMap: { lit: "false" }, texture: "textures/plain.png", emissive: "off" }] });
write("block", "dull", { ...lit, name: "Dull", states: [{ stateMap: { lit: "true" }, texture: "textures/lit.png" }] });

// ---- Procedures: fixed positions, the scenario calls them.
const CELL = [10, 101, 0], BOTH = [10, 101, 3], PLAIN = [10, 101, 6], CRATE = [10, 101, 9];
const xyz = (p: number[]) => ({ x: p[0], y: p[1], z: p[2] });
const proc = (id: string, returnType: string, blocks: unknown[]) =>
  write("procedure", id, { title: id, returnType, program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
const give = (id: string, p: number[], amount: number) => proc(id, "none", [{ block: "block_energy_receive", inputs: { ...xyz(p), amount } }]);
give("cell_half", CELL, 500);
give("cell_fill", CELL, 600);
give("cell_drain", CELL, -1000);
give("cell_one", CELL, 1);
give("both_half", BOTH, 500);
give("plain_fill", PLAIN, 1000);
proc("both_items", "none", [{ block: "block_set_slot_item", inputs: { ...xyz(BOTH), slot: 0, itemstack: { block: "item_stack", fields: { item: "minecraft:stone" }, inputs: { count: 64 } } } }]);
proc("crate_items", "none", [{ block: "block_set_slot_item", inputs: { ...xyz(CRATE), slot: 0, itemstack: { block: "item_stack", fields: { item: "minecraft:stone" }, inputs: { count: 64 } } } }]);
proc("read_cell", "string", [{ block: "return_text", inputs: { value: { block: "text_from_number", inputs: { value: { block: "block_analog_output", inputs: xyz(CELL) } } } } }]);
// The emissive predicate of the lit and unlit state of each lamp, from the game (the code differs per version).
const GLOW_AT = [[10, 101, 12], [10, 101, 14], [10, 101, 16], [10, 101, 18], [10, 101, 20], [10, 101, 22]];
const glowCode = (call: (p: string) => string, pos: string) => `StringBuilder s = new StringBuilder();
int[][] at = {${GLOW_AT.map((p) => `{${p.join(", ")}}`).join(", ")}};
for (int[] a : at) {
  ${pos} p = new ${pos}(a[0], a[1], a[2]);
  s.append(${call("p")}).append(' ');
}
return s.toString().trim();`;
// 1.16.5: the state's emissive test is its `emissiveRendering` predicate field (AbstractBlockState.emissiveRendering,
// field_235712_p_ in srg_to_official_1.16.5.tsrg); the version has no state method of that name at runtime (a direct
// state.emissiveRendering(world, pos) call threw NoSuchMethodError), so the predicate is read from the field.
const legacyGlow = `try {
  java.lang.reflect.Field field = net.minecraft.block.AbstractBlock.AbstractBlockState.class.getDeclaredField("emissiveRendering");
  field.setAccessible(true);
  StringBuilder s = new StringBuilder();
  int[][] at = {${GLOW_AT.map((p) => `{${p.join(", ")}}`).join(", ")}};
  for (int[] a : at) {
    net.minecraft.util.math.BlockPos p = new net.minecraft.util.math.BlockPos(a[0], a[1], a[2]);
    net.minecraft.block.BlockState state = world.getBlockState(p);
    s.append(((net.minecraft.block.AbstractBlock.IPositionPredicate) field.get(state)).test(state, world, p)).append(' ');
  }
  return s.toString().trim();
} catch (Exception e) {
  return "error " + e;
}`;
proc("read_glow", "string", [
  { block: "java_code", fields: { gen: "1.16.5", deps: "world", imports: "", code: legacyGlow } },
  { block: "java_code", fields: { gen: "1.21.1", deps: "world", imports: "", code: glowCode((p) => `world.getBlockState(${p}).emissiveRendering(world, ${p})`, "net.minecraft.core.BlockPos") } },
  { block: "java_code", fields: { gen: "1.21.5", deps: "world", imports: "", code: glowCode((p) => `world.getBlockState(${p}).emissiveRendering(world, ${p})`, "net.minecraft.core.BlockPos") } },
  { block: "java_code", fields: { gen: "26.3", deps: "world", imports: "", code: glowCode((p) => `world.getBlockState(${p}).emissiveRendering()`, "net.minecraft.core.BlockPos") } },
]);

// ---- Generated code and resources
const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const legacy = e.minecraft === "1.16.5";
  const gen = legacy ? "1.16.5" : e.minecraft === "26.3" ? "26.3" : "1.21.5";
  assert.ok(generatedBlocks(gen, e.loader as "forge" | "neoforge" | "fabric").has("block_analog_output"), `${e.id}: block_analog_output is generated`);
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  assert.doesNotMatch(out.stdout + out.stderr, /block\/(cell|both|plain|crate|lamp|glower|dull)|block_analog_output/, `${e.id}: no warning about the blocks`);
  const root = join(dir, "out", e.id);
  const read = (path: string) => readFileSync(join(root, base, path), "utf8");
  const block = (id: string) => read(`block/${id[0].toUpperCase()}${id.slice(1)}Block.java`);
  const entity = (id: string) => read(`block/entity/${id[0].toUpperCase()}${id.slice(1)}BlockEntity.java`);
  // Energy comparator: the signal of the block entity, sent to the neighbours when it changes.
  for (const id of ["cell", "both"]) {
    const b = block(id), be = entity(id);
    assert.match(b, /boolean hasAnalogOutputSignal\(/, `${e.id}: ${id} is an analog output`);
    assert.match(b, /\.energyComparatorSignal\(\) : 0;/, `${e.id}: ${id} reads the energy signal`);
    assert.ok(!b.includes("getRedstoneSignalFromBlockEntity"), `${e.id}: ${id}: energy wins over the item fill level`);
    assert.match(be, /public int energyComparatorSignal\(\) \{\s*long amount = [^;]+;\s*long capacity = [^;]+;\s*return amount <= 0 \|\| capacity <= 0 \? 0 : \(int\) Math\.min\(15L, 1L \+ amount \* 14L \/ capacity\);/, `${e.id}: ${id} computes the signal`);
    assert.match(be, /updateNeighbourForOutputSignal\(this\.worldPosition, this\.getBlockState\(\)\.getBlock\(\)\)/, `${e.id}: ${id} tells the comparators when the signal changes`);
  }
  assert.ok(!block("plain").includes("hasAnalogOutputSignal") && !entity("plain").includes("energyComparatorSignal"), `${e.id}: no comparator without the field`);
  assert.match(block("crate"), /getRedstoneSignalFromBlockEntity/, `${e.id}: items only keep the container signal`);
  assert.ok(!entity("crate").includes("energyComparatorSignal"), `${e.id}: items only have no energy signal`);
  assert.match(read("procedures/ProcedureHelpers.java"), /static double analogOutput\([\w.]+ world, double x, double y, double z\)/, `${e.id}: analogOutput helper`);
  assert.match(read("procedures/ReadCellProcedure.java"), /ProcedureHelpers\.analogOutput\(world, 10\.0, 101\.0, 0\.0\)/, `${e.id}: block_analog_output calls it`);
  // Glow per state: the predicate reads the state.
  const head = legacy ? "(state, w, p)" : e.minecraft === "26.3" ? "state" : "(state, w, p)";
  const glows = (id: string, predicate: string) => block(id).includes(`.emissiveRendering(${head} -> ${predicate})`);
  assert.ok(glows("lamp", 'is(state, "lit", "true") ? true : false'), `${e.id}: lamp glows only when lit`);
  assert.ok(glows("glower", 'is(state, "lit", "true") ? true : is(state, "lit", "false") ? false : true'), `${e.id}: glower: inherits when lit, off when unlit`);
  assert.ok(!block("dull").includes(".emissiveRendering("), `${e.id}: no glow, no predicate`);
  assert.match(block("lamp"), /private static boolean is\(/, `${e.id}: the state helper is there`);
  // Resources: the lit and unlit states have their own blockstate entry and model.
  const res = (path: string) => JSON.parse(readFileSync(join(root, "src/main/resources/assets", MOD, path), "utf8"));
  const state = res("blockstates/lamp.json");
  const variants = state.variants as Record<string, { model: string }>;
  assert.equal(variants["lit=true"]?.model, `${MOD}:block/lamp_state0`, `${e.id}: lit state model`);
  assert.equal(variants["lit=false"]?.model, `${MOD}:block/lamp`, `${e.id}: unlit state is the block's own model`);
  const litModel = JSON.stringify(res("models/block/lamp_state0.json")), plainModel = JSON.stringify(res("models/block/lamp.json"));
  assert.notEqual(litModel, plainModel, `${e.id}: the two models differ`);
  assert.ok(litModel.includes("lamp_state0") && !plainModel.includes("lamp_state0"), `${e.id}: the lit model has its own texture`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const place = (label: string, p: number[], block: string) => ({ op: "command", label, command: `setblock ${p.join(" ")} ${block}` });
    // A comparator east of the block reads it (a comparator takes its input from the side it faces: west).
    const comparator = (name: string, p: number[]) => place(`comparator by ${name}`, [p[0] + 1, p[1], p[2]], "minecraft:comparator[facing=west]");
    const signal = (label: string, p: number[], expect: number) => ({ op: "command", label, command: `data get block ${p[0] + 1} ${p[1]} ${p[2]} OutputSignal`, expect });
    const call = (label: string, procedure: string, expect?: string) => ({ op: "call", label, procedure, ...(expect === undefined ? {} : { expect }) });
    const wait = { op: "wait", ticks: 10 };
    const steps = [
      { op: "command", command: "forceload add 0 0 40 40" },
      { op: "wait", ticks: 20 },
      { op: "command", command: "fill 8 100 -2 14 100 24 minecraft:stone" },
      { op: "command", command: "fill 8 101 -2 14 105 24 minecraft:air" },
      place("cell", CELL, `${MOD}:cell`), place("both", BOTH, `${MOD}:both`), place("plain", PLAIN, `${MOD}:plain`), place("crate", CRATE, `${MOD}:crate`),
      comparator("cell", CELL), comparator("both", BOTH), comparator("plain", PLAIN), comparator("crate", CRATE),
      wait,
      signal("cell empty", CELL, 0),
      call("1 of 1000 stored", "cell_one"), wait, signal("cell nearly empty", CELL, 1),
      call("500 of 1000 stored", "cell_half"), wait, signal("cell half full", CELL, 8),
      call("the procedure block reads the same", "read_cell", "8"),
      call("filled up", "cell_fill"), wait, signal("cell full", CELL, 15),
      call("drained", "cell_drain"), wait, signal("cell drained", CELL, 0),
      // Energy and items: a full stack would give 15 as an item signal; the energy wins.
      call("items in the block with energy", "both_items"), wait, signal("items, no energy: energy wins", BOTH, 0),
      call("500 of 1000 stored with items", "both_half"), wait, signal("items, half energy", BOTH, 8),
      call("full energy block without the field", "plain_fill"), wait, signal("no field, no signal", PLAIN, 0),
      call("a full stack in the crate", "crate_items"), wait, signal("items only: container signal", CRATE, 15),
      // Glow per state, from the game's own predicate.
      place("lamp lit", GLOW_AT[0], `${MOD}:lamp[lit=true]`), place("lamp unlit", GLOW_AT[1], `${MOD}:lamp[lit=false]`),
      place("glower lit", GLOW_AT[2], `${MOD}:glower[lit=true]`), place("glower unlit", GLOW_AT[3], `${MOD}:glower[lit=false]`),
      place("dull lit", GLOW_AT[4], `${MOD}:dull[lit=true]`), place("dull unlit", GLOW_AT[5], `${MOD}:dull[lit=false]`),
      call("emissive predicate of the states", "read_glow", "true false true false false false"),
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q439 comparator and glow", steps }, timeoutSeconds: 1200 });
    await mcp.close();
    // The server log outlives the temp project (next to the worktree) for a failed run.
    if (result.log && existsSync(result.log)) copyFileSync(result.log, join(ROOT, "..", `q439-${engine}-server.log`));
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    assert.ok(!result.fatal && result.failed === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`q439-comparator-glow-check OK (${dir})`);
