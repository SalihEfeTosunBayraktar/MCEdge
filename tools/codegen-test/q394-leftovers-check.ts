// Q394: three generator leftovers on all 5 engines, read from the generated output (temp project, no Gradle).
//  - feature.featurexml, plant.generationType and particle.rotationProvider are declared by every engine's layers;
//  - a Grass plant patch is vanilla's grass patch (random_patch, WORLD_SURFACE_WG; 1.16.5 RANDOM_PATCH, double square),
//    a Flower one vanilla's flower patch (flower, MOTION_BLOCKING; 1.16.5 FLOWER, single square);
//  - a particle with a rotation provider turns its quad by the vector the procedure returns, one without stays a billboard.
// usage: node tools/codegen-test/q394-leftovers-check.ts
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
const dir = createProject({ parent: makeTempDir("mcedge-q394-"), modId: "lo", name: "LO", package: "dev.mcedge.lo", template: "empty" });
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/p.png"), PIXEL);

const vector = (value: unknown) => ({ block: "return_vector", inputs: { value } });
addElement(dir, "procedure", "spin_turn", { title: "Spin turn", returnType: "vector", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" },
  vector({ block: "vector_create", inputs: { x: 90, y: { block: "math_arithmetic", fields: { op: "MULTIPLY" }, inputs: { a: { block: "dep_number", fields: { dep: "age" } }, b: 4.5 } }, z: { block: "dep_number", fields: { dep: "speedX" } } } })] }] } });
addElement(dir, "procedure", "wrong_type", { title: "Wrong type", returnType: "number", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, { block: "return_number", inputs: { value: 1 } }] }] } });
addElement(dir, "particle", "swirl", { texture: "textures/p.png", rotationProvider: "spin_turn", angularVelocity: 0.05 });
addElement(dir, "particle", "plain", { texture: "textures/p.png" });
addElement(dir, "particle", "bad", { texture: "textures/p.png", rotationProvider: "wrong_type" });
const patch = { generateFeature: true, frequencyOnChunks: 3, patchSize: 16, restrictionBiomes: [{ biome: "minecraft:plains" }] };
addElement(dir, "plant", "tuft", { name: "Tuft", texture: "textures/p.png", generationType: "Grass", ...patch });
addElement(dir, "plant", "poppy", { name: "Poppy", texture: "textures/p.png", generationType: "Flower", ...patch });
addElement(dir, "plant", "default_flower", { name: "Default Flower", texture: "textures/p.png", ...patch });
for (const id of ["tuft", "poppy", "default_flower"]) writeFileSync(join(dir, `elements/plants/${id}.json`), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, `elements/plants/${id}.json`), "utf8")), ...(id === "default_flower" ? { generationType: undefined } : {}) }, null, 2));

const project = loadProject(dir);
const read = (path: string) => readFileSync(path, "utf8");
const json = (path: string) => JSON.parse(read(path)) as Record<string, any>;
const engines = listEngines();
assert.equal(engines.length, 5, "five engines");

