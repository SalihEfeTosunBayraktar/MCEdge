// Q478: Java model block animations timed from when they start (one-shot), the "play block animation" procedure block,
// and state textures on the Java model renderer, on all 5 engines.
// Generated code and resources on every engine (no Gradle):
//  - a row with a play condition keeps its start tick in the block entity (set when the condition turns true, -1 when it
//    turns false) and is sampled from that tick, not from world time; a row without one still runs on world time;
//  - a row started by procedures (`trigger: "procedure"`) plays from the tick the block event set; the block entity takes
//    the event (key = 16 bits of the name's String.hashCode as event id and parameter) and the block passes it on;
//  - block_play_animation calls the playBlockAnimation helper, which sends that block event from the server;
//  - a states row of model type 4 on a Java model block makes the renderer draw the row's texture while it matches
//    (no "cube is used" warning), its blockstate model only holding the particle texture.
// `--run [engine...]` also builds the mod (Gradle, which compiles the client renderer) and runs a scenario on a headless
// dedicated server per engine:
//  - before any click both start ticks of the gift's block entity are -1;
//  - a fake player's right-click runs the block's procedure: the state turns opened=true and the server block entity's
//    start tick of the "open" row is the tick of the click (the block event was taken, so the server sends it on);
//  - an unknown animation name changes nothing; playing "open" again 10+ ticks later restarts it from the new tick;
//  - the condition row stays -1 on the server (its start is set by the client renderer).
// Not verified (needs a game client): that the client receives the block event packet and draws the lid opening once,
// the condition row starting on the client, and the opened texture drawn.
// usage: node tools/codegen-test/q478-block-animation-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { animationKey } from "../../src/generator/javaModels.ts";
import { generatedBlocks } from "../../src/procedures/analyze.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "giftbox";
const dir = makeTempDir("mcedge-q478-");
const pkg = "dev.mcedge.giftbox";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Gift Box", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q478", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/closed.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
writeFileSync(join(dir, "textures/opened.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
// The gift model: a base and a lid hinged at its back edge; "open" swings the lid up and holds, "wiggle" loops.
mkdirSync(join(dir, "models"), { recursive: true });
writeFileSync(join(dir, "models/gift.bbmodel"), JSON.stringify({
  meta: { format_version: "4.10", model_format: "modded_entity", box_uv: true }, name: "gift", resolution: { width: 64, height: 64 },
  elements: [
    { name: "box", type: "cube", box_uv: true, from: [-6, 0, -6], to: [6, 10, 6], origin: [0, 0, 0], uv_offset: [0, 0], uuid: "c1" },
    { name: "cover", type: "cube", box_uv: true, from: [-7, 10, -7], to: [7, 13, 7], origin: [0, 10, 7], uv_offset: [0, 24], uuid: "c2" },
  ],
  outliner: [{ name: "base", origin: [0, 0, 0], uuid: "g1", children: ["c1", { name: "lid", origin: [0, 10, 7], uuid: "g2", children: ["c2"] }] }],
  animations: [
    { uuid: "a1", name: "open", loop: "hold", length: 0.5, animators: { g2: { name: "lid", type: "bone", keyframes: [
      { channel: "rotation", data_points: [{ x: "0", y: "0", z: "0" }], time: 0, interpolation: "linear" },
      { channel: "rotation", data_points: [{ x: "-110", y: "0", z: "0" }], time: 0.5, interpolation: "linear" }] } } },
    { uuid: "a2", name: "wiggle", loop: "loop", length: 1, animators: { g1: { name: "base", type: "bone", keyframes: [
      { channel: "rotation", data_points: [{ x: "0", y: "0", z: "0" }], time: 0, interpolation: "linear" },
      { channel: "rotation", data_points: [{ x: "0", y: "0", z: "5" }], time: 0.5, interpolation: "linear" },
      { channel: "rotation", data_points: [{ x: "0", y: "0", z: "0" }], time: 1, interpolation: "linear" }] } } },
  ],
}));

const GIFT = [10, 101, 0];
const xyz = (p: number[]) => ({ x: p[0], y: p[1], z: p[2] });
const dep = (d: string) => ({ block: "dep_number", fields: { dep: d } });
const proc = (id: string, returnType: string, blocks: unknown[]) =>
  write("procedure", id, { title: id, returnType, program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
// Right-click: open the gift (state) and play its lid animation once.
proc("open_gift", "none", [
  { block: "block_set_property_logic", fields: { property: "opened" }, inputs: { x: dep("x"), y: dep("y"), z: dep("z"), value: true } },
  { block: "block_play_animation", fields: { animation: "open" }, inputs: { x: dep("x"), y: dep("y"), z: dep("z") } },
]);
proc("gift_opened", "logic", [{ block: "return_logic", inputs: { value: { block: "block_state_logic", fields: { property: "opened" }, inputs: { blockstate: { block: "dep_blockstate", fields: { dep: "blockstate" } } } } } }]);
proc("play_open", "none", [{ block: "block_play_animation", fields: { animation: "open" }, inputs: xyz(GIFT) }]);
proc("play_unknown", "none", [{ block: "block_play_animation", fields: { animation: "nope" }, inputs: xyz(GIFT) }]);
// The server block entity's start ticks and the world time: "<open> <wiggle> <now>".
const be = `${pkg}.block.entity.GiftBlockEntity`;
const readCode = (posCls: string, levelCls: string) => `Object blockEntity = world.getBlockEntity(new ${posCls}(${GIFT.join(", ")}));
long now = ((${levelCls}) world).getGameTime();
if (!(blockEntity instanceof ${be})) return "no block entity " + now;
long[] start = ((${be}) blockEntity).mcedgeAnimationStart;
return start[0] + " " + start[1] + " " + now;`;
proc("read_anim", "string", [
  { block: "java_code", fields: { gen: "1.16.5", deps: "world", imports: "", code: readCode("net.minecraft.util.math.BlockPos", "net.minecraft.world.World") } },
  { block: "java_code", fields: { gen: "1.21.1", deps: "world", imports: "", code: readCode("net.minecraft.core.BlockPos", "net.minecraft.world.level.Level") } },
  { block: "java_code", fields: { gen: "1.21.5", deps: "world", imports: "", code: readCode("net.minecraft.core.BlockPos", "net.minecraft.world.level.Level") } },
  { block: "java_code", fields: { gen: "26.3", deps: "world", imports: "", code: readCode("net.minecraft.core.BlockPos", "net.minecraft.world.level.Level") } },
]);
write("block", "gift", {
  name: "Gift", texture: "textures/closed.png", renderType: 4, customModelName: "gift", rotationMode: 1, hasTransparency: true, transparencyType: "CUTOUT",
  customProperties: [{ name: "opened", type: "logic", value: "false" }],
  states: [{ stateMap: { opened: "true" }, texture: "textures/opened.png", renderType: 4 }],
  animations: [{ animation: "open", speed: 1, trigger: "procedure" }, { animation: "wiggle", speed: 1, condition: "gift_opened" }],
  onRightClicked: "open_gift",
});
// A Java model block whose rows have neither: world time as before, no start ticks, no block event.
write("block", "statue", { name: "Statue", texture: "textures/closed.png", renderType: 4, customModelName: "gift", animations: [{ animation: "wiggle", speed: 1 }] });

// ---- Generated code and resources
const KEY = animationKey("open");
assert.equal(KEY, ("open".split("").reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 0)) & 0xffff);
assert.equal(animationKey("open"), 3417674 & 0xffff, "Java \"open\".hashCode() is 3417674");
const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const gen = e.minecraft === "1.16.5" ? "1.16.5" : e.minecraft === "26.3" ? "26.3" : "1.21.5";
  assert.ok(generatedBlocks(gen, e.loader as "forge" | "neoforge" | "fabric").has("block_play_animation"), `${e.id}: block_play_animation is generated`);
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  assert.doesNotMatch(out.stdout + out.stderr, /block\/(gift|statue)|block_play_animation/, `${e.id}: no warning about the blocks`);
  const root = join(dir, "out", e.id);
  const java = (path: string) => {
    for (const set of ["main", "client"]) {
      const file = join(root, `src/${set}/java/${pkg.replaceAll(".", "/")}`, path);
      if (existsSync(file)) return readFileSync(file, "utf8");
    }
    throw new Error(`${e.id}: ${path} not generated`);
  };
  const renderer = java("client/GiftBlockRenderer.java");
  const entity = java("block/entity/GiftBlockEntity.java");
  const block = java("block/GiftBlock.java");
  // Start ticks: the condition row (slot 1) follows its condition's edges; both rows are timed from their start.
  assert.match(renderer, /long now = world\.getGameTime\(\);/, `${e.id}: the renderer reads the world time once`);
  assert.match(renderer, /if \([^\n]*GiftOpened[^\n]*\) \{ if \(blockEntity\.mcedgeAnimationStart\[1\] < 0L\) blockEntity\.mcedgeAnimationStart\[1\] = now; \} else blockEntity\.mcedgeAnimationStart\[1\] = -1L;/, `${e.id}: the condition row starts when its condition turns true`);
  for (const slot of [0, 1]) {
    assert.ok(renderer.includes(`blockEntity.mcedgeAnimationStart[${slot}] >= 0L`), `${e.id}: row ${slot} plays only once started`);
    assert.ok(renderer.includes(`(now - blockEntity.mcedgeAnimationStart[${slot}] + partialTicks) / 20.0F`), `${e.id}: row ${slot} is timed from its start`);
  }
  assert.ok(!/blockEntity\.mcedgeAnimationStart\[0\] = now/.test(renderer), `${e.id}: the procedure row is not started by the renderer`);
  assert.ok(!renderer.includes("(world.getGameTime() + partialTicks) / 20.0F"), `${e.id}: no row runs on world time`);
  // State texture: the opened row's texture while opened=true.
  assert.match(renderer, /if \(is\(state, "opened", "true"\)\) return TEXTURE_0;/, `${e.id}: the opened state draws its own texture`);
  assert.ok(renderer.includes(`textures/block/gift_state0.png`), `${e.id}: the state texture path`);
  assert.match(renderer, /texture\(blockstate\)/, `${e.id}: the drawn texture follows the block state`);
  // Block event: the block entity restarts the row, the block passes the event on.
  assert.match(entity, /public final long\[\] mcedgeAnimationStart = new long\[\] \{-1L, -1L\};/, `${e.id}: a start tick per row`);
  assert.ok(entity.includes(`if (key == ${KEY}) { this.mcedgeAnimationStart[0] = `), `${e.id}: the event with the key of "open" restarts row 0`);
  assert.ok(!entity.includes("this.mcedgeAnimationStart[1] = "), `${e.id}: the condition row is not started by events`);
  assert.match(entity, /public boolean triggerEvent\(int id, int param\)/, `${e.id}: the block entity takes block events`);
  assert.match(block, /boolean triggerEvent\([^)]*int id, int param\) \{\s*[\w.]+ blockEntity = world\.getBlockEntity\(pos\);\s*return blockEntity != null && blockEntity\.triggerEvent\(id, param\);/, `${e.id}: the block passes block events on`);
  const helpers = java("procedures/ProcedureHelpers.java");
  assert.match(helpers, /static void playBlockAnimation\([\w.]+ world, double x, double y, double z, String animation\) \{[^}]*int key = animation\.hashCode\(\) & 0xFFFF;\s*level\.blockEvent\(pos, level\.getBlockState\(pos\)\.getBlock\(\), key >> 8, key & 0xFF\);/, `${e.id}: the helper sends the block event`);
  assert.match(java("procedures/PlayOpenProcedure.java"), /ProcedureHelpers\.playBlockAnimation\(world, 10\.0, 101\.0, 0\.0, "open"\)/, `${e.id}: block_play_animation calls it`);
  // A block without timed rows: world time, no start ticks, no event members.
  const statue = java("client/StatueBlockRenderer.java");
  assert.ok(statue.includes("(now + partialTicks) / 20.0F") && !statue.includes("mcedgeAnimationStart"), `${e.id}: untimed rows keep world time`);
  assert.ok(!java("block/entity/StatueBlockEntity.java").includes("triggerEvent") && !java("block/StatueBlock.java").includes("triggerEvent"), `${e.id}: no block event without timed rows`);
  // Resources: the opened state's blockstate model only holds its particle texture (the renderer draws the model).
  const res = (path: string) => JSON.parse(readFileSync(join(root, "src/main/resources/assets", MOD, path), "utf8"));
  const variants = res("blockstates/gift.json").variants as Record<string, { model: string }>;
  const opened = Object.entries(variants).find(([k]) => k.includes("opened=true"))![1];
  assert.equal(opened.model, `${MOD}:block/gift_state0`, `${e.id}: opened state model`);
  const stateModel = res("models/block/gift_state0.json");
  assert.ok(!stateModel.parent && !stateModel.elements && stateModel.textures?.particle, `${e.id}: the state model draws nothing itself`);
  assert.ok(existsSync(join(root, "src/main/resources/assets", MOD, "textures/block/gift_state0.png")), `${e.id}: the state texture is copied`);
  console.log(`${e.id}: generated code OK`);
}

// MCP parity: the block row field and the procedure block are visible to agents.
{
  const { connect } = await import("../mcp-test/client.ts");
  const mcp = await connect(dir);
  const schema = JSON.stringify(await mcp.call<any>("element_type_schema", { type: "block" }));
  assert.ok(schema.includes("\"trigger\"") && schema.includes("procedure"), "element_type_schema lists animations.trigger");
  const blocks = JSON.stringify(await mcp.call<any>("procedure_blocks", { category: "blocks" }));
  assert.ok(blocks.includes("block_play_animation"), "procedure_blocks lists block_play_animation");
  await mcp.close();
  console.log("MCP: schema and procedure block OK");
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const call = (label: string, procedure: string, expect?: unknown) => ({ op: "call", label, procedure, ...(expect === undefined ? {} : { expect }) });
    const steps = [
      { op: "command", command: "forceload add 0 0 40 40" },
      { op: "wait", ticks: 20 },
      { op: "command", command: "fill 8 100 -2 14 100 4 minecraft:stone" },
      { op: "command", label: "place the gift", command: `setblock ${GIFT.join(" ")} ${MOD}:gift` },
      { op: "wait", ticks: 2 },
      call("before the click", "read_anim", { matches: "^-1 -1 \\d+$" }),
      { op: "player", name: "Tester", pos: [GIFT[0] + 0.5, GIFT[1], GIFT[2] - 1.5] },
      { op: "useBlock", label: "right-click the gift", pos: GIFT, face: "north" },
      // The server runs block events in its next level tick.
      { op: "wait", ticks: 3 },
      call("after the click", "read_anim", { matches: "^\\d+ -1 \\d+$" }),
      { op: "read", label: "state after the click", what: "block", pos: GIFT, expect: { contains: "opened=true" } },
      call("unknown animation", "play_unknown"),
      { op: "wait", ticks: 3 },
      call("after the unknown name", "read_anim"),
      { op: "wait", ticks: 12 },
      call("play open again", "play_open"),
      { op: "wait", ticks: 3 },
      call("after playing again", "read_anim"),
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q478 gift box", steps }, timeoutSeconds: 1200 });
    await mcp.close();
    if (result.log && existsSync(result.log)) copyFileSync(result.log, join(ROOT, "..", `q478-${engine}-server.log`));
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op} (tick ${s.tick}): ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    assert.ok(!result.fatal && result.failed === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    const step = (label: string) => (result.steps as any[]).find((s) => s.label === label) ?? {};
    const value = (label: string) => String(step(label).value ?? "").split(" ").map(Number);
    // The start tick is a few ticks after the step's (block events run in a later level tick; measured: +1 for a
    // procedure call, +2 for a fake player's click).
    const near = (start: number, label: string) => start - Number(step(label).tick) >= 0 && start - Number(step(label).tick) <= 3;
    const [clicked] = value("after the click");
    assert.ok(near(clicked, "right-click the gift"), `${engine}: the open row started at the click (start ${clicked}, click tick ${step("right-click the gift").tick})`);
    assert.equal(value("after the unknown name")[0], clicked, `${engine}: an unknown animation name changes nothing`);
    const [again] = value("after playing again");
    assert.ok(again - clicked >= 12 && near(again, "play open again"), `${engine}: playing again restarts the row (${clicked} -> ${again}, call tick ${step("play open again").tick})`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`q478-block-animation-check OK (${dir})`);
