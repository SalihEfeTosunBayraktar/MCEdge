// Q408: entity models. Import entity model keeps a .bbmodel with its textures in textures/entity; per-face UV of a .bbmodel
// reaches the generated ModelParts on 1.21.5 and 26.3 (a helper in <Mod>Animator calls ModelPart.visit and remaps the
// vertices of each face) and 1.16.5 warns and keeps the box UV; the translucent render option overrides getRenderType on
// all five engines. Generates (no Gradle) a project of its own. The face corner convention itself is checked against
// the game's own box layout in a Java probe (see the Q408 evidence); here the layout formulas and the generated text.
// usage: node tools/codegen-test/entity-model-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { boxFaces, FACE_NAMES, faceCorners } from "../../src/resources/bbFaces.ts";
import { importResources } from "../../src/resources/files.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");

// ---- Face layout: a box-UV cube's faces in the vanilla layout, a turned face, a face without texture.
const box = boxFaces([10, 20], [4, 6, 8]);
assert.deepEqual(box.north.uv, [18, 28, 22, 34], "north: after the depth, below the top row");
assert.deepEqual(box.east.uv, [10, 28, 18, 34]);
assert.deepEqual(box.south.uv, [30, 28, 34, 34]);
assert.deepEqual(box.west.uv, [22, 28, 30, 34]);
assert.deepEqual(box.up.uv, [22, 28, 18, 20], "up is turned both ways, as Blockbench writes it");
assert.deepEqual(box.down.uv, [26, 20, 22, 28]);
assert.deepEqual(faceCorners({ uv: [0, 0, 4, 2], texture: 0 }), [0, 0, 4, 0, 4, 2, 0, 2], "corners: top-left, top-right, bottom-right, bottom-left");
assert.deepEqual(faceCorners({ uv: [0, 0, 4, 2], texture: 0, rotation: 90 }), [0, 2, 0, 0, 4, 0, 4, 2], "turned a quarter clockwise: the image's top-left is at the face's top-right");
assert.deepEqual(faceCorners({ uv: [0, 0, 4, 2], texture: 0, rotation: 360 }), faceCorners({ uv: [0, 0, 4, 2], texture: 0 }));
assert.equal(faceCorners({ uv: [0, 0, 4, 2], texture: null }), null, "no texture, no face");
assert.equal(FACE_NAMES.length, 6);

// ---- The project: one .bbmodel with per-face and box-UV cubes, imported as an entity model.
const dir = makeTempDir("mcedge-q408-");
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "carmod", name: "Car Mod", version: "0.1.0", package: "dev.mcedge.carmod", authors: ["MCEdge"], description: "Q408", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const PNG = readFileSync(join(ROOT, "tools/codegen-test/project/textures/ruby.png"));
const faces = (uv: number[], skip?: string) => Object.fromEntries(FACE_NAMES.map((f) => [f, { uv, texture: f === skip ? null : 0 }]));
const bb = {
  resolution: { width: 64, height: 64 },
  elements: [
    { name: "chassis", type: "cube", uuid: "a1", box_uv: false, from: [-8, 2, -12], to: [8, 8, 12], origin: [0, 0, 0], rotation: [0, 0, 0], faces: faces([0, 0, 16, 16], "down") },
    { name: "wheel", type: "cube", uuid: "a2", box_uv: true, from: [8, 0, 4], to: [12, 6, 10], origin: [0, 0, 0], rotation: [0, 0, 0], uv_offset: [0, 40], faces: faces([0, 0, 1, 1]) },
  ],
  outliner: [{ name: "body", origin: [0, 0, 0], rotation: [0, 0, 0], uuid: "g1", children: ["a1", "a2"] }],
  textures: [{ name: "car.png", source: `data:image/png;base64,${PNG.toString("base64")}` }],
};
const source = join(makeTempDir("mcedge-q408-src-"), "Glass Car.bbmodel");
writeFileSync(source, JSON.stringify(bb));
const result = importResources(dir, "model", [source], { entity: true });
assert.deepEqual(result.imported, ["models/glass_car.bbmodel", "textures/entity/glass_car.png"]);
assert.equal(readFileSync(join(dir, "models/glass_car.bbmodel"), "utf8"), readFileSync(source, "utf8"), "the .bbmodel is kept as it is");
assert.ok(!existsSync(join(dir, "models/glass_car.json")) && !existsSync(join(dir, "textures/block")), "nothing is converted to a JSON block model");
assert.ok(readFileSync(join(dir, "textures/entity/glass_car.png")).equals(PNG), "the embedded texture is in textures/entity");
// Imported again: the texture file the project already has is kept (it may have been painted on).
writeFileSync(join(dir, "textures/entity/glass_car.png"), Buffer.from("painted"));
const again = importResources(dir, "model", [source], { entity: true });
assert.deepEqual(again.imported, ["models/glass_car.bbmodel"]);
assert.ok(again.warnings.some((w) => w.includes("already exists and is kept")), again.warnings.join("|"));
assert.equal(readFileSync(join(dir, "textures/entity/glass_car.png"), "utf8"), "painted");
writeFileSync(join(dir, "textures/entity/glass_car.png"), PNG);
// Not a Blockbench project, and not a model: refused.
const text = join(makeTempDir("mcedge-q408-bad-"), "notes.bbmodel");
writeFileSync(text, "not json");
assert.throws(() => importResources(dir, "model", [text], { entity: true }));
assert.throws(() => importResources(dir, "sound", [source], { entity: true }));

