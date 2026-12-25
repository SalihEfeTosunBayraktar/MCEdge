// Q395: block vibrations (sensitiveToVibration and its fields) on the 4 modern engines, read from the generated output
// (temp project, no Gradle). 1.16.5 has no game events: it leaves the fields out and does not declare them.
//  - declared by the modern layers only;
//  - the block gets a block entity that is a VibrationSystem and a GameEventListener.Provider, saved under "listener";
//  - the block ticks it (getTicker) and a game_event tag holds the listed events;
//  - the radius, filter and received procedures are called from the vibration user.
// usage: node tools/codegen-test/q395-block-vibration-check.ts
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { engineCoverage } from "../../src/engines/coverage.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { generateTarget } from "../../src/generator/generate.ts";
import { createProject } from "../../src/ir/createProject.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { addElement } from "../ui-test/fixtures.ts";
import { makeTempDir } from "../test-temp.ts";

const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const dir = createProject({ parent: makeTempDir("mcedge-q395-"), modId: "bv", name: "BV", package: "dev.mcedge.bv", template: "empty" });
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/p.png"), PIXEL);

const proc = (id: string, returnType: string, ...blocks: unknown[]) => addElement(dir, "procedure", id, { title: id, returnType, program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
proc("radius_of", "number", { block: "return_number", inputs: { value: 9 } });
proc("accept", "logic", { block: "return_logic", inputs: { value: true } });
proc("noted", "none");
addElement(dir, "block", "listener", { name: "Listener", texture: "textures/p.png", sensitiveToVibration: true, vibrationalEvents: [{ event: "minecraft:step" }, { event: "minecraft:block_place" }], vibrationSensitivityRadius: 12, vibrationSensitivityRadiusProcedure: "radius_of", canReceiveVibrationCondition: "accept", onReceivedVibration: "noted" });
addElement(dir, "block", "quiet", { name: "Quiet", texture: "textures/p.png", sensitiveToVibration: true, vibrationSensitivityRadius: 5 });
addElement(dir, "block", "plain", { name: "Plain", texture: "textures/p.png" });

const project = loadProject(dir);
const read = (path: string) => readFileSync(path, "utf8");
const json = (path: string) => JSON.parse(read(path)) as Record<string, any>;
const FIELDS = ["sensitiveToVibration", "vibrationalEvents", "vibrationalEvents.event", "vibrationSensitivityRadius", "vibrationSensitivityRadiusProcedure", "canReceiveVibrationCondition", "onReceivedVibration"];
const engines = listEngines();
assert.equal(engines.length, 6, "six engines");

for (const engine of engines) {
  const legacy = engine.minecraft === "1.16.5";
  const coverage = engineCoverage(engine);
  for (const field of FIELDS) assert.equal(!!coverage.block?.[field], !legacy, `${engine.id}: block.${field} is ${legacy ? "not " : ""}declared`);

  const out = join(dir, "out", engine.id);
  const result = generateTarget(project, dir, engine, out);
  const java = join(out, "src/main/java/dev/mcedge/bv");
  const be = (id: string) => join(java, `block/entity/${id}BlockEntity.java`);
  if (legacy) {
    assert.ok(!existsSync(be("Listener")) && !existsSync(be("Quiet")), "1.16.5: no vibration block entity");
    continue;
  }
  assert.deepEqual(result.skipped.filter((s) => s.typeId === "block"), [], `${engine.id}: nothing skipped`);
  assert.ok(!result.warnings.some((w) => /block\/(listener|quiet)/.test(w)), `${engine.id}: no warning: ${result.warnings.join("; ")}`);
  assert.ok(!existsSync(be("Plain")), `${engine.id}: a block without vibrations has no block entity`);

  const V = "net.minecraft.world.level.gameevent.vibrations.VibrationSystem";
  const v26 = engine.minecraft === "26.3";
  const code = read(be("Listener"));
  assert.ok(code.includes(`implements dev.mcedge.bv.procedures.BlockDataHolder, net.minecraft.world.level.gameevent.GameEventListener.Provider<${V}.Listener>, ${V}`), `${engine.id}: holder interfaces`);
  assert.ok(code.includes(`public ${V}.Data getVibrationData()`) && code.includes(`public ${V}.User getVibrationUser()`) && code.includes(`public ${V}.Listener getListener()`), `${engine.id}: system methods`);
  assert.ok(code.includes("new net.minecraft.world.level.gameevent.BlockPositionSource(ListenerBlockEntity.this.getBlockPos())"), `${engine.id}: the block is the listener position`);
  assert.ok(code.includes("TagKey.create(net.minecraft.core.registries.Registries.GAME_EVENT"), `${engine.id}: listed events use the block's tag`);
  assert.ok(code.includes("return (int) (dev.mcedge.bv.procedures.RadiusOfProcedure.execute("), `${engine.id}: radius procedure`);
  assert.ok(code.includes("return dev.mcedge.bv.procedures.AcceptProcedure.execute("), `${engine.id}: filter procedure`);
  assert.ok(code.includes("dev.mcedge.bv.procedures.NotedProcedure.execute("), `${engine.id}: received procedure`);
  assert.ok(engine.minecraft === "1.21.1"
    ? code.includes(`tag.put("listener", ${V}.Data.CODEC.encodeStart(`) && code.includes(`tag.get("listener")`)
    : v26
    ? code.includes(`output.store("listener", ${V}.Data.CODEC, this.vibrationData);`) && code.includes(`input.read("listener", ${V}.Data.CODEC)`)
    : code.includes(`tag.store("listener", ${V}.Data.CODEC, registries.createSerializationContext(`) && code.includes(`tag.read("listener", ${V}.Data.CODEC, registries.createSerializationContext(`), `${engine.id}: saved under "listener"`);
  const quiet = read(be("Quiet"));
  assert.ok(quiet.includes("return 5;") && !quiet.includes("getListenableEvents"), `${engine.id}: no events listed means vanilla's vibration tag, fixed radius`);

  const block = read(join(java, "block/ListenerBlock.java"));
  assert.ok(block.includes("net.minecraft.world.level.block.EntityBlock"), `${engine.id}: entity block`);
  assert.ok(block.includes("getTicker(") && block.includes(`${V}.Ticker.tick(level, system.getVibrationData(), system.getVibrationUser())`) && block.includes("if (world.isClientSide()) return null;"), `${engine.id}: ticks on the server`);
  assert.ok(!read(join(java, "block/PlainBlock.java")).includes("getTicker("), `${engine.id}: a plain block does not tick`);

  const tag = join(out, `src/main/resources/data/bv/tags/game_event/listener_can_listen.json`);
  assert.deepEqual(json(tag).values, ["minecraft:step", "minecraft:block_place"], `${engine.id}: game event tag`);
  assert.ok(!existsSync(join(out, "src/main/resources/data/bv/tags/game_event/quiet_can_listen.json")), `${engine.id}: no tag without events`);
  if (process.env.Q395_SHOW === engine.id) console.log(code, block);
}
console.log("ok: block vibrations on the 4 modern engines, left out on 1.16.5");
