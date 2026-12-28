// Q446 + Q447: the block's insert and extract conditions and a GUI slot's filter condition see the real level and position.
// Before, the conditions were called as Proc.execute(null, stack), so world blocks (item_burn_time, recipe_find) always failed.
// Generated code on every engine (no Gradle): the block entity passes this.getLevel() and the block position, the menu slot's
// mayPlace asks the procedure on the server only. `--run [engine...]` also builds the mod (Gradle) and runs one scenario per
// engine on a headless dedicated server (no game client):
//  - hopper above a "fuel only" box (item_burn_time > 0): coal goes in, dirt stays in the hopper;
//  - hopper above a recipe_find box: a machine recipe input goes in, dirt does not;
//  - the position reaches the condition (a box accepts only at x == 20) and the extract condition (a hopper below takes the
//    coal of a box, not the dirt);
//  - a block with a bound GUI whose slot 0 (fuel) and slot 1 (recipe input) have a filterCondition: hoppers fill the slot that
//    accepts, and the open menu's Slot.mayPlace (read mayPlace, server-side) accepts/rejects the same items.
// usage: node tools/codegen-test/q446-inventory-conditions-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "condmod";
const dir = makeTempDir("mcedge-q446-");
const pkg = "dev.mcedge.condmod";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Cond Mod", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q446", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/box.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));

// ---- Procedures from blocks only
type Node = Record<string, unknown>;
const dep = (name: string, type = "itemstack"): Node => ({ block: type === "number" ? "dep_number" : "dep_itemstack", fields: { dep: name } });
const burn: Node = { block: "item_burn_time", inputs: { itemstack: dep("itemstack") } };
const logic = (id: string, value: Node) => write("procedure", id, { title: id, returnType: "logic", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, { block: "return_logic", inputs: { value } }] }] } });
logic("only_fuel", { block: "logic_compare", fields: { op: "GT" }, inputs: { a: burn, b: 0 } });
logic("grindable", { block: "logic_negate", inputs: { value: { block: "item_is_empty", inputs: { itemstack: { block: "recipe_find", inputs: { machine: "grinder", itemstack: dep("itemstack") } } } } } });
logic("only_x20", { block: "logic_compare", fields: { op: "EQ" }, inputs: { a: dep("x", "number"), b: 20 } });
const slotOf = (p: number[], n: number): Node => ({ block: "block_slot_item", inputs: { x: p[0], y: p[1], z: p[2], slot: n } });
const stackText = (stack: Node): Node => ({ block: "text_join", inputs: { a: { block: "text_join", inputs: { a: { block: "item_id", inputs: { itemstack: stack } }, b: "*" } }, b: { block: "text_from_number", inputs: { value: { block: "item_count", inputs: { itemstack: stack } } } } } });
const contents = (id: string, p: number[], slots: number) => {
  let value: Node = stackText(slotOf(p, 0));
  for (let n = 1; n < slots; n++) value = { block: "text_join", inputs: { a: { block: "text_join", inputs: { a: value, b: " | " } }, b: stackText(slotOf(p, n)) } };
  write("procedure", id, { title: id, returnType: "string", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, { block: "return_text", inputs: { value } }] }] } });
};

write("machine_recipe", "grind_cobble", { machine: "grinder", inputs: [{ item: "minecraft:cobblestone", count: 1 }], outputs: [{ item: "minecraft:gravel", count: 1, chance: 100 }], time: 20, usesEnergy: false, energy: 0 });
const box = (id: string, extra: Record<string, unknown>) => write("block", id, { texture: "textures/box.png", name: id, hasInventory: true, inventorySize: 1, inventoryInSlotIDs: [{ slot: 0 }], ...extra });
box("burner", { inventoryAutomationPlaceCondition: "only_fuel" });
box("grindbox", { inventoryAutomationPlaceCondition: "grindable" });
box("posbox", { inventoryAutomationPlaceCondition: "only_x20" });
box("takebox", { inventorySize: 2, inventoryInSlotIDs: [], inventoryOutSlotIDs: [{ slot: 0 }, { slot: 1 }], inventoryAutomationTakeCondition: "only_fuel" });
write("gui", "stove_gui", { title: "Stove", type: 1, width: 176, height: 166, components: [
  { kind: "slot", x: 8, y: 20, id: 0, filterCondition: "only_fuel" },
  { kind: "slot", x: 30, y: 20, id: 1, filterCondition: "grindable" },
  { kind: "slot", x: 52, y: 20, id: 2 },
] });
box("stove", { inventorySize: 3, guiBoundTo: "stove_gui", openGUIOnRightClick: true, inventoryInSlotIDs: [{ slot: 0 }, { slot: 1 }, { slot: 2 }] });

