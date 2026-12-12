// Q348: the UV face map of entity models (src/textures/uvFaces.ts): box UV layout, mirrored cubes, scaling to another texture size,
// the Biped table, a Blockbench-style project model read by the real model reader, and which model a texture is bound to.
// usage: node tools/codegen-test/uv-faces-check.ts
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadModel } from "../../src/generator/mob/models.ts";
import type { GenEnv } from "../../src/generator/typeModule.ts";
import type { BlockModelJson } from "../../src/resources/blockModel.ts";
import { biped, boxFaces, groupFaces, jsonModelFaces, modelFaces, scaleFace } from "../../src/textures/uvFaces.ts";
import { uvMapsFor, type UvIo } from "../../src/textures/uvBindings.ts";
import { makeTempDir } from "../test-temp.ts";

const rect = (faces: ReturnType<typeof boxFaces>, face: string) => { const f = faces.find((x) => x.face === face)!; return [f.x, f.y, f.w, f.h].join(","); };

// Head 8x8x8 at (0,0): the familiar skin layout.
const head = boxFaces("head", { uv: [0, 0], size: [8, 8, 8], mirror: false });
assert.equal(rect(head, "top"), "8,0,8,8");
assert.equal(rect(head, "bottom"), "16,0,8,8");
assert.equal(rect(head, "right"), "0,8,8,8");
assert.equal(rect(head, "front"), "8,8,8,8");
assert.equal(rect(head, "left"), "16,8,8,8");
assert.equal(rect(head, "back"), "24,8,8,8");

// A non-cubic box (leg 4x12x4 at 0,16): sides use the depth, front the width.
const leg = boxFaces("leg", { uv: [0, 16], size: [4, 12, 4], mirror: false });
assert.equal(rect(leg, "right"), "0,20,4,12");
assert.equal(rect(leg, "front"), "4,20,4,12");
assert.equal(rect(leg, "back"), "12,20,4,12");

// Mirrored: same regions, sides swapped, flag set.
const mirrored = boxFaces("leg", { uv: [0, 16], size: [4, 12, 4], mirror: true });
assert.equal(rect(mirrored, "left"), "0,20,4,12");
assert.equal(rect(mirrored, "right"), "8,20,4,12");
assert.ok(mirrored.every((f) => f.mirror));

// Biped: 7 cubes x 6 faces, nothing outside its 64x64 texture, and scaled to a 128x128 texture everything doubles.
const b = biped();
assert.equal(b.faces.length, 42);
assert.ok(b.faces.every((f) => f.x >= 0 && f.y >= 0 && f.x + f.w <= b.texW && f.y + f.h <= b.texH));
const front = b.faces.find((f) => f.part === "head" && f.face === "front")!;
assert.deepEqual(scaleFace(front, b, 128, 128), { x: 16, y: 16, w: 16, h: 16 });
assert.deepEqual(scaleFace(front, b, 32, 32), { x: 4, y: 4, w: 4, h: 4 });
assert.deepEqual(scaleFace(front, b, 64, 128), { x: 8, y: 16, w: 8, h: 16 });

