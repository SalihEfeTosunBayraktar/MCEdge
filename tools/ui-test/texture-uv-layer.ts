/**
 * Q348: the texture editor's UV reference layer. A texture an entity draws its model on gets a "UV regions" toggle that
 * outlines every cube face with a label (part + face, en and tr); it follows zoom, is never written into the PNG, and
 * works for a texture size other than the model's. Cases: vanilla-shaped (Biped, 64x64 and a 128x128 texture), a custom
 * project model (32x16 Java model, 64x32 texture) and a texture no entity uses (toggle disabled). Screenshots go to design/348/.
 * Hidden window; this layer never needs a game client.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readPng, writePng } from "../../src/generator/png.ts";
import { assert, exampleProject, openBadge, run, type App, evidence, expandFolders } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = evidence("design/348");
const project = exampleProject();
const solid = (width: number, height: number) => {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i++) data[i] = i % 4 === 3 ? 255 : 120 + (i % 7);
  return writePng({ width, height, data });
};
mkdirSync(join(project, "textures", "entity"), { recursive: true });
mkdirSync(join(project, "models"), { recursive: true });
for (const [name, w, h] of [["zomb", 64, 64], ["zomb_hd", 128, 128], ["cutie", 64, 32], ["lonely", 16, 16]] as const) {
  writeFileSync(join(project, "textures", "entity", `${name}.png`), solid(w, h));
}
writeFileSync(join(project, "models", "Cutie.java"), `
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
addElement(project, "living_entity", "zomb", { name: "Zomb", mobModelName: "Biped", mobModelTexture: "textures/entity/zomb.png" });
addElement(project, "living_entity", "zombhd", { name: "Zomb HD", mobModelName: "Biped", mobModelTexture: "textures/entity/zomb_hd.png" });
addElement(project, "living_entity", "cutie", { name: "Cutie", mobModelName: "Cutie", mobModelTexture: "textures/entity/cutie.png" });
// Block and item textures (32x32: the 0-16 uv space of their models doubles).
for (const name of ["uv_block", "uv_block_top", "uv_item"]) writeFileSync(join(project, "textures", `${name}.png`), solid(32, 32));
addElement(project, "block", "uvblock", { name: "UV Block", renderType: 10, texture: "textures/uv_block.png", textureTop: "textures/uv_block_top.png" });
addElement(project, "item", "uvitem", { name: "UV Item", model: "Normal", texture: "textures/uv_item.png" });
const file = (name: string) => join(project, "textures", "entity", `${name}.png`);

const uvButton = (app: App, label: string) =>
  app.eval<{ disabled: boolean }>(`(() => { const b = [...document.querySelectorAll(".abtn")].find((x) => x.textContent.includes(${JSON.stringify(label)})); return { disabled: b.disabled }; })()`);
const labels = (app: App) => app.eval<string[]>(`[...document.querySelectorAll(".uvlayer g")].map((g) => g.querySelector("title").textContent)`);
const rects = (app: App) =>
  app.eval<number[][]>(`[...document.querySelectorAll(".uvlayer g")].map((g) => { const r = g.querySelector("rect"); return ["x", "y", "width", "height"].map((a) => Number(r.getAttribute(a))); })`);
const canvasWidth = (app: App) => app.eval<number>(`document.querySelector(".paintcanvas").getBoundingClientRect().width`);
let resourcesWord = "Resources";
let closeWord = "Close";
const openTexture = async (app: App, name: string) => {
  await app.click(".rtab", resourcesWord);
  await app.waitFor(`document.querySelector(".gfold")`, 30000);
  await expandFolders(app);
  await app.click(".texcell", name, { double: true });
  await app.waitFor(`document.querySelector(".paintcanvas")`);
  // Q352 phase 6: the UV layer toggle lives in the size badge's popover.
  await openBadge(app);
};
const closeEditor = async (app: App) => {
  await app.eval(`[...document.querySelectorAll(".abtn")].find((b) => b.textContent.includes(${JSON.stringify(closeWord)}))?.click()`);
  await app.sleep(300);
};

async function check(lang: "en" | "tr", theme: "dark" | "light") {
  await run(async (app) => {
    const uv = lang === "en" ? "UV regions" : "UV bölgeleri";
    resourcesWord = lang === "en" ? "Resources" : "Kaynaklar";
    closeWord = lang === "en" ? "Close" : "Kapat";
    const word = (en: string, tr: string) => (lang === "en" ? en : tr);

    // 1. Vanilla-shaped: Biped on its own 64x64 texture. Off until asked; 42 faces; labelled in the UI language.
    await openTexture(app, "zomb.png");
    assert(!(await uvButton(app, uv)).disabled, "toggle available for a bound texture");
    assert((await labels(app)).length === 0, "no layer until toggled");
    await app.click(".abtn", uv);
    await app.waitFor(`document.querySelectorAll(".uvlayer g").length === 42`);
    const names = await labels(app);
    const headTop = word("Head · Top", "Kafa · Üst");
    const legFront = word("Right leg · Front", "Sağ bacak · Ön");
    assert(names.includes(headTop) && names.includes(legFront), `labels ${headTop} and ${legFront} in ${names.slice(0, 6).join(" | ")}`);
    // Head front is texels 8,8 8x8; one texel is canvasWidth / 64 px.
    const headFront = names.indexOf(word("Head · Front", "Kafa · Ön"));
    const zoom = (await canvasWidth(app)) / 64;
    const r = (await rects(app))[headFront];
    assert(Math.abs(r[0] - 8 * zoom) < 0.5 && Math.abs(r[2] - 8 * zoom) < 0.5, `head front follows the canvas: ${r} at ${zoom}`);
    await app.shot(`${OUT}/biped-${lang}-${theme}.png`);
    // Zoom in: the rectangles scale with the canvas.
    await app.key("+");
    await app.sleep(300);
    const zoom2 = (await canvasWidth(app)) / 64;
    const r2 = (await rects(app))[headFront];
    assert(zoom2 > zoom && Math.abs(r2[0] - 8 * zoom2) < 0.5, `rectangles scale with the zoom: ${r2} at ${zoom2}`);
    // Never in the PNG: paint one pixel with the layer on, save, and every other pixel is as before.
    const box = await app.rect(".paintcanvas");
    const step = box.width / 64;
    await app.drag([box.x + 1.5 * step, box.y + 1.5 * step], [box.x + 1.5 * step, box.y + 1.5 * step]);
    await app.key("s", 2);
    await app.waitFor(`!document.querySelector(".edname .unsaved")`, 10000);
    const saved = readPng(readFileSync(file("zomb")));
    const original = readPng(solid(64, 64));
    assert(saved.width === 64 && saved.height === 64, "size unchanged");
    let changed = 0;
    for (let i = 0; i < saved.data.length; i += 4) if (saved.data.slice(i, i + 4).join() !== original.data.slice(i, i + 4).join()) changed++;
    assert(changed === 1, `only the painted pixel differs (the layer is not in the PNG): ${changed} pixels changed`);
    await openBadge(app);
    await app.click(".abtn", uv);
    assert((await labels(app)).length === 0, "toggle hides the layer");
    await closeEditor(app);

    // 2. Another texture size: 128x128 for the same model doubles every rectangle.
    await openTexture(app, "zomb_hd.png");
    await app.click(".abtn", uv);
    await app.waitFor(`document.querySelectorAll(".uvlayer g").length === 42`);
    const hz = (await canvasWidth(app)) / 128;
    const hr = (await rects(app))[(await labels(app)).indexOf(word("Head · Front", "Kafa · Ön"))];
    assert(Math.abs(hr[0] - 16 * hz) < 0.5 && Math.abs(hr[2] - 16 * hz) < 0.5, `128x128: head front at 16, size 16: ${hr} at ${hz}`);
    await app.shot(`${OUT}/biped-128-${lang}-${theme}.png`);
    await closeEditor(app);

    // 3. Custom project model (32x16, a nested nose) on a 64x32 texture.
    await openTexture(app, "cutie.png");
    await app.click(".abtn", uv);
    await app.waitFor(`document.querySelectorAll(".uvlayer g").length === 12`);
    const cn = await labels(app);
    const cz = (await canvasWidth(app)) / 64;
    const cr = (await rects(app))[cn.indexOf(word("Nose · Front", "Burun · Ön"))];
    assert(cr && Math.abs(cr[0] - 50 * cz) < 0.5 && Math.abs(cr[2] - 8 * cz) < 0.5, `nose front scaled x2 (${cn.join(" | ")}): ${cr} at ${cz}`);
    await app.shot(`${OUT}/custom-${lang}-${theme}.png`);
    await closeEditor(app);

    // 5. A block texture: the side texture is one region over the five side/bottom faces, the top texture only the top; 32x32 doubles the 0-16 space.
    await openTexture(app, "uv_block.png");
    await app.click(".abtn", uv);
    await app.waitFor(`document.querySelectorAll(".uvlayer g").length === 1`);
    const bw = await canvasWidth(app);
    const br = (await rects(app))[0];
    assert(Math.abs(br[0]) < 0.5 && Math.abs(br[2] - bw) < 0.5 && Math.abs(br[3] - bw) < 0.5, `block sides cover the whole texture: ${br} of ${bw}`);
    assert((await labels(app))[0].startsWith(word("Block · ", "Blok · ")), `block label: ${(await labels(app))[0]}`);
    await app.shot(`${OUT}/block-${lang}-${theme}.png`);
    await closeEditor(app);
    await openTexture(app, "uv_block_top.png");
    await app.click(".abtn", uv);
    await app.waitFor(`document.querySelectorAll(".uvlayer g").length === 1`);
    assert((await labels(app))[0] === word("Block · Top", "Blok · Üst"), `block top label: ${(await labels(app))[0]}`);
    await closeEditor(app);

    // 6. An item texture: one flat region, "Whole texture".
    await openTexture(app, "uv_item.png");
    await app.click(".abtn", uv);
    await app.waitFor(`document.querySelectorAll(".uvlayer g").length === 1`);
    assert((await labels(app))[0] === word("Item · Whole texture", "Eşya · Tüm doku"), `item label: ${(await labels(app))[0]}`);
    await app.shot(`${OUT}/item-${lang}-${theme}.png`);
    await closeEditor(app);

    // 4. A texture no model uses: the toggle is disabled.
    await openTexture(app, "lonely.png");
    assert((await uvButton(app, uv)).disabled, "no bound model: toggle disabled");
    await app.shot(`${OUT}/unbound-${lang}-${theme}.png`);
  }, { project, language: lang, theme });
}

await check("en", "dark");
await check("tr", "light");
