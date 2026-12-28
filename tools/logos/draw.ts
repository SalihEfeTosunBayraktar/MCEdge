/**
 * Draws the logos of the built-in add-ons and engines into config/logos: original MCEdge pixel art, 32x32 shown at four
 * times the size. An engine shows a motif of its own for its loader (not the loader project's mark) and its Minecraft version.
 * usage: node tools/logos/draw.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { isBuiltinEngine } from "../../src/engines/about.ts";
import { writePng } from "../../src/generator/png.ts";
import { ROOT } from "../../src/paths.ts";

const SIZE = 32;
const SCALE = 4;
type Colors = Record<string, string>;
const WOOD: Colors = { k: "15100c", e: "3e3024", f: "2a2018", h: "4d3b2a" };
const TEXT = "f4e8d6";

class Canvas {
  pixels: (string | undefined)[] = Array(SIZE * SIZE);
  set(x: number, y: number, color: string) {
    if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) this.pixels[y * SIZE + x] = color;
  }
  rect(x: number, y: number, w: number, h: number, color: string) {
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) this.set(x + dx, y + dy, color);
  }
  art(x: number, y: number, rows: string[], colors: Colors) {
    rows.forEach((row, dy) => [...row].forEach((c, dx) => c !== "." && this.set(x + dx, y + dy, colors[c])));
  }
  save(path: string) {
    const side = SIZE * SCALE;
    const data = new Uint8Array(side * side * 4);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const color = this.pixels[Math.floor(y / SCALE) * SIZE + Math.floor(x / SCALE)];
      if (color) data.set([0, 2, 4].map((i) => parseInt(color.slice(i, i + 2), 16)).concat(255), (y * side + x) * 4);
    }
    const file = join(ROOT, "config", "logos", path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, writePng({ width: side, height: side, data }));
  }
}

/** A dark oak tile with cut corners and a light upper edge, as the app's own buttons. */
function tile(fill: string): Canvas {
  const c = new Canvas();
  c.rect(1, 0, 30, 32, WOOD.k);
  c.rect(0, 1, 32, 30, WOOD.k);
  c.rect(1, 1, 30, 30, WOOD.e);
  c.rect(1, 1, 30, 1, WOOD.h);
  c.rect(1, 1, 1, 30, WOOD.h);
  c.rect(2, 2, 28, 28, fill);
  return c;
}

const DIGITS: Record<string, string[]> = {
  0: ["###", "#.#", "#.#", "#.#", "###"], 1: [".#.", "##.", ".#.", ".#.", "###"], 2: ["###", "..#", "###", "#..", "###"],
  3: ["###", "..#", ".##", "..#", "###"], 4: ["#.#", "#.#", "###", "..#", "..#"], 5: ["###", "#..", "###", "..#", "###"],
  6: ["###", "#..", "###", "#.#", "###"], 7: ["###", "..#", "..#", ".#.", ".#."], 8: ["###", "#.#", "###", "#.#", "###"],
  9: ["###", "#.#", "###", "..#", "###"], ".": [".", ".", ".", ".", "#"],
};
function label(c: Canvas, text: string) {
  const width = [...text].reduce((sum, d) => sum + DIGITS[d][0].length + 1, -1);
  let x = Math.floor((SIZE - width) / 2);
  c.rect(2, 22, 28, 8, WOOD.f);
  c.rect(2, 22, 28, 1, WOOD.k);
  for (const d of text) {
    c.art(x, 24, DIGITS[d], { "#": TEXT });
    x += DIGITS[d][0].length + 1;
  }
}