// Boxes in a row at y 100, a hopper above each (below the take box); the take box has a hopper under it at y 99.
const snake = (n: string) => n.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const POS = { burnerCoal: [10, 100, 10], burnerDirt: [12, 100, 10], grindCobble: [14, 100, 10], grindDirt: [16, 100, 10], x20: [20, 100, 10], x22: [22, 100, 10], take: [24, 100, 10], stoveDirt: [26, 100, 10], stoveCobble: [28, 100, 10], stoveCoal: [30, 100, 10], stoveMenu: [32, 100, 10] } as Record<string, number[]>;
for (const [name, p] of Object.entries(POS)) contents(`read_${snake(name)}`, p, name.startsWith("stove") ? 3 : name === "take" ? 2 : 1);
contents("read_take_hopper", [24, 99, 10], 1);

// ---- Generated code on every engine
const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
const engines = listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id));
assert.equal(engines.length, runEngines.length || 6, "every engine asked for");
for (const e of engines) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  assert.doesNotMatch(out.stdout + out.stderr, /not generated/, `${e.id}: every procedure is generated`);
  const read = (path: string) => readFileSync(join(dir, "out", e.id, base, path), "utf8");
  const burner = read("block/entity/BurnerBlockEntity.java");
  assert.match(burner, /OnlyFuelProcedure\.execute\(this\.getLevel\(\), stack\)/, `${e.id}: the insert condition gets the level`);
  assert.doesNotMatch(burner, /Procedure\.execute\(null/, `${e.id}: no null world`);
  assert.match(read("block/entity/TakeboxBlockEntity.java"), /OnlyFuelProcedure\.execute\(this\.getLevel\(\)/, `${e.id}: the extract condition gets the level`);
  assert.match(read("block/entity/PosboxBlockEntity.java"), /OnlyX20Procedure\.execute\(this\.getBlockPos\(\)\.getX\(\)\)/, `${e.id}: the position reaches the condition`);
  const stove = read("block/entity/StoveBlockEntity.java");
  assert.match(stove, /index != 0 \|\| [\w.]*OnlyFuelProcedure\.execute\(this\.getLevel\(\), stack\)/, `${e.id}: hoppers ask slot 0's filter`);
  assert.match(stove, /index != 1 \|\| [\w.]*GrindableProcedure\.execute\(this\.getLevel\(\), stack\)/, `${e.id}: hoppers ask slot 1's filter`);
  const menu = read("world/inventory/StoveGuiMenu.java");
  assert.match(menu, /mayPlace\([\w.]+ stack\) \{ return \(StoveGuiMenu\.this\.world\.isClientSide\(\) \|\| [\w.]*OnlyFuelProcedure\.execute\(StoveGuiMenu\.this\.world, stack\)/, `${e.id}: the menu slot asks the procedure on the server`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    const legacy = engine === "forge-1.16.5";
    const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
    const wait = (ticks: number) => ({ op: "wait", ticks });
    const call = (label: string, procedure: string, expect?: unknown) => ({ label, op: "call", procedure, ...(expect === undefined ? {} : { expect }) });
    const fill = (p: number[], item: string, count: number, n = 0) => command(`put ${count} ${item} in ${p.join(",")}`, legacy ? `replaceitem block ${p.join(" ")} container.${n} ${item} ${count}` : `item replace block ${p.join(" ")} container.${n} with ${item} ${count}`);
    const hopperOver = (name: string, item: string) => {
      const p = POS[name];
      return [command(`hopper over ${name}`, `setblock ${p[0]} ${p[1] + 1} ${p[2]} minecraft:hopper[facing=down]`), fill([p[0], p[1] + 1, p[2]], item, 5)];
    };
    const mayPlace = (label: string, slot: number, item: string, expect: boolean) => ({ label, op: "read", what: "mayPlace", slot, item, expect });
    const menuPlayer = { op: "player", name: "Dev", pos: [32.5, 100, 12.5], ...(engine.startsWith("fabric") ? { rider: true } : {}) };
    const steps = [
      command("peaceful", "difficulty peaceful"),
      command("forceload", "forceload add 0 0 47 31"),
      wait(40),
      menuPlayer,
      command("floor", "fill 0 98 0 47 98 31 minecraft:stone"),
      ...Object.entries(POS).map(([name, p]) => command(`block ${name}`, `setblock ${p.join(" ")} ${MOD}:${name.startsWith("stove") ? "stove" : name.startsWith("burner") ? "burner" : name.startsWith("grind") ? "grindbox" : name.startsWith("x2") ? "posbox" : "takebox"}`)),
      wait(10),
      // Q446: insert conditions that need the world (item_burn_time, recipe_find) and the position.
      ...hopperOver("burnerCoal", "minecraft:coal"), ...hopperOver("burnerDirt", "minecraft:dirt"),
      ...hopperOver("grindCobble", "minecraft:cobblestone"), ...hopperOver("grindDirt", "minecraft:dirt"),
      ...hopperOver("x20", "minecraft:coal"), ...hopperOver("x22", "minecraft:coal"),
      // Q446: the extract condition: slot 0 holds dirt (not fuel), slot 1 coal; a hopper under the box takes the coal only.
      fill(POS.take, "minecraft:dirt", 3, 0), fill(POS.take, "minecraft:coal", 3, 1),
      command("hopper under the take box", `setblock 24 99 10 minecraft:hopper[facing=down]`),
      // Q447: slot filters on automation of a block with a bound GUI.
      ...hopperOver("stoveDirt", "minecraft:dirt"), ...hopperOver("stoveCobble", "minecraft:cobblestone"), ...hopperOver("stoveCoal", "minecraft:coal"),
      wait(80),
      call("fuel box takes coal", "read_burner_coal", { matches: "^minecraft:coal\\*[1-9]" }),
      call("fuel box keeps dirt out", "read_burner_dirt", "minecraft:air*0"),
      call("recipe box takes cobblestone", "read_grind_cobble", { matches: "^minecraft:cobblestone\\*[1-9]" }),
      call("recipe box keeps dirt out", "read_grind_dirt", "minecraft:air*0"),
      call("the position reaches the condition (x 20)", "read_x20", { matches: "^minecraft:coal\\*[1-9]" }),
      call("the position reaches the condition (x 22)", "read_x22", "minecraft:air*0"),
      call("the box keeps the dirt (extract condition)", "read_take", { matches: "^minecraft:dirt\\*3 \\| (minecraft:coal\\*[0-2]|minecraft:air\\*0)$" }),
      call("the hopper under it got coal", "read_take_hopper", { matches: "^minecraft:coal\\*[1-3]$" }),
      call("stove: dirt only fits the unfiltered slot 2", "read_stove_dirt", { matches: "^minecraft:air\\*0 \\| minecraft:air\\*0 \\| minecraft:dirt\\*[1-9]$" }),
      call("stove: cobblestone skips the fuel slot into the recipe slot", "read_stove_cobble", { matches: "^minecraft:air\\*0 \\| minecraft:cobblestone\\*[1-9] \\| minecraft:air\\*0$" }),
      call("stove: coal goes into the fuel slot", "read_stove_coal", { matches: "^minecraft:coal\\*[1-9] \\| minecraft:air\\*0 \\| minecraft:air\\*0$" }),
      // Q447: the open menu's slots (Slot.mayPlace on the server).
      { label: "open the stove menu", op: "useBlock", pos: POS.stoveMenu },
      { label: "menu", op: "read", what: "menu" },
      mayPlace("slot 0 takes coal", 0, "minecraft:coal", true),
      mayPlace("slot 0 refuses dirt", 0, "minecraft:dirt", false),
      mayPlace("slot 0 refuses cobblestone", 0, "minecraft:cobblestone", false),
      mayPlace("slot 1 takes cobblestone", 1, "minecraft:cobblestone", true),
      mayPlace("slot 1 refuses coal", 1, "minecraft:coal", false),
      mayPlace("slot 1 refuses dirt", 1, "minecraft:dirt", false),
      mayPlace("slot 2 (no filter) takes dirt", 2, "minecraft:dirt", true),
      { op: "closeMenu" },
      wait(5),
    ];
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const mcp = await connect(dir);
    let result: any;
    try {
      result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q446 inventory conditions", steps }, timeoutSeconds: 1500 });
    } finally {
      await mcp.close();
    }
    if (result.log && existsSync(result.log)) copyFileSync(result.log, join(ROOT, "..", `q446-${engine}-server.log`));
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    const errors = (result.steps ?? []).filter((s: any) => s.error);
    const failures = result.failures ?? [];
    assert.ok(!result.fatal && !failures.length && !errors.length, `${engine}: failed ${JSON.stringify({ ...result, steps: undefined, failures: result.failures }).slice(0, 1200)}`);
    const menu = (result.steps ?? []).find((s: any) => s.label === "menu")?.value;
    assert.match(String(menu?.class), /StoveGuiMenu/, `${engine}: the stove's menu is open (${JSON.stringify(menu)})`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`q446-inventory-conditions-check OK (${dir})`);
