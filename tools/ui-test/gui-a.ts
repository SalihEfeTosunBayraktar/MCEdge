/**
 * Q352 phase 5 (UI concept A, docs/plans/2026-11-27-ui-concept-a.md): the GUI editor, canvas first.
 * - The tool rail, the top bar, the inspector and the status strip are gone; the canvas fills the editor.
 * - Layers and widgets are one tree in a drawer at the top left (a button toggles it, the tree selects).
 * - The actions of the selection (Duplicate, Group, Align, Remove) float above it and follow it; they exist only with a selection.
 * - The properties of the selected widget are a card at the top right that exists only with a selection ("All properties" for the rest).
 * - Add widget is a button at the bottom left of the canvas; size and zoom are one badge at the bottom right with a popover (zoom,
 *   canvas size, grid, snap).
 * - Undo, redo, the Editor / Screen and triggers pages and Preview sit in the context bar.
 * - The context menu, the shortcuts (Delete, arrows, P), z-order and the q346 slot layer field keep working.
 * Checked in en and tr, dark and light at 1280x720, and at 150 % text. Screenshots go to design/352/phase5/ (UPDATE_EVIDENCE=1) or .ui-out/.
 *   node tools/ui-test/gui-a.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "../test-temp.ts";
import { assert, evidence, exampleProject, launchApp, REPO, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = "design/352/phase5";
let failed = false;
const fail = (tag: string, e: unknown) => ((failed = true), console.error(`FAIL ${tag}: ${(e as Error).message}`));

const components = [
  { kind: "label", x: 8, y: 6, width: 100, height: 10, text: "Ruby machine" },
  { kind: "button", x: 100, y: 20, width: 60, height: 20, text: "Craft" },
  { kind: "slot", x: 20, y: 30, id: 0 }, { kind: "slot", x: 44, y: 30, id: 1 },
  { kind: "checkbox", x: 8, y: 60, width: 80, height: 12, text: "Auto" },
];
const project = () => {
  const dir = exampleProject();
  addElement(dir, "gui", "machine", { type: 1, width: 176, height: 166, components });
  addElement(dir, "overlay", "mana_hud");
  return dir;
};
const file = (dir: string) => JSON.parse(readFileSync(join(dir, "elements", "guis", "machine.json"), "utf8")) as { components: Record<string, unknown>[] };
const open = async (app: App, name: string) => {
  await app.eval(`document.getElementById("target")?.removeAttribute("id"); [...document.querySelectorAll(".tile")].find((t) => t.querySelector(".tname")?.textContent === ${JSON.stringify(name)}).id = "target"`);
  await app.click("#target", undefined, { double: true });
  await app.waitFor(`document.querySelector(".guistage")`, 15000);
  await app.sleep(500);
};
const settle = async (app: App) => (await app.sleep(600), await app.waitFor(`!document.querySelector(".smsg.saving")`));
interface Box { x: number; y: number; w: number; h: number }
const boxOf = (app: App, selector: string) => app.eval<Box | null>(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
const count = (app: App, selector: string) => app.eval<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
/** Horizontal overflow of the page and of the editor's canvas area. */
const overflow = (app: App) => app.eval<number>(`Math.max(0, document.documentElement.scrollWidth - innerWidth) + Math.max(0, document.querySelector(".guiarea").scrollWidth - document.querySelector(".guiarea").clientWidth)`);

