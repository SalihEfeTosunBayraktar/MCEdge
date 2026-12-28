// Q434: items and tools that store energy, on every engine.
// - fields hasEnergyStorage, energyCapacity, energyMaxReceive, energyMaxExtract, energyShowBar, energyBarColor on items and tools
//   (declared on all 5 engines), energyChargeSlot / energyChargeRate on blocks (a charging station);
// - the item energy capability of the engine (Forge CapabilityEnergy, NeoForge Capabilities.EnergyStorage.ITEM / Energy.ITEM,
//   Team Reborn EnergyStorage.ITEM) with the amount kept on the stack (NBT "Energy", a data component, Team Reborn's component);
// - a durability-style charge bar and a tooltip line (en and tr);
// - procedure blocks item_energy, item_energy_receive, item_energy_extract;
// - an energy block with an inventory slot charges the item in that slot through the same move as the Q401 transfer.
// Generated code on every engine (no Gradle). `--run [engine...]` also builds the mod (Gradle) and runs two scenarios per engine
// on a headless dedicated server (no game client), the second after a restart of the same world: the item receives and gives
// energy within its limits, the bar value follows, the charging station fills an empty item and loses what the item got, and
// the amounts survive the save and the restart.
// usage: node tools/codegen-test/q434-item-energy-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { engineCoverage } from "../../src/engines/coverage.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "cellq";
const dir = makeTempDir("mcedge-q434-");
const pkg = "dev.mcedge.cellq";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Cell Q", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q434", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/p.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
// The project has a Turkish language file (no entries): it gets the generator's own Turkish tooltip text.
mkdirSync(join(dir, "localization"), { recursive: true });
writeFileSync(join(dir, "localization/tr_tr.json"), "{}");

// ---- Elements
// A battery: 1000 stored at most, 200 in and 150 out per call, a red bar.
write("item", "cell", { name: "Cell", texture: "textures/p.png", hasEnergyStorage: true, energyCapacity: 1000, energyMaxReceive: 200, energyMaxExtract: 150, energyShowBar: true, energyBarColor: "#33CC55" });
// A powered tool, no bar (the tooltip line and the capability stay).
write("tool", "drill", { name: "Drill", texture: "textures/p.png", toolType: "Pickaxe", hasEnergyStorage: true, energyCapacity: 500, energyMaxReceive: 100, energyMaxExtract: 100, energyShowBar: false });
// An item that stores nothing: unchanged.
write("item", "plain", { name: "Plain", texture: "textures/p.png" });
// A charging station: 5000 energy, gives up to 1000 per tick (the block's own limit), fills the item in slot 0, 50 per tick.
write("block", "charger", { name: "Charger", texture: "textures/p.png", hasInventory: true, inventorySize: 1, hasEnergyStorage: true, energyCapacity: 5000, energyInitial: 5000, energyMaxReceive: 0, energyMaxExtract: 1000, energyChargeSlot: 0, energyChargeRate: 50 });
// A plain chest-like block that holds an item and stores no energy (the save and restart test).
write("block", "shelf", { name: "Shelf", texture: "textures/p.png", hasInventory: true, inventorySize: 1 });

