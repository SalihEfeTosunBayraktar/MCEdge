/**
 * Q349: painting on the bound 3D model in the texture editor. The "3D model" fold of the colour card shows the model a
 * texture is drawn on; a press on it paints with the current tool the pixel the shared UV map (uvFaces.ts) gives, through
 * the canvas's own stroke, undo and save. Cases: an entity (Biped, 64x64: pencil, a drag stroke, a mirrored arm,
 * undo and redo, eraser, a see-through hat skipped to the head under it), a block (32x32 cube, south face) and an item
 * (16x16 flat layer: pencil and fill). Each case saves and checks the PNG pixel by pixel. Screenshots go to design/349/.
 * Hidden window; never needs a game client.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readPng, writePng } from "../../src/generator/png.ts";
import { biped, facePixel, flatFace } from "../../src/textures/uvFaces.ts";
import { assert, exampleProject, openSection, run, type App, evidence, expandFolders } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = evidence("design/349");
const RED = [178, 46, 38, 255];
/** A test texture: a grey that differs per pixel, see-through where `clear` says so, a second grey where `lower` says so. */
const texture = (width: number, height: number, clear = (_x: number, _y: number) => false, lower = (_x: number, _y: number) => false) => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    data.set(clear(x, y) ? [0, 0, 0, 0] : lower(x, y) ? [60, 90, 140, 255] : [120 + ((x + y) % 7), 130, 120, 255], i);
  }
  return writePng({ width, height, data });
};
const zombPng = texture(64, 64, (x, y) => x >= 32 && y < 16);
const blockPng = texture(32, 32);
const itemPng = texture(16, 16, () => false, (_x, y) => y >= 8);

let project = "";
const setup = () => {
  project = exampleProject();
  mkdirSync(join(project, "textures", "entity"), { recursive: true });
  writeFileSync(join(project, "textures", "entity", "zomb.png"), zombPng);
  writeFileSync(join(project, "textures", "p3_block.png"), blockPng);
  writeFileSync(join(project, "textures", "p3_item.png"), itemPng);
  addElement(project, "living_entity", "zomb", { name: "Zomb", mobModelName: "Biped", mobModelTexture: "textures/entity/zomb.png" });
  addElement(project, "block", "p3block", { name: "P3 Block", renderType: 10, texture: "textures/p3_block.png" });
  addElement(project, "item", "p3item", { name: "P3 Item", model: "Normal", texture: "textures/p3_item.png" });
};

