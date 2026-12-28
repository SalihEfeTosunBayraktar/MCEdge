// Q472: item transport (the item_transport add-on): path blocks that carry stacks. Generated code on every engine and the
// add-on's rules (no Gradle). `--run [engine...]` also runs belts on a headless dedicated server per engine (heavy: Gradle +
// server), twice on one world; every case counts all apples before and after, in containers, on belts and on the ground.
// usage: node tools/codegen-test/q472-transport-check.ts [--run neoforge-26.3 fabric-1.21.5]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement, typeFields, typeForProject } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { engineCoverage } from "../../src/engines/coverage.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { generatedElements } from "../../src/generator/generate.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { connect } from "../mcp-test/client.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);
const MOD = "belts";
const pkg = "dev.mcedge.belts";

function makeProject(addons: string[]): string {
  const dir = makeTempDir("mcedge-q472t-");
  writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Belts", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q472", license: "MIT", website: "", credits: "", logo: "", dependencies: [], addons } }, null, 2));
  const write = (typeId: string, id: string, values: Record<string, unknown>) => {
    const type = typeRegistry().byId.get(typeId)!;
    mkdirSync(join(dir, "elements", type.folder), { recursive: true });
    writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
  };
  const block = (id: string, values: Record<string, unknown>) => write("block", id, { name: id, texture: "textures/block.png", ...values });
  mkdirSync(join(dir, "textures"), { recursive: true });
  writeFileSync(join(dir, "textures/block.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
  writeFileSync(join(dir, "textures/still.png"), readFileSync(join(ROOT, "config/starters/belt/belt_stopped.png")));
  block("belt", { connectedPattern: "Path", transportItems: true, transportSpeed: 2, isWaterloggable: true });
  block("fast_belt", { connectedPattern: "Path", transportItems: true, transportSpeed: 10, transportCapacity: 2, transportStackSize: 16, transportItemScale: 0.75 });
  // Several ways out, the open end, redstone and a filter: apples only to the south, all else anywhere but there.
  block("splitter", { connectedPattern: "Path", transportItems: true, transportSpeed: 5, transportOutputs: "All" });
  block("sides", { connectedPattern: "Path", transportItems: true, transportSpeed: 5, transportOutputs: "Sides" });
  block("dropper", { connectedPattern: "Path", transportItems: true, transportSpeed: 5, transportEnd: "Drop" });
  block("stopping", { connectedPattern: "Path", transportItems: true, transportSpeed: 5, transportRedstone: "Stop", textureTop: "textures/block.png", transportStoppedTexture: "textures/still.png" });
  block("running", { connectedPattern: "Path", transportItems: true, transportSpeed: 5, transportRedstone: "Run" });
  block("sorter", { connectedPattern: "Path", transportItems: true, transportSpeed: 5, transportOutputs: "All", transportEnd: "Drop", transportFilter: "sort" });
  // Leaves alone what is on it, and one with a collide procedure of its own.
  block("still", { connectedPattern: "Path", transportItems: true, transportSpeed: 2, transportPickup: false, transportEntities: false });
  block("marking", { connectedPattern: "Path", transportItems: true, transportSpeed: 2, onEntityCollides: "mark" });
  write("procedure", "mark", { title: "mark", returnType: "none", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" },
    { block: "block_place", fields: { block: "minecraft:emerald_block" }, inputs: { x: { block: "dep_number", fields: { dep: "x" } }, y: 103, z: { block: "dep_number", fields: { dep: "z" } } } }] }] } });
  // The procedure blocks: a station lifts sticks off into the chest above it; the others are called by the scenario.
  type Node = Record<string, unknown>;
  const dep = (name: string): Node => ({ block: "dep_number", fields: { dep: name } });
  const here = { x: dep("x"), y: dep("y"), z: dep("z") };
  const proc = (id: string, returnType: string, blocks: Node[]) => write("procedure", id, { title: id, returnType, globalTrigger: "no_ext_trigger", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
  const number = (id: string, node: Node) => proc(id, "number", [{ block: "return_number", inputs: { value: node } }]);
  const carried = (index: number): Node => ({ block: "transport_stack", inputs: { ...here, index } });
  const above = { ...here, y: { block: "math_arithmetic", fields: { op: "ADD" }, inputs: { a: dep("y"), b: 1 } } };
  block("station", { connectedPattern: "Path", transportItems: true, transportSpeed: 2, onTickUpdate: "lift", tickRate: 2 });
  proc("lift", "none", [{ block: "if", inputs: { cond: { block: "item_is", fields: { item: "minecraft:stick" }, inputs: { itemstack: carried(0) } }, then: [
    { block: "world_drop_item", inputs: { ...above, itemstack: { block: "block_insert_item", inputs: { ...above, side: { block: "direction", fields: { value: "UP" } }, itemstack: { block: "transport_take", inputs: { ...here, index: 0 } } } } } }] } }]);
  number("carried_count", { block: "transport_count", inputs: here });
  number("second_size", { block: "item_count", inputs: { itemstack: carried(1) } });
  number("put_twenty", { block: "item_count", inputs: { itemstack: { block: "transport_put", inputs: { ...here, itemstack: { block: "item_stack", fields: { item: "minecraft:apple" }, inputs: { count: 20 } } } } } });
  proc("take_first", "none", [{ block: "world_drop_item", inputs: { ...here, z: { block: "math_arithmetic", fields: { op: "ADD" }, inputs: { a: dep("z"), b: 3 } }, itemstack: { block: "transport_take", inputs: { ...here, index: 0 } } } }]);
  for (const [id, value] of [["halt", false], ["go", true]] as const) proc(id, "none", [{ block: "transport_set_running", inputs: { ...here, value } }]);
  number("is_running", { block: "logic_ternary_number", inputs: { cond: { block: "transport_running", inputs: here }, a: 1, b: 0 } });
  write("procedure", "sort", { title: "sort", returnType: "logic", globalTrigger: "no_ext_trigger", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" },
    { block: "return_logic", inputs: { value: { block: "logic_negate", inputs: { value: { block: "logic_operation", fields: { op: "XOR" }, inputs: {
      a: { block: "item_is", fields: { item: "minecraft:apple" }, inputs: { itemstack: { block: "dep_itemstack", fields: { dep: "itemstack" } } } },
      b: { block: "compare_directions", inputs: { a: { block: "dep_direction", fields: { dep: "direction" } }, b: { block: "direction", fields: { value: "SOUTH" } } } } } } } } } }] }] } });
  block("gutter", { connectedPattern: "Path" });
  // Has an inventory of its own, so the transport field is hidden and does nothing.
  block("crate", { connectedPattern: "Path", hasInventory: true, transportItems: true });
  // All apples from the given x and z on, 68 by 49 blocks: in containers and on belts, and lying on the ground.
  const java = (gen: string, code: string) => ({ block: "java_code", fields: { deps: "world,x,z", imports: "", gen, loader: "any", code } });
  const modern = `net.minecraft.server.level.ServerLevel level = (net.minecraft.server.level.ServerLevel) world;
int n = 0;
for (net.minecraft.core.BlockPos p : net.minecraft.core.BlockPos.betweenClosed((int) x - 2, 95, (int) z - 2, (int) x + 66, 112, (int) z + 47)) {
    if (!level.isLoaded(p) || !level.getBlockState(p).hasBlockEntity() || !(level.getBlockEntity(p) instanceof net.minecraft.world.Container box)) continue;
    for (int i = 0; i < box.getContainerSize(); i++) if (box.getItem(i).is(net.minecraft.world.item.Items.APPLE)) n += box.getItem(i).getCount();
}
for (net.minecraft.world.entity.item.ItemEntity e : level.getEntitiesOfClass(net.minecraft.world.entity.item.ItemEntity.class, new net.minecraft.world.phys.AABB(x - 10, 60, z - 10, x + 76, 130, z + 60))) if (e.getItem().is(net.minecraft.world.item.Items.APPLE)) n += e.getItem().getCount();
return n;`;
  write("procedure", "apples", { title: "apples", returnType: "number", globalTrigger: "no_ext_trigger", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" },
    java("26.3", modern), java("1.21.5", modern), java("1.21.1", modern),
    java("1.16.5", `net.minecraft.world.server.ServerWorld level = (net.minecraft.world.server.ServerWorld) world;
int n = 0;
for (net.minecraft.util.math.BlockPos p : net.minecraft.util.math.BlockPos.betweenClosed((int) x - 2, 95, (int) z - 2, (int) x + 66, 112, (int) z + 47)) {
    if (!level.isLoaded(p) || !(level.getBlockEntity(p) instanceof net.minecraft.inventory.IInventory)) continue;
    net.minecraft.inventory.IInventory box = (net.minecraft.inventory.IInventory) level.getBlockEntity(p);
    for (int i = 0; i < box.getContainerSize(); i++) if (box.getItem(i).getItem() == net.minecraft.item.Items.APPLE) n += box.getItem(i).getCount();
}
for (net.minecraft.entity.item.ItemEntity e : level.getEntitiesOfClass(net.minecraft.entity.item.ItemEntity.class, new net.minecraft.util.math.AxisAlignedBB(x - 10, 60, z - 10, x + 76, 130, z + 60))) if (e.getItem().getItem() == net.minecraft.item.Items.APPLE) n += e.getItem().getCount();
return n;`),
    { block: "return_number", inputs: { value: -1 } }] }] } });
  const loaded = (gen: string, cls: string, pos: string) => java(gen, `return ((${cls}) world).isLoaded(new ${pos}((int) x, 100, (int) z)) ? 1 : 0;`);
  write("procedure", "loaded", { title: "loaded", returnType: "number", globalTrigger: "no_ext_trigger", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" },
    ...["26.3", "1.21.5", "1.21.1"].map((gen) => loaded(gen, "net.minecraft.world.level.Level", "net.minecraft.core.BlockPos")), loaded("1.16.5", "net.minecraft.world.World", "net.minecraft.util.math.BlockPos"),
    { block: "return_number", inputs: { value: -1 } }] }] } });
  // A fresh block entity takes the update a client gets: 0 when it then holds the same stacks, places and numbers.
  const be = `${pkg}.block.entity.BeltBlockEntity`;
  const compare = (Stack: string) => `int[] a = be.carrier().save(), b = fresh.carrier().save(), c = be.carrier().sent(false), d = fresh.carrier().sent(false);
if (!java.util.Arrays.equals(a, b)) return 1;
for (int i = 0; i < 4; i++) if (!${Stack}.matches(be.getItem(i), fresh.getItem(i))) return 2;
for (int i = 1; i < 5; i++) if (c[i] != d[i] || (c[i] == 0) != be.getItem(i - 1).isEmpty()) return 3;
return 0;`;
  const copy = (gen: string, load: string) => ({ block: "java_code", fields: { deps: "world,x,y,z", imports: "", gen, loader: "any", code: `net.minecraft.core.BlockPos p = new net.minecraft.core.BlockPos((int) x, (int) y, (int) z);
${be} be = (${be}) world.getBlockEntity(p);
net.minecraft.nbt.CompoundTag tag = ((net.minecraft.network.protocol.game.ClientboundBlockEntityDataPacket) be.getUpdatePacket()).getTag();
if (tag.contains("mcedge_data") || !be.getUpdateTag(world.registryAccess()).contains("mcedge_data")) return 4;
${be} fresh = (${be}) be.getType().create(p, be.getBlockState());
${load}
${compare("net.minecraft.world.item.ItemStack")}` } });
  const plain = "fresh.loadWithComponents(tag, world.registryAccess());";
  write("procedure", "client_copy", { title: "client_copy", returnType: "number", globalTrigger: "no_ext_trigger", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" },
    copy("26.3", "fresh.loadWithComponents(net.minecraft.world.level.storage.TagValueInput.create(net.minecraft.util.ProblemReporter.DISCARDING, world.registryAccess(), tag));"), copy("1.21.5", plain), copy("1.21.1", plain),
    { block: "java_code", fields: { deps: "world,x,y,z", imports: "", gen: "1.16.5", loader: "any", code: `net.minecraft.util.math.BlockPos p = new net.minecraft.util.math.BlockPos((int) x, (int) y, (int) z);
${be} be = (${be}) world.getBlockEntity(p);
if (be.getUpdatePacket() == null) return 4;
${be} fresh = (${be}) be.getType().create();
fresh.load(be.getBlockState(), be.getUpdateTag());
${compare("net.minecraft.item.ItemStack")}` } },
    { block: "return_number", inputs: { value: -1 } }] }] } });
  return dir;
}

