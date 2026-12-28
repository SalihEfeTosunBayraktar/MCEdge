// Q472: the connected pattern "Path": a block that flows the way the player looks, curves with its neighbours and
// climbs or comes down one block per step.
// Generated code on every engine (no Gradle). `--run [engine...]` also places paths on a headless dedicated server per
// engine (heavy: Gradle + server) and reads the states they take.
// usage: node tools/codegen-test/q472-path-check.ts [--run neoforge-26.3 fabric-1.21.5]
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

const MOD = "paths";
const pkg = "dev.mcedge.paths";
const dir = makeTempDir("mcedge-q472p-");
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Paths", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q472", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get("block")!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), texture: "textures/block.png", connectedPattern: "Path", ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
mkdirSync(join(dir, "models"), { recursive: true });
writeFileSync(join(dir, "textures/block.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
writeFileSync(join(dir, "models/bend.json"), JSON.stringify({ textures: { "0": "minecraft:block/oak_planks" }, elements: [{ from: [0, 0, 0], to: [16, 2, 16], faces: { up: { texture: "#0" } } }] }));
write("belt", { name: "Belt", isWaterloggable: true });
write("fast_belt", { name: "Fast belt", rotationMode: 1, connectedLeftCurveModel: "bend" });
// A path of its own that joins nothing else.
write("gutter", { name: "Gutter", connectedPaths: false });
// Every override the path shares with an inventory, a comparator, a placement procedure and scheduled ticks.
write("busy_belt", { name: "Busy belt", hasInventory: true, inventorySize: 2, inventoryComparatorPower: true, inventoryDropWhenDestroyed: true, onBlockAdded: "mark", onTickUpdate: "mark", tickRate: 20 });
mkdirSync(join(dir, "elements/procedures"), { recursive: true });
writeFileSync(join(dir, "elements/procedures/mark.json"), JSON.stringify({ ...newElement(typeRegistry().byId.get("procedure")!, "mark"), program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }] }] } }, null, 2));
write("plain", { name: "Plain", connectedPattern: "" });

