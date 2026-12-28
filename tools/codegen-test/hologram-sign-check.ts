// Q373: an editable hologram sign block: floating text in its block entity, an editing screen opened by a right click, the
// edit checked and clamped on the server. Generated code on every engine (no Gradle). `--run [engine...]` also runs a
// scenario on a headless dedicated server per engine (heavy: Gradle + server): the starting values, edits in and out of
// reach and without building rights, the values kept in range, the saved data loaded again.
// usage: node tools/codegen-test/hologram-sign-check.ts [--run neoforge-26.3 fabric-1.21.5]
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

const MOD = "signs";
const pkg = "dev.mcedge.signs";
const project = (edit: boolean) => {
  const dir = makeTempDir("mcedge-q373-");
  writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Signs", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q373", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
  const write = (typeId: string, id: string, values: Record<string, unknown>) => {
    const type = typeRegistry().byId.get(typeId)!;
    mkdirSync(join(dir, "elements", type.folder), { recursive: true });
    writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
  };
  mkdirSync(join(dir, "textures"), { recursive: true });
  writeFileSync(join(dir, "textures/block.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
  const block = { texture: "textures/block.png" };
  write("block", "sign", { ...block, name: "Sign", rotationMode: 1, hologramSign: true, hologramText: "Hello\\nWorld", hologramColor: "#ff8800", hologramFacing: "Fixed", hologramScale: 2 });
  write("block", "box_sign", { ...block, name: "Box Sign", hologramSign: true, hasInventory: true, inventorySize: 4 });
  write("block", "plain", { ...block, name: "Plain", hasInventory: true, inventorySize: 4 });
  if (edit) {
    // The call the edit packet's handler makes.
    const code = (level: string, player: string) => `${pkg}.procedures.SignsModHologramSigns.edit((${level}) world, (${player}) entity, x, y, z, "First\\nSecond\\u00a7c\\n3\\n4\\nfive is too many", 16711680.0, true, false, 99.0, 2.0, 1.0);`;
    write("procedure", "edit_sign", {
      title: "edit_sign", returnType: "none", globalTrigger: "no_ext_trigger",
      program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" },
        { block: "java_code", fields: { code: code("net.minecraft.world.World", "net.minecraft.entity.player.PlayerEntity"), deps: "x y z world entity", imports: "", gen: "1.16.5" } },
        ...["1.21.1", "1.21.5", "26.3"].map((gen) => ({ block: "java_code", fields: { code: code("net.minecraft.world.level.Level", "net.minecraft.world.entity.player.Player"), deps: "x y z world entity", imports: "", gen } })),
      ] }] },
    });
  }
  return dir;
};

// Without any procedure: the sign brings the packets it needs.
const dir = project(false);
const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const root = join(dir, "out", e.id);
  const read = (path: string) => readFileSync(join(root, base, path), "utf8");
  const sign = read("block/entity/SignBlockEntity.java");
  assert.match(sign, /implements [\w., ]+HologramSigns\.Holder/, `${e.id}: the block entity holds a sign`);
  assert.match(sign, /new [\w.]+\.Sign\(4, "Hello\\\\nWorld", 16746496, false, true, 2\.?0?F, 0\.5F, 2\)/, `${e.id}: starting values`);
  assert.match(read("block/SignBlock.java"), /HologramSigns\.open\(entity, pos\)/, `${e.id}: a right click edits`);
  const signs = read("procedures/SignsModHologramSigns.java");
  assert.match(signs, /mayBuild\(\)/, `${e.id}: checked on the server`);
  assert.ok(!/client\.\w+Screen|Minecraft\.getInstance/.test(signs), `${e.id}: no client code on the server side`);
  for (const file of ["SignsModHologramSignScreen", "SignsModHologramSignRenderer"]) assert.ok(existsSync(join(root, base, `procedures/client/${file}.java`)), `${e.id}: ${file}`);
  assert.match(read("procedures/SignsModNetwork.java"), /HologramSignEdit/, `${e.id}: the edit packet`);
  const lang = JSON.parse(readFileSync(join(root, `src/main/resources/assets/${MOD}/lang/en_us.json`), "utf8"));
  assert.equal(lang[`hologram_sign.${MOD}.rainbow`], "Rainbow", `${e.id}: screen texts`);
  assert.ok(!/hologram/i.test(read("block/entity/PlainBlockEntity.java") + read("block/PlainBlock.java")), `${e.id}: other blocks are unchanged`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const run = project(true);
  for (const engine of runEngines) {
    const legacy = engine === "forge-1.16.5";
    const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
    const is = (label: string, nbt: string) => command(label, `execute if block 2 100 2 ${MOD}:sign{hologram:${legacy || engine.endsWith("1.21.1") ? nbt.replaceAll(String.raw`\n`, "\n") : nbt}}`, 1); // 1.16.5 and 1.21.1 have no line break escape in NBT text
    const edit = (label: string) => ({ label, op: "call", procedure: "edit_sign", pos: [2, 100, 2] });
    const steps = [
      { op: "command", command: "forceload add 0 0 40 40" },
      { op: "wait", ticks: 40 },
      { op: "player", name: "Dev", pos: [2.5, 100, 0.5] },
      { op: "wait", ticks: 100 },
      command("a sign", `setblock 2 100 2 ${MOD}:sign[facing=south]`),
      is("its starting values", `{text:"Hello\\nWorld",color:16746496,rainbow:0b,background:1b,scale:2.0f,height:0.5f,facing:2}`),
      { label: "right-click it", op: "useBlock", pos: [2, 100, 2], face: "north", expect: legacy ? { contains: "S" } : { contains: "SUCCESS" } },
      { op: "removePlayer", name: "Dev" },
      { op: "player", name: "Far", pos: [30.5, 100, 30.5] },
      edit("an edit from far away"),
      is("changes nothing", `{text:"Hello\\nWorld"}`),
      { op: "removePlayer", name: "Far" },
      { op: "player", name: "Near", pos: [2.5, 100, 0.5] },
      edit("an edit from near"),
      is("is taken, kept in range", `{text:"First\\nSecondc\\n3\\n4",color:16711680,rainbow:1b,background:0b,scale:8.0f,height:2.0f,facing:1}`),
      command("loaded data is kept in range too", "data merge block 2 100 2 {hologram:{scale:0.01f}}"),
      is("the smallest size", `{scale:0.25f,text:"First\\nSecondc\\n3\\n4"}`),
    ];
    const mcp = await connect(run);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q373 hologram sign", steps }, timeoutSeconds: 900 });
    await mcp.close();
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    assert.ok(result.ok && result.failed === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 2500)}`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`hologram-sign-check OK (${dir})`);