// A project model (Blockbench Java export) through the real reader: a 32x16 pig-like model with a nested part.
const dir = makeTempDir("mcedge-uv-");
mkdirSync(join(dir, "models"), { recursive: true });
writeFileSync(join(dir, "models", "Cutie.java"), `
public class Cutie<T extends Entity> extends EntityModel<T> {
  private final ModelRenderer head; private final ModelRenderer nose;
  public Cutie() {
    texWidth = 32; texHeight = 16;
    head = new ModelRenderer(this); head.setPos(0.0F, 12.0F, 0.0F);
    head.texOffs(0, 0).addBox(-4.0F, -4.0F, -4.0F, 8.0F, 8.0F, 8.0F, 0.0F, false);
    nose = new ModelRenderer(this); nose.setPos(0.0F, 1.0F, -4.0F); head.addChild(nose);
    nose.texOffs(24, 0).addBox(-2.0F, -2.0F, -1.0F, 4.0F, 3.0F, 1.0F, 0.0F, true);
  }
}
`);
const model = loadModel({ projectDir: dir } as GenEnv, "Cutie");
const faces = modelFaces(model.parts);
assert.equal(model.texW, 32);
assert.equal(faces.length, 12, "two cubes, six faces each");
assert.deepEqual(faces.filter((f) => f.part === "head" && f.face === "front").map((f) => [f.x, f.y, f.w, f.h]), [[8, 8, 8, 8]]);
const noseFront = faces.find((f) => f.part === "nose" && f.face === "front")!;
assert.deepEqual([noseFront.x, noseFront.y, noseFront.w, noseFront.h, noseFront.mirror], [25, 1, 4, 3, true]);
// The same 32x16 map on a 64x32 texture.
assert.deepEqual(scaleFace(noseFront, model, 64, 32), { x: 50, y: 2, w: 8, h: 6 });

// Which models draw a texture: entities, blocks (built-in shapes, a custom JSON model), items (flat, JSON model).
const vanilla = JSON.parse(readFileSync(join(import.meta.dirname, "../../config/vanilla-block-models.json"), "utf8")) as Record<string, BlockModelJson>;
const jsonModels: Record<string, BlockModelJson> = {
  // A 4x4 pillar with a top, and an explicit uv, a rotated face and a face with no uv (default from the box).
  pillar: { textures: { particle: "#side" }, elements: [{ name: "core", from: [4, 0, 4], to: [12, 16, 12], faces: {
    up: { texture: "#top", uv: [4, 4, 12, 12] }, north: { texture: "#side", uv: [0, 0, 8, 16], rotation: 90 }, south: { texture: "#side" }, east: { texture: "#side", uv: [8, 0, 0, 16] } } }] },
  sword: { parent: "minecraft:item/handheld" },
  blade: { textures: { layer0: "#layer0" }, elements: [{ from: [7, 0, 7.5], to: [9, 16, 8.5], faces: { north: { texture: "#layer0", uv: [7, 0, 9, 16] } } }] },
};
const io: UvIo = {
  modId: "mymod", vanilla,
  json: (name) => jsonModels[name],
  entity: (name) => (name === "Biped" ? biped() : name === "Cutie" ? { model: "Cutie", texW: model.texW, texH: model.texH, faces } : undefined),
};
const elements = {
  living_entity: [
    { id: "a", mobModelName: "Cutie", mobModelTexture: "textures/entity/cutie.png", modelLayers: [{ model: "Biped", texture: "textures/entity/armor.png" }, { model: "Default", texture: "textures/entity/plain.png" }] },
    { id: "b", mobModelName: "", mobModelTexture: "textures/entity/b.png", modelLayers: [] },
  ],
  block: [
    { id: "plain", renderType: 10, texture: "textures/ruby_block.png" },
    { id: "log", renderType: 10, texture: "textures/log_side.png", textureTop: "textures/log_top.png" },
    { id: "flower", renderType: 12, texture: "textures/flower.png", itemTexture: "textures/flower_item.png" },
    { id: "post", renderType: 2, customModelName: "pillar", customModelTextures: { top: "textures/post_top.png", side: "textures/post_side.png" } },
  ],
  item: [
    { id: "ruby", model: "Normal", texture: "textures/ruby.png", guiTexture: "textures/ruby_gui.png" },
    { id: "rod", model: "blade", texture: "textures/rod.png" },
    { id: "club", model: "sword", texture: "textures/club.png" },
  ],
  tool: [{ id: "pick", model: "Tool", texture: "textures/ruby.png" }],
};
const maps = (path: string) => uvMapsFor(elements, path, io);
const rects = (m: { faces: { face: string; x: number; y: number; w: number; h: number }[] }, face: string) => m.faces.filter((f) => f.face === face).map((f) => [f.x, f.y, f.w, f.h].join(","));