/** Pixels that differ between two PNGs, as "x,y". */
const diff = (a: Buffer, b: Buffer) => {
  const p = readPng(a), q = readPng(b), out: string[] = [];
  for (let i = 0; i < p.data.length; i += 4) if (p.data.slice(i, i + 4).join() !== q.data.slice(i, i + 4).join()) out.push(`${(i / 4) % p.width},${Math.floor(i / 4 / p.width)}`);
  return out;
};
const pngPixel = (file: string, x: number, y: number) => {
  const p = readPng(readFileSync(file));
  return [...p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)];
};
async function check(lang: "en" | "tr", theme: "dark" | "light") {
  setup();
  const word = (en: string, tr: string) => (lang === "en" ? en : tr);
  const fold = word("3D model", "3B model");
  let width = 64;
  /** The 2D canvas's pixel at a texture cell (drawn at the zoom): it follows 3D strokes live. */
  const pixelAt = async (app: App, x: number, y: number) => app.eval<number[]>(`(() => {
    const c = document.querySelector(".paintcanvas"), z = c.width / ${width};
    return [...c.getContext("2d").getImageData(Math.floor((${x} + 0.5) * z), Math.floor((${y} + 0.5) * z), 1, 1).data];
  })()`);
  const probe = (app: App, part: string, face: string, s: number, t: number) =>
    app.eval<[number, number]>(`document.querySelector(".paint3d").paintProbe(${JSON.stringify(part)}, ${JSON.stringify(face)}, ${s}, ${t})`);
  const click = async (app: App, part: string, face: string, s: number, t: number) => {
    const at = await probe(app, part, face, s, t);
    assert(at, `probe ${part}/${face}`);
    await app.drag(at, at, 1);
  };
  const open = async (app: App, name: string, faces: number, w: number) => {
    width = w;
    await app.click(".rtab", word("Resources", "Kaynaklar"));
    await app.waitFor(`document.querySelector(".gfold")`, 30000);
    await expandFolders(app);
    await app.click(".texcell", name, { double: true });
    await app.waitFor(`document.querySelector(".paintcanvas")`);
    await openSection(app, fold);
    await app.waitFor(`document.querySelector(".paint3d")?.dataset.faces === "${faces}"`, 15000);
    await app.sleep(200);
  };
  const save = async (app: App) => {
    await app.key("s", 2);
    await app.waitFor(`!document.querySelector(".edname .unsaved")`, 10000);
  };
  const closeEditor = async (app: App) => {
    await app.eval(`[...document.querySelectorAll(".abtn")].find((b) => b.textContent.includes(${JSON.stringify(word("Close", "Kapat"))}))?.click()`);
    await app.sleep(300);
  };
  const same = (a: number[], b: number[]) => a.join() === b.join();

  await run(async (app) => {
    // 1. Entity: Biped on a 64x64 texture; the hat region is see-through, so a press on the head paints the head under the hat.
    await open(app, "zomb.png", 42, 64);
    const map = biped();
    const at = (part: string, face: string, s: number, t: number) => facePixel(map.faces.find((f) => f.part === part && f.face === face)!, map, s, t, 64, 64)!;
    const a = at("head", "front", 0.3, 0.6);
    assert(same(a, [10, 12]), `uvFaces: head front s .3 t .6 is 10,12: ${a}`);
    await click(app, "head", "front", 0.3, 0.6);
    assert(same(await pixelAt(app, 10, 12), RED), `the 2D canvas shows the 3D stroke at once: ${await pixelAt(app, 10, 12)}`);
    // Mirrored arm: both arms share 40,16; the press lands where the quads' corners say (s .1 from the mirrored top-left).
    const b = at("left_arm", "front", 0.1, 0.1);
    assert(same(b, [44, 21]), `uvFaces: mirrored left arm front s .1 t .1 is 44,21: ${b}`);
    await click(app, "left_arm", "front", 0.1, 0.1);
    assert(same(await pixelAt(app, 44, 21), RED), "left arm pixel painted");
    // Undo and redo of a 3D stroke.
    const before = await pixelAt(app, 44, 22);
    await app.key("z", 2);
    assert(!same(await pixelAt(app, 44, 21), RED) && same(await pixelAt(app, 10, 12), RED), "Ctrl+Z takes back the last 3D stroke only");
    await app.key("y", 2);
    assert(same(await pixelAt(app, 44, 21), RED), "Ctrl+Y puts it back");
    await app.key("z", 2);
    assert(!same(await pixelAt(app, 44, 21), RED) && same(await pixelAt(app, 44, 22), before), "undone again for the save");
    // A drag across the head's front is one stroke: the whole row between the two points (y = 8 + 2).
    const from = await probe(app, "head", "front", 0.03, 0.3), to = await probe(app, "head", "front", 0.97, 0.3);
    await app.drag(from, to, 14);
    for (let x = 8; x < 16; x++) assert(same(await pixelAt(app, x, 10), RED), `stroke row pixel ${x},10`);
    await app.key("z", 2);
    assert(!same(await pixelAt(app, 12, 10), RED) && same(await pixelAt(app, 10, 12), RED), "the drag is one undo step");
    await app.key("y", 2);
    // Eraser (E) on the head front.
    await app.key("e");
    await click(app, "head", "front", 0.55, 0.85);
    assert((await pixelAt(app, 12, 14))[3] === 0, "eraser cleared 12,14");
    await app.key("p");
    // The select tool paints nothing: a drag only turns the view.
    await app.key("m");
    await app.waitFor(`document.querySelector(".paint3d").dataset.paint === "off"`);
    await app.key("p");
    await app.waitFor(`document.querySelector(".paint3d").dataset.paint === "on"`);
    await app.shot(`${OUT}/entity-${lang}-${theme}.png`);
    // A drag beside the model turns the view (paints nothing); a save (which fetches the UV maps again) keeps that view.
    const view = await app.rect(".paint3d");
    const unturned = await probe(app, "head", "front", 0.5, 0.5);
    await app.drag([view.x + 12, view.y + 12], [view.x + 72, view.y + 20], 6);
    const turned = await probe(app, "head", "front", 0.5, 0.5);
    assert(Math.hypot(turned[0] - unturned[0], turned[1] - unturned[1]) > 5, `a drag beside the model turns it: ${unturned} -> ${turned}`);
    await save(app);
    await app.sleep(500);
    const kept = await probe(app, "head", "front", 0.5, 0.5);
    assert(Math.hypot(kept[0] - turned[0], kept[1] - turned[1]) < 0.5, `the view stays where it was turned after a save: ${turned} -> ${kept}`);
    const file = join(project, "textures", "entity", "zomb.png");
    const changed = diff(zombPng, readFileSync(file)).sort();
    const expected = ["10,12", "12,14", ...Array.from({ length: 8 }, (_, i) => `${8 + i},10`)].sort();
    assert(changed.join(" ") === expected.join(" "), `entity PNG: exactly the 3D strokes changed: ${changed.join(" ")}`);
    assert(same(pngPixel(file, 10, 12), RED) && pngPixel(file, 12, 14)[3] === 0, "entity PNG colours");
    await closeEditor(app);

    // 2. Block: the vanilla cube with the block's texture on all faces, 32x32 (the 0-16 uv space doubles).
    await open(app, "p3_block.png", 6, 32);
    // Points inside a pixel, not on its edge (0.25 x 32 is exactly the edge between 7 and 8).
    await click(app, "block", "south", 0.27, 0.77);
    await app.shot(`${OUT}/block-${lang}-${theme}.png`);
    await save(app);
    const blockFile = join(project, "textures", "p3_block.png");
    assert(diff(blockPng, readFileSync(blockFile)).join() === "8,24", `block PNG: south face s .27 t .77 is 8,24: ${diff(blockPng, readFileSync(blockFile))}`);
    await closeEditor(app);

    // 3. Item: the flat layer, 16x16. Pencil, then fill on the lower half.
    await open(app, "p3_item.png", 1, 16);
    const item = flatFace();
    const ip = facePixel(item, { texW: 16, texH: 16 }, 0.53, 0.28, 16, 16)!;
    assert(same(ip, [8, 4]), `uvFaces: item s .53 t .28 is 8,4: ${ip}`);
    await click(app, "item", "all", 0.53, 0.28);
    await app.key("f");
    await click(app, "item", "all", 0.5, 0.75);
    await app.key("p");
    await app.shot(`${OUT}/item-${lang}-${theme}.png`);
    await save(app);
    const itemFile = join(project, "textures", "p3_item.png");
    const itemChanged = diff(itemPng, readFileSync(itemFile));
    assert(itemChanged.length === 1 + 128 && itemChanged.includes("8,4") && !itemChanged.includes("8,3"), `item PNG: the pencil pixel and the filled lower half: ${itemChanged.length}`);
    for (let y = 8; y < 16; y++) assert(same(pngPixel(itemFile, 3, y), RED), `filled lower half at 3,${y}`);
    await closeEditor(app);
  }, { project, language: lang, theme });
}

await check("en", "dark");
await check("tr", "light");
await check("en", "light");
await check("tr", "dark");
