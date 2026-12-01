/**
 * Q352 phase 6 (UI concept A, docs/plans/2026-11-27-ui-concept-a.md): the texture editor, canvas first.
 * - The top bar, the tool rail, the inspector and the status strip are gone; the canvas fills the editor.
 * - The tools are a floating palette at the left of the canvas; the colour is a card at the top right with Preview folded
 *   under it (Canvas, Adjust and Animation are folds of the same card, closed until opened).
 * - Size, grid and the q348 UV reference layer live in the badge at the bottom right (with the zoom).
 * - Save, undo and redo sit in the context bar; the pixel under the cursor shows at the bottom left.
 * Checked in en and tr, dark and light at 1280x720, and in a narrow window and at 150 % text.
 * Screenshots go to design/352/phase6/ (UPDATE_EVIDENCE=1) or .ui-out/.
 *   node tools/ui-test/texture-a.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readPng, writePng } from "../../src/generator/png.ts";
import { makeTempDir } from "../test-temp.ts";
import { assert, evidence, exampleProject, launchApp, REPO, type App, expandFolders } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = "design/352/phase6";
let failed = false;
const fail = (tag: string, e: unknown) => ((failed = true), console.error(`FAIL ${tag}: ${(e as Error).message}`));

const solid = (width: number, height: number) => {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i++) data[i] = i % 4 === 3 ? 255 : 120 + (i % 7);
  return writePng({ width, height, data });
};
const project = () => {
  const dir = exampleProject();
  mkdirSync(join(dir, "textures", "entity"), { recursive: true });
  writeFileSync(join(dir, "textures", "entity", "zomb.png"), solid(64, 64));
  addElement(dir, "living_entity", "zomb", { name: "Zomb", mobModelName: "Biped", mobModelTexture: "textures/entity/zomb.png" });
  return dir;
};
const pngPixel = (dir: string, x: number, y: number) => {
  const img = readPng(readFileSync(join(dir, "textures", "entity", "zomb.png")));
  return [...img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];
};
interface Box { x: number; y: number; w: number; h: number }
const boxOf = (app: App, selector: string) => app.eval<Box | null>(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
const count = (app: App, selector: string) => app.eval<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
const apart = (a: Box, b: Box) => a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1;
const inside = (a: Box, w: Box) => a.x >= w.x - 1 && a.y >= w.y - 1 && a.x + a.w <= w.x + w.w + 1 && a.y + a.h <= w.y + w.h + 1;
const open = async (app: App, lang: string) => {
  await app.click(".rtab", lang === "en" ? "Resources" : "Kaynaklar");
  await app.waitFor(`document.querySelector(".gfold")`, 30000);
  await expandFolders(app);
  await app.click(".texcell", "zomb.png", { double: true });
  await app.waitFor(`document.querySelector(".paintcanvas")`, 15000);
  await app.sleep(500);
};
const pageOverflow = (app: App) => app.eval<number>(`Math.max(0, document.documentElement.scrollWidth - innerWidth)`);

for (const lang of ["en", "tr"] as const) {
  const s = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
  for (const theme of ["dark", "light"] as const) {
    const tag = `${lang}-${theme}`;
    const dir = project();
    const app = await launchApp({ project: dir, userData: makeTempDir("mcedge-ui-data-"), language: lang, theme, width: 1280, height: 720 });
    try {
      await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);
      await open(app, lang);

      // 1. What is gone and what is there.
      const gone = await count(app, ".dk-rail, .dk-status, .dk-bar, .dk-insp, .dk-strip");
      assert(gone === 0, `${tag}: no top bar, rail, inspector or status strip (${gone} left)`);
      assert(await count(app, ".dk-float .dk-well > .paintarea") === 1, `${tag}: the canvas fills the editor`);
      const well = (await boxOf(app, ".dk-well"))!;
      const canvas = (await boxOf(app, ".paintcanvas"))!;
      assert(inside(canvas, well) && canvas.h > 380, `${tag}: the canvas is big and inside the well (${Math.round(canvas.w)}x${Math.round(canvas.h)})`);

      // 2. The tool palette floats at the left and every tool is in view; a click picks a tool.
      const tools = (await boxOf(app, ".ptools.pfloat"))!;
      assert(inside(tools, well) && tools.x < well.x + 30, `${tag}: the palette floats at the left of the well`);
      assert(await app.eval<boolean>(`(() => { const e = document.querySelector(".ptools.pfloat"); return e.scrollHeight <= e.clientHeight + 1; })()`), `${tag}: the whole palette is in view`);
      assert(await count(app, ".ptools .rb") === 14, `${tag}: all 14 tools and toggles are in the palette`);
      assert(apart(tools, canvas), `${tag}: the palette does not cover the picture`);
      assert(await count(app, `.ptools .abtn[aria-label="${s["paint.pencil"]}"].pressed`) === 1, `${tag}: the pencil is the tool at first`);
      await app.click(`.ptools .abtn[aria-label="${s["paint.eraser"]}"]`);
      assert(await count(app, `.ptools .abtn.pressed`) === 1 && await count(app, `.ptools .abtn[aria-label="${s["paint.eraser"]}"].pressed`) === 1, `${tag}: a click picks the eraser`);
      await app.key("p");
      assert(await count(app, `.ptools .abtn[aria-label="${s["paint.pencil"]}"].pressed`) === 1, `${tag}: the P key still picks the pencil`);

      // 3. The colour card: top right, Colour open, Preview folded under it.
      const card = (await boxOf(app, ".pcard"))!;
      assert(card.x + card.w > well.x + well.w - 30 && card.y < well.y + 30, `${tag}: the card sits at the top right`);
      assert(apart(card, canvas), `${tag}: the card does not cover the picture`);
      const heads = await app.eval<string[]>(`[...document.querySelectorAll(".pcard .dk-sech > button")].map((b) => b.querySelector("span").textContent + ":" + b.getAttribute("aria-expanded"))`);
      assert(heads[0] === `${s["paint.colourGroup"]}:true`, `${tag}: Colour is open: ${heads}`);
      assert(heads[1] === `${s["paint.previewGroup"]}:false`, `${tag}: Preview is folded under it: ${heads}`);
      assert(await count(app, ".pcard .pvview") === 0, `${tag}: a folded Preview draws nothing`);
      assert(await count(app, ".pcard .swatches .sw") === 32 && await count(app, ".pcard input.mono") === 1, `${tag}: the card holds the colour, hex and 32 swatches`);
      await app.click(".pcard .dk-sech > button", s["paint.previewGroup"]);
      assert(await count(app, ".pcard .pvview") === 4, `${tag}: opening Preview shows the four previews`);
      await app.shot(evidence(`${OUT}/preview-${tag}.png`));
      await app.click(".pcard .dk-sech > button", s["paint.previewGroup"]);
      assert(await count(app, ".pcard .pvview") === 0, `${tag}: and folds it again`);
      assert(await count(app, ".pcard .size, .pcard .sizepick") === 0, `${tag}: the size is not in the card any more`);

      // 4. Save, undo and redo are in the context bar; the cursor shows at the bottom left.
      const save = `.ctxbar .ctxtools .abtn[title^="Ctrl+S"]`;
      const undo = `.ctxbar .ctxtools .abtn[title^="${s["paint.undo"]}"]`;
      const redo = `.ctxbar .ctxtools .abtn[title^="${s["paint.redo"]}"]`;
      assert(await count(app, save) === 1 && await count(app, undo) === 1 && await count(app, redo) === 1, `${tag}: Save, undo and redo are in the context bar`);
      assert(await app.eval<boolean>(`document.querySelector(${JSON.stringify(save)}).disabled && document.querySelector(${JSON.stringify(undo)}).disabled`), `${tag}: nothing to save or undo yet`);
      await app.click(`.pcard .sw[title="#b02e26"]`);
      const r = (await boxOf(app, ".paintcanvas"))!;
      const step = r.w / 64;
      const at = (x: number, y: number): [number, number] => [r.x + (x + 0.5) * step, r.y + (y + 0.5) * step];
      await app.mouse("mouseMoved", ...at(5, 7), 0);
      assert((await app.eval<string>(`document.querySelector(".pcursorchip")?.textContent ?? ""`)) === s["paint.cursor"].replace("{x}", "5").replace("{y}", "7"), `${tag}: the pixel under the cursor shows`);
      const chip = (await boxOf(app, ".pcursorchip"))!;
      assert(chip.x < well.x + 30 && chip.y + chip.h > well.y + well.h - 30, `${tag}: at the bottom left`);
      await app.mouse("mousePressed", ...at(5, 7));
      await app.mouse("mouseReleased", ...at(5, 7));
      await app.sleep(200);
      assert(await count(app, ".ctxbar .edname .unsaved") === 1, `${tag}: a stroke marks the texture unsaved in the bar`);
      assert(await app.eval<boolean>(`!document.querySelector(${JSON.stringify(save)}).disabled && document.querySelector(${JSON.stringify(save)}).classList.contains("primary") && !document.querySelector(${JSON.stringify(undo)}).disabled`), `${tag}: Save is primary and undo is on`);
      await app.click(undo);
      await app.sleep(150);
      assert(await app.eval<boolean>(`document.querySelector(${JSON.stringify(undo)}).disabled && !document.querySelector(${JSON.stringify(redo)}).disabled`), `${tag}: undo (context bar) takes the stroke back, redo is on`);
      await app.click(redo);
      await app.sleep(150);
      assert(await app.eval<boolean>(`!document.querySelector(${JSON.stringify(undo)}).disabled && document.querySelector(${JSON.stringify(redo)}).disabled`), `${tag}: redo (context bar) puts it back`);
      assert(pngPixel(dir, 5, 7)[0] !== 0xb0, `${tag}: nothing is written before Save`);
      await app.click(save);
      await app.waitFor(`!document.querySelector(".ctxbar .edname .unsaved")`, 10000);
      const px = pngPixel(dir, 5, 7);
      assert(px[0] === 0xb0 && px[1] === 0x2e && px[2] === 0x26 && px[3] === 255, `${tag}: Save (context bar) writes the red pixel, got ${px}`);

      // 5. The badge: size and zoom, with size, grid and the UV layer in its popover.
      const badge = (await boxOf(app, ".dk-badgebtn"))!;
      assert(badge.x + badge.w > well.x + well.w - 30 && badge.y + badge.h > well.y + well.h - 30, `${tag}: the badge sits at the bottom right`);
      const text = await app.eval<string>(`document.querySelector(".dk-badgebtn").textContent`);
      assert(/^64 × 64 · \d+%$/.test(text), `${tag}: the badge reads size and zoom: ${text}`);
      assert(await count(app, ".dk-badgepop") === 0, `${tag}: the popover is closed`);
      await app.click(".dk-badgebtn");
      assert(await count(app, ".dk-badgepop .dk-zoom") === 1 && await count(app, ".dk-badgepop select.sizepick") === 1, `${tag}: the popover has zoom and size`);
      assert(await app.eval<string>(`document.querySelector(".dk-badgepop .sizepick").value`) === "64", `${tag}: the size shows 64`);
      const gridBtn = `.dk-badgepop .abtn[title="G"]`;
      assert(await app.eval<boolean>(`document.querySelector(${JSON.stringify(gridBtn)}).getAttribute("aria-pressed") === "true"`), `${tag}: the grid toggle is on`);
      await app.click(gridBtn);
      assert(await app.eval<boolean>(`document.querySelector(${JSON.stringify(gridBtn)}).getAttribute("aria-pressed") === "false"`), `${tag}: the grid toggles off`);
      await app.click(gridBtn);
      assert(await count(app, ".dk-badgepop .paintlayers .abtn") === 2, `${tag}: grid and UV layer are toggles of the popover`);
      assert(await app.eval<boolean>(`!document.querySelectorAll(".dk-badgepop .paintlayers .abtn")[1].disabled`), `${tag}: the UV layer is on offer for a model texture`);
      await app.click(`.dk-badgepop .paintlayers .abtn`, s["paint.uv"]);
      await app.waitFor(`document.querySelectorAll(".uvlayer g").length === 42`, 5000);
      await app.shot(evidence(`${OUT}/badge-${tag}.png`));
      await app.click(`.dk-badgepop .paintlayers .abtn`, s["paint.uv"]);
      assert(await count(app, ".uvlayer g") === 0, `${tag}: the UV layer toggles off`);
      await app.click(`.dk-badgepop .dk-zoom .abtn[title^="${s["gui.zoomIn"]}"]`);
      await app.sleep(200);
      assert(await app.eval<string>(`document.querySelector(".dk-badgebtn").textContent`) !== text, `${tag}: zooming changes the badge`);
      await app.click(`.dk-badgepop .dk-zoom .abtn[title^="${s["dock.fit"]}"]`);
      await app.setValue(".dk-badgepop .sizepick", "32");
      await app.sleep(300);
      assert((await app.eval<string>(`document.querySelector(".dk-badgebtn").textContent`)).startsWith("32 × 32"), `${tag}: the size picker resizes the texture`);
      await app.key("Escape");
      assert(await count(app, ".dk-badgepop") === 0, `${tag}: Escape closes the popover`);
      await app.key("z", 2);
      await app.sleep(200);
      assert((await app.eval<string>(`document.querySelector(".dk-badgebtn").textContent`)).startsWith("64 × 64"), `${tag}: Ctrl+Z takes the resize back`);

      // 6. The other folds of the card: Canvas, Adjust and Animation open on demand.
      const folds = await app.eval<string[]>(`[...document.querySelectorAll(".pcard .dk-sech > button")].map((b) => b.getAttribute("aria-expanded"))`);
      // Colour, Preview, 3D model (Q349), Canvas, Adjust colours, Animation.
      assert(folds.join() === "true,false,false,false,false,false", `${tag}: only Colour is open: ${folds}`);
      await app.click(".pcard .dk-sech > button", s["paint.canvasGroup"]);
      assert(await count(app, ".pcard .resizecanvas") === 1 && await count(app, ".pcard .trimcanvas") === 1, `${tag}: Canvas holds resize and trim`);
      await app.click(".pcard .dk-sech > button", s["paint.canvasGroup"]);
      assert(await pageOverflow(app) === 0, `${tag}: no overflow`);
      await app.shot(evidence(`${OUT}/texture-${tag}.png`));
      console.log(`${tag}: OK`);
    } catch (e) {
      fail(tag, e);
      await app.shot(evidence(`${OUT}/fail-${tag}.png`)).catch(() => {});
    } finally {
      await app.close();
    }
  }
}

// A narrow window and 150 % text: nothing overflows, the bar fits, the floating parts stay inside and clear of the picture.
for (const [name, width, scale] of [["narrow", 1000, 1], ["150", 1280, 1.5]] as const) {
  const userData = makeTempDir("mcedge-ui-data-");
  const dir = project();
  writeFileSync(join(userData, "app-state.json"), JSON.stringify({ exportFolders: {}, recent: [{ dir, name: "UI test", openedAt: new Date().toISOString() }],
    preferences: { language: "tr", theme: "dark", fontScale: scale, uiFont: "", codeFont: "", level: "java", mode: "advanced" } }));
  const app = await launchApp({ project: dir, userData, width, height: 720 });
  try {
    await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);
    await open(app, "tr");
    const well = (await boxOf(app, ".dk-well"))!;
    const canvas = (await boxOf(app, ".paintcanvas"))!;
    const tools = (await boxOf(app, ".ptools.pfloat"))!, card = (await boxOf(app, ".pcard"))!, badge = (await boxOf(app, ".dk-badgebtn"))!;
    assert(inside(tools, well) && inside(card, well) && inside(badge, well), `${name}: palette, card and badge stay inside the editor`);
    assert(apart(tools, canvas) && apart(card, canvas), `${name}: the palette and the card are clear of the picture (${JSON.stringify({ canvas, card, tools })})`);
    const bar = await app.eval<boolean>(`(() => { const bar = document.querySelector(".ctxbar"), r = bar.getBoundingClientRect(); return [...bar.querySelectorAll("button")].every((x) => !x.offsetParent || x.getBoundingClientRect().right <= r.right + 1); })()`);
    assert(bar, `${name}: every button of the context bar is inside it`);
    assert(await pageOverflow(app) === 0, `${name}: no overflow`);
    await app.shot(evidence(`${OUT}/texture-${name}-tr-dark.png`));
    console.log(`${name}: OK`);
  } catch (e) {
    fail(name, e);
    await app.shot(evidence(`${OUT}/fail-${name}.png`)).catch(() => {});
  } finally {
    await app.close();
  }
}

if (failed) process.exit(1);
console.log("PASS");
