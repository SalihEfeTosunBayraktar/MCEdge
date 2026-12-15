// Q462: paletteOf / snapToPalette use integer colour keys and one nearest-colour search per distinct colour. The old
// implementations are kept below verbatim; results (palette list, snapped bytes, changed count) must be byte-identical
// on several images (16x16, 64x64, 1024x1024, transparency, dither on/off, rect subsets), and the new code must not be
// slower. usage: node tools/codegen-test/q462-palette-speed-check.ts
import assert from "node:assert/strict";
import { distance, paletteOf, snapToPalette, toHex, type Color } from "../../src/textures/pixelArt.ts";
import type { Image, Rect } from "../../src/textures/edit.ts";

// --- the old code ---
const at = (image: Image, x: number, y: number) => (y * image.width + x) * 4;
const colorAt = (image: Image, x: number, y: number): Color => [...image.data.subarray(at(image, x, y), at(image, x, y) + 4)] as Color;
const put = (image: Image, x: number, y: number, c: Color) => image.data.set(c[3] === 0 ? [0, 0, 0, 0] : c, at(image, x, y));
const same = (a: Color, b: Color) => (a[3] === 0 && b[3] === 0) || (a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3]);
const whole = (image: Image): Rect => ({ x: 0, y: 0, w: image.width, h: image.height });
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const bayer = (x: number, y: number) => BAYER[(y & 3) * 4 + (x & 3)];
function oldPaletteOf(image: Image, rect = whole(image)): { color: string; count: number }[] {
  const counts = new Map<string, number>();
  for (let y = rect.y; y < rect.y + rect.h; y++) for (let x = rect.x; x < rect.x + rect.w; x++) {
    const c = colorAt(image, x, y);
    if (c[3] > 0) counts.set(toHex(c), (counts.get(toHex(c)) ?? 0) + 1);
  }
  return [...counts].map(([color, count]) => ({ color, count })).sort((a, b) => b.count - a.count || a.color.localeCompare(b.color));
}
function oldSnap(image: Image, palette: Color[], dither = false, rect = whole(image)): number {
  if (!palette.length) throw new Error("the palette is empty");
  let changed = 0;
  for (let y = rect.y; y < rect.y + rect.h; y++) for (let x = rect.x; x < rect.x + rect.w; x++) {
    const c = colorAt(image, x, y);
    if (c[3] === 0) continue;
    const ranked = palette.map((p) => ({ p, d: distance(c, p) })).sort((a, b) => a.d - b.d);
    let pick = ranked[0].p;
    if (dither && ranked.length > 1 && ranked[0].d > 0) {
      const share = ranked[0].d / (ranked[0].d + ranked[1].d);
      if (bayer(x, y) < share) pick = ranked[1].p;
    }
    const out: Color = [pick[0], pick[1], pick[2], c[3]];
    if (!same(out, c)) (put(image, x, y, out), changed++);
  }
  return changed;
}

// --- images ---
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
function makeImage(w: number, h: number, kind: "noise" | "few" | "alpha" | "clamped"): Image {
  const data = kind === "clamped" ? new Uint8ClampedArray(w * h * 4) : new Uint8Array(w * h * 4);
  const few = [[200, 40, 40], [40, 200, 40], [40, 40, 200], [128, 128, 128], [0, 0, 0], [255, 255, 255]];
  for (let i = 0; i < w * h; i++) {
    const [r, g, b] = kind === "few" ? few[Math.floor(rnd() * few.length)] : [Math.floor(rnd() * 256), Math.floor(rnd() * 256), Math.floor(rnd() * 256)];
    const a = kind === "alpha" ? [0, 0, 255, 128, 1][Math.floor(rnd() * 5)] : 255;
    data.set([r, g, b, a], i * 4);
  }
  return { width: w, height: h, data };
}
const copy = (i: Image): Image => ({ width: i.width, height: i.height, data: i.data instanceof Uint8ClampedArray ? new Uint8ClampedArray(i.data) : new Uint8Array(i.data) });
const palettes: Color[][] = [
  [[200, 40, 40, 255], [40, 40, 200, 255], [20, 20, 20, 255], [240, 240, 240, 255]],
  Array.from({ length: 16 }, () => [Math.floor(rnd() * 256), Math.floor(rnd() * 256), Math.floor(rnd() * 256), 255] as Color),
  [[10, 10, 10, 255], [10, 10, 10, 255], [250, 250, 250, 255]], // duplicate colours: ties
  [[128, 128, 128, 255]], // single colour
  [[255, 0, 0, 255], [0, 0, 255, 255]], // a pixel equidistant-ish between
];

let checks = 0;
const times = { oldP: 0, newP: 0, oldS: 0, newS: 0 };
const timed = <T>(fn: () => T, key: keyof typeof times): T => { const t = performance.now(); const r = fn(); times[key] += performance.now() - t; return r; };
for (const [w, h] of [[16, 16], [64, 64], [37, 21], [1024, 1024]]) {
  for (const kind of ["noise", "few", "alpha", "clamped"] as const) {
    if (w === 1024 && kind !== "noise" && kind !== "alpha") continue;
    const img = makeImage(w, h, kind);
    const rects: (Rect | undefined)[] = [undefined, { x: 3, y: 2, w: Math.max(1, w - 7), h: Math.max(1, h - 5) }, { x: 0, y: 0, w: 1, h: 1 }];
    for (const rect of rects) {
      assert.deepEqual(timed(() => paletteOf(img, rect), "newP"), timed(() => oldPaletteOf(img, rect), "oldP"), `paletteOf ${w}x${h} ${kind}`);
      checks++;
      for (const palette of palettes) for (const dither of [false, true]) {
        if (w === 1024 && palette !== palettes[1] && !(palette === palettes[0] && !dither)) continue;
        const a = copy(img), b = copy(img);
        const na = timed(() => snapToPalette(a, palette, dither, rect), "newS"), nb = timed(() => oldSnap(b, palette, dither, rect), "oldS");
        assert.equal(na, nb, `changed ${w}x${h} ${kind} dither=${dither}`);
        assert.ok(Buffer.from(a.data.buffer, a.data.byteOffset, a.data.byteLength).equals(Buffer.from(b.data.buffer, b.data.byteOffset, b.data.byteLength)), `bytes ${w}x${h} ${kind} dither=${dither}`);
        checks++;
      }
    }
  }
}
assert.throws(() => snapToPalette(makeImage(2, 2, "noise"), []), /empty/);
console.log(`${checks} comparisons identical`);
console.log(`paletteOf: old ${times.oldP.toFixed(0)} ms, new ${times.newP.toFixed(0)} ms; snapToPalette: old ${times.oldS.toFixed(0)} ms, new ${times.newS.toFixed(0)} ms`);
assert.ok(times.newS < times.oldS && times.newP < times.oldP, "the new code is not faster");
console.log("q462-palette-speed-check: OK");
