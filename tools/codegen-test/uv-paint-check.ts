// Q349: painting on the 3D model maps a hit on a face to a texture pixel through the shared UV face map (uvFaces.ts).
// Each face's quad (where the corners of its texture rectangle sit on the model) is checked against the game's own
// layout: box UV of entity cubes (mirror, rotation, nested parts), JSON faces of blocks (uv rotation, a uv written
// backwards, element rotation) and the flat item plane. Pure, no app.
// usage: node tools/codegen-test/uv-paint-check.ts
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadModel } from "../../src/generator/mob/models.ts";
import type { GenEnv } from "../../src/generator/typeModule.ts";
import type { ModelElement } from "../../src/resources/blockModel.ts";
import { biped, facePixel, flatFace, jsonModelFaces, modelFaces, quadLocal, type UvFace, type UvMap, type V3 } from "../../src/textures/uvFaces.ts";
import { makeTempDir } from "../test-temp.ts";

const near = (a: number[], b: number[], what: string) => assert.ok(a.every((n, i) => Math.abs(n - b[i]) < 1e-6), `${what}: ${a} != ${b}`);
/** The pixel a point on a face lands on: the same two steps the 3D paint view takes after its ray hit. */
const hit = (f: UvFace, map: Pick<UvMap, "texW" | "texH">, p: V3, width: number, height: number) => {
  const [s, t] = quadLocal(f.quad!, p);
  return facePixel(f, map, s, t, width, height);
};
const centre = (f: UvFace) => [0, 1, 2].map((i) => f.quad!.reduce((sum, c) => sum + c[i], 0) / 4);

// 1. Entity: Biped (64x64). View space: y up, feet at 0, front towards +z.
const b = biped();
const face = (part: string, name: string) => b.faces.find((f) => f.part === part && f.face === name)!;
assert.ok(b.faces.every((f) => f.quad), "every Biped face has a quad");
const headFront = face("head", "front");
near(headFront.quad![0], [-4, 32, 4], "head front: texture top-left at the viewer's top left");
near(headFront.quad![2], [4, 24, 4], "head front: bottom right");
assert.deepEqual(hit(headFront, b, [-4 + 0.3 * 8, 32 - 0.6 * 8, 4], 64, 64), [10, 12], "head front (8,8 8x8) at s .3 t .6");
// Same point on a 128x128 texture: the rectangle doubles.
assert.deepEqual(hit(headFront, b, [-4 + 0.3 * 8, 32 - 0.6 * 8, 4], 128, 128), [20, 25]);
// The head top's lower edge in the texture lies at the face side (as in the game).
assert.deepEqual(hit(face("head", "top"), b, [-3.5, 32, 3.5], 64, 64), [8, 7], "head top near the front left");
// The bottom region is written with v flipped by the game.
assert.deepEqual(hit(face("head", "bottom"), b, [-3.5, 24, -3.5], 64, 64), [16, 0], "head bottom near the back left");
// Mirror: both arms share 40,16; the right arm's front reads left to right, the mirrored left arm's right to left.
const rightFront = face("right_arm", "front"), leftFront = face("left_arm", "front");
assert.deepEqual([rightFront.x, rightFront.y, leftFront.x, leftFront.y], [44, 20, 44, 20]);
assert.deepEqual(hit(rightFront, b, [-7.5, 23.5, 2], 64, 64), [44, 20], "right arm: the viewer's left edge is u 44");
assert.deepEqual(hit(leftFront, b, [4.5, 23.5, 2], 64, 64), [47, 20], "mirrored left arm: the viewer's left edge is u 47");
// The hat sits half a pixel outside the head.
near(face("hat", "front").quad![0], [-4.5, 32.5, 4.5], "hat inflated by 0.5");

