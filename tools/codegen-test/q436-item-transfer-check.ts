// Q436: block_insert_item / block_extract_item move items through the engine's item capability / storage API, so the
// face's rules hold and vanilla chests and other mods' inventories work. Generated code on all 5 engines (no Gradle):
//  - the helpers go through ITEM_HANDLER_CAPABILITY (Forge 1.16.5), Capabilities.ItemHandler.BLOCK (NeoForge 1.21.5),
//    Capabilities.Item.BLOCK (NeoForge 26.3) and ItemStorage.SIDED (Fabric), with the side passed on;
//  - both blocks count as generated on every engine.
// `--run [engine...]` also runs a scenario on a headless dedicated server per engine (heavy: Gradle + server):
//  - insert into a vanilla chest (stacking over two inserts), remainder when the chest is full, nothing inserted into a
//    block without an inventory;
//  - extract from the chest by item id filter, by #tag filter, by slot, and with no match;
//  - a MCEdge block with in slots 0-1 and out slot 2: an insert from a side lands in an in slot and is refused by the out
//    slot, an extract from a side takes only from the out slot.
// usage: node tools/codegen-test/q436-item-transfer-check.ts [--run neoforge-26.3 fabric-1.21.5]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { genOf } from "../../src/procedures/javaNames.ts";
import { generatedBlocks } from "../../src/procedures/analyze.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "xfer";
const dir = makeTempDir("mcedge-q436-");
const pkg = "dev.mcedge.xfer";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Xfer", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q436", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/sorter.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));

