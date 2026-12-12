/**
 * Q429: selectable looks and layout presets, both in Preferences > Appearance and kept across restarts.
 * - The Workbench (retro) look is the default; the modern look is a token set (colours, borders, shadows, radius, font) that
 *   works with the dark and the light colour mode: no wood texture, 1 px borders, rounded controls, a system sans font.
 * - Layouts: Default, Compact (smaller rows and controls) and Focus (left menu collapsed, panels closed when chosen).
 * - Choices are saved in app-state.json and still set after the app restarts; choosing the defaults removes them again.
 * - Modern text, accent and state colours keep 4.5:1 or better on its surfaces in both colour modes.
 * Screenshots (Workbench and modern x dark and light x en and tr, plus the layouts) go to design/429/.
 *   node tools/ui-test/themes-layouts.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir, removeTempDir } from "../test-temp.ts";
import { assert, copyProject, evidence, exampleProject, launchApp, REPO, type App } from "./cdp.ts";

const OUT = evidence("design/429");
const read = (lang: string) => JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
const lum = ([r, g, b]: number[]) => {
  const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a: number[], b: number[]) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const token = (app: App, name: string) => app.eval<number[]>(`(() => { const e = document.createElement("i"); e.style.color = "var(${name})"; document.body.append(e);
  const c = getComputedStyle(e).color.match(/[\\d.]+/g).slice(0, 3).map(Number); e.remove(); return c; })()`);
const css = (app: App, selector: string, prop: string) => app.eval<string>(`getComputedStyle(document.querySelector(${JSON.stringify(selector)}))[${JSON.stringify(prop)}]`);
const root = (app: App) => app.eval<{ theme: string; look: string; layout: string }>(`({ theme: document.documentElement.dataset.theme, look: document.documentElement.dataset.look, layout: document.documentElement.dataset.layout })`);
const saved = (app: App) => (JSON.parse(readFileSync(join(app.userData, "app-state.json"), "utf8")).preferences ?? {}) as Record<string, unknown>;
/** The whole window, also when the text zoom is not 100 %. */
const shot = (app: App, name: string) => app.shot(`${OUT}/${name}.png`);

