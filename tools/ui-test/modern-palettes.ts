/**
 * Q432: accent colour choices of the modern look, one per colour mode, in Preferences > Appearance.
 * - The swatch row shows only under the Modern look; one swatch is selected; blue (the default) is never stored.
 * - The accent is kept separately for dark and light and survives a restart; the Workbench look ignores it.
 * - Every palette keeps 4.5:1: accent text on each surface (also on the selected-row tint), text on the accent and on its hover shade.
 *   (The blue default keeps its Q429 accent as shipped, so its selected-row tint is not part of the check.)
 * Screenshots (modern dark and light x en and tr, a few accents) go to design/432/.
 *   node tools/ui-test/modern-palettes.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir, removeTempDir } from "../test-temp.ts";
import { assert, copyProject, evidence, launchApp, REPO, type App } from "./cdp.ts";

const OUT = evidence("design/432");
const read = (lang: string) => JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
const ACCENTS = ["blue", "teal", "violet", "amber", "rose"];
const lum = ([r, g, b]: number[]) => {
  const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a: number[], b: number[]) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** A token as r,g,b,a (alpha 1 unless the token is translucent). */
const token = (app: App, name: string) => app.eval<number[]>(`(() => { const e = document.createElement("i"); e.style.color = "var(${name})"; document.body.append(e);
  const c = getComputedStyle(e).color.match(/[\\d.]+/g).map(Number); e.remove(); return c.length < 4 ? [...c, 1] : c; })()`);
const over = (tint: number[], base: number[]) => [0, 1, 2].map((i) => tint[i] * tint[3] + base[i] * (1 - tint[3]));
const root = (app: App) => app.eval<{ theme: string; look: string; accent: string }>(`({ theme: document.documentElement.dataset.theme, look: document.documentElement.dataset.look, accent: document.documentElement.dataset.accent })`);
const saved = (app: App) => (JSON.parse(readFileSync(join(app.userData, "app-state.json"), "utf8")).preferences ?? {}) as Record<string, unknown>;
const swatches = (app: App) => app.eval<{ id: string; on: boolean }[]>(`[...document.querySelectorAll("[data-testid=pref-accent] [role=radio]")].map((b) => ({ id: b.dataset.accentId, on: b.getAttribute("aria-checked") === "true" }))`);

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
const pick = async (app: App, id: string) => {
  await app.click(`[data-testid=pref-accent] [data-accent-id=${id}]`);
  await app.waitFor(`document.documentElement.dataset.accent === ${JSON.stringify(id)}`);
};
const setTheme = async (app: App, mode: string) => {
  await app.setValue("[data-testid=pref-theme]", mode);
  await app.waitFor(`document.documentElement.dataset.theme === ${JSON.stringify(mode)}`);
};