const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const root = join(dir, "out", e.id);
  const read = (path: string) => readFileSync(join(root, base, path), "utf8");
  const asset = (path: string) => JSON.parse(readFileSync(join(root, "src/main/resources/assets", MOD, path), "utf8"));
  const belt = read("block/BeltBlock.java");
  assert.match(belt, new RegExp(`implements .*${pkg.replaceAll(".", "\\.")}\\.block\\.path\\.FlowBlock`), `${e.id}: a path block`);
  assert.match(belt, /setValue\(FACING, context\.getHorizontalDirection\(\)\)/, `${e.id}: flows the way the player looks`);
  assert.equal(belt.split("updateShape(").length - 1, 2, `${e.id}: one updateShape`);
  assert.ok(!belt.includes("joinsOthers") && read("block/GutterBlock.java").includes("joinsOthers"), `${e.id}: only the gutter keeps to itself`);
  assert.ok(existsSync(join(root, base, "block/path/FlowBlock.java")), `${e.id}: the rules`);
  const variants = asset("blockstates/belt.json").variants;
  assert.ok(["straight", "left", "right", "up", "down"].every((s) => ["north", "east", "south", "west"].every((f) => variants[`facing=${f},shape=${s}`])), `${e.id}: a variant per direction and shape`);
  assert.deepEqual(variants["facing=east,shape=left"], { model: `${MOD}:block/belt_left`, y: 90 }, `${e.id}: turned models`);
  assert.equal(asset("models/block/fast_belt_left.json").parent, `${MOD}:custom/bend`, `${e.id}: a project curve model`);
  assert.equal(asset("models/item/belt.json").parent, `${MOD}:block/belt_inventory`, `${e.id}: item model`);
  for (const id of ["Belt", "BusyBelt"]) {
    const code = read(`block/${id}Block.java`);
    assert.equal(code.split("void onPlace(").length - 1, 1, `${e.id}: ${id} has one onPlace`);
    assert.equal(code.split(/void (?:onRemove|affectNeighborsAfterRemoval)\(/).length - 1, 1, `${e.id}: ${id} has one removal`);
    assert.ok(code.includes("FlowBlock.placed(") && code.includes("FlowBlock.update("), `${e.id}: ${id} updates the diagonal blocks`);
  }
  assert.ok(/scheduleTick/.test(read("block/BusyBeltBlock.java")) && /MarkProcedure/.test(read("block/BusyBeltBlock.java")), `${e.id}: ticks and procedures stay`);
  assert.equal(asset("models/block/belt_up.json").elements[0].rotation.angle, 45, `${e.id}: the slope rises to the north`);
  // The built-in curves cover the plate once, and their incoming half shows the texture turned.
  for (const [side, turn] of [["left", 90], ["right", 270]] as const) {
    const cells = new Map<string, number>();
    for (const el of asset(`models/block/belt_${side}.json`).elements) {
      for (let x = el.from[0]; x < el.to[0]; x++) for (let z = el.from[2]; z < el.to[2]; z++) { assert.ok(!cells.has(`${x},${z}`), `${e.id}: ${side} curve overlaps`); cells.set(`${x},${z}`, el.faces.up.rotation ?? 0); }
    }
    assert.equal(cells.size, 256, `${e.id}: ${side} curve covers the block`);
    assert.deepEqual([cells.get(side === "left" ? "0,8" : "15,8"), cells.get("8,0")], [turn, 0], `${e.id}: ${side} curve comes in from its side and leaves to the north`);
  }
  assert.ok(!/FlowBlock|connect\(/.test(read("block/PlainBlock.java")), `${e.id}: other blocks are unchanged`);
  console.log(`${e.id}: generated code OK`);
}

const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
const wait = (ticks: number) => ({ op: "wait", ticks });
const put = ([x, y, z]: number[], facing: string, id = "belt") => command(`${id} ${x},${y},${z} ${facing}`, `setblock ${x} ${y} ${z} ${MOD}:${id}[facing=${facing}]`);
const is = (label: string, pos: number[], facing: string, shape: string) => ({ label, op: "read", what: "block", pos, expect: { matches: `(?=.*facing=${facing}[,\\]])(?=.*shape=${shape}[,\\]])` } });
// "destroy" breaks it as a player does; a plain /setblock on 1.21.5 tells the removed block nothing (vanilla rails neither).
const clear = ([x, y, z]: number[]) => command(`remove ${x},${y},${z}`, `setblock ${x} ${y} ${z} minecraft:air destroy`);

const flat = [
  put([2, 100, 2], "east"), put([3, 100, 2], "east"),
  is("a row is straight", [3, 100, 2], "east", "straight"),
  // North is -z: a block flowing north at the end of an eastward row is fed from the west, its left.
  put([4, 100, 2], "north"),
  is("fed from the left", [4, 100, 2], "north", "left"),
  put([5, 100, 2], "west"),
  is("fed from both sides", [4, 100, 2], "north", "straight"),
  clear([3, 100, 2]),
  is("fed from the right only", [4, 100, 2], "north", "right"),
  put([4, 100, 3], "north"),
  is("fed from behind, the side merges", [4, 100, 2], "north", "straight"),
  clear([4, 100, 3]), clear([5, 100, 2]),
  is("alone", [4, 100, 2], "north", "straight"),
  // A loop of four curves.
  put([10, 100, 2], "east"), put([11, 100, 2], "south"), put([11, 100, 3], "west"), put([10, 100, 3], "north"),
  is("loop: north west", [10, 100, 2], "east", "right"), is("loop: north east", [11, 100, 2], "south", "right"),
  is("loop: south east", [11, 100, 3], "west", "right"), is("loop: south west", [10, 100, 3], "north", "right"),
  // Head on: neither feeds the other.
  put([14, 100, 2], "east"), put([15, 100, 2], "west"),
  is("head on", [14, 100, 2], "east", "straight"),
  // Kinds.
  put([18, 100, 2], "east", "fast_belt"), put([19, 100, 2], "north"),
  is("another path block joins", [19, 100, 2], "north", "left"),
  put([22, 100, 2], "east", "gutter"), put([23, 100, 2], "north"),
  is("a block that keeps to itself does not", [23, 100, 2], "north", "straight"),
  // Placed by a player looking east.
  { op: "player", name: "Dev", pos: [26.5, 100, 6.5] },
  { op: "input", yaw: -90, pitch: 60 },
  { op: "give", item: `${MOD}:belt`, count: 1, hold: true },
  { op: "useBlock", pos: [28, 99, 6], face: "up", hit: [0.5, 1, 0.5] },
  is("flows the way the player looks", [28, 100, 6], "east", "straight"),
];

const row = (x: number, y: number, z: number, n: number) => Array.from({ length: n }, (_, i) => put([x + i, y, z], "east"));
const slopes = [
  // Up and down in steps.
  put([2, 100, 10], "east"), put([3, 100, 10], "east"), put([4, 101, 10], "east"), put([5, 102, 10], "east"), put([6, 102, 10], "east"),
  is("up: before the slope", [2, 100, 10], "east", "straight"), is("up: first step", [3, 100, 10], "east", "up"), is("up: second step", [4, 101, 10], "east", "up"), is("up: the top is level", [5, 102, 10], "east", "straight"),
  put([10, 102, 10], "east"), put([11, 101, 10], "east"), put([12, 100, 10], "east"), put([13, 100, 10], "east"),
  is("down: the top is level", [10, 102, 10], "east", "straight"), is("down: first step", [11, 101, 10], "east", "down"), is("down: second step", [12, 100, 10], "east", "down"), is("down: after the slope", [13, 100, 10], "east", "straight"),
  clear([4, 101, 10]), clear([11, 101, 10]),
  is("up: a step is gone", [3, 100, 10], "east", "straight"), is("down: a step is gone", [12, 100, 10], "east", "straight"),
  put([4, 101, 10], "west"), is("up: the step flows back", [3, 100, 10], "east", "straight"),
  put([4, 101, 10], "east"), put([11, 101, 10], "east"),
  is("up: turned again", [3, 100, 10], "east", "up"), is("down: placed again", [12, 100, 10], "east", "down"),
  // Corners at both ends: up from the west, then north; down towards the north from the west.
  put([7, 102, 10], "north"), is("a curve at the top", [7, 102, 10], "north", "left"),
  // A path crossing above: the lower one goes on under it; without a way ahead it climbs and joins from the side.
  ...row(2, 100, 14, 5), put([4, 101, 14], "north"),
  is("crossing: the lower path passes under", [3, 100, 14], "east", "straight"), is("crossing: under it", [4, 100, 14], "east", "straight"), is("crossing: the upper path is not fed", [4, 101, 14], "north", "straight"),
  clear([4, 100, 14]),
  is("crossing: the lower path climbs", [3, 100, 14], "east", "up"), is("crossing: and comes in from the side", [4, 101, 14], "north", "left"),
  put([4, 101, 15], "north"), is("crossing: merges into a running path", [4, 101, 14], "north", "straight"),
  put([4, 101, 14], "west"), is("crossing: one that flows back is not climbed", [3, 100, 14], "east", "straight"),
  // One cell cannot come down and climb: it climbs, the upper path ends open.
  put([10, 101, 14], "east"), put([11, 100, 14], "east"), put([12, 101, 14], "east"), is("a valley of one block climbs", [11, 100, 14], "east", "up"),
  // The upper path gets another way: two blocks above the lower end.
  put([15, 101, 14], "east"), put([16, 100, 14], "east"), is("comes down", [16, 100, 14], "east", "down"),
  put([16, 102, 14], "east"), is("the upper path climbs instead", [15, 101, 14], "east", "up"), is("the lower one is let go", [16, 100, 14], "east", "straight"),
  clear([16, 102, 14]), is("comes down again", [16, 100, 14], "east", "down"),
  ...row(24, 100, 14, 5), ...row(24, 101, 14, 2), is("one path on another: the lower one passes under", [26, 100, 14], "east", "straight"),
  put([20, 100, 14], "east", "busy_belt"), put([21, 101, 14], "east", "fast_belt"), is("other kinds climb too", [20, 100, 14], "east", "up"), clear([21, 101, 14]), is("and are let go", [20, 100, 14], "east", "straight"),
];
// After a restart of the server the shapes are as they were.
const kept = [is("kept: up", [4, 101, 10], "east", "up"), is("kept: down", [12, 100, 10], "east", "down"), is("kept: curve", [10, 100, 2], "east", "right")];

for (const engine of runEngines) {
  const steps = [command("chunks", "forceload add 0 0 47 31"), wait(60), command("a block, so the fill has something to clear", "setblock 0 110 0 minecraft:gold_block"), command("air", "fill 0 100 0 40 110 30 minecraft:air"), command("floor", "fill 0 99 0 40 99 30 minecraft:stone"), wait(5), ...flat, ...slopes, command("save", "save-all flush"), wait(20)];
  const mcp = await connect(dir);
  const results: any[] = [];
  for (const scenario of [{ name: "Q472 path", freshWorld: true, steps }, { name: "Q472 path, restarted", steps: [wait(engine === "forge-1.16.5" ? 300 : 60), ...kept] }]) results.push(await mcp.call<any>("run_scenario", { engine, scenario, timeoutSeconds: 900 }));
  await mcp.close();
  for (const result of results) {
  for (const s of result.steps ?? []) if (s.pass === false || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)} FAIL`);
  assert.ok(result.ok && result.failed === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 1800)}`);
  console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log("q472-path-check OK");