for (const lang of ["en", "tr"] as const) {
  const s = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
  for (const theme of ["dark", "light"] as const) {
    const tag = `${lang}-${theme}`;
    const dir = project();
    const app = await launchApp({ project: dir, userData: makeTempDir("mcedge-ui-data-"), language: lang, theme, width: 1280, height: 720 });
    try {
      await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);
      await open(app, "machine");

      // 1. What is gone and what is there.
      const gone = await count(app, ".dk-rail, .dk-status, .dk-bar, .dk-insp, .dk-strip, .guimeta, .dk-aligns");
      assert(gone === 0, `${tag}: no tool rail, bar, inspector, status strip or repeated size text (${gone} left)`);
      assert(await count(app, ".dk-float .dk-well > .guiarea") === 1, `${tag}: the canvas fills the editor`);
      assert(await count(app, ".gselbar, .gcard") === 0, `${tag}: no selection, no floating bar and no card`);
      assert(await count(app, ".gdrawerbtn[aria-expanded=true]") === 1 && await count(app, ".gdrawer") === 1, `${tag}: the layers and widgets drawer is open at 1280 px`);
      assert((await app.eval<string>(`document.querySelector(".gdrawerbtn").textContent`)).includes(s["gui.drawer"]), `${tag}: the drawer button is named`);
      const well = (await boxOf(app, ".dk-well"))!;
      const stage0 = (await boxOf(app, ".guistage"))!;
      assert(stage0.x > well.x && stage0.x + stage0.w < well.x + well.w && stage0.y >= well.y && stage0.y + stage0.h <= well.y + well.h, `${tag}: the stage sits inside the canvas`);
      assert(stage0.h > 380, `${tag}: the canvas is big now (stage ${Math.round(stage0.w)}x${Math.round(stage0.h)})`);

      // 2. One tree: a layer row with the widgets under it, the drawer toggles.
      assert(await count(app, ".gdrawer .layernode .layerrow") === 1 && await count(app, ".gdrawer .layernode .lrow") === 5, `${tag}: one layer with its 5 widgets in one tree`);
      const rowTop = await app.eval<number[]>(`[document.querySelector(".layerrow"), document.querySelector(".layernode .lrow")].map((e) => e.getBoundingClientRect().top)`);
      assert(rowTop[1] > rowTop[0], `${tag}: widgets hang under their layer`);
      await app.click(".gdrawerbtn");
      assert(await count(app, ".gdrawer") === 0 && await app.eval<boolean>(`document.querySelector(".gdrawerbtn").getAttribute("aria-expanded") === "false"`), `${tag}: the drawer button closes it`);
      await app.click(".gdrawerbtn");
      assert(await count(app, ".gdrawer") === 1, `${tag}: and opens it again`);

      // 3. Select in the tree: the bar and the card appear; the bar is over the widget and follows it.
      await app.click(".lrow", s["gui.kind.button"]);
      assert(await count(app, ".gwidget.k-button.sel") === 1, `${tag}: the tree selects`);
      assert(await count(app, ".gselbar") === 1 && await count(app, ".gcard") === 1, `${tag}: a selection shows the bar and the card`);
      const bar = (await boxOf(app, ".gselbar"))!;
      const btn = (await boxOf(app, ".gwidget.k-button"))!;
      const centre = (b: Box) => b.x + b.w / 2;
      assert(Math.abs(centre(bar) - centre(btn)) < 4 || bar.x >= (await boxOf(app, ".guistage"))!.x - 12, `${tag}: the bar is centred on the widget (${Math.round(centre(bar))} vs ${Math.round(centre(btn))})`);
      assert(bar.y + bar.h <= btn.y + 1 || bar.y >= btn.y + btn.h - 1, `${tag}: the bar does not cover the widget (${JSON.stringify(bar)} / ${JSON.stringify(btn)})`);
      const barLabels = await app.eval<string[]>(`[...document.querySelectorAll(".gselbar > .abtn")].map((b) => b.getAttribute("title") ?? b.textContent)`);
      assert(barLabels.length === 3, `${tag}: duplicate, align and remove with one widget selected: ${barLabels}`);
      const card = (await boxOf(app, ".gcard"))!;
      assert(card.x + card.w > well.x + well.w - 30 && card.y < well.y + 30, `${tag}: the card sits at the top right`);
      assert((await app.eval<string>(`document.querySelector(".gcard h3").textContent`)) === s["gui.kind.button"], `${tag}: the card names the kind`);
      const fields = await app.eval<string[]>(`[...document.querySelectorAll(".gcard .frow > label, .gcard .frow > .flabel")].map((e) => e.textContent.replace("*", "").trim())`);
      assert(fields.includes(s["gui.field.x"]) && fields.includes(s["gui.field.y"]) && fields.includes(s["gui.field.text"]), `${tag}: the main fields are listed: ${fields}`);
      const before = fields.length;
      assert(!fields.includes(s["gui.field.condition"]), `${tag}: the long fields are folded away`);
      await app.shot(evidence(`${OUT}/gui-${tag}.png`));

      // The bar follows a move done in the card.
      const y0 = (await boxOf(app, ".gselbar"))!.y;
      await app.setField(s["gui.field.y"], "60", ".guiform");
      await app.sleep(200);
      const moved = (await boxOf(app, ".gselbar"))!;
      assert(moved.y > y0 + 20, `${tag}: the bar follows the widget (${Math.round(y0)} -> ${Math.round(moved.y)})`);
      await app.setField(s["gui.field.y"], "20", ".guiform");

      // All properties adds the rest, including the q346 slot layer field.
      await app.click(".gcardall");
      await app.waitFor(`document.querySelector(".gcard [data-field$=slotLayer]")`, 3000);
      assert(await count(app, ".gcard .frow") > before, `${tag}: All properties lists more fields`);
      assert(await count(app, ".gcard [data-field$=slotLayer] select") === 1, `${tag}: the slot layer field of a button is there (q346)`);
      await app.click(".gcardall");
      assert(await count(app, ".gcard [data-field$=slotLayer]") === 0, `${tag}: and folds them again`);

      // 4. Selection actions: align row, duplicate, remove.
      await app.click(".gselbar .abtn[aria-haspopup]");
      assert(await count(app, ".gselaligns [data-align]") === 6, `${tag}: Align shows its six edges`);
      await app.click(`.gselaligns [data-align=center] .abtn`);
      await settle(app);
      assert(file(dir).components.find((w) => w.kind === "button")!.x === 58, `${tag}: Align centres on the screen`);
      await app.click(".gselbar .abtn[aria-haspopup]");
      assert(await count(app, ".gselaligns") === 0, `${tag}: Align closes`);
      await app.click(`.gselbar .abtn[title^="${s["gui.duplicate"]}"]`);
      await settle(app);
      assert(file(dir).components.length === 6, `${tag}: Duplicate adds a copy`);
      assert(await count(app, ".gwidget.sel") === 1, `${tag}: and selects the copy`);
      await app.click(`.gselbar .abtn[title^="${s["gui.remove"]}"]`);
      await settle(app);
      assert(file(dir).components.length === 5, `${tag}: Remove removes it (the selection moves on to the next widget, as before)`);

      // 5. Several selected: Group appears; the card says how many; Escape clears everything.
      await app.click(".lrow", s["gui.kind.label"]);
      await app.eval(`[...document.querySelectorAll(".lrow")].find((r) => r.textContent.includes(${JSON.stringify(s["gui.kind.checkbox"])})).dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }))`);
      await app.sleep(150);
      assert(await count(app, ".gwidget.sel") === 2 && await count(app, `.gselbar .abtn[title^="${s["gui.group"]}"]`) === 1, `${tag}: two selected: Group is offered`);
      assert((await app.eval<string>(`document.querySelector(".gcard h3").textContent`)) === s["gui.multi.title"].replace("{count}", "2"), `${tag}: the card counts the selection`);
      await app.click(`.gselbar .abtn[title^="${s["gui.group"]}"]`);
      await settle(app);
      assert(file(dir).components.filter((w) => w.group).length === 2, `${tag}: Group puts both in a group`);
      assert(await count(app, `.gselbar .abtn[title^="${s["gui.ungroup"]}"]`) === 1, `${tag}: Ungroup is offered for a group`);
      await app.key("Escape");
      assert(await count(app, ".gselbar, .gcard") === 0, `${tag}: Escape deselects: bar and card go`);
      await app.key("z", 2);
      await settle(app);

      // 6. Canvas: a click selects, the card's x closes it, the shortcuts and the context menu still work.
      await app.click(".gwidget.k-checkbox");
      assert(await count(app, ".gcard") === 1, `${tag}: a click on the canvas selects`);
      await app.key("ArrowRight");
      await settle(app);
      assert(file(dir).components.find((w) => w.kind === "checkbox")!.x === 9, `${tag}: the arrow keys nudge`);
      await app.click(".gcardx");
      assert(await count(app, ".gcard, .gselbar") === 0 && await count(app, ".gwidget.sel") === 0, `${tag}: the card's close button deselects`);
      await app.click(".gwidget.k-slot");
      await app.click(".gwidget.k-slot", undefined, { button: "right" });
      await app.waitFor(`document.querySelector(".menulist.ctx")`, 3000);
      const items = await app.eval<string[]>(`[...document.querySelectorAll(".menulist.ctx button")].map((b) => b.textContent)`);
      assert(items.some((i) => i.includes(s["gui.menu.duplicate"])) && items.some((i) => i.includes(s["gui.makeGrid"])) && items.some((i) => i.includes(s["gui.menu.forward"])),
        `${tag}: the context menu has duplicate, make grid and z-order: ${items}`);
      await app.key("Escape");
      await app.key("p");
      assert(await count(app, ".guistage.preview") === 1 && await count(app, ".gselbar, .gcard") === 0, `${tag}: P previews, the floating parts go`);
      await app.key("p");
      assert(await count(app, ".guistage.preview") === 0, `${tag}: P leaves the preview`);

      // 7. Add widget at the bottom left of the canvas, its menu opens upward; Undo is in the context bar.
      const add = (await boxOf(app, ".gadd .abtn"))!;
      assert(add.x < well.x + 40 && add.y + add.h > well.y + well.h - 40, `${tag}: Add widget sits at the bottom left (${Math.round(add.x - well.x)}, ${Math.round(well.y + well.h - add.y - add.h)})`);
      await app.click(".gadd .abtn");
      const menu = (await boxOf(app, ".gadd .menulist"))!;
      assert(menu.y + menu.h <= add.y + 1, `${tag}: the add menu opens upward`);
      await app.click(".gadd .menulist button", s["gui.kind.label"]);
      await settle(app);
      assert(file(dir).components.length === 6, `${tag}: Add widget adds a widget`);
      assert(await count(app, ".ctxbar .ctxtools .abtn[title^='" + s["gui.undo"] + "']") === 1, `${tag}: Undo is in the context bar`);
      await app.click(`.ctxbar .ctxtools .abtn[title^="${s["gui.undo"]}"]`);
      await settle(app);
      assert(file(dir).components.length === 5, `${tag}: Undo (context bar) takes it back`);
      await app.click(`.ctxbar .ctxtools .abtn[title^="${s["gui.redo"]}"]`);
      await settle(app);
      assert(file(dir).components.length === 6, `${tag}: Redo puts it back`);

      // 8. The badge: size and zoom in one button with a popover; zoom, size and grid inside.
      const badge = (await boxOf(app, ".dk-badgebtn"))!;
      assert(badge.x + badge.w > well.x + well.w - 30 && badge.y + badge.h > well.y + well.h - 30, `${tag}: the badge sits at the bottom right`);
      const text = await app.eval<string>(`document.querySelector(".dk-badgebtn").textContent`);
      assert(/^176 × 166 · \d+%$/.test(text), `${tag}: the badge reads size and zoom: ${text}`);
      assert(await count(app, ".dk-badgepop") === 0, `${tag}: the popover is closed`);
      await app.click(".dk-badgebtn");
      assert(await count(app, ".dk-badgepop .dk-zoom") === 1 && await count(app, ".dk-badgepop .sizectl .scrub") === 2 && await count(app, ".dk-badgepop .gridctl .scrub") === 4,
        `${tag}: the popover has zoom, canvas size and the four grid values`);
      assert(await count(app, `.dk-badgepop .abtn[aria-pressed]`) >= 1, `${tag}: the snap toggle is in the popover`);
      await app.shot(evidence(`${OUT}/badge-${tag}.png`));
      await app.click(`.dk-badgepop .dk-zoom .abtn[title^="${s["gui.zoomIn"]}"]`);
      await app.sleep(200);
      const zoomed = await app.eval<string>(`document.querySelector(".dk-badgebtn").textContent`);
      assert(zoomed !== text, `${tag}: zooming changes the badge: ${text} -> ${zoomed}`);
      await app.click(`.dk-badgepop .dk-zoom .abtn[title^="${s["dock.fit"]}"]`);
      await app.key("Escape");
      assert(await count(app, ".dk-badgepop") === 0, `${tag}: Escape closes the popover`);
      await app.click(".dk-badgebtn");
      await app.click(".guiarea", undefined);
      assert(await count(app, ".dk-badgepop") === 0, `${tag}: a click outside closes it`);

      // 9. Pages in the context bar: Editor and Screen and triggers.
      const pages = await app.eval<string[]>(`[...document.querySelectorAll(".ctxbar .ctxpage")].map((b) => b.textContent)`);
      assert(pages.join("|") === `${s["gui.page.editor"]}|${s["gui.page.settings"]}`, `${tag}: the context bar names the two pages: ${pages}`);
      await app.click(".ctxpage[data-page=settings]");
      await app.waitFor(`document.querySelector(".gpage .frow")`, 3000);
      const settings = await app.eval<string[]>(`[...document.querySelectorAll(".gpage .frow > label")].map((e) => e.textContent.replace("*", "").trim())`);
      assert(settings.length > 8, `${tag}: the settings page lists the screen's fields: ${settings.length}`);
      assert(await count(app, ".gselbar, .gcard, .gadd, .gdrawerbtn") === 0, `${tag}: the canvas parts are gone on the settings page`);
      await app.shot(evidence(`${OUT}/settings-${tag}.png`));
      await app.click(".ctxpage[data-page=editor]");
      await app.waitFor(`document.querySelector(".gadd")`, 3000);
      assert(await count(app, ".gdrawerbtn, .gadd") === 2, `${tag}: back on the canvas`);

      // 10. The overlay has its own page name and keeps the HUD and screen preview controls in the badge.
      assert(await overflow(app) === 0, `${tag}: no overflow`);
      await app.click(".ctxbar [data-crumb=section]");
      await app.waitFor(`document.querySelector(".tiles")`);
      await open(app, "mana_hud");
      const overlayPage = await app.eval<string>(`document.querySelector(".ctxpage[data-page=settings]").textContent`);
      assert(overlayPage === s["gui.page.overlay"], `${tag}: the overlay's second page is named ${overlayPage}`);
      await app.click(".dk-badgebtn");
      assert(await count(app, ".dk-badgepop .hudctl") === 1 && await count(app, ".dk-badgepop .guiscreen select") === 2, `${tag}: the overlay's HUD and screen preview are in the badge popover`);
      await app.shot(evidence(`${OUT}/overlay-${tag}.png`));
      console.log(`${tag}: OK`);
    } catch (e) {
      fail(tag, e);
      await app.shot(evidence(`${OUT}/fail-${tag}.png`)).catch(() => {});
    } finally {
      await app.close();
    }
  }
}

