// Q479: on a living entity with a project model, the optional `headBone` part turns with the look (yaw and pitch), on top
// of the entity's custom animations, on all 5 engines.
// Generated code on every engine (no Gradle):
//  - the renderer's model adds the look to the head bone after the animations (1.16.5: netHeadYaw/headPitch of setupAnim;
//    1.21.5 and 26.3: the render state's yRot/xRot), in degrees turned to radians, so both add to the bone's pose;
//  - no head code without the field; a head bone on a built-in model and a name the model lacks are build warnings.
// `--run [engine...]` also builds the mod (Gradle, which compiles the client renderer and model) and runs a scenario on a
// headless dedicated server per engine: the mob (wave animation data on) is summoned next to a fake player it watches and
// lives 40 ticks; its head angle from the body on the server (yHeadRot - yBodyRot, what the client turns the head bone by)
// is reported, not asserted (vanilla look control decides it).
// Not verified (needs a game client): the head bone drawn turned on screen, together with the wave animation.
// usage: node tools/codegen-test/q479-head-bone-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "headturn";
const dir = makeTempDir("mcedge-q479-");
const pkg = "dev.mcedge.headturn";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Head Turn", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q479", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures/entity"), { recursive: true });
writeFileSync(join(dir, "textures/entity/mascot.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
// A character: body, a head on the body (BONE_NAMES index 1) and an arm with a looping wave.
mkdirSync(join(dir, "models"), { recursive: true });
writeFileSync(join(dir, "models/mascot.bbmodel"), JSON.stringify({
  meta: { format_version: "4.10", model_format: "modded_entity", box_uv: true }, name: "mascot", resolution: { width: 64, height: 64 },
  elements: [
    { name: "torso", type: "cube", box_uv: true, from: [-4, 12, -2], to: [4, 24, 2], origin: [0, 0, 0], uv_offset: [16, 16], uuid: "c1" },
    { name: "skull", type: "cube", box_uv: true, from: [-4, 24, -4], to: [4, 32, 4], origin: [0, 24, 0], uv_offset: [0, 0], uuid: "c2" },
    { name: "hand", type: "cube", box_uv: true, from: [4, 12, -2], to: [8, 24, 2], origin: [6, 22, 0], uv_offset: [40, 16], uuid: "c3" },
  ],
  outliner: [{ name: "body", origin: [0, 0, 0], uuid: "g1", children: ["c1",
    { name: "head", origin: [0, 24, 0], uuid: "g2", children: ["c2"] },
    { name: "arm", origin: [6, 22, 0], uuid: "g3", children: ["c3"] }] }],
  animations: [{ uuid: "a1", name: "wave", loop: "loop", length: 1, animators: { g3: { name: "arm", type: "bone", keyframes: [
    { channel: "rotation", data_points: [{ x: "0", y: "0", z: "0" }], time: 0, interpolation: "linear" },
    { channel: "rotation", data_points: [{ x: "0", y: "0", z: "150" }], time: 0.5, interpolation: "linear" },
    { channel: "rotation", data_points: [{ x: "0", y: "0", z: "0" }], time: 1, interpolation: "linear" }] } } }],
}));
const ai = (...goals: [string, Record<string, unknown>?][]) => ({ format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...goals.map(([block, fields]) => ({ block, fields: fields ?? {} }))] }] });
const mob = { mobModelTexture: "textures/entity/mascot.png", mobBehaviourType: "Creature", spawnThisMob: false, doesDespawnWhenIdle: false };
write("living_entity", "mascot", { ...mob, mobName: "Mascot", mobModelName: "mascot", headBone: "head",
  entityDataEntries: [{ name: "waving", type: "logic", defaultValue: "true" }],
  animations: [{ animation: "wave", syncedDataCondition: "waving", speed: 1 }],
  aixml: ai(["ai_watch_entity", { entity: "minecraft:player" }]) });
write("living_entity", "plain", { ...mob, mobName: "Plain", mobModelName: "mascot" });
write("living_entity", "builtin", { ...mob, mobName: "Builtin", mobModelName: "Biped", headBone: "head" });
write("living_entity", "wrong", { ...mob, mobName: "Wrong", mobModelName: "mascot", headBone: "neck" });

