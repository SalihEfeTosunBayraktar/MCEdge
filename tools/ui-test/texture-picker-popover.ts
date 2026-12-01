/**
 * Q362: the texture picker's popover is opaque, anchored to its trigger and inside the window, with nothing of the form
 * behind it showing through, whether it lists every texture or only a few found by the search. Measured in the radial
 * menu editor (a slice's image), the workspace settings (logo) and the new-texture dialog (template); English and Turkish,
 * dark and light. Screenshots go to design/362/. usage: node tools/ui-test/texture-picker-popover.ts (after npm run build:app)
 */
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { assert, copyProject, exampleProject, launchApp, REPO, type App, evidence } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = evidence("design/362");
mkdirSync(OUT, { recursive: true });
const strings = (language: string) => JSON.parse(readFileSync(`config/ui-strings/${language}.json`, "utf8")) as Record<string, string>;

const slice = (id: string, label: string, extra: Record<string, unknown> = {}) => ({ id, label, description: "", iconKind: "none", icon: "", item: "", action: "none", conditionMode: "hidden", ...extra });

function makeProject(): string {
  const project = exampleProject();
  for (let i = 0; i < 150; i++) copyFileSync("tools/codegen-test/project/textures/bubble_frame.png", join(project, "textures", `bubble_frame_${String(i).padStart(3, "0")}.png`));
  addElement(project, "radial_menu", "emotes", {
    title: "Emotes",
    tabs: [{ id: "main", label: "Main", source: "list", slices: [
      slice("wave", "Wave", { iconKind: "texture", icon: "textures/ruby.png", action: "command", command: "/say hi" }),
      slice("dance", "Dance"),
    ] }],
  });
  return project;
}

interface Measure { bg: string; alpha: number; inside: boolean; adjacent: boolean; centreHit: boolean; cornersHit: boolean; rect: number[]; trigger: number[]; win: number[] }
/** Measures the open popover against the trigger that opened it (marked data-q362) and the window. */
const measure = (app: App) => app.eval<Measure>(`(() => {
  const pop = document.querySelector(".texpop"), trig = document.querySelector("[data-q362]");
  const p = pop.getBoundingClientRect(), t = trig.getBoundingClientRect();
  const bg = getComputedStyle(pop).backgroundColor;
  const m = (bg.match(/[0-9.]+/g) || []).map(Number);
  const hit = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && pop.contains(e); };
  const gap = Math.max(t.top - p.bottom, p.top - t.bottom), side = Math.max(t.left - p.right, p.left - t.right);
  return { bg, alpha: m.length > 3 ? m[3] : 1,
    inside: p.left >= 0 && p.top >= 0 && p.right <= innerWidth && p.bottom <= innerHeight,
    adjacent: (gap >= -1 && gap <= 6 && p.left < t.right && p.right > t.left) || (side >= -1 && side <= 6 && p.top < t.bottom && p.bottom > t.top),
    centreHit: hit((p.left + p.right) / 2, (p.top + p.bottom) / 2),
    cornersHit: [[p.left + 4, p.top + 4], [p.right - 4, p.top + 4], [p.left + 4, p.bottom - 4], [p.right - 4, p.bottom - 4]].every(([x, y]) => hit(x, y)),
    rect: [p.left, p.top, p.right, p.bottom].map(Math.round), trigger: [t.left, t.top, t.right, t.bottom].map(Math.round), win: [innerWidth, innerHeight] };
})()`);

async function check(app: App, where: string, file: string) {
  await app.sleep(300);
  const m = await measure(app);
  console.log(where, JSON.stringify(m));
  await app.shot(file);
  assert(m.alpha === 1, `${where}: the popover background is opaque (${m.bg})`);
  assert(m.inside, `${where}: the popover is inside the window ${JSON.stringify(m)}`);
  assert(m.adjacent, `${where}: the popover is next to its trigger ${JSON.stringify(m)}`);
  assert(m.centreHit && m.cornersHit, `${where}: only the popover is at its centre and corners`);
}

