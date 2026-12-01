/**
 * Q278, rewritten for Q352 phases 5 and 6: the layout of the editors, in the hidden window. Both are canvas first (no top bar,
 * tool rail, inspector or status strip; the cards, palette and badge float over the canvas, see gui-a.ts and texture-a.ts).
 * For en/tr, dark/light at 1280x720 and at text size 150 % (an 853x480 CSS viewport) it checks that nothing overflows, that the
 * GUI stage and the texture fit their area, that the floating parts stay inside the canvas well, and writes screenshots to
 * design/278/after/ and the measured sizes to metrics.json.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addElement } from "./fixtures.ts";
import { assert, exampleProject, launchApp, REPO, type App, evidence, expandFolders } from "./cdp.ts";

const OUT = evidence("design/278/after");
const project = exampleProject();
const components = [
  { kind: "label", x: 8, y: 6, width: 100, height: 10, text: "Ruby machine" },
  { kind: "button", x: 100, y: 20, width: 60, height: 20, text: "Craft" },
  { kind: "slot", x: 20, y: 30, id: 0 }, { kind: "slot", x: 44, y: 30, id: 1 },
  { kind: "checkbox", x: 8, y: 60, width: 80, height: 12, text: "Auto" },
];
addElement(project, "gui", "machine", { type: 1, width: 176, height: 166, components });
const metrics: Record<string, unknown> = {};

async function view(app: App, scale: number) {
  await app.cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await app.mainEval(`(process.mainModule ? process.mainModule.require : require)("electron").BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(${scale})`);
  await app.sleep(700);
}

/** What overflows: the page, the top bar's children, the inspector body, the status strip; the canvas area must not scroll. */
const CHECK = `(() => {
  const bad = [];
  const root = document.documentElement;
  if (root.scrollWidth > innerWidth + 1) bad.push("page scrolls horizontally " + root.scrollWidth + ">" + innerWidth);
  const inside = (name, sel) => { const box = document.querySelector(sel); if (!box) return bad.push("missing " + name);
    const b = box.getBoundingClientRect();
    for (const c of box.querySelectorAll("button, input, select, .dk-zoom, .dk-id")) { if (!c.offsetParent) continue; const r = c.getBoundingClientRect();
      if (r.width && (r.right > b.right + 1 || r.left < b.left - 1)) { bad.push(name + " child outside: " + (c.title || c.className || c.tagName) + " " + Math.round(r.right) + ">" + Math.round(b.right)); break; } } };
  if (document.querySelector(".dk-bar")) { inside("top bar", ".dk-bar"); inside("status", ".dk-status"); }
  const well = document.querySelector(".dk-well");
  if (well) { const w = well.getBoundingClientRect();
    for (const part of well.querySelectorAll(".gdrawerwrap, .gcard, .gadd, .dk-badge, .ptools, .pcard, .pcursorchip")) { const r = part.getBoundingClientRect();
      if (r.left < w.left - 1 || r.right > w.right + 1 || r.top < w.top - 1 || r.bottom > w.bottom + 1) bad.push("floating part outside the canvas: " + part.className); } }
  const body = document.querySelector(".dk-insp-body");
  if (body && body.scrollWidth > body.clientWidth + 1) bad.push("inspector scrolls horizontally " + body.scrollWidth + ">" + body.clientWidth);
  const area = document.querySelector(".guiarea, .paintarea");
  if (area && (area.scrollWidth > area.clientWidth + 1 || area.scrollHeight > area.clientHeight + 1)) bad.push("canvas area scrolls " + area.scrollWidth + "x" + area.scrollHeight + " in " + area.clientWidth + "x" + area.clientHeight);
  const a = area ? area.getBoundingClientRect() : null;
  const stage = document.querySelector(".guistage, .paintframe");
  const s = stage ? stage.getBoundingClientRect() : null;
  return { bad, vw: innerWidth, vh: innerHeight, area: a && { w: Math.round(a.width), h: Math.round(a.height) }, stage: s && { w: Math.round(s.width), h: Math.round(s.height) },
    inspector: !!document.querySelector(".dk-insp"), strip: !!document.querySelector(".dk-strip"),
    barH: Math.round(document.querySelector(".dk-bar")?.getBoundingClientRect().height ?? 0), statusH: Math.round(document.querySelector(".dk-status")?.getBoundingClientRect().height ?? 0) };
})()`;
type Result = { bad: string[]; vw: number; vh: number; area: { w: number; h: number }; stage: { w: number; h: number }; inspector: boolean; strip: boolean; barH: number; statusH: number };

