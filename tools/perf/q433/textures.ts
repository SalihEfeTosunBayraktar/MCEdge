// Q433: texture pipeline timings on the real textures of a project: PNG decode/encode (src/generator/png.ts, zlib is node's native one),
// pixel-art ops (src/textures), atlas pack. usage: node tools/perf/q433/textures.ts
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readPng, writePng } from "../../../src/generator/png.ts";
import { check, pack, paletteOf, preview, snapToPalette, parseHex, ramp, outline, fill } from "../../../src/textures/pixelArt.ts";
import { shiftHue, resizeCanvas } from "../../../src/textures/edit.ts";
import { ETR_DIR, f, row, time } from "./lib.ts";

const files: string[] = [];
const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith(".png")) files.push(p); } };
walk(join(ETR_DIR, "textures"));
const buffers = files.map((p) => readFileSync(p));
const mb = buffers.reduce((n, b) => n + b.length, 0) / 1e6;
const imgs = buffers.map((b) => readPng(b));
const px = imgs.reduce((n, i) => n + i.width * i.height, 0);
const biggest = imgs.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));
console.log(`${files.length} PNGs, ${mb.toFixed(1)} MB, ${(px / 1e6).toFixed(2)} Mpx, largest ${biggest.width}x${biggest.height}`);
const typical = imgs.filter((i) => i.width * i.height <= 32 * 32).length;
console.log(`${typical} textures are <= 32x32; median size ${imgs.map((i) => i.width * i.height).sort((a, b) => a - b)[Math.floor(imgs.length / 2)]} px`);

// Pixel ops run on the textures up to 64x64 (what editing calls handle); the few huge sheets are timed separately.
const typ = imgs.filter((i) => i.width * i.height <= 4096);
console.log(`${typ.length} textures <= 64x64 used for the per-op batches`);
const cases: [string, () => unknown, number?][] = [
  [`readPng x${files.length} (all textures)`, () => buffers.map((b) => readPng(b))],
  [`writePng x${files.length}`, () => imgs.map((i) => writePng(i))],
  [`readPng largest ${biggest.width}x${biggest.height}`, () => readPng(buffers[imgs.indexOf(biggest)])],
  [`writePng largest`, () => writePng(biggest)],
  [`paletteOf x${typ.length}`, () => typ.map((i) => paletteOf(i)), 1],
  // check() spreads every sample into Math.max(...): it throws RangeError on big images; those are counted and skipped.
  [`check x${typ.length} (RangeError skipped)`, () => typ.reduce((fail, i) => { try { check(i, { maxColors: 16 }); return fail; } catch { return fail + 1; } }, 0), 1],
  [`preview x8 scale x${typ.length}`, () => typ.map((i) => preview(i, { scale: 8, grid: true }))],
  [`shiftHue x${typ.length}`, () => typ.map((i) => shiftHue(i, 30))],
  [`resizeCanvas x${typ.length}`, () => typ.map((i) => resizeCanvas(i, i.width + 2, i.height + 2, "center"))],
];
for (const [label, fn, reps] of cases) row(label, await time(fn, reps ?? 3, (reps ?? 3) > 1));

// Palette snap: 16-colour palette (ramp), on a copy; the per-pixel work is one sort of the palette per pixel.
const palette = [...ramp(parseHex("#c04040"), 8), ...ramp(parseHex("#4060c0"), 8)];
const copy = (i: { width: number; height: number; data: Uint8Array }) => ({ width: i.width, height: i.height, data: new Uint8Array(i.data) });
row(`snapToPalette 16 colours x${typ.length}`, await time(() => typ.map((i) => snapToPalette(copy(i), palette)), 3));
row(`snapToPalette dithered x${typ.length}`, await time(() => typ.map((i) => snapToPalette(copy(i), palette, true)), 3));
row(`snapToPalette largest ${biggest.width}x${biggest.height}`, await time(() => snapToPalette(copy(biggest), palette), 1, false));
// A 1024x1024 synthetic image: the ceiling of what an AI call would plausibly hand over.
const big = { width: 1024, height: 1024, data: new Uint8Array(1024 * 1024 * 4).map((_, i) => ((i * 2654435761) >>> 24) & 255) };
for (let i = 3; i < big.data.length; i += 4) big.data[i] = 255;
row("snapToPalette synthetic 1024x1024 noise", await time(() => snapToPalette(copy(big), palette), 1, false));
row("snapToPalette synthetic 256x256 noise", await time(() => snapToPalette(copy({ width: 256, height: 256, data: big.data.subarray(0, 256 * 256 * 4) }), palette), 3));
row("writePng synthetic 1024x1024 noise (worst case)", await time(() => writePng(big), 3));
row("outline outer x typ", await time(() => typ.map((i) => outline(copy(i), "outer", [0, 0, 0, 255])), 3));
row("fill 1024x1024 noise (non-contiguous)", await time(() => fill(copy(big), 0, 0, [1, 2, 3, 255], false), 3));

// Atlas pack of every texture <= 64x64 (shelf packing tries every candidate width).
const small = imgs.map((image, n) => ({ name: `t${n}`, image })).filter((p) => p.image.width <= 64 && p.image.height <= 64);
row(`pack ${small.length} pieces`, await time(() => pack(small, 1, false, 512), 3));
const t = await time(() => { const r = pack(small, 1, false, 512); return writePng(r.sheet); }, 3);
row(`pack + writePng`, t);

// Per-call cost on a typical texture (16x16 / 32x32), what one MCP texture tool call pays: 2000 calls each.
const pick = (n: number) => imgs.find((i) => i.width === n && i.height === n)!;
for (const n of [16, 32]) {
  const im = pick(n), buf = buffers[imgs.indexOf(im)];
  const per = async (label: string, fn: () => unknown) => { const t = await time(() => { for (let k = 0; k < 2000; k++) fn(); }, 3); console.log(`${(`per call ${n}x${n} ${label}`).padEnd(46)} ${f(t.median.wall / 2)} us`); };
  await per("readPng", () => readPng(buf));
  await per("writePng", () => writePng(im));
  await per("paletteOf", () => paletteOf(im));
  await per("check", () => check(im, { maxColors: 16 }));
  await per("snapToPalette(16)", () => snapToPalette(copy(im), palette));
}
console.log(f(0) && "");
