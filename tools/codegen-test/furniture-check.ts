// Q368: connected furniture (table legs on the outer corners, sofa corners and arms) and display slots.
// Generated code on every engine (no Gradle). `--run [engine...]` also runs a scenario on a headless dedicated server
// per engine (heavy: Gradle + server): 2x2, 2x3 and 3x3 tables, an L sofa, both L directions, and clicks on display slots.
// usage: node tools/codegen-test/furniture-check.ts [--run neoforge-26.3 fabric-1.21.5]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { connect } from "../mcp-test/client.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "furniture";
const dir = makeTempDir("mcedge-q368-");
const pkg = "dev.mcedge.furniture";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Furniture", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q368", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get("block")!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), texture: "textures/block.png", ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
mkdirSync(join(dir, "models"), { recursive: true });
writeFileSync(join(dir, "textures/block.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
writeFileSync(join(dir, "models/leg.json"), JSON.stringify({ textures: { "0": "minecraft:block/oak_planks" }, elements: [{ from: [0, 0, 0], to: [2, 13, 2], faces: { up: { texture: "#0" } } }] }));
write("table", { name: "Table", connectedPattern: "Table", isWaterloggable: true, hasInventory: true, inventorySize: 1, inventoryStackSize: 1, displaySlots: [{ slot: 0, face: "Top", x: 8, y: 16.5, z: 8, size: 0.5, showCount: false }] });
write("desk", { name: "Desk", connectedPattern: "Table", connectedLegModel: "leg" });
write("sofa", { name: "Sofa", connectedPattern: "Sofa" });
// Two slots on the front, a right-click procedure-free block with a GUI-free inventory of four.
write("shelf", { name: "Shelf", rotationMode: 1, hasInventory: true, inventorySize: 4, inventoryStackSize: 64, displaySlots: [
  { slot: 0, face: "Front", x: 4, y: 8, z: -0.5, size: 0.4, showCount: true }, { slot: 3, face: "Front", x: 12, y: 8, z: -0.5, size: 0.4, showCount: true }, { slot: 9, face: "Top", x: 8, y: 16, z: 8, size: 0.4, showCount: false }] });
write("rack", { name: "Rack", rotationMode: 1, hasInventory: true, inventorySize: 4, inventoryStackSize: 256, displaySlots: [0, 1, 2, 3].map((slot) => ({ slot, face: "Front", x: slot % 2 ? 12 : 4, y: slot < 2 ? 12 : 4, z: 2, size: 0.4, showCount: true })) });
write("plain", { name: "Plain", hasInventory: true, inventorySize: 4 });

const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  assert.match(out.stdout + out.stderr, /display slots past the inventory/, `${e.id}: the slot past the inventory is warned about`);
  const root = join(dir, "out", e.id);
  const read = (path: string) => readFileSync(join(root, base, path), "utf8");
  const asset = (path: string) => JSON.parse(readFileSync(join(root, "src/main/resources/assets", MOD, path), "utf8"));
  const table = read("block/TableBlock.java");
  assert.match(table, /setValue\(LEG_NW, !north && !west\)/, `${e.id}: legs follow the neighbours`);
  assert.equal(table.split("updateShape(").length - 1, 2, `${e.id}: one updateShape, waterlogged and connected`);
  assert.match(table, /return connect\(super\.updateShape\(/, `${e.id}: neighbours update the state`);
  assert.equal(asset("blockstates/table.json").multipart.length, 5, `${e.id}: the top and four legs`);
  assert.equal(asset("models/block/table_inventory.json").elements.length, 5, `${e.id}: the item has all legs`);
  assert.equal(asset("models/item/table.json").parent, `${MOD}:block/table_inventory`, `${e.id}: item model`);
  assert.equal(asset("models/block/desk_leg.json").parent, `${MOD}:custom/leg`, `${e.id}: a project leg model`);
  const sofa = read("block/SofaBlock.java");
  assert.match(sofa, /FACING/, `${e.id}: a sofa faces the player`);
  assert.equal(asset("blockstates/sofa.json").multipart.length, 28, `${e.id}: 5 shapes and 2 arms in 4 directions`);
  for (const part of ["inner", "outer", "arm_left", "arm_right", "inventory"]) assert.ok(existsSync(join(root, "src/main/resources/assets", MOD, `models/block/sofa_${part}.json`)), `${e.id}: ${part}`);
  const shelf = read("block/entity/ShelfBlockEntity.java");
  assert.match(shelf, /DISPLAY = \{\{0, 0\.25, 0\.5, -0\.03125, 0\.4, 1, 1\}, \{3, 0\.75, 0\.5, -0\.03125, 0\.4, 1, 1\}\}/, `${e.id}: display places`);
  assert.match(read("client/ShelfDisplayRenderer.java"), /FIXED/, `${e.id}: renderer`);
  // Q374: more than a stack per slot.
  const rack = read("block/entity/RackBlockEntity.java");
  assert.match(rack, /saveAllItems\((tag|output), savedItems\(\)/, `${e.id}: saved with counts the game can save`);
  assert.match(rack, /int limit\(/, `${e.id}: slots past one stack`);
  assert.ok(!/savedItems|limit\(/.test(shelf), `${e.id}: other inventories are saved as before`);
  const plain = read("block/entity/PlainBlockEntity.java") + read("block/PlainBlock.java");
  assert.ok(!/DISPLAY|useDisplay|connect\(/.test(plain), `${e.id}: other blocks are unchanged`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  for (const engine of runEngines) {
    const legacy = engine === "forge-1.16.5";
    const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
    const block = (label: string, pos: number[], state: string[]) => ({ label, op: "read", what: "block", pos, expect: { matches: state.map((s) => `(?=.*${s})`).join("") } });
    const wait = (ticks: number) => ({ op: "wait", ticks });
    const legs = (nw: boolean, ne: boolean, se: boolean, sw: boolean) => [`leg_nw=${nw}`, `leg_ne=${ne}`, `leg_se=${se}`, `leg_sw=${sw}`];
    const sofa = (pos: number[], facing: string) => command(`sofa ${pos} ${facing}`, `setblock ${pos.join(" ")} ${MOD}:sofa[facing=${facing}]`);
    const shape = (s: string, left: boolean, right: boolean) => [`shape=${s}`, `arm_left=${left}`, `arm_right=${right}`];
    const use = (label: string, pos: number[], face: string, hit: number[], sneak = false) => ({ label, op: "useBlock", pos, face, hit, sneak });
    const stored = (label: string, pos: number[], slot: number, count: number) => command(label, `execute if data block ${pos.join(" ")} Items[{Slot:${slot}b,${legacy ? `Count:${count}b` : `count:${count}`}}]`, 1);
    const none = (label: string, pos: number[], slot: number) => command(label, `execute unless data block ${pos.join(" ")} Items[{Slot:${slot}b}]`, 1);
    const held = (label: string, item: string, n: number) => ({ label, op: "read", what: "count", item, expect: n });
    const steps = [
      { op: "command", command: "forceload add 0 0 40 40" },
      wait(40),
      { op: "player", name: "Dev", pos: [2.5, 101, -2.5] },
      command("floor", "fill 0 99 -4 40 99 30 minecraft:stone"),
      wait(100),
      command("one table", `setblock 1 100 1 ${MOD}:table`),
      block("it has four legs", [1, 100, 1], legs(true, true, true, true)),
      command("2x2 table", `fill 1 100 1 2 100 2 ${MOD}:table`),
      wait(2),
      block("north west", [1, 100, 1], legs(true, false, false, false)),
      block("south east", [2, 100, 2], legs(false, false, true, false)),
      command("3x3 table", `fill 1 100 1 3 100 3 ${MOD}:table`),
      wait(2),
      block("the middle has no leg", [2, 100, 2], legs(false, false, false, false)),
      block("an edge has no leg", [2, 100, 1], legs(false, false, false, false)),
      block("a corner has one", [3, 100, 1], legs(false, true, false, false)),
      command("break a corner", "setblock 3 100 1 minecraft:air"),
      wait(2),
      block("its neighbours get legs", [2, 100, 1], legs(false, true, false, false)),
      // An L: a row facing south along z=10 and a row facing east down x=10; the corner is the first block.
      sofa([10, 100, 10], "south"), sofa([11, 100, 10], "south"), sofa([12, 100, 10], "south"), sofa([10, 100, 11], "east"), sofa([10, 100, 12], "east"),
      wait(2),
      block("the corner turns inwards, its second back on the west", [10, 100, 10], shape("inner_right", false, false)),
      block("the middle of the row", [11, 100, 10], shape("straight", false, false)),
      block("the east end has the left arm", [12, 100, 10], shape("straight", true, false)),
      block("the piece below the corner", [10, 100, 11], shape("straight", false, false)),
      block("the south end has the right arm", [10, 100, 12], shape("straight", false, true)),
      // The other hand: the corner with its second back on the east.
      sofa([22, 100, 10], "south"), sofa([21, 100, 10], "south"), sofa([22, 100, 11], "west"),
      wait(2),
      block("a corner to the other side", [22, 100, 10], shape("inner_left", false, false)),
      block("the west end has the right arm", [21, 100, 10], shape("straight", false, true)),
      block("the piece below it has the left arm", [22, 100, 11], shape("straight", true, false)),
      // An outer corner: fronts to the south and the east.
      sofa([30, 100, 12], "south"), sofa([30, 100, 11], "east"), sofa([29, 100, 12], "south"),
      wait(2),
      block("an outer corner", [30, 100, 12], shape("outer_left", false, false)),
      block("the piece behind it", [30, 100, 11], shape("straight", true, false)),
      // Display slots.
      command("a table alone", `setblock 5 100 20 ${MOD}:table`),
      wait(2),
      { label: "hold 5 apples", op: "give", item: "minecraft:apple", count: 5, hold: true },
      use("put on the table", [5, 100, 20], "up", [0.5, 1, 0.5]),
      stored("one apple lies there", [5, 100, 20], 0, 1),
      held("four are left", "minecraft:apple", 4),
      use("click it again", [5, 100, 20], "up", [0.5, 1, 0.5]),
      held("it is full", "minecraft:apple", 4),
      command("a shelf facing east", `setblock 8 100 20 ${MOD}:shelf[facing=east]`),
      // Facing east, the front is x=1; its left slot (x 4 facing north) is at z 0.25.
      use("put on the first slot", [8, 100, 20], "east", [1, 0.5, 0.25]),
      stored("four apples in slot 0", [8, 100, 20], 0, 4),
      none("slot 3 is empty", [8, 100, 20], 3),
      use("take one", [8, 100, 20], "east", [1, 0.5, 0.3]),
      stored("three are left", [8, 100, 20], 0, 3),
      held("one in the inventory", "minecraft:apple", 1),
      use("put it on the other slot", [8, 100, 20], "east", [1, 0.5, 0.75]),
      stored("one apple in slot 3", [8, 100, 20], 3, 1),
      use("click the back", [8, 100, 20], "west", [0, 0.5, 0.25]),
      stored("the back does nothing", [8, 100, 20], 0, 3),
      use("sneak and take all", [8, 100, 20], "east", [1, 0.5, 0.25], true),
      none("slot 0 is empty", [8, 100, 20], 0),
      held("three in the inventory", "minecraft:apple", 3),
      // Q374: a slot of 256; block facing north, the front is z=0, recessed displays.
      command("a rack", `setblock 11 100 20 ${MOD}:rack[facing=north]`),
      { label: "hold 64 diamonds", op: "give", item: "minecraft:diamond", count: 64, hold: true },
      ...Array.from({ length: 5 }, (_, i) => [
        use(`put stack ${i + 1} on slot 3`, [11, 100, 20], "north", [0.75, 0.2, 0]),
        ...(i < 4 ? [{ op: "give", item: "minecraft:diamond", count: 64, hold: true }] : []),
      ]).flat(),
      command("256 are stored", "data get block 11 100 20 counts[3]", 256),
      held("the fifth stack does not fit", "minecraft:diamond", 64),
      command("read back by itself", "data merge block 11 100 20 {note:1}"),
      command("the count is kept", "data get block 11 100 20 counts[3]", 256),
      { label: "empty hand", op: "give", item: "minecraft:air", count: 1, hold: true },
      use("sneak and take all 256", [11, 100, 20], "north", [0.75, 0.2, 0], true),
      held("256 in the inventory", "minecraft:diamond", 256),
      none("slot 3 is empty", [11, 100, 20], 3),
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q368 furniture", steps }, timeoutSeconds: 900 });
    await mcp.close();
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    assert.ok(result.ok && result.failed === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 1800)}`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`furniture-check OK (${dir})`);