// ---- Procedures from blocks only. The scenario calls them with a fake player as `entity`.
const entity = { block: "dep_entity", fields: { dep: "entity" } };
const held = { block: "player_slot_item", fields: { slot: "mainhand" }, inputs: { entity } };
const cellAt = (x: number, y: number, z: number) => ({ block: "block_slot_item", inputs: { x, y, z, slot: 0 } });
const amount = (stack: unknown, what: string) => ({ block: "item_energy", fields: { what }, inputs: { itemstack: stack } });
const proc = (id: string, returnType: string, blocks: unknown[]) =>
  write("procedure", id, { title: id, returnType, globalTrigger: "no_ext_trigger", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
const number = (id: string, value: unknown) => proc(id, "number", [{ block: "return_number", inputs: { value } }]);
number("held_stored", amount(held, "stored"));
number("held_capacity", amount(held, "capacity"));
number("held_receive", { block: "item_energy_receive", inputs: { itemstack: held, amount: 700 } });
number("held_extract", { block: "item_energy_extract", inputs: { itemstack: held, amount: 80 } });
number("held_extract_big", { block: "item_energy_extract", inputs: { itemstack: held, amount: 500 } });
number("charger_cell", amount(cellAt(0, 100, 0), "stored"));
number("charger_energy", { block: "block_energy", fields: { what: "stored" }, inputs: { x: 0, y: 100, z: 0 } });
number("shelf_cell", amount(cellAt(3, 100, 0), "stored"));
// The block hands out a copy of its slot item: the shelf procedures change the copy and put it back.
const viaShelf = (id: string, block: string, amountIn: number) =>
  write("procedure", id, { title: id, returnType: "number", globalTrigger: "no_ext_trigger", program: { format: 1, variables: [{ name: "s", type: "itemstack" }, { name: "r", type: "number" }], stacks: [{ x: 40, y: 40, blocks: [
    { block: "start" },
    { block: "local_itemstack_set", fields: { var: "s" }, inputs: { value: cellAt(3, 100, 0) } },
    { block: "local_number_set", fields: { var: "r" }, inputs: { value: { block, inputs: { itemstack: { block: "local_itemstack_get", fields: { var: "s" } }, amount: amountIn } } } },
    { block: "block_set_slot_item", inputs: { x: 3, y: 100, z: 0, slot: 0, itemstack: { block: "local_itemstack_get", fields: { var: "s" } } } },
    { block: "return_number", inputs: { value: { block: "local_number_get", fields: { var: "r" } } } },
  ] }] } });
// The shelf's cell takes 200 (700 asked) and gives 50 back: 150 stays (kept over the restart; nothing charges it).
viaShelf("shelf_receive", "item_energy_receive", 700);
viaShelf("shelf_extract", "item_energy_extract", 50);
proc("put_cells", "none", [
  { block: "block_set_slot_item", inputs: { x: 0, y: 100, z: 0, slot: 0, itemstack: { block: "item_stack", fields: { item: `${MOD}:cell` }, inputs: { count: 1 } } } },
  { block: "block_set_slot_item", inputs: { x: 3, y: 100, z: 0, slot: 0, itemstack: { block: "item_stack", fields: { item: `${MOD}:cell` }, inputs: { count: 1 } } } },
]);
// The bar as the game asks for it: the item class itself answers (java_code, written for one generation).
const barCode: Record<string, [string, string]> = {
  "1.16.5": ["(int) Math.round(1000 * stack.getItem().getDurabilityForDisplay(stack))", "stack.getItem().getRGBDurabilityForDisplay(stack)"],
  "1.21.1": ["stack.getItem().getBarWidth(stack)", "stack.getItem().getBarColor(stack)"],
  "1.21.5": ["stack.getItem().getBarWidth(stack)", "stack.getItem().getBarColor(stack)"],
  "26.3": ["stack.getItem().getBarWidth(stack)", "stack.getItem().getBarColor(stack)"],
};
for (const [gen, [width, color]] of Object.entries(barCode)) {
  const legacy = gen === "1.16.5";
  const type = legacy ? "net.minecraft.item.ItemStack" : "net.minecraft.world.item.ItemStack";
  const living = legacy ? "net.minecraft.entity.LivingEntity" : "net.minecraft.world.entity.LivingEntity";
  for (const [name, expression] of [["width", width], ["color", color]]) {
    proc(`bar_${name}_${gen.replaceAll(".", "")}`, "number", [{ block: "java_code", fields: { gen, loader: "any", deps: "entity", imports: "", code: `${type} stack = ((${living}) entity).getMainHandItem(); if (true) return (double) ${expression};` } }]);
  }
}

// ---- Generated code
const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const read = (path: string) => readFileSync(join(dir, "out", e.id, base, path), "utf8");
  const legacy = e.id === "forge-1.16.5";
  const fabric = e.loader === "fabric";
  const coverage = engineCoverage(e);
  for (const type of ["item", "tool"]) for (const field of ["hasEnergyStorage", "energyCapacity", "energyMaxReceive", "energyMaxExtract", "energyShowBar", "energyBarColor"]) assert.ok(coverage[type]?.[field], `${e.id}: ${type}.${field} declared`);
  for (const field of ["energyChargeSlot", "energyChargeRate"]) assert.ok(coverage.block?.[field], `${e.id}: block.${field} declared`);
  const cell = read("item/CellItem.java");
  const drill = read("item/DrillTool.java");
  const plain = read("item/PlainItem.java");
  assert.ok(/ENERGY_CAPACITY = 1000;/.test(cell) && /ENERGY_MAX_RECEIVE = 200;/.test(cell) && /ENERGY_MAX_EXTRACT = 150;/.test(cell), `${e.id}: cell limits`);
  assert.ok(/ENERGY_CAPACITY = 500;/.test(drill), `${e.id}: drill limits`);
  assert.ok(!/ENERGY_CAPACITY|energyStored/.test(plain), `${e.id}: a plain item has no energy code`);
  assert.ok(/stacksTo\(1\)/.test(cell), `${e.id}: an energy item is one stack`);
  // The bar.
  if (legacy) {
    assert.ok(/showDurabilityBar/.test(cell) && /getDurabilityForDisplay/.test(cell) && /return 0x33CC55;/.test(cell), `${e.id}: charge bar`);
    assert.ok(!/showDurabilityBar/.test(drill), `${e.id}: no bar on the drill`);
  } else {
    assert.ok(/isBarVisible/.test(cell) && /getBarWidth/.test(cell) && /return 0x33CC55;/.test(cell), `${e.id}: charge bar`);
    assert.ok(!/isBarVisible/.test(drill), `${e.id}: no bar on the drill`);
  }
  // The capability and where the amount lives.
  const init = readFileSync(join(dir, "out", e.id, base, "CellqMod.java"), "utf8");
  if (legacy) {
    assert.ok(/getCapability\(net\.minecraftforge\.energy\.CapabilityEnergy\.ENERGY\)|capability == net\.minecraftforge\.energy\.CapabilityEnergy\.ENERGY/.test(cell) && /putInt\("Energy"/.test(cell), `${e.id}: Forge capability over the stack tag`);
  } else if (fabric) {
    assert.ok(/implements team\.reborn\.energy\.api\.base\.SimpleEnergyItem/.test(cell) && /getEnergyMaxInput/.test(cell), `${e.id}: SimpleEnergyItem`);
    assert.ok(/EnergyStorage\.ITEM\.registerForItems\(\(stack, context\) -> [\w.]+SimpleEnergyItem\.createStorage\(context, 1000L, 200L, 150L\)/.test(init), `${e.id}: Team Reborn item storage registered`);
  } else if (e.minecraft === "26.3") {
    assert.ok(/Capabilities\.Energy\.ITEM, \(stack, access\) -> new net\.neoforged\.neoforge\.transfer\.energy\.ItemAccessEnergyHandler\(access, [\w.]+\.ENERGY\.get\(\), 1000, 200, 150\)/.test(init), `${e.id}: ItemAccessEnergyHandler registered`);
  } else {
    assert.ok(/Capabilities\.EnergyStorage\.ITEM, \(stack, context\) -> new net\.neoforged\.neoforge\.energy\.ComponentEnergyStorage\(stack, [\w.]+\.ENERGY\.get\(\), 1000, 200, 150\)/.test(init), `${e.id}: ComponentEnergyStorage registered`);
  }
  // The tooltip line, English and Turkish.
  assert.ok(/appendHoverText/.test(cell) && /tooltip\.cellq\.energy/.test(cell), `${e.id}: tooltip line`);
  assert.ok(!/appendHoverText/.test(drill), `${e.id}: no tooltip line without the bar`);
  const lang = (code: string) => JSON.parse(readFileSync(join(dir, "out", e.id, "src/main/resources/assets", MOD, `lang/${code}.json`), "utf8"));
  assert.equal(lang("en_us")[`tooltip.${MOD}.energy`], "Energy: %s / %s", `${e.id}: English tooltip text`);
  assert.equal(lang("tr_tr")[`tooltip.${MOD}.energy`], "Enerji: %s / %s", `${e.id}: Turkish tooltip text`);
  // The procedure blocks.
  const helpers = read("procedures/ProcedureHelpers.java");
  for (const name of ["itemEnergyAmount", "itemEnergyReceive", "itemEnergyExtract"]) assert.ok(new RegExp(`static int ${name}\\(`).test(helpers), `${e.id}: helper ${name}`);
  // The charging station.
  const charger = read("block/entity/ChargerBlockEntity.java");
  assert.ok(/CHARGE_SLOT = 0;/.test(charger) && /public void chargeItem\(\)/.test(charger) && /moveEnergy\(this\.energyStorage, target, 50\)/.test(charger), `${e.id}: charging station`);
  assert.ok(/private static int moveEnergy\(/.test(charger), `${e.id}: the move of Q401`);
  if (legacy) assert.ok(/public void tick\(\) \{\s*chargeItem\(\);/.test(charger), `${e.id}: the tile entity ticks`);
  else assert.ok(/machine\.chargeItem\(\);/.test(read("block/ChargerBlock.java")), `${e.id}: the block ticks the charge`);
  assert.ok(!/chargeItem/.test(read("block/entity/ShelfBlockEntity.java")), `${e.id}: a block without the field does not charge`);
  console.log(`${e.id}: generated code OK`);
}

// Q434_KEEP=<folder> keeps a copy of the generated project for reading.
if (process.env.Q434_KEEP) cpSync(dir, process.env.Q434_KEEP, { recursive: true });

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    const legacy = engine === "forge-1.16.5";
    const gen = engine.split("-")[1].replaceAll(".", "");
    const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
    const wait = (ticks: number) => ({ op: "wait", ticks });
    const call = (label: string, procedure: string, expect?: unknown) => ({ label, op: "call", procedure, player: "Dev", args: { entity: "Dev" }, ...(expect === undefined ? {} : { expect }) });
    const give = (item: string) => ({ op: "give", player: "Dev", item: `${MOD}:${item}`, count: 1, hold: true });
    const first = [
      { op: "command", command: "difficulty peaceful" },
      { op: "command", command: "forceload add 0 0" },
      wait(40),
      command("clear", "fill 0 100 0 4 101 2 minecraft:air"),
      command("floor", "fill 0 99 0 4 99 2 minecraft:stone"),
      command("charger", `setblock 0 100 0 ${MOD}:charger`),
      command("shelf", `setblock 3 100 0 ${MOD}:shelf`),
      { op: "player", name: "Dev", pos: [2.5, 100, 2.5] },
      // ---- The item: limits, receive and extract.
      give("cell"),
      call("cell stored at first", "held_stored", 0),
      call("cell capacity", "held_capacity", 1000),
      call("receive 700 asked, 200 in (the input limit)", "held_receive", 200),
      call("stored after one receive", "held_stored", 200),
      call("receive again", "held_receive", 200),
      call("receive again", "held_receive", 200),
      call("stored after three receives", "held_stored", 600),
      call("extract 80", "held_extract", 80),
      call("stored after the extract", "held_stored", 520),
      call("extract 500 asked, 150 out (the output limit)", "held_extract_big", 150),
      call("stored after the big extract", "held_stored", 370),
      // The bar: 13 * 370 / 1000 = 4.81 -> 5 (1.16.5: 1000 * (1 - 0.37) = 630); the colour is the field's.
      call("bar width", `bar_width_${gen}`, legacy ? 630 : 5),
      call("bar colour", `bar_color_${gen}`, 0x33CC55),
      // ---- A tool and an item that stores nothing.
      give("drill"),
      call("drill capacity", "held_capacity", 500),
      call("drill receive", "held_receive", 100),
      give("plain"),
      call("plain capacity", "held_capacity", 0),
      call("plain receive", "held_receive", 0),
      // ---- The charging station fills the empty cell in its slot; what the cell got, the block lost.
      call("put the cells into the blocks", "put_cells"),
      wait(5),
      call("the shelf's cell takes 200 (700 asked)", "shelf_receive", 200),
      call("the shelf's cell gives 50 back", "shelf_extract", 50),
      wait(60),
      call("the charged cell is full", "charger_cell", 1000),
      call("the charger gave exactly what the cell took", "charger_energy", 4000),
      call("the shelf's cell keeps 150", "shelf_cell", 150),
      // The run ends by killing the server: the world is saved here, as a server stop would.
      command("save the world", "save-all flush"),
      wait(20),
    ];
    const second = [
      { op: "player", name: "Dev", pos: [2.5, 100, 2.5] },
      { label: "forceload", op: "command", command: "forceload add 0 0" },
      wait(40),
      call("the charged cell survived the restart", "charger_cell", 1000),
      call("the charger kept its energy", "charger_energy", 4000),
      call("the shelf's cell survived the restart", "shelf_cell", 150),
    ];
    const run = async (name: string, steps: unknown[]) => {
      // One server at a time; game mode stops the run before Gradle starts.
      if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
      const mcp = await connect(dir);
      const result = await mcp.call<any>("run_scenario", { engine, scenario: { name, steps }, timeoutSeconds: 1500 });
      await mcp.close();
      // The server log outlives the temp project (next to the worktree) for a failed run.
      if (result.log && existsSync(result.log)) copyFileSync(result.log, join(ROOT, "..", `q434-${engine}-server.log`));
      for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
      const errors = (result.steps ?? []).filter((s: any) => s.error && !["clear", "floor", "forceload"].includes(s.label));
      assert.ok(!result.fatal && result.failed === 0 && !errors.length, `${engine}: ${name} failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
      return result;
    };
    const a = await run("Q434 item energy", first);
    const b = await run("Q434 item energy after a restart", second);
    console.log(`${engine}: scenarios OK (${a.passed} + ${b.passed} passed)`);
  }
}
console.log(`q434-item-energy-check OK (${dir})`);
