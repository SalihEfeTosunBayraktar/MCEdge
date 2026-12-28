// Q435 + Q437: procedure blocks for dropped items and block drops, on every engine from blocks only (no java_code):
// - entity_is_item, entity_item_stack, entity_discard (a conveyor reads a dropped item and removes it);
// - block_drops (the loot of a block for a tool, a list of stacks) and block_break_to_inventory (break, collect the
//   drops, insert them through the engine's item capability respecting the side, drop what does not fit).
// Generated code on every engine (no Gradle). `--run [engine...]` also builds the mod (Gradle) and runs one scenario per
// engine on a headless dedicated server (no game client).
// usage: node tools/codegen-test/q435-item-entity-drops-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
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

const MOD = "dropsmod";
const dir = makeTempDir("mcedge-q435-");
const pkg = "dev.mcedge.dropsmod";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Drops Mod", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q435", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/box.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
// A box with a slot to put things in (0, hoppers and pipes may insert), a middle slot and one only to take out (2).
write("block", "sorter", { texture: "textures/box.png", name: "Sorter", hasInventory: true, inventorySize: 3, inventoryInSlotIDs: [{ slot: 0 }], inventoryOutSlotIDs: [{ slot: 2 }] });

// ---- Procedures from blocks only
const STONE = [10, 100, 12], STONE2 = [10, 100, 14], STONE3 = [12, 100, 14], BOX = [10, 100, 10], CHEST = [12, 100, 10], LEAVES = [14, 100, 12], AIR = [16, 100, 12];
const ITEMS_AT = [20.5, 100, 20.5];
const xyz = (p: number[]) => ({ x: p[0], y: p[1], z: p[2] });
const stack = (item: string, count = 1) => ({ block: "item_stack", fields: { item }, inputs: { count } });
const empty = { block: "item_empty" };
const drops = (p: number[], tool: unknown = empty) => ({ block: "block_drops", inputs: { ...xyz(p), tool } });
const firstId = (list: unknown) => ({ block: "item_id", inputs: { itemstack: { block: "list_get_itemstack", inputs: { list, index: 0 } } } });
const slot = (p: number[], n: number) => ({ block: "block_slot_item", inputs: { ...xyz(p), slot: n } });
const blockId = (p: number[]) => ({ block: "block_id_at", inputs: xyz(p) });
const itemNear = (p: number[]) => ({ block: "world_nearest_entity", inputs: { ...xyz(p), range: 1.5 } });
const up = { block: "direction", fields: { value: "UP" } };
const proc = (id: string, returnType: string, blocks: unknown[]) =>
  write("procedure", id, { title: id, returnType, globalTrigger: "no_ext_trigger", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
const text = (id: string, value: unknown) => proc(id, "string", [{ block: "return_text", inputs: { value } }]);
const number = (id: string, value: unknown) => proc(id, "number", [{ block: "return_number", inputs: { value } }]);
// What a conveyor sees of the nearest entity at a point: "<item>*<count>" for a dropped item, else "none".
const seen = (p: number[]) => {
  const stackOf = { block: "entity_item_stack", inputs: { entity: itemNear(p) } };
  return {
    block: "logic_ternary_text",
    inputs: {
      cond: { block: "entity_is_item", inputs: { entity: itemNear(p) } },
      a: { block: "text_join", inputs: { a: { block: "text_join", inputs: { a: { block: "item_id", inputs: { itemstack: stackOf } }, b: "*" } }, b: { block: "text_from_number", inputs: { value: { block: "item_count", inputs: { itemstack: stackOf } } } } } },
      b: "none",
    },
  };
};
number("drops_stone_count", { block: "list_size", inputs: { list: drops(STONE) } });
text("drops_stone_id", firstId(drops(STONE)));
text("drops_leaves_shears_id", firstId(drops(LEAVES, stack("minecraft:shears"))));
number("drops_air_count", { block: "list_size", inputs: { list: drops(AIR) } });
text("stone_block", blockId(STONE));
const breakTo = (from: number[], to: number[]) => [{ block: "block_break_to_inventory", inputs: { ...xyz(from), tx: to[0], ty: to[1], tz: to[2], side: up } }];
proc("break_stone_to_box", "none", breakTo(STONE, BOX));
text("box_slot0_id", { block: "item_id", inputs: { itemstack: slot(BOX, 0) } });
number("box_slot0_count", { block: "item_count", inputs: { itemstack: slot(BOX, 0) } });
number("box_slot2_count", { block: "item_count", inputs: { itemstack: slot(BOX, 2) } });
proc("fill_box_slot0", "none", [{ block: "block_set_slot_item", inputs: { ...xyz(BOX), slot: 0, itemstack: stack("minecraft:cobblestone", 64) } }]);
proc("break_stone2_to_full_box", "none", breakTo(STONE2, BOX));
text("stone2_block", blockId(STONE2));
text("seen_at_stone2", seen([STONE2[0] + 0.5, STONE2[1] + 0.5, STONE2[2] + 0.5]));
proc("break_stone3_to_chest", "none", breakTo(STONE3, CHEST));
text("chest_slot0_id", { block: "item_id", inputs: { itemstack: slot(CHEST, 0) } });
number("chest_slot0_count", { block: "item_count", inputs: { itemstack: slot(CHEST, 0) } });
proc("drop_ingots", "none", [{ block: "world_drop_item", inputs: { x: ITEMS_AT[0], y: ITEMS_AT[1], z: ITEMS_AT[2], itemstack: stack("minecraft:iron_ingot", 5) } }]);
text("conveyor_reads", seen(ITEMS_AT));
proc("conveyor_removes", "none", [{ block: "entity_discard", inputs: { entity: itemNear(ITEMS_AT) } }]);
const dep = { block: "dep_entity", fields: { dep: "entity" } };
// Q443: a stack of 10 dropped, a chest with room for 4 takes 4 (block_insert_item returns 6), the 6 are written back onto the same entity.
const PART = [22.5, 100, 22.5], ROOM = [10, 100, 18];
const partEntity = itemNear(PART);
proc("drop_ten", "none", [{ block: "world_drop_item", inputs: { x: PART[0], y: PART[1], z: PART[2], itemstack: stack("minecraft:iron_ingot", 10) } }]);
// The whole conveyor step in one procedure: insert, write the remainder back, report "<remainder>|<same entity>".
write("procedure", "partial_conveyor", { title: "partial_conveyor", returnType: "string", globalTrigger: "no_ext_trigger", program: { format: 1, variables: [{ name: "before", type: "text" }, { name: "rest", type: "number" }], stacks: [{ x: 40, y: 40, blocks: [
  { block: "start" },
  { block: "local_text_set", fields: { var: "before" }, inputs: { value: { block: "entity_uuid", inputs: { entity: partEntity } } } },
  { block: "local_number_set", fields: { var: "rest" }, inputs: { value: { block: "item_count", inputs: { itemstack: { block: "block_insert_item", inputs: { ...xyz(ROOM), side: up, itemstack: { block: "entity_item_stack", inputs: { entity: partEntity } } } } } } } },
  { block: "entity_item_set_stack", inputs: { entity: partEntity, itemstack: { block: "item_stack", fields: { item: "minecraft:iron_ingot" }, inputs: { count: { block: "local_number_get", fields: { var: "rest" } } } } } },
  { block: "return_text", inputs: { value: { block: "text_join", inputs: { a: { block: "text_join", inputs: { a: { block: "text_from_number", inputs: { value: { block: "local_number_get", fields: { var: "rest" } } } }, b: "|" } }, b: { block: "logic_ternary_text", inputs: { cond: { block: "text_compare", fields: { op: "EQUALS" }, inputs: { a: { block: "local_text_get", fields: { var: "before" } }, b: { block: "entity_uuid", inputs: { entity: partEntity } } } }, a: "same entity", b: "other entity" } } } } } },
] }] } });
text("part_seen", seen(PART));
proc("set_count_zero", "none", [{ block: "entity_item_set_count", inputs: { entity: partEntity, count: 0 } }]);
proc("player_is_item", "logic", [{ block: "return_logic", inputs: { value: { block: "entity_is_item", inputs: { entity: dep } } } }]);
proc("player_stack_empty", "logic", [{ block: "return_logic", inputs: { value: { block: "item_is_empty", inputs: { itemstack: { block: "entity_item_stack", inputs: { entity: dep } } } } } }]);

// ---- Generated code on every engine
const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
// The engine's real item API per engine: what the insert helper must call.
/** NeoForge's item handler API, the same on 1.21.1 and 1.21.5. */
const NEOFORGE_121 = [/level\.getCapability\(net\.neoforged\.neoforge\.capabilities\.Capabilities\.ItemHandler\.BLOCK, pos\(x, y, z\), side\)/, /net\.neoforged\.neoforge\.items\.ItemHandlerHelper\.insertItem\(handler, stack\.copy\(\), false\)/];
const INSERT: Record<string, RegExp[]> = {
  "forge-1.16.5": [/entity\.getCapability\(net\.minecraftforge\.items\.CapabilityItemHandler\.ITEM_HANDLER_CAPABILITY, side\)/, /net\.minecraftforge\.items\.ItemHandlerHelper\.insertItem\(handler, result\[0\], false\)/],
  "neoforge-1.21.1": NEOFORGE_121,
  "neoforge-1.21.5": NEOFORGE_121,
  "neoforge-26.3": [/level\.getCapability\(net\.neoforged\.neoforge\.capabilities\.Capabilities\.Item\.BLOCK, pos\(x, y, z\), side\)/, /net\.neoforged\.neoforge\.transfer\.ResourceHandlerUtil\.insertStacking\(handler, net\.neoforged\.neoforge\.transfer\.item\.ItemResource\.of\(stack\), stack\.getCount\(\), transaction\)/],
  "fabric-1.21.5": [/net\.fabricmc\.fabric\.api\.transfer\.v1\.item\.ItemStorage\.SIDED\.find\(level, pos\(x, y, z\), side\)/, /StorageUtil\.tryInsertStacking\(storage, net\.fabricmc\.fabric\.api\.transfer\.v1\.item\.ItemVariant\.of\(stack\), stack\.getCount\(\), transaction\)/],
  "fabric-26.3": [/net\.fabricmc\.fabric\.api\.transfer\.v1\.item\.ItemStorage\.SIDED\.find\(level, pos\(x, y, z\), side\)/, /StorageUtil\.tryInsertStacking\(storage, net\.fabricmc\.fabric\.api\.transfer\.v1\.item\.ItemVariant\.of\(stack\), stack\.getCount\(\), transaction\)/],
};
const engines = listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id));
assert.equal(engines.length, runEngines.length || 6, "every engine asked for");
for (const e of engines) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const read = (path: string) => readFileSync(join(dir, "out", e.id, base, path), "utf8");
  const helpers = read("procedures/ProcedureHelpers.java");
  const procedure = (name: string) => read(`procedures/${name}Procedure.java`);
  for (const name of ["entityItemStack", "blockDrops", "blockInsertStack", "blockBreakToInventory"]) assert.match(helpers, new RegExp(`static [\\w.<>]+ ${name}\\(`), `${e.id}: helper ${name}`);
  for (const re of INSERT[e.id]) assert.match(helpers, re, `${e.id}: insert helper uses the engine's item API (${re})`);
  assert.match(helpers, /Block\.getDrops\(world\.getBlockState\(pos\), \([\w.]+\) world, pos, world\.getBlockEntity\(pos\), null, tool == null \?/, `${e.id}: drops from the loot table with the tool`);
  assert.match(helpers, /return entity instanceof [\w.]*ItemEntity \? \(\([\w.]*ItemEntity\) entity\)\.getItem\(\)\.copy\(\)/, `${e.id}: stack of an item entity`);
  assert.match(procedure("BreakStoneToBox"), /ProcedureHelpers\.blockBreakToInventory\(/, `${e.id}: break to inventory block`);
  assert.match(procedure("DropsStoneCount"), /ProcedureHelpers\.blockDrops\(/, `${e.id}: drops block`);
  assert.match(procedure("ConveyorReads"), /instanceof [\w.]*ItemEntity/, `${e.id}: is-item block`);
  for (const name of ["entityItemSetStack", "entityItemSetCount"]) assert.match(helpers, new RegExp("static void " + name + "[(]"), `${e.id}: helper ${name}`);
  assert.match(helpers, /\(\([\w.]*ItemEntity\) entity\)\.setItem\(stack\.copy\(\)\)/, `${e.id}: writes the stack with ItemEntity#setItem`);
  assert.match(procedure("PartialConveyor"), /ProcedureHelpers\.entityItemSetStack\(/, `${e.id}: set-stack block`);
  assert.match(procedure("SetCountZero"), /ProcedureHelpers\.entityItemSetCount\(/, `${e.id}: set-count block`);
  assert.match(procedure("ConveyorRemoves"), /ProcedureHelpers\.despawn\(/, `${e.id}: discard block`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
    const wait = (ticks: number) => ({ op: "wait", ticks });
    const call = (label: string, procedure: string, expect?: unknown, args: Record<string, unknown> = {}) => ({ label, op: "call", procedure, args, ...(expect === undefined ? {} : { expect }) });
    // 1.16.5 has /replaceitem, newer versions /item replace.
    const fillSlot = (n: number, item: string, count: number) => engine === "forge-1.16.5" ? `replaceitem block ${ROOM.join(" ")} container.${n} ${item} ${count}` : `item replace block ${ROOM.join(" ")} container.${n} with ${item} ${count}`;
    const steps = [
      { op: "command", command: "difficulty peaceful" },
      { op: "command", command: "forceload add 0 0 31 31" },
      wait(40),
      { op: "player", name: "Dev", pos: [0.5, 100, 0.5] },
      ...Array.from({ length: 5 }, (_, i) => command("clear the air", `fill 0 ${100 + i} 0 31 ${100 + i} 31 minecraft:air`)),
      command("floor", "fill 0 99 0 31 99 31 minecraft:stone"),
      command("sorter", `setblock ${BOX.join(" ")} ${MOD}:sorter`),
      command("chest", `setblock ${CHEST.join(" ")} minecraft:chest`),
      command("stone", `setblock ${STONE.join(" ")} minecraft:stone`),
      command("stone 2", `setblock ${STONE2.join(" ")} minecraft:stone`),
      command("stone 3", `setblock ${STONE3.join(" ")} minecraft:stone`),
      command("leaves", `setblock ${LEAVES.join(" ")} minecraft:oak_leaves`),
      wait(10),
      // ---- block_drops: stone gives cobblestone, leaves give leaves for shears, air nothing; the block stays.
      call("drops of stone", "drops_stone_count", 1),
      call("drop of stone", "drops_stone_id", "minecraft:cobblestone"),
      call("leaves with shears", "drops_leaves_shears_id", "minecraft:oak_leaves"),
      call("no drops of air", "drops_air_count", 0),
      call("the stone is still there", "stone_block", "minecraft:stone"),
      // ---- block_break_to_inventory into the box (face UP: slot 0 only), the block is gone
      call("break stone into the box", "break_stone_to_box"),
      call("the stone is gone", "stone_block", "minecraft:air"),
      call("box slot 0 item", "box_slot0_id", "minecraft:cobblestone"),
      call("box slot 0 count", "box_slot0_count", 1),
      call("box slot 2 empty", "box_slot2_count", 0),
      // ---- a full input slot: the out slot refuses a side insert (face rules), so the drop lands in the world
      call("fill the box slot 0", "fill_box_slot0"),
      call("break stone 2 into the full box", "break_stone2_to_full_box"),
      call("stone 2 is gone", "stone2_block", "minecraft:air"),
      call("box slot 0 stays full", "box_slot0_count", 64),
      call("box slot 2 still empty (face rules)", "box_slot2_count", 0),
      wait(5),
      call("the remainder lies where the block stood", "seen_at_stone2", "minecraft:cobblestone*1"),
      // ---- a vanilla chest (another inventory through its capability)
      call("break stone 3 into the chest", "break_stone3_to_chest"),
      call("chest slot 0 item", "chest_slot0_id", "minecraft:cobblestone"),
      call("chest slot 0 count", "chest_slot0_count", 1),
      // ---- conveyor: read a dropped item, then remove it
      call("drop five ingots", "drop_ingots"),
      wait(5),
      call("the conveyor reads the item", "conveyor_reads", "minecraft:iron_ingot*5"),
      call("the conveyor removes it", "conveyor_removes"),
      wait(5),
      call("nothing is left", "conveyor_reads", "none"),
      // ---- Q443: a stack of 10, a chest with room for 4 (26 full stone slots, the last slot 60 of 64 iron ingots)
      command("room chest", `setblock ${ROOM.join(" ")} minecraft:chest`),
      ...Array.from({ length: 26 }, (_, i) => command("fill chest slot", fillSlot(i, "minecraft:stone", 64))),
      command("chest slot 26", fillSlot(26, "minecraft:iron_ingot", 60)),
      call("drop ten", "drop_ten"),
      wait(5),
      call("ten lie there", "part_seen", "minecraft:iron_ingot*10"),
      call("the chest takes 4, 6 remain on the same entity", "partial_conveyor", "6|same entity"),
      wait(2),
      call("the entity holds 6", "part_seen", "minecraft:iron_ingot*6"),
      call("count 0 removes it", "set_count_zero"),
      wait(5),
      call("nothing is left", "part_seen", "none"),
      call("a player is not an item", "player_is_item", false, { entity: "Dev" }),
      call("a player holds no item stack", "player_stack_empty", true, { entity: "Dev" }),
      wait(5),
    ];
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const mcp = await connect(dir);
    let result: any;
    try {
      result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q435 item entities and drops", steps }, timeoutSeconds: 1500 });
    } finally {
      await mcp.close();
    }
    if (result.log && existsSync(result.log)) copyFileSync(result.log, join(ROOT, "..", `q435-${engine}-server.log`));
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    const errors = (result.steps ?? []).filter((s: any) => s.error && s.label !== "clear the air");
    assert.ok(!result.fatal && result.failed === 0 && !errors.length, `${engine}: failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`q435-item-entity-drops-check OK (${dir})`);