// 2. Entity parts with a pivot, a nested part and a rotation (a Java model through the real reader, then a turned part).
const dir = makeTempDir("mcedge-uvpaint-");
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
const cutie = loadModel({ projectDir: dir } as GenEnv, "Cutie");
const cutieFaces = modelFaces(cutie.parts);
const nose = cutieFaces.find((f) => f.part === "nose" && f.face === "front")!;
// Nose: head pivot 12 + nose pivot 1 + box -2..1 -> model y 11..14 -> view 10..13; z -4 - 1 = -5 -> view 5; mirrored, so its top-left is at +x.
near(nose.quad![0], [2, 13, 5], "nested, mirrored nose front top-left");
assert.deepEqual(hit(nose, cutie, [1.5, 12.5, 5], 32, 16), [25, 1], "nose (25,1 4x3) near its top-left corner");
assert.deepEqual(hit(nose, cutie, [1.5, 12.5, 5], 64, 32), [51, 3], "the same point on a 64x32 texture: half a model pixel in is one texture pixel");
const turned = modelFaces([{ name: "box", pivot: [0, 0, 0], rot: [0, Math.PI / 2, 0], boxes: [{ uv: [0, 0], mirror: false, at: [-1, -1, -1], size: [2, 2, 2], inflate: 0 }], children: [] }]);
near(centre(turned.find((f) => f.face === "front")!), [-1, 24, 0], "a part turned 90 degrees about y: its front faces -x");

// 3. Blocks: JSON faces (0-16 uv space).
const cube: ModelElement = { from: [0, 0, 0], to: [16, 16, 16], faces: { south: { texture: "#s" }, north: { texture: "#s", uv: [0, 0, 8, 8], rotation: 90 } } };
const blockMap = { texW: 16, texH: 16 };
const [south, north] = ["south", "north"].map((n) => jsonModelFaces([cube], () => true, "block").find((f) => f.face === n)!);
near(south.quad![0], [-8, 8, 8], "south face: texture top-left at the viewer's top left from +z");
assert.deepEqual(hit(south, blockMap, [-4, -4, 8], 32, 32), [8, 24], "south face at s .25 t .75 on a 32x32 texture");
// uv rotation 90: the corner the game shows top-left (seen from the north) carries the rectangle's bottom-left.
assert.deepEqual(hit(north, blockMap, [7.5, 7.5, -8], 16, 16), [0, 7], "rotated uv: the seen top-left is the rectangle's bottom-left");
// A uv written backwards (mirror): the seen top-left is the rectangle's top-right.
const mirrored = jsonModelFaces([{ ...cube, faces: { south: { texture: "#s", uv: [16, 0, 0, 16] } } }], () => true, "block")[0];
assert.ok(mirrored.mirror);
assert.deepEqual(hit(mirrored, blockMap, [-7.5, 7.5, 8], 16, 16), [15, 0], "mirrored uv: the seen top-left is u 15");
assert.deepEqual(hit(south, blockMap, [-7.5, 7.5, 8], 16, 16), [0, 0], "the same point without the mirror is u 0");
// Element rotation (45 degrees about y round the centre) turns the quad; the pixel at the face centre stays the same.
const rotated = jsonModelFaces([{ ...cube, rotation: { angle: 45, axis: "y", origin: [8, 8, 8] } }], () => true, "block").find((f) => f.face === "south")!;
const c = centre(rotated);
near(c, [8 * Math.SQRT1_2, 0, 8 * Math.SQRT1_2], "rotated element: south face centre turned 45 degrees");
assert.deepEqual(hit(rotated, blockMap, c as V3, 16, 16), [8, 8], "rotated element: the face centre is the texture centre");
// A zero-size face (a flat cross plane seen edge on) has no quad and is not painted.
assert.equal(jsonModelFaces([{ from: [8, 0, 0], to: [8, 16, 16], faces: { east: { texture: "#s", uv: [4, 0, 4, 16] } } }], () => true, "block")[0].quad, undefined);

// 4. Items: the flat layer is a 16x16 plane facing +z.
const item = flatFace();
assert.deepEqual(hit(item, blockMap, [0, 4, 0], 16, 16), [8, 4], "item plane at s .5 t .25");
assert.deepEqual(hit(item, blockMap, [8, -8, 0], 16, 16), [15, 15], "the far corner stays inside the texture");
assert.deepEqual(hit(item, blockMap, [8, -8, 0], 32, 32), [31, 31]);

console.log("PASS");