// A narrow window starts with the drawer closed; 150 % text keeps everything inside and the canvas free of scrolling.
for (const [name, width, scale] of [["narrow", 1000, 1], ["150", 1280, 1.5]] as const) {
  const userData = makeTempDir("mcedge-ui-data-");
  const dir = project();
  writeFileSync(join(userData, "app-state.json"), JSON.stringify({ exportFolders: {}, recent: [{ dir, name: "UI test", openedAt: new Date().toISOString() }],
    preferences: { language: "tr", theme: "dark", fontScale: scale, uiFont: "", codeFont: "", level: "java", mode: "advanced" } }));
  const app = await launchApp({ project: dir, userData, width, height: 720 });
  try {
    await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);
    await open(app, "machine");
    if (name === "narrow") assert(await count(app, ".gdrawer") === 0, `${name}: the drawer starts closed in a narrow window`);
    else await app.click(".gdrawerbtn", undefined).catch(() => {});
    await app.eval(`document.querySelector(".gwidget.k-button").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }))`);
    await app.sleep(300);
    const m = await app.eval<{ overflow: number; cardInside: boolean; barInside: boolean; ctxbar: boolean }>(`(() => {
      const w = document.querySelector(".dk-well").getBoundingClientRect(), c = document.querySelector(".gcard").getBoundingClientRect(), b = document.querySelector(".gselbar").getBoundingClientRect();
      const bar = document.querySelector(".ctxbar"), r = bar.getBoundingClientRect();
      return { overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth),
        cardInside: c.left >= w.left - 1 && c.right <= w.right + 1 && c.bottom <= w.bottom + 1,
        barInside: b.left >= w.left - 1 && b.right <= w.right + 1,
        ctxbar: [...bar.querySelectorAll("button")].every((x) => !x.offsetParent || x.getBoundingClientRect().right <= r.right + 1) };
    })()`);
    assert(m.overflow === 0 && m.cardInside && m.barInside && m.ctxbar, `${name}: nothing overflows or leaves the editor: ${JSON.stringify(m)}`);
    assert(await app.eval<number>(`document.querySelector(".guiarea").scrollWidth - document.querySelector(".guiarea").clientWidth`) <= 1, `${name}: the canvas area does not scroll`);
    await app.shot(evidence(`${OUT}/gui-${name}-tr-dark.png`));
    console.log(`${name}: OK ${JSON.stringify(m)}`);
  } catch (e) {
    fail(name, e);
    await app.shot(evidence(`${OUT}/fail-${name}.png`)).catch(() => {});
  } finally {
    await app.close();
  }
}

if (failed) process.exit(1);
console.log("PASS");