// ---- block-building helpers for the IR ----
type Node = Record<string, unknown>;
const at = (x: number, y: number, z: number) => ({ x, y, z });
const side = (value: string): Node => ({ block: "direction", fields: { value } });
const stackOf = (item: string, count: number): Node => ({ block: "item_stack", fields: { item }, inputs: { count } });
const insert = (p: [number, number, number], dir: string, stack: Node): Node => ({ block: "block_insert_item", inputs: { ...at(...p), side: side(dir), itemstack: stack } });
const extract = (p: [number, number, number], dir: string, slot: number, filter: string, count: number): Node => ({ block: "block_extract_item", inputs: { ...at(...p), side: side(dir), slot, filter, count } });
const slotItem = (p: [number, number, number], slot: number): Node => ({ block: "block_slot_item", inputs: { ...at(...p), slot } });
const setSlot = (p: [number, number, number], slot: number, stack: Node): Node => ({ block: "block_set_slot_item", inputs: { ...at(...p), slot, itemstack: stack } });
const join2 = (...parts: (string | Node)[]): Node => parts.map((p) => p).reduce((a, b) => ({ block: "text_join", inputs: { a, b } }) as Node) as Node;
const countText = (stack: Node): Node => ({ block: "text_from_number", inputs: { value: { block: "item_count", inputs: { itemstack: stack } } } });
const idText = (stack: Node): Node => ({ block: "item_id", inputs: { itemstack: stack } });
const get = (name: string): Node => ({ block: "local_itemstack_get", fields: { var: name } });
// "<label>=<id>x<count>;" of an extract, read from a local so the extract runs once.
const taken = (label: string, call: Node): Node[] => [
  { block: "local_itemstack_set", fields: { var: "s" }, inputs: { value: call } },
  { block: "local_text_set", fields: { var: "out" }, inputs: { value: join2({ block: "local_text_get", fields: { var: "out" } }, `${label}=`, idText(get("s")), "x", countText(get("s")), ";") } },
];
const procedure = (id: string, blocks: Node[], variables: unknown[] = []) =>
  write("procedure", id, { title: id, returnType: "string", program: { format: 1, variables, stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
const outVars = [{ name: "out", type: "text" }, { name: "s", type: "itemstack" }];
const returnOut: Node = { block: "return_text", inputs: { value: { block: "local_text_get", fields: { var: "out" } } } };

const A: [number, number, number] = [10, 101, 0]; // an empty vanilla chest
const B: [number, number, number] = [10, 101, 2]; // a vanilla chest to be filled
const NONE: [number, number, number] = [10, 101, 4]; // stone: no inventory
const E: [number, number, number] = [10, 101, 6]; // a vanilla chest for the extracts
const M: [number, number, number] = [12, 101, 0]; // the MCEdge block

// Insert: 40 + 40 diamonds stack over two calls (64 + 16), nothing is left over.
procedure("chest_insert", [
  { block: "return_text", inputs: { value: join2("r1=", countText(insert(A, "UP", stackOf("minecraft:diamond", 40))), " r2=", countText(insert(A, "UP", stackOf("minecraft:diamond", 40))),
    " s0=", countText(slotItem(A, 0)), " s1=", countText(slotItem(A, 1)), " id=", idText(slotItem(A, 0))) } },
]);
// Remainder: a full chest gives the whole stack back; a block with no inventory too.
procedure("chest_full", [
  { block: "for_range", fields: { var: "i" }, inputs: { from: 0, to: 26, step: 1, do: [{ block: "block_set_slot_item", inputs: { ...at(...B), slot: { block: "local_number_get", fields: { var: "i" } }, itemstack: stackOf("minecraft:stone", 64) } }] } },
  { block: "return_text", inputs: { value: join2("full=", countText(insert(B, "UP", stackOf("minecraft:diamond", 10))), " none=", countText(insert(NONE, "UP", stackOf("minecraft:dirt", 7)))) } },
], [{ name: "i", type: "number" }]);
// Extract: by id, by tag, by slot, capped at one stack, no match.
procedure("chest_extract", [
  setSlot(E, 0, stackOf("minecraft:diamond", 64)), setSlot(E, 1, stackOf("minecraft:diamond", 16)), setSlot(E, 2, stackOf("minecraft:stone", 5)), setSlot(E, 3, stackOf("minecraft:oak_log", 3)),
  { block: "local_text_set", fields: { var: "out" }, inputs: { value: "" } },
  ...taken("id", extract(E, "UP", -1, "minecraft:stone", 3)),
  ...taken("tag", extract(E, "UP", -1, "#minecraft:logs", 2)),
  ...taken("slot", extract(E, "UP", 1, "", 100)),
  ...taken("cap", extract(E, "UP", -1, "minecraft:diamond", 100)),
  ...taken("none", extract(E, "UP", -1, "minecraft:emerald", 1)),
  { block: "local_text_set", fields: { var: "out" }, inputs: { value: join2({ block: "local_text_get", fields: { var: "out" } }, "left=", countText(slotItem(E, 2))) } },
  returnOut,
], outVars);
// Face rules: slots 0-1 take from a side, slot 2 gives to a side.
procedure("machine_sides", [
  { block: "local_text_set", fields: { var: "out" }, inputs: { value: "" } },
  { block: "local_text_set", fields: { var: "out" }, inputs: { value: join2("in=", countText(insert(M, "UP", stackOf("minecraft:diamond", 5))), " s0=", idText(slotItem(M, 0)), "x", countText(slotItem(M, 0)), ";") } },
  setSlot(M, 2, stackOf("minecraft:iron_ingot", 4)),
  ...taken("out", extract(M, "UP", -1, "", 10)),
  ...taken("inslot", extract(M, "UP", -1, "minecraft:diamond", 10)),
  setSlot(M, 0, stackOf("minecraft:stone", 64)), setSlot(M, 1, stackOf("minecraft:stone", 64)),
  { block: "local_text_set", fields: { var: "out" }, inputs: { value: join2({ block: "local_text_get", fields: { var: "out" } }, "refused=", countText(insert(M, "UP", stackOf("minecraft:iron_ingot", 3))), " s2=", countText(slotItem(M, 2))) } },
  returnOut,
], outVars);

write("gui", "sorter_gui", { title: "Sorter", type: 1, width: 176, height: 166, components: [0, 1, 2].map((id) => ({ kind: "slot", x: 8 + 18 * id, y: 20, id })) });
write("block", "sorter", { texture: "textures/sorter.png", name: "Sorter", hasInventory: true, guiBoundTo: "sorter_gui", inventorySize: 3, inventoryStackSize: 64, inventoryInSlotIDs: [{ slot: 0 }, { slot: 1 }], inventoryOutSlotIDs: [{ slot: 2 }] });

const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
const API: Record<string, string> = {
  "forge-1.16.5": "getCapability(net.minecraftforge.items.CapabilityItemHandler.ITEM_HANDLER_CAPABILITY, side)",
  "neoforge-1.21.1": "Capabilities.ItemHandler.BLOCK, pos(x, y, z), side)",
  "neoforge-1.21.5": "Capabilities.ItemHandler.BLOCK, pos(x, y, z), side)",
  "neoforge-26.3": "Capabilities.Item.BLOCK, pos(x, y, z), side)",
  "fabric-1.21.5": "net.fabricmc.fabric.api.transfer.v1.item.ItemStorage.SIDED.find(level, pos(x, y, z), side)",
  "fabric-26.3": "net.fabricmc.fabric.api.transfer.v1.item.ItemStorage.SIDED.find(level, pos(x, y, z), side)",
};
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const gen = genOf(e.minecraft);
  const generated = generatedBlocks(gen, e.loader as "forge" | "neoforge" | "fabric");
  for (const id of ["block_insert_item", "block_extract_item"]) assert.ok(generated.has(id), `${e.id}: ${id} is generated`);
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  assert.doesNotMatch(out.stdout + out.stderr, /not generated|block_(insert|extract)_item/, `${e.id}: no warning about the blocks`);
  const read = (path: string) => readFileSync(join(dir, "out", e.id, base, path), "utf8");
  const helpers = read("procedures/ProcedureHelpers.java");
  assert.ok(helpers.includes(API[e.id]), `${e.id}: itemHandler asks the engine API with the side`);
  assert.match(helpers, /static [\w.<>]+ insertItem\([\w.]+ world, double x, double y, double z, [\w.]+ side, [\w.]+ stack\)/, `${e.id}: insertItem helper`);
  assert.match(helpers, /static [\w.<>]+ extractItem\([\w.]+ world, double x, double y, double z, [\w.]+ side, double slot, String filter, double count\)/, `${e.id}: extractItem helper`);
  assert.match(read("procedures/ChestInsertProcedure.java"), /ProcedureHelpers\.insertItem\(world, 10\.0, 101\.0, 0\.0, [\w.]*Direction\.UP,/, `${e.id}: the procedure calls insertItem with the side`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const place = (label: string, p: number[], block: string) => ({ op: "setblock", label, pos: p, block });
    const call = (label: string, procedure: string, expect: string) => ({ op: "call", label, procedure, expect });
    const steps = [
      { op: "command", command: "forceload add 0 0 40 40" },
      { op: "wait", ticks: 20 },
      place("chest A", A, "minecraft:chest"), place("chest B", B, "minecraft:chest"), place("stone", NONE, "minecraft:stone"), place("chest E", E, "minecraft:chest"), place("sorter", M, `${MOD}:sorter`),
      { op: "wait", ticks: 5 },
      call("insert stacks over two calls", "chest_insert", "r1=0 r2=0 s0=64 s1=16 id=minecraft:diamond"),
      call("a full chest and a block without an inventory give the stack back", "chest_full", "full=10 none=7"),
      call("extract by id, tag, slot, cap and no match", "chest_extract", "id=minecraft:stonex3;tag=minecraft:oak_logx2;slot=minecraft:diamondx16;cap=minecraft:diamondx64;none=minecraft:airx0;left=2"),
      call("face rules of an MCEdge block", "machine_sides", "in=0 s0=minecraft:diamondx5;out=minecraft:iron_ingotx4;inslot=minecraft:airx0;refused=3 s2=0"),
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q436 item transfer", steps }, timeoutSeconds: 900 });
    await mcp.close();
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    assert.ok(result.ok && result.failed === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`q436-item-transfer-check OK (${dir})`);