/** Opens the marked trigger's popover, measures it with every texture and with a search that leaves few. */
async function inspect(app: App, where: string, tag: string) {
  await app.eval(`document.querySelectorAll("[data-q362]").forEach((e) => e.removeAttribute("data-q362")); document.querySelector(${JSON.stringify(where)}).setAttribute("data-q362", "")`);
  await app.click("[data-q362]");
  await app.waitFor(`document.querySelectorAll(".texpop .texcell").length > 5`, 10000);
  await check(app, `${tag} full`, `${OUT}/${tag}-full.png`);
  await app.setValue(".texpop input", "ruby_p");
  await app.waitFor(`document.querySelectorAll(".texpop .texcell").length < 3`, 5000);
  await check(app, `${tag} few`, `${OUT}/${tag}-few.png`);
  await app.eval(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
  await app.waitFor(`!document.querySelector(".texpop")`, 5000);
}

for (const language of ["en", "tr"] as const) {
  const s = strings(language);
  const app = await launchApp({ project: makeProject(), language, width: 1440, height: 900 });
  try {
    await app.waitFor(`document.querySelector(".tile")`);
    for (const theme of ["dark", "light"] as const) {
      await app.setTheme(theme);
      const tag = `${language}-${theme}`;
      // Radial editor: a slice's image, among the form rows.
      await app.click(".tile", "emotes", { double: true });
      await app.waitFor(`document.querySelector(".radialpreview canvas")`, 15000);
      await app.sleep(600);
      await inspect(app, ".texpicked", `${tag}-radial`);
      await app.click(".ctxbar [data-crumb=section]");
      await app.waitFor(`document.querySelector(".tile")`);
      // Workspace settings: the mod logo.
      await app.click(".rtab", s["section.settings"]);
      await app.waitFor(`document.querySelector(".view .texpicked")`, 10000);
      await inspect(app, ".view .texpicked", `${tag}-settings`);
      await app.click(".rtab", s["section.elements"]);
      // New texture dialog: the template to start from (opens beside it, near the window's lower right).
      await app.click(".menubar .menu", s["menu.resources"]);
      await app.click(".menulist button", s["menu.createTexture"]);
      await app.waitFor(`document.querySelector(".backdrop .dialog .texpicked")`);
      await inspect(app, ".backdrop .dialog .texpicked", `${tag}-newtexture`);
      await app.click(".backdrop .dialog button", s["dialog.cancel"]);
      await app.waitFor(`!document.querySelector(".backdrop")`);
    }
  } finally {
    await app.close();
  }
}

// The user's case (design/362/user-example.png): ETR's radial menu, slice "workers", the image field "İkon resmi" low in a
// 1024x543 window with Action / Procedure / Condition rows below it. The grid's own height must not depend on the rows it
// draws (its spacers once set a floor under it, so its rows spilled out of the frame over the form controls below).
const ETR = resolve(REPO, "..", "ETREconomy-MCEdge");
const label = "İkon resmi";
const project = copyProject(ETR, "etr");
const sampleGrid = (app: App) => app.eval<{ foreign: number; samples: number; fits: boolean; spill: number; grid: number[]; rect: number[] }>(`(() => {
  const pop = document.querySelector(".texpop"), g = pop.querySelector(".texgrid"), p = pop.getBoundingClientRect(), gr = g.getBoundingClientRect();
  let foreign = 0, samples = 0;
  for (let y = p.top + 3; y < p.bottom - 2; y += 8) for (let x = p.left + 3; x < p.right - 2; x += 16) { samples++; const e = document.elementFromPoint(x, y); if (!e || !pop.contains(e)) foreign++; }
  let spill = 0;
  for (const dy of [4, 20, 40]) for (let x = p.left + 8; x < p.right; x += 24) { const e = document.elementFromPoint(x, p.bottom + dy); if (p.bottom + dy < innerHeight && e && pop.contains(e)) spill++; }
  return { foreign, samples, fits: p.top >= 0 && p.bottom <= innerHeight && gr.bottom <= p.bottom + 1, spill, grid: [gr.top, gr.bottom].map(Math.round), rect: [p.top, p.bottom].map(Math.round) };
})()`);
for (const theme of ["dark", "light"] as const) {
  const app = await launchApp({ project, language: "tr", theme, width: 1024, height: 543 });
  try {
    await app.waitFor(`document.querySelector(".tile")`, 30000);
    await app.setValue(".findbar input", "main_wheel");
    await app.sleep(600);
    await app.click(".tile", "main_wheel", { double: true });
    await app.waitFor(`document.querySelector(".radialpreview canvas")`, 20000);
    await app.sleep(800);
    await app.eval(`[...document.querySelectorAll(".lrow")].find((r) => r.textContent.includes("workers")).click()`);
    await app.sleep(500);
    await app.eval(`(() => { const row = [...document.querySelectorAll(".frow")].find((r) => r.querySelector(":scope > label")?.textContent.includes(${JSON.stringify(label)})); row.scrollIntoView({ block: "end" }); row.querySelector(".texpicked").setAttribute("data-q362", ""); })()`);
    await app.sleep(300);
    await app.click("[data-q362]");
    await app.waitFor(`document.querySelectorAll(".texpop .texcell").length > 5`, 10000);
    // The layout used to flip between two states every few hundred ms: sample it over two seconds.
    for (let i = 0; i < 8; i++) {
      await app.sleep(250);
      if (i === 0) await app.shot(`${OUT}/etr-1024x543-${theme}.png`);
      const s = await sampleGrid(app);
      assert(s.foreign === 0, `etr ${theme}: ${s.foreign} of ${s.samples} sampled points of the popover show something else ${JSON.stringify(s)}`);
      assert(s.fits && s.spill === 0, `etr ${theme}: the grid ends within the popover and none of its cells show below it, which stays inside the window ${JSON.stringify(s)}`);
    }
    const m = await measure(app);
    assert(m.alpha === 1 && m.inside && m.adjacent && m.centreHit && m.cornersHit, `etr ${theme}: ${JSON.stringify(m)}`);
  } finally {
    await app.close();
  }
}