for (const engine of engines) {
  // Declared by the layers.
  const coverage = engineCoverage(engine);
  for (const [type, field] of [["feature", "featurexml"], ["plant", "generationType"], ["particle", "rotationProvider"]]) {
    assert.ok(coverage[type]?.[field], `${engine.id}: ${type}.${field} is declared`);
  }

  const out = join(dir, "out", engine.id);
  const result = generateTarget(project, dir, engine, out);
  assert.deepEqual(result.skipped.filter((s) => ["plant", "particle"].includes(s.typeId)), [], `${engine.id}: nothing skipped`);
  const warned = (re: RegExp) => result.warnings.some((w) => re.test(w));
  assert.ok(warned(/particle\/bad: rotation provider needs procedure "wrong_type" to return vector/), `${engine.id}: a procedure returning no vector is warned: ${result.warnings.join("; ")}`);
  assert.ok(!warned(/particle\/(swirl|plain)/), `${engine.id}: supported particles warn nothing: ${result.warnings.join("; ")}`);

  // Particle rotation.
  const java = join(out, "src/main/java/dev/mcedge/lo");
  const swirl = read(join(java, "client/particle/SwirlParticle.java"));
  const plain = read(join(java, "client/particle/PlainParticle.java"));
  const bad = read(join(java, "client/particle/BadParticle.java"));
  assert.ok(swirl.includes("SpinTurnProcedure.execute("), `${engine.id}: swirl calls the procedure`);
  assert.ok(swirl.includes("this.age") && swirl.includes("this.xd"), `${engine.id}: the particle's age and speed are the procedure's dependencies`);
  for (const other of [plain, bad]) assert.ok(!other.includes("SpinTurnProcedure.execute(") && !/getFacingCameraMode|Quaternion/.test(other), `${engine.id}: no rotation without a vector procedure`);
  if (engine.id === "forge-1.16.5") {
    assert.ok(swirl.includes("public void render(com.mojang.blaze3d.vertex.IVertexBuilder buffer, net.minecraft.client.renderer.ActiveRenderInfo camera, float partialTicks)"), swirl);
    assert.ok(swirl.includes("camera.rotation()") && swirl.includes("facing.set(saved.i(), saved.j(), saved.k(), saved.r());") && swirl.includes("super.render(buffer, camera, partialTicks);"), "1.16.5 swaps the camera quaternion and restores it");
    assert.ok(swirl.includes("net.minecraft.util.math.vector.Vector3d turn"), "1.16.5 vector type");
  } else {
    assert.ok(swirl.includes("public net.minecraft.client.particle.SingleQuadParticle.FacingCameraMode getFacingCameraMode()"), swirl);
    assert.ok(swirl.includes("rotation.identity().rotateX(") && swirl.includes("net.minecraft.world.phys.Vec3 turn"), `${engine.id}: quaternion from the vector`);
  }
  const unit = read(join(java, "procedures/SpinTurnProcedure.java"));
  assert.ok(/public static (net\.minecraft\.util\.math\.vector\.Vector3d|Vec3) execute\(/.test(unit) || /public static \S*Vec\S* execute\(/.test(unit), `${engine.id}: the procedure returns a vector: ${unit}`);
  if (process.env.Q394_SHOW === engine.id) console.log(unit, swirl);
  assert.ok(unit.includes(".ZERO;") && /new (net\.minecraft\.[\w.]*)?Vec\w*\(|new Vector3d\(/.test(unit), `${engine.id}: vector built and defaulted`);

  // Plant patches.
  const res = join(out, "src/main/resources");
  if (engine.id === "forge-1.16.5") {
    const code = (id: string) => read(join(java, `block/${id}.java`));
    const grass = code("TuftBlock"), flower = code("PoppyBlock"), dflt = code("DefaultFlowerBlock");
    assert.ok(grass.includes("Feature.RANDOM_PATCH.configured(") && grass.includes("Features.Placements.HEIGHTMAP_DOUBLE_SQUARE"), "1.16.5 grass patch");
    for (const flowerCode of [flower, dflt]) assert.ok(flowerCode.includes("Feature.FLOWER.configured(") && flowerCode.includes("Features.Placements.HEIGHTMAP_SQUARE") && !flowerCode.includes("RANDOM_PATCH"), "1.16.5 flower patch");
    assert.ok(!existsSync(join(res, "data/lo/worldgen")), "1.16.5 has no worldgen data files");
  } else {
    const dirName = engine.id.endsWith("26.3") ? "feature" : "configured_feature";
    const feature = (id: string) => json(join(res, `data/lo/worldgen/${dirName}/${id}_patch.json`));
    const placed = (id: string) => json(join(res, `data/lo/worldgen/placed_feature/${id}_patch.json`));
    const heightmap = (id: string) => placed(id).placement.find((p: any) => p.type === "minecraft:heightmap").heightmap;
    assert.equal(heightmap("tuft"), "WORLD_SURFACE_WG", `${engine.id}: grass uses vanilla's grass heightmap`);
    for (const id of ["poppy", "default_flower"]) assert.equal(heightmap(id), "MOTION_BLOCKING", `${engine.id}: ${id} uses vanilla's flower heightmap`);
    if (!engine.id.endsWith("26.3")) {
      assert.equal(feature("tuft").type, "minecraft:random_patch", `${engine.id}: grass patch feature`);
      for (const id of ["poppy", "default_flower"]) assert.equal(feature(id).type, "minecraft:flower", `${engine.id}: ${id} flower feature`);
      assert.equal(feature("poppy").config.tries, 16);
    } else {
      assert.equal(feature("tuft").type, "minecraft:simple_block", "26.3 patches are placement lists around a simple block");
    }
  }
}
console.log("ok: featurexml, plant generationType and particle rotationProvider on 5 engines");