/** Loader -> tile color, motif colors and motif (20 x 17). */
const MOTIFS: Record<string, { fill: string; colors: Colors; art: string[] }> = {
  // A crucible of molten metal.
  neoforge: {
    fill: "3a2414", colors: { k: "15100c", s: "8f8577", d: "5f574d", l: "b9ae9d", o: "f2a53a", y: "ffe08a", r: "d9661f" },
    art: [
      "......y.............",
      "..........o...y.....",
      ".....o..............",
      ".........y...o......",
      "...kkkkkkkkkkkkkk...",
      "..kllllllllllllllk..",
      "..klyyooyyyyooyydk..",
      "..kloooooooooooodk..",
      "..kkrrrrrrrrrrrrkk..",
      "...klssssssssssdk...",
      "...klssssssssssdk...",
      "...klsssssssssddk...",
      "....klsssssssddk....",
      "....kkddddddddkk....",
      "...kddkkkkkkkkddk...",
      "...kkk........kkk...",
    ],
  },
  // A smith's hammer.
  forge: {
    fill: "1f2b3a", colors: { k: "0f141b", s: "8fa3b8", d: "5c6f84", l: "c9d6e4", w: "a8703c", b: "7a4c25" },
    art: [
      "....kkkkkkkkkk......",
      "...kllllllllllkk....",
      "...klssssssssssdkk..",
      "...klsssssssssssddk.",
      "...klssssssssssdkk..",
      "...kddddddddddkk....",
      "....kkkkwbkkkk......",
      ".......kwbk.........",
      ".......kwbk.........",
      ".......kwbk.........",
      ".......kwbk.........",
      ".......kwbk.........",
      ".......kwbk.........",
      ".......kwbk.........",
      ".......kbbk.........",
      "........kk..........",
    ],
  },
  // A spool of thread and a needle.
  fabric: {
    fill: "17332f", colors: { k: "0c1a18", w: "c79a62", b: "93673a", t: "4fb8a3", u: "2f8a79", v: "86dccb", n: "e6edf0" },
    art: [
      "...kkkkkkkkkk.....n.",
      "..kwwwwwwwwwwk...nn.",
      "..kbbbbbbbbbbk...n..",
      "...kkkkkkkkkk...nn..",
      "...kvtttttttuk..n...",
      "...kuuuuuuuuuk.nn...",
      "...kvtttttttuk.n....",
      "...kuuuuuuuuuknn....",
      "...kvtttttttuttn....",
      "...kuuuuuuuuuk.t....",
      "...kvtttttttuk.t....",
      "...kuuuuuuuuuk.t....",
      "...kkkkkkkkkk..t....",
      "..kwwwwwwwwwwk.t....",
      "..kbbbbbbbbbbkt.....",
      "...kkkkkkkkkk.......",
    ],
  },
};

for (const engine of listEngines().filter(isBuiltinEngine)) {
  const motif = MOTIFS[engine.loader];
  const c = tile(motif.fill);
  c.art(6, 4, motif.art, motif.colors);
  label(c, engine.minecraft);
  c.save(`engines/${engine.id}.png`);
}

// Vehicles: a pickup on a road.
const vehicles = tile("22343d");
vehicles.rect(2, 24, 28, 6, "3b3631");
vehicles.rect(2, 24, 28, 1, "57504a");
for (const x of [4, 12, 20, 27]) vehicles.rect(x, 27, 3, 1, "d4c0a3");
vehicles.art(3, 8, [
  ".........kkkkkkkkk........",
  "........kllllllllrk.......",
  "........klkkkkkkkrk.......",
  ".......klkggkgggkrrk......",
  ".......klkggkggggkrk......",
  "kkkkkkkklkggkggggkrkkkkk..",
  "klllllkklkkkkkkkkkrlllllk.",
  "krrrrrkkrrrrrrrrrrrrrrrryk",
  "krrrrrrrrrrddrrrrrrrrrrryk",
  "krrrrrrrrrrrrrrrrrrrrrrrrk",
  "kddkkkkddddddddddkkkkddddk",
  "kkkkttkkkkkkkkkkkkttkkkkkk",
  "..kttttk........kttttk....",
  "..ktsstk........ktsstk....",
  "..ktsstk........ktsstk....",
  "..kttttk........kttttk....",
  "...kkkk..........kkkk.....",
], { k: "15100c", l: "f07f5c", r: "cf4f35", d: "8d2f1f", g: "a9d3e0", y: "ffe08a", t: "2d2926", s: "a99e8f" });
vehicles.save("addons/vehicles.png");

// Item transport: a crate riding a belt on two rollers.
const transport = tile("22343d");
transport.rect(3, 19, 26, 3, "57504a");
transport.rect(3, 19, 26, 1, "8a8078");
for (const x of [5, 11, 17, 23]) transport.rect(x, 20, 3, 1, "ffe08a");
transport.rect(3, 22, 26, 2, "2d2926");
for (const x of [6, 22]) transport.art(x, 22, [".kk.", "ksak", "kask", ".kk."], { k: "15100c", s: "a99e8f", a: "d4c0a3" });
transport.art(10, 7, [
  "kkkkkkkkkkkk",
  "kllllllllllk",
  "klkrrrrrrkrk",
  "klrkrrrrkrrk",
  "klrrkrrkrrrk",
  "klrrrkkrrrrk",
  "klrrrkkrrrrk",
  "klrrkrrkrrrk",
  "klrkrrrrkrrk",
  "klkrrrrrrkrk",
  "krrrrrrrrrrk",
  "kkkkkkkkkkkk",
], { k: "15100c", l: "c99a62", r: "9c6f3f" });
transport.save("addons/item_transport.png");