// Entities.
assert.equal((await maps("textures/entity/cutie.png"))[0].model, "Cutie");
assert.equal((await maps("textures/entity/armor.png"))[0].model, "Biped");
assert.equal((await maps("textures/entity/b.png"))[0].model, "Biped");
assert.deepEqual(await maps("textures/entity/plain.png"), []);
assert.deepEqual(await maps("textures/nothing.png"), []);

// A plain cube: all six faces are the whole texture, drawn as one region in a 16x16 uv space.
const plain = (await maps("textures/ruby_block.png"))[0];
assert.equal(plain.source, "block/plain");
assert.equal(plain.faces.length, 6);
assert.deepEqual(plain.faces.map((f) => [f.x, f.y, f.w, f.h].join(",")), Array(6).fill("0,0,16,16"));
assert.equal(groupFaces(plain.faces).length, 1);
assert.equal(groupFaces(plain.faces)[0].faces.length, 6);
assert.deepEqual(scaleFace(plain.faces[0], plain, 32, 32), { x: 0, y: 0, w: 32, h: 32 }, "16x16 uv space on a 32x32 texture");

// Per-face textures: the side texture is five faces' worth minus the top, the top texture only the top.
const side = (await maps("textures/log_side.png"))[0];
assert.deepEqual(side.faces.map((f) => f.face).sort(), ["down", "east", "north", "south", "west"]);
const top = (await maps("textures/log_top.png"))[0];
assert.deepEqual(top.faces.map((f) => f.face), ["up"]);

// Cross: two crossing planes, four faces on the whole texture; the block item's own texture is a flat item.
const flower = (await maps("textures/flower.png"))[0];
assert.equal(flower.model, "cross");
assert.equal(flower.faces.length, 4);
const flowerItem = (await maps("textures/flower_item.png"))[0];
assert.deepEqual(flowerItem.faces.map((f) => [f.face, f.x, f.y, f.w, f.h]), [["all", 0, 0, 16, 16]]);

// A custom JSON model with slot overrides: explicit uv, rotation kept, a backwards uv is mirrored, a missing uv comes from the box.
const post = (await maps("textures/post_top.png"))[0];
assert.deepEqual(post.faces.map((f) => [f.part, f.face, f.x, f.y, f.w, f.h]), [["core", "up", 4, 4, 8, 8]]);
const postSide = (await maps("textures/post_side.png"))[0];
assert.deepEqual(rects(postSide, "north"), ["0,0,8,16"]);
assert.equal(postSide.faces.find((f) => f.face === "north")!.rotation, 90);
assert.deepEqual(rects(postSide, "south"), ["4,0,8,16"], "default uv from the box (x 4..12, y 0..16)");
assert.equal(postSide.faces.find((f) => f.face === "east")!.mirror, true);
assert.deepEqual(rects(postSide, "east"), ["0,0,8,16"]);

// Items: a built-in shape is one flat region, and a tool sharing the texture is a second user (the editor offers a picker).
const rubyMaps = await maps("textures/ruby.png");
assert.deepEqual(rubyMaps.map((m) => m.source), ["item/ruby", "tool/pick"]);
assert.deepEqual(rubyMaps[0].faces.map((f) => f.face), ["all"]);
assert.deepEqual((await maps("textures/ruby_gui.png")).map((m) => m.source), ["item/ruby (gui)"]);
// A JSON item model: the item's texture is layer0; a model with no elements of its own (handheld parent) is flat.
const rod = (await maps("textures/rod.png"))[0];
assert.deepEqual(rod.faces.map((f) => [f.part, f.face, f.x, f.y, f.w, f.h]), [["item", "north", 7, 0, 2, 16]]);
assert.deepEqual((await maps("textures/club.png"))[0].faces.map((f) => f.face), ["all"]);
// The same JSON faces scale with the texture: 2 wide of 16 is 4 of 32.
assert.equal(scaleFace(rod.faces[0], rod, 32, 32).w, 4);
assert.equal(jsonModelFaces([], () => true, "block").length, 0);
console.log("PASS");
