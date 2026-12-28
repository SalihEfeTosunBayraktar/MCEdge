/**
 * Q318: the 3D preview of a structure template in Resources > Structures (details drawer). A small gzipped template with
 * four block kinds is drawn (size, counts and legend read, the canvas holds colours), the layer slider and "Only this layer"
 * change the picture, dragging orbits, a file that is not a template shows the error, and a large template (80 x 40 x 80,
 * 128 k exposed blocks) is read without stalling the page (the worker does the reading). Screenshots go to design/318/
 * (en and tr, dark and light). Same checks in both languages.
 *   npm run build:app && node tools/ui-test/structure-preview.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { assert, exampleProject, openDetails, run, type App, evidence } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = evidence("design/318");

// A minimal NBT writer: just the tags a structure template holds.
const str = (s: string) => { const b = Buffer.from(s); const h = Buffer.alloc(2); h.writeUInt16BE(b.length); return Buffer.concat([h, b]); };
const int = (n: number) => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
const named = (type: number, name: string, payload: Buffer) => Buffer.concat([Buffer.from([type]), str(name), payload]);
const list = (type: number, items: Buffer[]) => Buffer.concat([Buffer.from([type]), int(items.length), ...items]);
const compound = (...tags: Buffer[]) => Buffer.concat([...tags, Buffer.from([0])]);
const posList = (x: number, y: number, z: number) => list(3, [int(x), int(y), int(z)]);

/** `key` is what a palette entry calls its block: "Name", and "id" since 26.3 (Q532). */
const paletteOf = (names: string[], key = "Name") => list(10, names.map((name) => compound(named(8, key, str(name)))));

/** `palette` is one palette ("palette"), or several ("palettes", the list of lists shipwrecks and structure block variants use). */
function template(size: [number, number, number], palette: string[] | string[][], blocks: { at: [number, number, number]; state: number }[]): Buffer {
  const root = compound(
    named(9, "size", posList(...size)),
    Array.isArray(palette[0]) ? named(9, "palettes", list(9, (palette as string[][]).map((names) => paletteOf(names, "id")))) : named(9, "palette", paletteOf(palette as string[])),
    named(9, "blocks", list(10, blocks.map((b) => compound(named(9, "pos", posList(...b.at)), named(3, "state", int(b.state)))))),
    named(3, "DataVersion", int(4000)),
  );
  return gzipSync(Buffer.concat([Buffer.from([10]), str(""), root]));
}

/** A 5 x 4 x 5 hut: stone floor, oak walls, glass on one wall, a lava pit in the middle of the floor, air elsewhere. */
function hut(): Buffer {
  const blocks: { at: [number, number, number]; state: number }[] = [];
  for (let x = 0; x < 5; x++) for (let z = 0; z < 5; z++) {
    blocks.push({ at: [x, 0, z], state: x === 2 && z === 2 ? 3 : 0 });
    for (let y = 1; y < 4; y++) {
      const wall = x === 0 || z === 0 || x === 4 || z === 4;
      blocks.push({ at: [x, y, z], state: !wall ? 4 : y === 2 && z === 0 && x > 0 && x < 4 ? 2 : 1 });
    }
  }
  return template([5, 4, 5], ["minecraft:stone", "minecraft:oak_planks", "minecraft:glass", "minecraft:lava", "minecraft:air"], blocks);
}

/** 80 x 40 x 80 in a 3D checkerboard: every block of it can be seen, 128 000 of them. */
function large(): Buffer {
  const blocks: { at: [number, number, number]; state: number }[] = [];
  for (let y = 0; y < 40; y++) for (let x = 0; x < 80; x++) for (let z = 0; z < 80; z++) if ((x + y + z) % 2 === 0) blocks.push({ at: [x, y, z], state: (x * 7 + z * 3 + y) % 3 });
  return template([80, 40, 80], ["minecraft:stone", "minecraft:grass_block", "minecraft:oak_log"], blocks);
}

/** 3 x 1 x 3 as 26.3 saves it, with two palettes: states 0 and 1 are stone and oak planks in the first, gold and glass in the second. */
function twoPalettes(): Buffer {
  const blocks: { at: [number, number, number]; state: number }[] = [];
  for (let x = 0; x < 3; x++) for (let z = 0; z < 3; z++) blocks.push({ at: [x, 0, z], state: (x + z) % 2 });
  return template([3, 1, 3], [["minecraft:stone", "minecraft:oak_planks"], ["minecraft:gold_block", "minecraft:glass"]], blocks);
}