const openPreferences = async (app: App, strings: Record<string, string>) => {
  await app.click(".menubar .menu", strings["menu.window"]);
  await app.click(".menulist button", strings["menu.preferences"]);
  await app.waitFor(`document.querySelector(".prefsdialog")`);
  await app.eval(`document.querySelector("[data-testid=pref-look]").scrollIntoView({ block: "center" })`);
};
const closePreferences = async (app: App) => {
  await app.key("Escape");
  await app.waitFor(`!document.querySelector(".prefsdialog")`);
};
const choose = async (app: App, testid: string, value: string) => {
  await app.setValue(`[data-testid=${testid}]`, value);
  await app.sleep(150);
};
const openRuby = async (app: App) => {
  await app.eval(`[...document.querySelectorAll(".tile:not(.foldertile)")].find((e) => e.querySelector("code")?.textContent === "ruby").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
  await app.waitFor(`document.querySelector(".ctxbar .here")`, 15000);
  await app.sleep(400);
};

const en = read("en");

// ---- behaviour: switch, persist, restart ----
{
  const project = copyProject(join(REPO, "examples", "hello"), "hello");
  // The folder is kept across the restart, so it is made here and removed at the end.
  const userData = makeTempDir("mcedge-ui-data-");
  let app = await launchApp({ project, userData, theme: "dark", width: 1280, height: 720 });
  try {
    // 1. Defaults: the Workbench look and the default layout.
    assert(JSON.stringify(await root(app)) === JSON.stringify({ theme: "dark", look: "workbench", layout: "default" }), `defaults: ${JSON.stringify(await root(app))}`);
    assert((await css(app, ".menubar", "backgroundImage")) !== "none", "Workbench: the menu bar has the plank texture");
    assert((await css(app, ".abtn", "borderRadius")) === "0px", "Workbench: square controls");
    // Border widths are device pixels (a window scaled by the display shows 1.6 px for 2 px), so they are compared with each other.
    const wbBorder = parseFloat(await css(app, ".menubar", "borderBottomWidth"));
    assert(wbBorder > 1, `Workbench: thick borders, got ${wbBorder}px`);
    const wbAccent = await token(app, "--accent");

    // 2. An open Agents panel and a wide left menu, so Focus has something to collapse and close.
    await app.click(".menubar .menu", en["menu.window"]);
    await app.click(".menulist button", en["panel.agents"]);
    await app.waitFor(`document.querySelector(".agentsdock")`);
    await app.click(".rtoggle");
    await app.waitFor(`document.querySelector(".rail.wide")`);

    // 3. Modern look in Preferences: the Theme row, with the colour mode next to it.
    await openPreferences(app, en);
    const options = await app.eval<string[]>(`[...document.querySelector("[data-testid=pref-look]").options].map((o) => o.value)`);
    assert(options.join() === "workbench,modern", `look options: ${options}`);
    const layouts = await app.eval<string[]>(`[...document.querySelector("[data-testid=pref-layout]").options].map((o) => o.value)`);
    assert(layouts.join() === "default,compact,focus", `layout options: ${layouts}`);
    await choose(app, "pref-look", "modern");
    await app.waitFor(`document.documentElement.dataset.look === "modern"`);
    assert((await css(app, ".menubar", "backgroundImage")) === "none", "modern: no plank texture");
    assert(Math.abs(parseFloat(await css(app, ".menubar", "borderBottomWidth")) * 2 - wbBorder) < 0.01, "modern: hairline borders, half the Workbench width");
    assert((await css(app, ".abtn", "borderRadius")) === "6px", "modern: rounded controls");
    assert((await css(app, "body", "fontFamily")).startsWith(`"Segoe UI Variable Text"`), `modern: system sans font, not ${await css(app, "body", "fontFamily")}`);
    assert((await css(app, ".tile", "clipPath")) === "none", "modern: no notched corners");
    const mAccent = await token(app, "--accent");
    assert(mAccent.join() !== wbAccent.join(), "modern: its own accent colour");
    assert(JSON.stringify(saved(app).look) === `"modern"`, `saved look: ${saved(app).look}`);

    // 4. Compact layout: smaller rows (the token and what uses it).
    const rowBefore = await app.eval<number>(`document.querySelector(".prefsdialog select").getBoundingClientRect().height`);
    await choose(app, "pref-layout", "compact");
    await app.waitFor(`document.documentElement.dataset.layout === "compact"`);
    const rowAfter = await app.eval<number>(`document.querySelector(".prefsdialog select").getBoundingClientRect().height`);
    assert(rowBefore === 28 && rowAfter === 24, `compact rows: ${rowBefore}px -> ${rowAfter}px`);
    assert(!!(await app.eval<boolean>(`!!document.querySelector(".agentsdock")`)) && !!(await app.eval<boolean>(`!!document.querySelector(".rail.wide")`)), "compact keeps the panel and the wide menu");

    // 5. Focus layout: the left menu collapses and the panel closes when it is chosen; both open again on demand.
    await choose(app, "pref-layout", "focus");
    await app.waitFor(`document.documentElement.dataset.layout === "focus"`);
    await app.waitFor(`!document.querySelector(".agentsdock") && !document.querySelector(".rail.wide")`);
    assert((await css(app, ".prefsdialog select", "height")) === "28px", "focus has the default row size again");
    await closePreferences(app);
    await app.click(".rtoggle");
    await app.waitFor(`document.querySelector(".rail.wide")`);
    await app.click(".rtoggle");
    await app.waitFor(`!document.querySelector(".rail.wide")`);

    // 6. Light colour mode: modern text, accent and state colours are readable on its surfaces.
    await openPreferences(app, en);
    for (const mode of ["dark", "light"] as const) {
      await choose(app, "pref-theme", mode);
      await app.waitFor(`document.documentElement.dataset.theme === ${JSON.stringify(mode)}`);
      const surfaces = [await token(app, "--bg"), await token(app, "--plank"), await token(app, "--surface"), await token(app, "--pop")];
      for (const name of ["--fg", "--fg-2", "--fg-3", "--accent", "--danger", "--ok", "--warn"]) {
        const c = await token(app, name);
        for (const s of surfaces) assert(ratio(c, s) >= 4.5, `modern ${mode}: ${name} on a surface is ${ratio(c, s).toFixed(2)}:1`);
      }
      assert(ratio(await token(app, "--accent-fg"), await token(app, "--accent")) >= 4.5, `modern ${mode}: text on the accent`);
      assert(ratio(await token(app, "--fg"), await token(app, "--plank-2")) >= 4.5, `modern ${mode}: text on a button`);
    }
    assert(JSON.stringify([saved(app).look, saved(app).layout, saved(app).theme]) === `["modern","focus","light"]`, `saved: ${JSON.stringify(saved(app))}`);
    await closePreferences(app);
  } finally { await app.close(); }

  // 7. Restart on the same data: look, layout and colour mode are back.
  app = await launchApp({ project, userData, width: 1280, height: 720 });
  try {
    assert(JSON.stringify(await root(app)) === JSON.stringify({ theme: "light", look: "modern", layout: "focus" }), `after restart: ${JSON.stringify(await root(app))}`);
    assert((await css(app, ".menubar", "backgroundImage")) === "none", "after restart: still modern");
    await openPreferences(app, en);
    const shown = await app.eval<string[]>(`["pref-look", "pref-layout", "pref-theme"].map((id) => document.querySelector("[data-testid=" + id + "]").value)`);
    assert(shown.join() === "modern,focus,light", `Preferences shows ${shown}`);

    // 8. Back to the defaults: nothing is left in the saved preferences.
    await choose(app, "pref-look", "workbench");
    await choose(app, "pref-layout", "default");
    await app.waitFor(`document.documentElement.dataset.look === "workbench" && document.documentElement.dataset.layout === "default"`);
    assert(!("look" in saved(app)) && !("layout" in saved(app)), `defaults are not stored: ${JSON.stringify(saved(app))}`);
    assert((await css(app, ".menubar", "backgroundImage")) !== "none", "Workbench is back");
  } finally { await app.close(); removeTempDir(userData); }
}

// ---- screenshots: look x colour mode x language, then the layouts ----
for (const lang of ["en", "tr"]) {
  const strings = read(lang);
  for (const look of ["workbench", "modern"] as const) {
    for (const theme of ["dark", "light"] as const) {
      const project = copyProject(join(REPO, "examples", "hello"), "hello");
      const app = await launchApp({ project, language: lang, theme, look, width: 1280, height: 720 });
      try {
        await app.sleep(500);
        await openRuby(app);
        await shot(app, `${look}-${theme}-${lang}-editor`);
        await openPreferences(app, strings);
        await app.eval(`document.querySelector("[data-testid=pref-look]").scrollIntoView({ block: "start" })`);
        await app.sleep(300);
        await shot(app, `${look}-${theme}-${lang}-preferences`);
      } finally { await app.close(); }
    }
  }
}
for (const layout of ["compact", "focus"] as const) {
  for (const theme of ["dark", "light"] as const) {
    const project = exampleProject();
    const app = await launchApp({ project, theme, look: "modern", layout, width: 1280, height: 720 });
    try {
      await app.sleep(500);
      await shot(app, `modern-${theme}-en-${layout}`);
    } finally { await app.close(); }
  }
}
console.log("PASS themes and layouts");