const BACK = `document.querySelector(".ctxbar [data-crumb=section]")?.click()`;

async function pass(lang: "en" | "tr", theme: "dark" | "light") {
  const app = await launchApp({ project, language: lang, theme, width: 1280, height: 720 });
  try {
    for (const scale of [1, 1.5]) {
      const tag = `${lang}-${theme}-${scale === 1 ? "100" : "150"}`;
      await view(app, scale);
      // GUI editor.
      await app.waitFor(`document.querySelector(".tiles .tile")`, 30000);
      await app.eval(`(() => { const f = [...document.querySelectorAll(".foldertile")].find((e) => /gui/i.test(e.textContent)); f?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); })()`);
      await app.sleep(400);
      await app.eval(`(() => { const t = [...document.querySelectorAll(".tile:not(.foldertile)")].find((e) => /machine/i.test(e.textContent)); t?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); })()`);
      await app.waitFor(`document.querySelector(".guistage")`, 20000);
      await app.sleep(700);
      let r = await app.eval<Result>(CHECK);
      await app.shot(`${OUT}/gui-${tag}.png`);
      assert(r.bad.length === 0, `GUI ${tag}: ${r.bad.join("; ")}`);
      assert(r.barH === 0 && r.statusH === 0 && !r.inspector && !r.strip, `GUI ${tag}: no bar, status strip or inspector (${r.barH}, ${r.statusH})`);
      assert(r.stage.w <= r.area.w && r.stage.h <= r.area.h, `GUI ${tag}: the stage fits its area ${JSON.stringify(r)}`);
      assert(r.area.h >= r.vh * 0.55, `GUI ${tag}: the canvas area is tall (${r.area.h} of ${r.vh} px)`);
      metrics[`gui-${tag}`] = r;
      // Texture editor.
      await app.eval(BACK);
      await app.click(".rtab", lang === "en" ? "Resources" : "Kaynak");
      await app.waitFor(`document.querySelector(".gfold")`, 30000);
      await expandFolders(app);
      await app.waitFor(`document.querySelector(".texcell")`, 30000);
      await app.sleep(1200);
      await app.eval(`(() => { const c = document.querySelector(".texcell[data-path]"); c.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); })()`);
      await app.waitFor(`document.querySelector(".paintcanvas")`, 20000);
      await app.sleep(700);
      r = await app.eval<Result>(CHECK);
      await app.shot(`${OUT}/texture-${tag}.png`);
      assert(r.bad.length === 0, `texture ${tag}: ${r.bad.join("; ")}`);
      assert(r.barH === 0 && r.statusH === 0 && !r.inspector && !r.strip, `texture ${tag}: no bar, status strip or inspector (${r.barH}, ${r.statusH})`);
      assert(r.stage.w <= r.area.w && r.stage.h <= r.area.h, `texture ${tag}: the texture fits its area ${JSON.stringify(r)}`);
      metrics[`texture-${tag}`] = r;
      // Back to the element grid for the next size.
      await app.eval(BACK);
      await app.sleep(300);
      await app.click(".rtab", lang === "en" ? "Mod elements" : "Mod öğeleri");
      await app.waitFor(`document.querySelector(".tile")`);
    }
  } finally {
    await app.close();
  }
}

mkdirSync(join(REPO, OUT), { recursive: true });
try {
  for (const [lang, theme] of [["en", "dark"], ["en", "light"], ["tr", "dark"], ["tr", "light"]] as const) await pass(lang, theme);
  writeFileSync(join(REPO, OUT, "metrics.json"), JSON.stringify(metrics, null, 1));
  console.log("PASS");
} catch (error) {
  console.error("FAIL", error);
  writeFileSync(join(REPO, OUT, "metrics.json"), JSON.stringify(metrics, null, 1));
  process.exitCode = 1;
}