// ---- The add-on
const type = typeRegistry().byId.get("block")!;
const own = typeFields(type).filter((f) => f.addon === "item_transport").map((f) => f.key);
assert.ok(own.includes("transportItems") && own.includes("transportSpeed"), "the fields belong to the add-on");
assert.ok(!typeFields(typeForProject(type, {})).some((f) => own.includes(f.key)) && typeFields(typeForProject(type, {})).some((f) => f.key === "connectedPattern"), "without the add-on: transport fields hidden, the path stays");
const tr = JSON.parse(readFileSync(join(ROOT, "config/element-types/tr.json"), "utf8"));
for (const key of own) assert.ok(JSON.stringify(tr).includes(`"${key}":{"label"`), `${key} has Turkish texts`);
const off = makeProject([]);
const issues = validateProject(loadProject(off), off).filter((i) => i.code === "addonDisabled");
assert.ok(issues.some((i) => i.path === "block/belt.transportItems") && !issues.some((i) => /gutter|crate/.test(i.path)), `validation names the belts only: ${JSON.stringify(issues)}`);
const left = generatedElements(loadProject(off), listEngines()[0]);
assert.ok(left.skipped.some((s) => s.id === "belt") && !left.skipped.some((s) => s.id === "gutter"), "the generator leaves the belts out");