// Server side: the nearest mascot's look away from its body, and setting its wave data.
const ENTITY = `${pkg}.entity.MascotLivingEntity`;
const proc = (id: string, returnType: string, blocks: unknown[]) =>
  write("procedure", id, { title: id, returnType, program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
const wrapped = (box: string) => `java.util.List<${ENTITY}> found = world.getEntitiesOfClass(${ENTITY}.class, new ${box}(-6, 90, -10, 20, 110, 10));
if (found.isEmpty()) return "none";
${ENTITY} mob = found.get(0);
return String.valueOf(Math.round(Math.abs(Math.IEEEremainder(mob.getYHeadRot() - mob.yBodyRot, 360.0))));`;
proc("head_turn", "string", [
  { block: "java_code", fields: { gen: "1.16.5", deps: "world", imports: "", code: wrapped("net.minecraft.util.math.AxisAlignedBB") } },
  { block: "java_code", fields: { gen: "1.21.1", deps: "world", imports: "", code: wrapped("net.minecraft.world.phys.AABB") } },
  { block: "java_code", fields: { gen: "1.21.5", deps: "world", imports: "", code: wrapped("net.minecraft.world.phys.AABB") } },
  { block: "java_code", fields: { gen: "26.3", deps: "world", imports: "", code: wrapped("net.minecraft.world.phys.AABB") } },
]);

// ---- Generated code
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const legacy = e.minecraft === "1.16.5";
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const log = out.stdout + out.stderr;
  assert.match(log, /living_entity\/builtin: head bone "head" needs a project model/, `${e.id}: a head bone on a built-in model is warned about`);
  assert.match(log, /living_entity\/wrong: head bone "neck" is not a part of project model "mascot"/, `${e.id}: a missing bone is warned about`);
  assert.doesNotMatch(log, /living_entity\/(mascot|plain)/, `${e.id}: no warning about the mascot`);
  const root = join(dir, "out", e.id);
  const java = (path: string) => {
    for (const set of ["main", "client"]) {
      const file = join(root, `src/${set}/java/${pkg.replaceAll(".", "/")}`, path);
      if (existsSync(file)) return readFileSync(file, "utf8");
    }
    throw new Error(`${e.id}: ${path} not generated`);
  };
  const model = java(`client/model/${readModelClass(root)}.java`).match(/BONE_NAMES = \{([^}]*)\}/)![1];
  assert.equal(model, '"body", "head", "arm"', `${e.id}: bone order`);
  const renderer = java("client/MascotLivingEntityRenderer.java");
  const [yaw, pitch] = legacy || e.minecraft === "1.21.1" ? ["netHeadYaw", "headPitch"] : ["state.yRot", "state.xRot"];
  const head = `this.bones[1].yRot += ${yaw} * ((float) Math.PI / 180.0F);\n            this.bones[1].xRot += ${pitch} * ((float) Math.PI / 180.0F);`;
  assert.ok(renderer.includes(head), `${e.id}: the head bone follows the look`);
  const wave = renderer.indexOf(".apply(this.bones,");
  assert.ok(wave >= 0 && wave < renderer.indexOf(head), `${e.id}: the look is added after the animations`);
  for (const id of ["Plain", "Builtin", "Wrong"]) assert.ok(!java(`client/${id}LivingEntityRenderer.java`).includes("* ((float) Math.PI / 180.0F)"), `${e.id}: ${id}: no head code`);
  console.log(`${e.id}: generated code OK`);
}

/** The model class name the generator gave models/mascot (the file under client/model). */
function readModelClass(root: string): string {
  const folder = ["main", "client"].map((set) => join(root, `src/${set}/java/${pkg.replaceAll(".", "/")}/client/model`)).find(existsSync);
  const hit = folder ? readdirSync(folder).find((n) => /mascot/i.test(n) && n.endsWith(".java")) : undefined;
  if (!hit) throw new Error(`no mascot model class in ${folder}`);
  return hit.slice(0, -5);
}

// MCP parity: the field is in the living entity schema, and entity_models lists the parts to name.
{
  const { connect } = await import("../mcp-test/client.ts");
  const mcp = await connect(dir);
  const schema = JSON.stringify(await mcp.call<any>("element_type_schema", { type: "living_entity", fields: ["headBone"] }));
  assert.ok(schema.includes("headBone"), "element_type_schema lists headBone");
  const models = JSON.stringify(await mcp.call<any>("entity_models", {}));
  assert.ok(models.includes("\"head\"") && models.includes("mascot"), "entity_models lists the head part");
  await mcp.close();
  console.log("MCP: schema and parts OK");
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const steps = [
      { op: "command", command: "forceload add -16 -16 16 16" },
      { op: "wait", ticks: 20 },
      { op: "command", command: "fill -6 99 -6 16 99 6 minecraft:stone" },
      { op: "player", name: "Tester", pos: [8.5, 100, 4.5] },
      { op: "command", label: "summon the mascot", command: `summon ${MOD}:mascot 2.5 100 0.5` },
      { op: "wait", ticks: 40 },
      { op: "call", label: "head turned from the body", procedure: "head_turn" },
      { op: "command", label: "still alive", command: `execute if entity @e[type=${MOD}:mascot]`, expect: 1 },
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q479 head bone", steps }, timeoutSeconds: 1200 });
    await mcp.close();
    if (result.log && existsSync(result.log)) copyFileSync(result.log, join(ROOT, "..", `q479-${engine}-server.log`));
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op} (tick ${s.tick}): ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    assert.ok(!result.fatal && result.failed === 0 && result.errors === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    const turn = (result.steps as any[]).find((s) => s.label === "head turned from the body")?.value;
    assert.ok(turn !== "none" && Number.isFinite(Number(turn)), `${engine}: the mascot is there (${turn})`);
    console.log(`${engine}: scenario OK (${result.passed} passed), head - body ${turn} degrees`);
  }
}
console.log(`q479-head-bone-check OK (${dir})`);