/** Opaque pixels on the preview canvas. */
const painted = (app: App) => app.eval<number>(`(() => {
  const c = document.querySelector(".structpreview .mpcanvas canvas");
  const copy = document.createElement("canvas"); copy.width = c.width; copy.height = c.height;
  const g = copy.getContext("2d"); g.drawImage(c, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 200) n++;
  return n;
})()`);
const meta = (app: App) => app.eval<string>(`document.querySelector(".structpreview .mpmeta")?.textContent ?? ""`);

for (const language of ["en", "tr"]) {
  const en = language === "en";
  const project = exampleProject();
  mkdirSync(join(project, "structures"), { recursive: true });
  writeFileSync(join(project, "structures/hut.nbt"), hut());
  writeFileSync(join(project, "structures/broken.nbt"), "not a template");
  writeFileSync(join(project, "structures/twin.nbt"), twoPalettes());
  // Structure elements name templates by id: one in the project, one that is not.
  addElement(project, "structure", "tower", { structure: "hellomcedge:hut" });
  addElement(project, "structure", "ghost", { structure: "hellomcedge:nowhere" });
  writeFileSync(join(project, "structures/huge.nbt"), large());
  await run(async (app) => {
    await app.waitFor(`document.querySelector(".tile")`, 60000);
    await app.click(".rtab", en ? "Resources" : "Kaynaklar");
    await app.click(".ltab", en ? "Structures" : "Yapılar");
    await app.click("tr", "hut");
    await openDetails(app);
    await app.waitFor(`document.querySelector(".structpreview .mpmeta")?.textContent.startsWith("5 × 4 × 5")`, 15000);
    await app.sleep(400);
    const m = await meta(app);
    // 25 floor blocks + 3 layers of 25 minus the 9 air inside each: 73 blocks of 4 kinds.
    assert(m === (en ? "5 × 4 × 5 · 73 blocks · 4 kinds" : "5 × 4 × 5 · 73 blok · 4 tür"), `meta: ${m}`);
    assert(await app.eval<boolean>(`document.querySelectorAll(".slrow").length === 4`), "legend lists the four kinds present (air is not one)");
    const full = await painted(app);
    assert(full > 800, `hut drawn: ${full} px`);
    await app.shot(`${OUT}/hut-${language}-dark.png`);

    // Layer slider: the lowest layer alone draws less than the whole hut; the whole hut again at the top.
    await app.setValue("#structure-layer", "0");
    await app.sleep(250);
    const floor = await painted(app);
    assert(floor > 0 && floor < full, `layers 1 only up to the floor: ${floor} < ${full}`);
    await app.eval(`document.querySelector(".splayer input[type=checkbox]").click()`);
    await app.sleep(250);
    const alone = await painted(app);
    assert(alone > 0 && alone <= floor, `only the floor layer: ${alone}`);
    await app.setValue("#structure-layer", "2");
    await app.sleep(250);
    const middle = await painted(app);
    assert(middle > 0 && middle !== alone, "another layer alone is another picture");
    await app.eval(`document.querySelector(".splayer input[type=checkbox]").click()`);
    await app.setValue("#structure-layer", "3");
    await app.sleep(250);
    assert(await painted(app) === full, "every layer again");

    // Orbit by dragging changes the picture.
    const before = await app.eval<string>(`document.querySelector(".structpreview .mpcanvas canvas").toDataURL()`);
    const r = await app.rect(".structpreview .mpcanvas");
    await app.drag([r.x + r.width / 2, r.y + r.height / 2], [r.x + r.width / 2 + 80, r.y + r.height / 2 + 20], 8);
    await app.sleep(200);
    assert(before !== await app.eval<string>(`document.querySelector(".structpreview .mpcanvas canvas").toDataURL()`), "drag turns the structure");
    await app.click(".structpreview .abtn");
    await app.sleep(200);
    assert(before === await app.eval<string>(`document.querySelector(".structpreview .mpcanvas canvas").toDataURL()`), "Reset view brings the first picture back");

    // Light theme shot.
    await app.setTheme("light");
    await app.sleep(300);
    await app.shot(`${OUT}/hut-${language}-light.png`);
    await app.setTheme("dark");

    // Several palettes: the first one is read (states index into it), the second one's blocks are not shown.
    await app.click("tr", "twin");
    await app.waitFor(`document.querySelector(".structpreview .mpmeta")?.textContent.startsWith("3 × 1 × 3")`, 10000);
    assert((await meta(app)) === (en ? "3 × 1 × 3 · 9 blocks · 2 kinds" : "3 × 1 × 3 · 9 blok · 2 tür"), `palettes meta: ${await meta(app)}`);
    const kinds = await app.eval<string>(`[...document.querySelectorAll(".structpreview .slrow code")].map((c) => c.textContent).sort().join()`);
    assert(kinds === "oak_planks,stone", `first palette used: ${kinds}`);

    // A file that is not a template says so.
    await app.click("tr", "broken");
    await app.waitFor(`document.querySelector(".structpreview .ferr")`, 10000);
    assert((await app.eval<string>(`document.querySelector(".structpreview .ferr").textContent`)).length > 10, "error text shown");
    assert(await app.eval<boolean>(`!document.querySelector(".structpreview .slegend")`), "no legend for it");

    // A large template: the page keeps answering while it is read and drawn. A message-channel loop (not throttled in a hidden
    // window, unlike timers, frames and the long-task observer) records the longest time the page's thread was away from it.
    await app.eval(`(() => {
      window.__gap = 0; window.__stop = false;
      let last = performance.now(); const ch = new MessageChannel();
      ch.port1.onmessage = () => { const now = performance.now(); window.__gap = Math.max(window.__gap, now - last); last = now; if (!window.__stop) ch.port2.postMessage(0); };
      ch.port2.postMessage(0);
    })()`);
    // The probe sees a busy page (a 120 ms loop) at all, so a small number below means no stall and not a blind probe.
    await app.eval(`(() => { const end = performance.now() + 120; while (performance.now() < end); })()`);
    await app.sleep(100);
    assert(await app.eval<number>(`window.__gap`) >= 100, "the stall probe works");
    await app.eval(`window.__gap = 0`);
    const started = Date.now();
    await app.click("tr", "huge");
    await app.waitFor(`document.querySelector(".structpreview .mpmeta")?.textContent.startsWith("80 × 40 × 80")`, 60000);
    const took = Date.now() - started;
    await app.sleep(500);
    const longest = await app.eval<number>(`(window.__stop = true, window.__gap)`);
    const drawn = await app.eval<number>(`Number(document.querySelector(".structpreview .mpcanvas").dataset.drawn)`);
    console.log(`large template: ${drawn} blocks drawn, shown after ${took} ms, longest stall ${Math.round(longest)} ms`);
    assert(drawn === 128000, `all 128000 blocks can be seen: ${drawn}`);
    assert(longest < 250, `no stall on the page: ${Math.round(longest)} ms`);
    assert(await painted(app) > 2000, "large template drawn");
    await app.shot(`${OUT}/huge-${language}-dark.png`);

    // Element field: the structure element's template field shows the same preview for a template of the project, none for a missing one.
    await app.click(".rtab", en ? "Mod elements" : "Mod öğeleri");
    await app.eval(`[...document.querySelectorAll(".tile")].find((t) => /^ghost$/i.test(t.querySelector(".tname").textContent.trim())).id = "ghostTile"`);
    await app.click("#ghostTile", undefined, { double: true });
    await app.waitFor(`/^ghost$/i.test(document.querySelector(".edname")?.textContent.trim() ?? "")`);
    await app.sleep(500);
    assert(await app.eval<boolean>(`!document.querySelector(".structpreview")`), "no preview for a template that is not in the project");
    await app.click(".rtab", en ? "Mod elements" : "Mod öğeleri");
    await app.eval(`[...document.querySelectorAll(".tile")].find((t) => /^tower$/i.test(t.querySelector(".tname").textContent.trim())).id = "towerTile"`);
    await app.click("#towerTile", undefined, { double: true });
    await app.waitFor(`/^tower$/i.test(document.querySelector(".edname")?.textContent.trim() ?? "")`);
    await app.waitFor(`document.querySelector(".structpreview .mpmeta")?.textContent.startsWith("5 × 4 × 5")`, 15000);
    await app.eval(`document.querySelector(".structpreview").scrollIntoView({ block: "center" })`);
    await app.sleep(500);
    assert(await painted(app) > 800, "field preview drawn");
    await app.shot(`${OUT}/field-${language}-dark.png`);
    await app.setTheme("light");
    await app.sleep(300);
    await app.shot(`${OUT}/field-${language}-light.png`);
    await app.setTheme("dark");
    // Typing another template id swaps the preview.
    await app.setValue(`input[list="ref-structure"]`, "hellomcedge:twin");
    await app.waitFor(`document.querySelector(".structpreview .mpmeta")?.textContent.startsWith("3 × 1 × 3")`, 15000);
  }, { project, language, width: 1440, height: 900 });
}