// ---- Generated code
const dir = makeProject(["item_transport"]);
assert.deepEqual(validateProject(loadProject(dir), dir).filter((i) => i.level !== "warning"), [], "the project is valid");
const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  assert.match(out.stdout + out.stderr, /block\/crate: a block that moves items has no inventory of its own/, `${e.id}: warned`);
  const file = (path: string) => join(dir, "out", e.id, base, path);
  const read = (path: string) => readFileSync(file(path), "utf8");
  const belt = read("block/entity/BeltBlockEntity.java");
  assert.match(belt, /new dev\.mcedge\.belts\.block\.path\.ItemCarrier\(4, 0\.1F, new int\[\] \{0\}, false, 0\)/, `${e.id}: four stacks, two blocks per second`);
  assert.match(belt, /return this\.carrier\.takes\(this, this\.getBlockState\(\), index, side\)/, `${e.id}: hoppers ask the carrier`);
  assert.match(read("block/path/ItemCarrier.java"), /accept\([^]*deliver\([^]*insert\(/, `${e.id}: stacks are handed on`);
  assert.equal(belt.split('"transport"').length - 1, e.minecraft === "1.16.5" ? 3 : 4, `${e.id}: places are saved and loaded`);
  assert.match(e.minecraft === "1.16.5" ? belt : read("block/BeltBlock.java"), /carry\(\)/, `${e.id}: it ticks`);
  assert.match(belt, /void setChanged\(\) \{\s*super\.setChanged\(\);\s*this\.carrier\.touch\(\);/, `${e.id}: changes from outside are sent`);
  if (e.minecraft !== "1.16.5") assert.match(read("block/BeltBlock.java"), /isClientSide\(\)\) return \(level[^]*?carry\(\)[^]*?return \(level/, `${e.id}: it moves on both sides`);
  assert.match(read("block/BeltBlock.java"), /entityInside\([^]*?carryEntity\(entity\)/, `${e.id}: carries what is on it`);
  assert.ok(!/entityInside|carryEntity/.test(read("block/StillBlock.java")), `${e.id}: switched off`);
  const marking = read("block/MarkingBlock.java");
  assert.ok(marking.split("void entityInside(").length === 2 && /MarkProcedure\.execute[^]*carryEntity/.test(marking), `${e.id}: one method for the procedure and the carrying`);
  assert.match(read("client/BeltTransportRenderer.java"), /SCALE = 0\.5F/, `${e.id}: drawn at half size`);
  assert.match(read("client/FastBeltTransportRenderer.java"), /SCALE = 0\.75F/, `${e.id}: drawn larger`);
  assert.ok(![belt, read("block/path/ItemCarrier.java"), read("block/BeltBlock.java")].some((code) => /net\.minecraft\.client/.test(code)), `${e.id}: no client classes where a server loads them`);
  assert.ok(!existsSync(file("client/CrateTransportRenderer.java")), `${e.id}: only what carries stacks is drawn`);
  assert.match(read("block/entity/CrateBlockEntity.java"), /getUpdateTag\([^]*?return this\.save/, `${e.id}: the crate's updates are as ever`);
  assert.match(read("block/entity/FastBeltBlockEntity.java"), /return 16;[^]*ItemCarrier\(2, 0\.5F, /, `${e.id}: two stacks of 16`);
  assert.match(read("block/entity/SplitterBlockEntity.java"), /new int\[\] \{0, 1, 2\}, false, 0\)/, `${e.id}: three ways out`);
  assert.match(read("block/entity/SidesBlockEntity.java"), /new int\[\] \{1, 2\}, false, 0\)/, `${e.id}: left and right`);
  assert.match(read("block/entity/DropperBlockEntity.java"), /, true, 0\)/, `${e.id}: falls off`);
  assert.match(read("block/entity/StoppingBlockEntity.java"), /, false, 1\)/, `${e.id}: stops with a signal`);
  const asset = (path: string) => JSON.parse(readFileSync(join(dir, "out", e.id, "src/main/resources/assets", MOD, path), "utf8"));
  const variants = asset("blockstates/stopping.json").variants;
  assert.equal(Object.keys(variants).length, 40, `${e.id}: a state for each direction, shape, running or not`);
  assert.equal(variants["facing=east,shape=left,running=false"].model, `${MOD}:block/stopping_left_stopped`);
  for (const shape of ["", "_left", "_right", "_up", "_down"]) {
    const { textures } = asset(`models/block/stopping${shape}_stopped.json`);
    assert.equal(textures.up, `${MOD}:block/stopping_stopped`, `${e.id}: the stopped texture on top${shape}`);
    assert.equal(textures.down, `${MOD}:block/stopping`, `${e.id}: the others stay`);
  }
  assert.ok(!/RUNNING/.test(read("block/BeltBlock.java")) && Object.keys(asset("blockstates/belt.json").variants).length === 20, `${e.id}: no such state without the texture`);
  assert.match(read("block/entity/RunningBlockEntity.java"), /, false, -1\)/, `${e.id}: runs with a signal`);
  assert.match(read("block/entity/SorterBlockEntity.java"), /boolean passes\([^]*?SortProcedure\.execute\(/, `${e.id}: the filter is asked`);
  assert.ok(!/passes\(/.test(belt), `${e.id}: no filter, none asked`);
  assert.ok(!existsSync(file("block/entity/GutterBlockEntity.java")), `${e.id}: a path that carries nothing has no block entity`);
  assert.ok(!/arrier/.test(read("block/entity/CrateBlockEntity.java")), `${e.id}: the crate is an ordinary inventory`);
  console.log(`${e.id}: generated code OK`);
}

// The editor marks a field that no engine generates; these are generated on all.
const generatedFields = ["connectedLeftCurveModel", "connectedRightCurveModel", "connectedUpModel", "connectedDownModel", "connectedPaths",
  ...(JSON.parse(readFileSync(join(ROOT, "config/project-addons/item_transport.json"), "utf8")).fields as { fields: { key: string }[] }[]).flatMap((g) => g.fields.map((f) => f.key))];
for (const e of listEngines()) assert.deepEqual(generatedFields.filter((key) => engineCoverage(e).block[key] !== true), [], `${e.id}: fields listed as generated`);

// ---- Server
for (const engine of runEngines) {
  const legacy = engine === "forge-1.16.5";
  const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
  const wait = (ticks: number) => ({ op: "wait", ticks });
  type P = [number, number, number];
  const put = ([x, y, z]: P, block: string) => command(`${block} at ${x},${y},${z}`, `setblock ${x} ${y} ${z} ${block}`);
  const belt = (p: P, facing = "east", id = "belt") => put(p, `${MOD}:${id}[facing=${facing}]`);
  const stack = (slot: number, count: number) => `{Slot:${slot}b,id:"minecraft:apple",${legacy ? `Count:${count}b` : `count:${count}`}}`;
  const fill = ([x, y, z]: P, ...counts: number[]) => command(`apples ${counts} into ${x},${y},${z}`, `data merge block ${x} ${y} ${z} {Items:[${counts.map((c, i) => stack(i, c)).join(",")}],transport:[I;]}`);
  const apples = (label: string, n: number, at = 0) => ({ label: `${label}: ${n} apples in all`, op: "call", procedure: "apples", pos: [at, 100, at], expect: n });
  /** Where a slot's stack is: the progress in millionths times four, plus the side. */
  const place = (label: string, [x, y, z]: P, slot: number, min: number, max = min) => command(label, `data get block ${x} ${y} ${z} transport[${slot}]`, { min, max });
  const has = (label: string, [x, y, z]: P, slot: number, count: number) => command(label, `execute if data block ${x} ${y} ${z} Items[${stack(slot, count)}]`, 1);
  const hasNone = (label: string, [x, y, z]: P) => command(label, `execute unless data block ${x} ${y} ${z} Items[0]`, 1);
  const END = 4000000, near = 40;
  const clean = (label: string, n: number) => [apples(label, n), command("empty the field", `fill 0 99 0 63 104 30 minecraft:air`), command("floor", "fill 0 98 0 63 98 30 minecraft:stone"), command("no items left", `kill @e[type=minecraft:item]`), wait(2), apples("cleared", 0)];
  const start = [command("chunks", "forceload add -16 -16 63 47"), wait(100), put([0, 104, 0], "minecraft:gold_block"), command("room", "fill 0 99 0 63 104 30 minecraft:air"), command("floor", "fill 0 98 0 63 98 30 minecraft:stone"), wait(5), command("no items", "kill @e[type=minecraft:item]"), wait(2), apples("start", 0)];

  const count = (label: string, [x, y, z]: P, item: string, expect: unknown) => command(label, `data get block ${x} ${y} ${z} Items[{id:"minecraft:${item}"}].${legacy ? "Count" : "count"}`, expect);
  const line = (from: P, n: number, id = "belt") => Array.from({ length: n }, (_, i) => belt([from[0] + i, from[1], from[2]], "east", id));
  const CHEST = "minecraft:chest[facing=west]";
  const sticks = ([x, y, z]: P, n: number) => command(`sticks into ${x},${y},${z}`, `data merge block ${x} ${y} ${z} {Items:[${Array.from({ length: n }, (_, i) => stack(i, 1).replace("apple", "stick")).join(",")}]}`);
  /** A chest with stone in every slot but the last ones given as apples (0: empty). */
  const stuffed = ([x, y, z]: P, last: number) => command(`a chest with ${last} apples and else full`, `data merge block ${x} ${y} ${z} {Items:[${[...Array.from({ length: 26 }, (_, i) => stack(i, 64).replace("apple", "stone")), last ? stack(26, last) : stack(26, 64).replace("apple", "stone")].join(",")}]}`);

  const single = [
    belt([2, 100, 2]), fill([2, 100, 2], 5), wait(3),
    place("the stack moves", [2, 100, 2], 0, 2200000, END - 400000),
    wait(20), place("it waits at the open end", [2, 100, 2], 0, END),
    fill([2, 100, 2], 5, 7), wait(20),
    place("the next one stops behind it", [2, 100, 2], 1, 3000000 - near, 3000000 + near),
    { label: "a client gets the same", op: "call", procedure: "client_copy", pos: [2, 100, 2], expect: 0 },
    // A hopper gives single apples. From above they come in at the middle, where three of the four places are.
    belt([8, 100, 2]), put([8, 101, 2], "minecraft:hopper[facing=down]"), fill([8, 101, 2], 5), wait(120),
    has("a hopper above fills the front half", [8, 100, 2], 2, 1), has("the other two apples wait", [8, 101, 2], 0, 2),
    // From behind all four fit.
    belt([25, 100, 2]), put([24, 100, 2], "minecraft:hopper[facing=east]"), fill([24, 100, 2], 5), wait(120), has("a hopper behind fills the belt", [25, 100, 2], 3, 1), has("the fifth apple waits", [24, 100, 2], 0, 1),
    // From the front nothing goes in, and nothing is pulled out below.
    belt([12, 100, 2]), put([13, 100, 2], "minecraft:hopper[facing=west]"), fill([13, 100, 2], 1), wait(30), hasNone("nothing comes in at the front", [12, 100, 2]),
    belt([20, 100, 2]), put([20, 99, 2], "minecraft:hopper[facing=down]"), fill([20, 100, 2], 3), wait(30), hasNone("a hopper below pulls nothing", [20, 99, 2]),
    // East's left is the north.
    belt([16, 100, 2]), put([16, 100, 1], "minecraft:hopper[facing=south]"), fill([16, 100, 1], 1), wait(40), place("a stack from the left keeps its side", [16, 100, 2], 0, END + 1),
    // Largest stack: what a data command puts in is cut by nothing, what a hopper puts in stays single.
    apples("moving loses nothing", 12 + 5 + 5 + 1 + 3 + 1),
    // Broken, blown up by a command and replaced by another belt: everything drops.
    command("break the belt", "setblock 2 100 2 minecraft:air destroy"), command("replace a belt", `setblock 8 100 2 ${MOD}:fast_belt[facing=east] destroy`), wait(5),
    apples("broken and replaced", 27),
    ...clean("before the restart", 27),
    belt([2, 100, 2]), fill([2, 100, 2], 5, 7), wait(30), belt([4, 100, 2], "north"), fill([4, 100, 2], 9), wait(30),
    // Saved on the way: a line that still moves.
    ...line([20, 100, 2], 20), put([40, 100, 2], CHEST), fill([20, 100, 2], 1, 2, 3, 4), fill([22, 100, 2], 5, 6, 7, 8), wait(20),
  ];
  const handoff = [
    // A corner, two steps up, two down, into a chest.
    ...line([2, 100, 2], 2), belt([4, 100, 2], "south"), belt([4, 100, 3], "east"), belt([5, 100, 3]), belt([6, 101, 3]), belt([7, 102, 3]), belt([8, 101, 3]), belt([9, 100, 3]), put([10, 100, 3], CHEST),
    fill([2, 100, 2], 64, 1, 7, 9), wait(20), apples("on the way", 81), wait(200), hasNone("the first belt is empty", [2, 100, 2]), hasNone("the last belt is empty", [9, 100, 3]),
    { label: "all in the chest", op: "command", command: "execute if data block 10 100 3 Items[0]", expect: 1 }, apples("corner and slopes", 81),
    ...clean("corner and slopes", 81),
    // A full chest: the belts fill up and wait; a chest with room for four takes four; emptied, it takes the rest.
    ...line([2, 100, 6], 3), put([5, 100, 6], CHEST), stuffed([5, 100, 6], 0), fill([2, 100, 6], 5, 6, 7, 8), wait(120),
    place("it waits at the full chest", [4, 100, 6], 0, 0, END + 3), hasNone("the first belt has moved on", [2, 100, 6]), apples("full chest", 26),
    stuffed([5, 100, 6], 60), wait(60), apples("partly full chest", 86), count("the chest is filled up", [5, 100, 6], "apple", 64),
    command("empty the chest", "data merge block 5 100 6 {Items:[]}"), wait(120), hasNone("the rest is through", [4, 100, 6]), count("all of the rest", [5, 100, 6], "apple", 22), apples("the rest", 22),
    ...clean("full chest", 22),
    // Two lines into one: both get through while both wait.
    ...line([2, 100, 10], 8), put([10, 100, 10], CHEST), belt([5, 100, 9], "south"), belt([5, 100, 8], "south"),
    ...[2, 3, 4].map((x) => fill([x, 100, 10], 1, 1, 1, 1)), sticks([5, 100, 9], 4), sticks([5, 100, 8], 4), wait(85),
    count("some apples are through", [10, 100, 10], "apple", { min: 3, max: 10 }), count("and some sticks", [10, 100, 10], "stick", { min: 3, max: 8 }), wait(250),
    count("all apples", [10, 100, 10], "apple", 12), count("all sticks", [10, 100, 10], "stick", 8), apples("two into one", 12),
    ...clean("two into one", 12),
    // A loop: goes round without losing anything; completely full it stands still; broken it drops everything.
    belt([2, 100, 2]), belt([3, 100, 2], "south"), belt([3, 100, 3], "west"), belt([2, 100, 3], "north"), fill([2, 100, 2], 3, 4, 5), wait(203), apples("loop", 12),
    ...([[2, 100, 2], [3, 100, 2], [3, 100, 3], [2, 100, 3]] as P[]).map((q) => fill(q, 2, 2, 2, 2)), wait(100), apples("full loop", 32),
    command("break the loop", "fill 2 100 2 3 100 3 minecraft:air destroy"), wait(3), apples("broken loop", 32),
    ...clean("loop", 32),
    // Broken in the middle while everything moves.
    ...line([2, 100, 2], 8), put([10, 100, 2], CHEST), fill([2, 100, 2], 1, 2, 3, 4), fill([4, 100, 2], 5, 6, 7, 8), fill([6, 100, 2], 9, 10, 11, 12), wait(15),
    command("break one", "setblock 5 100 2 minecraft:air destroy"), wait(3), apples("broken while moving", 78), belt([5, 100, 2]), wait(200), apples("mended", 78), hasNone("mended: it goes on", [4, 100, 2]),
    ...clean("broken while moving", 78),
    // A path crossing above: the lower one passes under it and nothing changes lines.
    ...line([2, 100, 6], 5), put([7, 100, 6], CHEST), belt([4, 101, 7], "north"), belt([4, 101, 6], "north"), belt([4, 101, 5], "north"), put([4, 101, 4], "minecraft:chest[facing=south]"),
    fill([2, 100, 6], 5), fill([4, 101, 7], 7), wait(120), count("under the crossing", [7, 100, 6], "apple", 5), count("over it", [4, 101, 4], "apple", 7), ...clean("crossing", 12),
    // Without a way ahead the lower path climbs and joins the upper one from the side.
    ...line([2, 100, 6], 2), belt([4, 101, 6], "north"), belt([4, 101, 5], "north"), put([4, 101, 4], "minecraft:chest[facing=south]"), fill([2, 100, 6], 5), wait(120),
    count("climbs and joins from the side", [4, 101, 4], "apple", 5), ...clean("climb", 5),
    // Head on, into the side of a slope and into a path that carries nothing: it waits.
    belt([2, 100, 2]), belt([3, 100, 2], "west"), fill([2, 100, 2], 3), fill([3, 100, 2], 4),
    belt([8, 100, 2]), belt([9, 101, 2]), belt([8, 100, 3], "north"), fill([8, 100, 3], 5), belt([14, 100, 2]), put([15, 100, 2], `${MOD}:gutter[facing=east]`), fill([14, 100, 2], 6), wait(60),
    has("head on: stays", [2, 100, 2], 0, 3), has("head on: the other too", [3, 100, 2], 0, 4), has("beside a slope: stays", [8, 100, 3], 0, 5), has("a path without transport: stays", [14, 100, 2], 0, 6), ...clean("nowhere to go", 18),
    // Smaller stacks: the slow belt's 64 go on in portions of 16.
    belt([2, 100, 2]), ...line([3, 100, 2], 3, "fast_belt"), put([6, 100, 2], CHEST), fill([2, 100, 2], 64, 3), wait(100), has("portions arrive", [6, 100, 2], 0, 64), has("and the last stack", [6, 100, 2], 1, 3), hasNone("the belts are empty again", [5, 100, 2]), apples("portions", 67), ...clean("portions", 67),
  ];
  const chestAt = (p: P, facing: string) => put(p, `minecraft:chest[facing=${facing}]`);
  const total = (label: string, p: P, item: string, n: number) => (n ? count(label, p, item, n) : command(label, `execute unless data block ${p.join(" ")} Items[{id:"minecraft:${item}"}]`, 1));
  const waysOut = [
    // One belt, three chests: a third each.
    ...line([2, 100, 3], 3), belt([5, 100, 3], "east", "splitter"), chestAt([6, 100, 3], "west"), chestAt([5, 100, 2], "south"), chestAt([5, 100, 4], "north"),
    ...[2, 3, 4].map((x) => fill([x, 100, 3], 1, 1, 1, 1)), wait(200), total("a third ahead", [6, 100, 3], "apple", 4), total("a third to the left", [5, 100, 2], "apple", 4), total("a third to the right", [5, 100, 4], "apple", 4), ...clean("three ways", 12),
    // The one ahead is full: the others share.
    ...line([2, 100, 3], 3), belt([5, 100, 3], "east", "splitter"), chestAt([6, 100, 3], "west"), stuffed([6, 100, 3], 0), chestAt([5, 100, 2], "south"), chestAt([5, 100, 4], "north"),
    ...[2, 3, 4].map((x) => fill([x, 100, 3], 1, 1, 1, 1)), wait(200), total("none ahead", [6, 100, 3], "apple", 0), count("some to the left", [5, 100, 2], "apple", { min: 5, max: 7 }), count("some to the right", [5, 100, 4], "apple", { min: 5, max: 7 }), hasNone("none left behind", [5, 100, 3]), ...clean("one way full", 12),
    // To the sides into belts, not into the inventory ahead; a stack larger than the room is shared out.
    ...line([2, 100, 5], 2), belt([4, 100, 5], "east", "sides"), chestAt([5, 100, 5], "west"), belt([4, 100, 4], "north"), chestAt([4, 100, 3], "south"), belt([4, 100, 6], "south", "fast_belt"), chestAt([4, 100, 7], "north"),
    fill([2, 100, 5], 64, 1, 1, 1), wait(200), total("nothing ahead", [5, 100, 5], "apple", 0), command("something to the left", "execute if data block 4 100 3 Items[0]", 1), command("something to the right", "execute if data block 4 100 7 Items[0]", 1), hasNone("the sides are empty", [4, 100, 5]), ...clean("left and right", 67),
    // Falls off at the open end, waits at a wall and at a full chest, and goes into a chest that has room.
    belt([2, 100, 2], "east", "dropper"), fill([2, 100, 2], 5, 7), wait(40), hasNone("all fell off", [2, 100, 2]), command("and lies there", "execute if entity @e[type=minecraft:item,x=3.5,y=100,z=2.5,distance=..4]", { min: 1 }), apples("fallen", 12),
    belt([6, 100, 2], "east", "dropper"), put([7, 100, 2], "minecraft:stone"), fill([6, 100, 2], 5), belt([10, 100, 2], "east", "dropper"), chestAt([11, 100, 2], "west"), stuffed([11, 100, 2], 0), fill([10, 100, 2], 6), belt([14, 100, 2], "east", "dropper"), chestAt([15, 100, 2], "west"), fill([14, 100, 2], 7), wait(60),
    has("waits at a wall", [6, 100, 2], 0, 5), has("waits at a full chest", [10, 100, 2], 0, 6), total("into the chest", [15, 100, 2], "apple", 7), ...clean("the end", 30),
    // Redstone, both ways round.
    ...(["stopping", "running"] as const).flatMap((id, i) => {
      const at: P = [2, 100, 2 + i * 4], power: P = [2, 101, 2 + i * 4];
      const [first, then] = id === "stopping" ? ["minecraft:redstone_block", "minecraft:air"] : ["minecraft:glass", "minecraft:redstone_block"];
      const looks = (value: string) => (id === "stopping" ? [command(`looks as if running=${value}`, `execute if block ${at.join(" ")} ${MOD}:stopping[running=${value}]`, 1)] : []);
      return [put(power, first), belt(at, "east", id), fill(at, 5), wait(30), place(`${id}: stands`, at, 0, 2000000), ...looks("false"), put(power, then), wait(30), place(`${id}: moves`, at, 0, END), ...looks("true")];
    }), ...clean("redstone", 10),
    // A sorter: apples to the right, all else ahead or to the left; what has no way out that it may take waits.
    ...line([2, 100, 3], 2), belt([4, 100, 3], "east", "sorter"), chestAt([5, 100, 3], "west"), chestAt([4, 100, 2], "south"), chestAt([4, 100, 4], "north"),
    fill([2, 100, 3], 1, 1, 1, 1), sticks([3, 100, 3], 4), wait(120), total("apples right", [4, 100, 4], "apple", 4), total("sticks ahead", [5, 100, 3], "stick", 2), total("sticks left", [4, 100, 2], "stick", 2),
    belt([10, 100, 3], "east", "sorter"), chestAt([11, 100, 3], "west"), fill([10, 100, 3], 3), wait(60), has("an apple may not go ahead", [10, 100, 3], 0, 3), chestAt([10, 100, 4], "north"), wait(40), total("now it may go right", [10, 100, 4], "apple", 3), ...clean("sorter", 7),
  ];
  const drop = ([x, y, z]: P, n: number) => command(`${n} apples dropped at ${x},${y},${z}`, `summon minecraft:item ${x}.5 ${y}.4 ${z}.5 {Item:{id:"minecraft:apple",${legacy ? `Count:${n}b` : `count:${n}`}}}`);
  const summon = ([x, y, z]: P, kind: string, name: string) => command(`${name} at ${x},${y},${z}`, `summon minecraft:${kind} ${x}.5 ${y}.13 ${z}.5 {Tags:["${name}"]}`);
  const at = (label: string, name: string, axis: 0 | 1 | 2, min: number, max: number) => command(label, `data get entity @e[tag=${name},limit=1] Pos[${axis}] 100`, { min: Math.round(min * 100), max: Math.round(max * 100) });
  const still = (name: string) => command("it does not walk by itself", `attribute @e[tag=${name},limit=1] minecraft:${engine.endsWith("26.3") || engine.endsWith("1.21.5") ? "" : "generic."}movement_speed base set 0`);
  const riders = [
    // Dropped items: taken in, in portions when the belt carries small stacks, and left where there is no room.
    ...line([2, 100, 2], 4), put([6, 100, 2], CHEST), drop([2, 100, 2], 5), wait(120), count("taken in and delivered", [6, 100, 2], "apple", 5),
    ...line([10, 100, 2], 3, "fast_belt"), put([13, 100, 2], CHEST), drop([10, 100, 2], 40), wait(120), count("in portions", [13, 100, 2], "apple", 40),
    belt([18, 100, 2]), put([19, 100, 2], "minecraft:stone"), fill([18, 100, 2], 1, 1, 1, 1), wait(60), drop([18, 100, 2], 9), wait(40), has("a full belt keeps its own", [18, 100, 2], 0, 1), command("the item lies there", "execute if entity @e[type=minecraft:item,x=18.5,y=100,z=2.5,distance=..1.2]", 1), apples("dropped", 58),
    // Creatures: two blocks a second straight on; around a corner and up a slope (an armor stand cannot step up).
    ...line([2, 100, 6], 12), put([14, 100, 6], "minecraft:stone"), put([14, 101, 6], "minecraft:stone"), summon([2, 100, 6], "armor_stand", "rider"), wait(20), at("it has started", "rider", 0, 3, 5), wait(60), at("two blocks a second", "rider", 0, 9, 11.5), at("in the middle", "rider", 2, 6.4, 6.6),
    ...line([2, 100, 9], 2), belt([4, 100, 9], "south"), belt([4, 100, 10], "south"), belt([4, 100, 11]), belt([5, 100, 11]), belt([6, 100, 11]), belt([7, 101, 11]), belt([8, 101, 11]), put([9, 101, 11], "minecraft:stone"), put([9, 102, 11], "minecraft:stone"), summon([2, 100, 9], "pig", "climber"), still("climber"), wait(160),
    at("around the corner", "climber", 2, 11.2, 11.8), at("to the end", "climber", 0, 8, 9), at("and up", "climber", 1, 101, 101.4),
    ...[15, 17].flatMap((z) => [command("a wall", `fill 2 100 ${z} 20 101 ${z} minecraft:glass`)]), put([1, 100, 16], "minecraft:glass"), put([1, 101, 16], "minecraft:glass"), ...line([2, 100, 16], 16), summon([2, 100, 16], "pig", "pig"), still("pig"), wait(100), at("a pig rides along", "pig", 0, 6, 19),
    // Down again: something as wide as a pig stands with its rear on the block above while its middle is over the slope.
    belt([2, 101, 13]), belt([3, 101, 13]), belt([4, 100, 13]), ...line([5, 100, 13], 3), put([8, 100, 13], "minecraft:stone"), put([8, 101, 13], "minecraft:stone"), summon([2, 101, 13], "pig", "descender"), still("descender"), wait(120), at("down the slope", "descender", 0, 7, 8), at("and at the bottom", "descender", 1, 100, 100.4),
    // A collide procedure of the author still runs; what is off stays off; a belt that stands still carries nothing.
    ...line([2, 100, 20], 5, "marking"), summon([2, 100, 20], "armor_stand", "marker"), wait(30), at("moved", "marker", 0, 4, 7), command("the procedure ran", "execute if block 4 103 20 minecraft:emerald_block", 1),
    ...line([12, 100, 20], 3, "still"), summon([12, 100, 20], "armor_stand", "stander"), drop([13, 100, 20], 3), belt([18, 100, 20], "east", "running"), belt([19, 100, 20], "east", "running"), wait(2), summon([18, 100, 20], "armor_stand", "waiter"), wait(40), at("not moved", "stander", 0, 12.4, 12.6), hasNone("nothing taken in", [13, 100, 20]), at("without the signal: not moved", "waiter", 0, 18.4, 18.6),
    command("the riders go", "kill @e[type=!minecraft:player,type=!minecraft:item]"), wait(5), ...clean("riders", 61),
  ];
  const ask = (label: string, procedure: string, [x, y, z]: P, expect?: number) => ({ label, op: "call", procedure, pos: [x, y, z], ...(expect === undefined ? {} : { expect }) });
  const blocks = [
    // A sorter made of procedure blocks: the station lifts the sticks into the chest above, the apples go on.
    ...line([2, 100, 2], 2), belt([4, 100, 2], "east", "station"), belt([5, 100, 2]), put([6, 100, 2], CHEST), put([4, 101, 2], CHEST), fill([2, 100, 2], 1, 2, 3, 4), sticks([3, 100, 2], 4), wait(160),
    total("the sticks are lifted off", [4, 101, 2], "stick", 4), total("the apples went on", [6, 100, 2], "apple", 10), total("without sticks", [6, 100, 2], "stick", 0),
    // Asking, putting on, taking off, holding.
    belt([2, 100, 6]), put([3, 100, 6], "minecraft:stone"), ask("empty", "carried_count", [2, 100, 6], 0), fill([2, 100, 6], 5, 7), wait(40), ask("two stacks", "carried_count", [2, 100, 6], 2), ask("the second", "second_size", [2, 100, 6], 7),
    ask("one off", "take_first", [2, 100, 6]), wait(5), ask("one is left", "carried_count", [2, 100, 6], 1), ask("no belt: nothing", "carried_count", [3, 100, 6], 0), apples("taken off", 22),
    belt([8, 100, 6]), wait(2), ask("it runs", "is_running", [8, 100, 6], 1), ask("held", "halt", [8, 100, 6]), ask("held: does not run", "is_running", [8, 100, 6], 0), ask("room for twenty", "put_twenty", [8, 100, 6], 0), ask("no room for more at the start", "put_twenty", [8, 100, 6], 20),
    wait(30), place("on the last slot", [8, 100, 6], 0, -1), place("the stack too", [8, 100, 6], 3, 0), ask("let go", "go", [8, 100, 6]), wait(30), ask("it runs again", "is_running", [8, 100, 6], 1), place("and moves", [8, 100, 6], 3, END),
    ...clean("procedure blocks", 42),
  ];
  // Four chunks far from everything: only the first stays loaded while the belts run.
  const FAR = 992;
  const unloaded = [
    command("far chunks", `forceload add 992 992 1055 1007`), wait(100), put([992, 104, 992], "minecraft:gold_block"), command("far room", "fill 992 99 992 1055 104 1000 minecraft:air"), command("far floor", "fill 992 98 992 1055 98 1000 minecraft:stone"),
    ...line([994, 100, 996], 56, "fast_belt"), put([1050, 100, 996], CHEST), wait(5), command("no items", "kill @e[type=minecraft:item]"), wait(2), apples("far start", 0, FAR),
    command("the far end goes", "forceload remove 1008 992 1055 1007"), wait(400),
    { label: "the far end is unloaded", op: "call", procedure: "loaded", pos: [1050, 100, 996], expect: 0 }, { label: "the belts are not", op: "call", procedure: "loaded", pos: [994, 100, 996], expect: 1 },
    fill([994, 100, 996], 11, 13), wait(60), fill([994, 100, 996], 3, 5), wait(100),
    command("the far end is back", "forceload add 1008 992 1055 1007"), wait(20), apples("back", 32, FAR), wait(300), apples("arrived", 32, FAR), hasNone("the belts are empty", [1049, 100, 996]),
    { label: "in the far chest", op: "command", command: "execute if data block 1050 100 996 Items[0]", expect: 1 },
  ];
  const restarted = [place("the first stack is where it was", [2, 100, 2], 0, END), place("and the second", [2, 100, 2], 1, 3000000 - near, 3000000 + near), has("with its apples", [2, 100, 2], 1, 7)];
  const scenarios = [
    { name: "Q472 transport", freshWorld: true, steps: [...start, ...unloaded, ...blocks, ...riders, ...waysOut, ...handoff, ...single, apples("saved", 57), command("save", "save-all flush"), wait(20)] },
    { name: "Q472 transport, restarted", steps: [wait(legacy ? 300 : 60), ...restarted, apples("after the restart", 57), wait(300), count("the line went on into the chest", [40, 100, 2], "apple", 36), apples("at the end", 57)] },
  ];
  // From 1.21.2 on a server without players stops ticking after a minute; this scenario has none and takes longer.
  mkdirSync(join(dir, "out", engine, "run"), { recursive: true });
  writeFileSync(join(dir, "out", engine, "run/server.properties"), "pause-when-empty-seconds=0\n");
  const mcp = await connect(dir);
  const problems: string[] = [];
  let passed = 0;
  for (const scenario of scenarios) {
    const result = await mcp.call<any>("run_scenario", { engine, scenario, timeoutSeconds: 1200 });
    // Nothing to kill or to fill is no failure: the count after it says whether the field is clear.
    const idle = (s: any) => /No entity was found|No blocks were filled/.test(JSON.stringify([s.value, s.error]));
    for (const s of result.steps ?? []) if ((s.pass === false || s.error) && !idle(s)) problems.push(`${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}`);
    if (!result.steps?.length || (!result.ok && !problems.length && !result.steps.some(idle))) problems.push(JSON.stringify({ ...result, steps: undefined }).slice(0, 1800));
    passed += result.passed ?? 0;
  }
  await mcp.close();
  assert.deepEqual(problems, [], `${engine}: scenario failed`);
  console.log(`${engine}: scenario OK (${passed} passed)`);
}
console.log("q472-transport-check OK");