const type = typeRegistry().byId.get("living_entity")!;
const write = (id: string, values: Record<string, unknown>) => {
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), mobName: id, mobModelName: "glass_car", mobModelTexture: "textures/entity/glass_car.png", ...values }));
};
write("glass_car", { translucentRender: true, ridable: true, vehicle: true, seats: [{ x: 0, y: 0.6, z: 0 }] });
write("clear_car", {});

const gen = (engine: string) => {
  const r = spawnSync("node", ["src/cli.ts", "build", dir, "--target", engine, "--no-gradle"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(r.status, 0, `${engine}: generate failed\n${r.stdout}${r.stderr}`);
  return { log: r.stdout + r.stderr, java: (name: RegExp) => {
    const src = join(dir, "out", engine, "src/main/java");
    const file = readdirSync(src, { recursive: true, encoding: "utf8" }).find((f) => name.test(f.replaceAll("\\", "/")));
    assert.ok(file, `${engine}: ${name} generated in ${readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => /.java$/.test(f)).join(", ")}`);
    return readFileSync(join(src, file), "utf8");
  } };
};

for (const engine of ["neoforge-1.21.5", "fabric-1.21.5", "neoforge-26.3", "fabric-26.3", "forge-1.16.5"]) {
  const g = gen(engine);
  const legacy = engine === "forge-1.16.5";
  const model = g.java(/model\/GlassCarModel\.java$/);
  const calls = [...model.matchAll(/\.faceUv\(this\.bones\[(\d+)\], (\d+), new float\[\] \{([^}]*)\}, 64\.0F, 64\.0F\);/g)];
  if (legacy) {
    assert.equal(calls.length, 0, `${engine}: no per-face UV on 1.16.5 model parts`);
    assert.ok(g.log.includes("1 cube use per-face UV, which Minecraft 1.16.5 model parts cannot take"), `${engine}: the box UV fallback is warned about\n${g.log}`);
    assert.ok(/texOffs\(0, 0\)\.addBox\(-8F, -8F, -12F, 16F, 6F, 24F/.test(model), `${engine}: the per-face cube keeps a box`);
  } else {
    assert.equal(calls.length, 1, `${engine}: one cube has per-face UV (the box-UV wheel has none): ${calls.length}`);
    const numbers = calls[0][3].split(", ");
    assert.equal(numbers.length, 48, `${engine}: six faces of eight numbers`);
    assert.deepEqual(numbers.slice(0, 8), ["0F", "0F", "16F", "0F", "16F", "16F", "0F", "16F"], `${engine}: north corners`);
    assert.deepEqual(numbers.slice(40), Array(8).fill("Float.NaN"), `${engine}: the face without texture keeps the box layout`);
    assert.ok(!g.log.includes("per-face UV, which"), `${engine}: no warning`);
    const animator = g.java(/model\/CarmodModAnimator\.java$/);
    assert.ok(animator.includes("public static void faceUv(net.minecraft.client.model.geom.ModelPart part, int cube, float[] uv, float texW, float texH)"), `${engine}: helper written`);
    assert.ok(animator.includes("part.visit(new com.mojang.blaze3d.vertex.PoseStack()"), `${engine}: cubes handed out by ModelPart.visit`);
    assert.ok(engine.endsWith("26.3") ? animator.includes("vertex.x()") && !animator.includes("vertex.pos()") : animator.includes("vertex.pos().x()"), `${engine}: the engine's Vertex accessors`);
  }
  // Translucent render: the entity that asks for it overrides getRenderType, the other does not.
  const glass = g.java(/client\/GlassCarLivingEntityRenderer\.java$/);
  const clear = g.java(/client\/ClearCarLivingEntityRenderer\.java$/);
  const types = engine.endsWith("26.3") ? "net.minecraft.client.renderer.rendertype.RenderTypes" : "net.minecraft.client.renderer.RenderType";
  assert.ok(glass.includes("getRenderType(") && glass.includes(`${types}.entityTranslucent(TEXTURE)`), `${engine}: translucent render type`);
  assert.ok(!clear.includes("getRenderType("), `${engine}: nothing changes without the option`);
}
console.log("entity-model-check OK");