const en = read("en");
const project = copyProject(join(REPO, "examples", "hello"), "hello");
const userData = makeTempDir("mcedge-ui-data-");
let app = await launchApp({ project, userData, theme: "dark", width: 1280, height: 720 });
try {
  // 1. The Workbench look has no swatch row.
  await openPreferences(app, en);
  assert(!(await app.eval<boolean>(`!!document.querySelector("[data-testid=pref-accent]")`)), "Workbench: no accent row");
  const wbAccent = await token(app, "--accent");

  // 2. Modern: five swatches, blue selected, one selected state.
  await app.setValue("[data-testid=pref-look]", "modern");
  await app.waitFor(`document.querySelector("[data-testid=pref-accent]")`);
  let row = await swatches(app);
  assert(row.map((s) => s.id).join() === ACCENTS.join(), `swatches: ${row.map((s) => s.id)}`);
  assert(row.filter((s) => s.on).map((s) => s.id).join() === "blue", `selected: ${JSON.stringify(row)}`);
  assert((await root(app)).accent === "blue", "default accent is blue");

  // 3. Every palette, both colour modes: tokens change and keep 4.5:1.
  for (const mode of ["dark", "light"] as const) {
    await setTheme(app, mode);
    const surfaces = [await token(app, "--bg"), await token(app, "--plank"), await token(app, "--surface"), await token(app, "--pop")].map((c) => c.slice(0, 3));
    const seen = new Set<string>();
    for (const id of ACCENTS) {
      await pick(app, id);
      const accent = await token(app, "--accent");
      seen.add(accent.join());
      assert(ratio(await token(app, "--accent-fg"), accent) >= 4.5, `${mode} ${id}: text on the accent ${ratio(await token(app, "--accent-fg"), accent).toFixed(2)}:1`);
      assert(ratio(await token(app, "--accent-fg"), await token(app, "--accent-2")) >= 4.5, `${mode} ${id}: text on the accent hover shade`);
      for (const s of surfaces) {
        assert(ratio(accent, s) >= 4.5, `${mode} ${id}: accent on a surface ${ratio(accent, s).toFixed(2)}:1`);
        if (id !== "blue") for (const tint of ["--sel", "--sel-strong"]) assert(ratio(accent, over(await token(app, tint), s)) >= 4.5, `${mode} ${id}: accent on ${tint}`);
      }
      for (const name of ["--fg", "--fg-2", "--fg-3", "--danger", "--ok", "--warn"]) for (const s of surfaces) assert(ratio(await token(app, name), s) >= 4.5, `${mode} ${id}: ${name}`);
      row = await swatches(app);
      assert(row.filter((s) => s.on).map((s) => s.id).join() === id, `selected after ${id}: ${JSON.stringify(row)}`);
    }
    assert(seen.size === ACCENTS.length, `${mode}: five different accents, got ${seen.size}`);
    await pick(app, "blue");
  }
  assert(!("accentDark" in saved(app)) && !("accentLight" in saved(app)), `blue is not stored: ${JSON.stringify(saved(app))}`);

  // 4. Separate per mode: teal in dark, violet in light; each mode keeps its own.
  await setTheme(app, "dark");
  await pick(app, "teal");
  await setTheme(app, "light");
  assert((await root(app)).accent === "blue", "light is still blue while dark is teal");
  await pick(app, "violet");
  await setTheme(app, "dark");
  await app.waitFor(`document.documentElement.dataset.accent === "teal"`);
  assert((await swatches(app)).find((s) => s.on)?.id === "teal", "dark shows teal selected");
  assert(saved(app).accentDark === "teal" && saved(app).accentLight === "violet", `saved: ${JSON.stringify(saved(app))}`);
  await closePreferences(app);
} finally { await app.close(); }

// 5. Restart on the same data: both choices are back, and the Workbench look ignores them.
app = await launchApp({ project, userData, width: 1280, height: 720 });
try {
  assert(JSON.stringify(await root(app)) === JSON.stringify({ theme: "dark", look: "modern", accent: "teal" }), `after restart: ${JSON.stringify(await root(app))}`);
  await openPreferences(app, en);
  await setTheme(app, "light");
  assert((await root(app)).accent === "violet", "after restart: light is violet");
  const violet = await token(app, "--accent");
  await app.setValue("[data-testid=pref-look]", "workbench");
  await app.waitFor(`document.documentElement.dataset.look === "workbench"`);
  assert((await token(app, "--accent")).join() !== violet.join(), "Workbench look: its own accent, not the modern choice");
  assert(!(await app.eval<boolean>(`!!document.querySelector("[data-testid=pref-accent]")`)), "Workbench: the accent row is gone again");
  await closePreferences(app);
} finally { await app.close(); removeTempDir(userData); }

// 6. Screenshots: modern x dark and light x en and tr, blue and two other accents.
const shots: [string, string][] = [["dark", "teal"], ["dark", "rose"], ["light", "violet"], ["light", "amber"], ["dark", "blue"], ["light", "blue"]];
for (const lang of ["en", "tr"]) {
  const strings = read(lang);
  for (const [theme, accent] of shots) {
    const app = await launchApp({ project: copyProject(join(REPO, "examples", "hello"), "hello"), language: lang, theme: theme as "dark" | "light", look: "modern", width: 1280, height: 720 });
    try {
      await app.sleep(500);
      await openPreferences(app, strings);
      await pick(app, accent);
      await app.eval(`document.querySelector("[data-testid=pref-accent]").scrollIntoView({ block: "center" })`);
      await app.sleep(300);
      await app.shot(`${OUT}/modern-${theme}-${lang}-${accent}-preferences.png`);
      await closePreferences(app);
      await app.eval(`[...document.querySelectorAll(".tile:not(.foldertile)")].find((e) => e.querySelector("code")?.textContent === "ruby")?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
      await app.waitFor(`document.querySelector(".ctxbar .here")`, 15000);
      await app.sleep(400);
      await app.shot(`${OUT}/modern-${theme}-${lang}-${accent}-editor.png`);
    } finally { await app.close(); }
  }
}
console.log("PASS modern palettes");
