/**
 * Q352 phase 1 (UI concept A, docs/plans/2026-11-27-ui-concept-a.md): the app shell and the icons-only left menu.
 * - The rail is icons only: every section's name is its tooltip and still its accessible name; there is no expand toggle (Q476).
 * - No gear or theme button in the title bar, Preferences in one menu only (Window), one labelled Run split button.
 * - No horizontal overflow at 1280x720, at 100 % and 150 % text.
 * Screenshots (en/tr, dark/light) go to design/352/phase1/ (UPDATE_EVIDENCE=1) or .ui-out/.
 *   node tools/ui-test/layout-a-shell.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "../test-temp.ts";
import { assert, exampleProject, launchApp, REPO, type App } from "./cdp.ts";

const OUT = "design/352/phase1";
const SECTIONS = ["elements", "resources", "tags", "variables", "localization", "git", "settings"];
const railWidth = (app: App) => app.eval<number>(`Math.round(document.querySelector(".rail").getBoundingClientRect().width)`);
const overflow = (app: App) => app.eval<number>(`Math.max(0, document.documentElement.scrollWidth - innerWidth) + Math.max(0, document.querySelector(".rail").scrollWidth - document.querySelector(".rail").clientWidth)`);
const ready = (app: App) => app.waitFor(`document.querySelectorAll(".tile").length > 1 && document.querySelector(".rail")`);

let failed = false;
for (const lang of ["en", "tr"] as const) {
  const strings = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
  for (const theme of ["dark", "light"] as const) {
    const tag = `${lang}-${theme}`;
    const userData = makeTempDir("mcedge-ui-data-");
    const project = exampleProject();
    let app = await launchApp({ project, userData, language: lang, theme, width: 1280, height: 720 });
    try {
      await ready(app);
      // Title bar: no gear, no theme button, one labelled Run button with an arrow.
      assert(await app.eval<boolean>(`!document.querySelector(".prefsbtn, .themebtn, .tbtn")`), `${tag}: no gear, theme or icon buttons in the title bar`);
      const run = await app.eval<{ text: string; arrow: string }>(`({ text: document.querySelector("[data-testid=top-run]").textContent, arrow: document.querySelector("[data-testid=top-run-more]").getAttribute("aria-label") })`);
      assert(run.text === strings["top.runLabel"] && run.arrow === strings["top.runMore"], `${tag}: labelled Run split button: ${JSON.stringify(run)}`);

      // Icons only: the names are tooltips and accessible names, and there is no expand toggle.
      const railW = await railWidth(app);
      assert(railW <= 40, `${tag}: rail is narrow (${railW})`);
      assert(await app.eval<boolean>(`!document.querySelector(".rtoggle")`), `${tag}: no expand toggle`);
      const tabs = await app.eval<{ section: string; title: string; name: string; labelW: number }[]>(`[...document.querySelectorAll(".rail .rtab")].map((b) => ({ section: b.dataset.section, title: b.title, name: b.textContent.trim(), labelW: Math.round(b.querySelector(".rlabel").getBoundingClientRect().width) }))`);
      assert(tabs.length === SECTIONS.length, `${tag}: all sections are in the rail: ${tabs.map((x) => x.section)}`);
      for (const x of tabs) assert(x.title === strings[`section.${x.section}`] && x.name === x.title && x.labelW <= 1, `${tag}: ${x.section} has the tooltip and screen-reader name: ${JSON.stringify(x)}`);
      assert((await overflow(app)) === 0, `${tag}: no overflow`);
      await app.shot(`${OUT}/shell-${tag}.png`);

      // Window menu: Preferences once (not in File), and the theme switch.
      await app.click(".menubar .menu", strings["menu.file"]);
      assert(await app.eval<boolean>(`![...document.querySelectorAll(".menulist button")].some((b) => b.textContent.includes(${JSON.stringify(strings["menu.preferences"])}))`), `${tag}: File has no Preferences`);
      await app.key("Escape");
      await app.click(".menubar .menu", strings["menu.window"]);
      const items = await app.eval<string[]>(`[...document.querySelectorAll(".menulist button")].map((b) => b.textContent)`);
      assert(items.some((l) => l.includes(strings["menu.preferences"]) && l.includes("Ctrl+,")) && items.some((l) => l.includes(strings["top.theme"])), `${tag}: Window menu: ${items.join(" | ")}`);
      await app.key("Escape");
      console.log(`PASS ${tag}`);
    } catch (e) {
      failed = true;
      console.error(`FAIL ${tag}: ${(e as Error).message}`);
      await app.shot("tools/ui-test/last-failure.png").catch(() => {});
    } finally {
      await app.close();
    }
  }
}

// 150 % text at 1280x720: the rail fits.
{
  const userData = makeTempDir("mcedge-ui-data-");
  const project = exampleProject();
  writeFileSync(join(userData, "app-state.json"), JSON.stringify({ exportFolders: {}, recent: [{ dir: project, name: "UI test", openedAt: new Date().toISOString() }],
    preferences: { language: "en", theme: "dark", fontScale: 1.5, uiFont: "", codeFont: "", level: "java", mode: "advanced" } }));
  const app = await launchApp({ project, userData, width: 1280, height: 720 });
  try {
    await ready(app);
    const o = await overflow(app);
    const bar = await app.eval<boolean>(`(() => { const b = document.querySelector(".menubar"); return b.scrollWidth <= b.clientWidth + 1; })()`);
    assert(o === 0 && bar, `150 %: no overflow (${o}, menu bar fits: ${bar})`);
    await app.shot(`${OUT}/shell-en-dark-150.png`);
    console.log("PASS 150 %");
  } catch (e) {
    failed = true;
    console.error(`FAIL 150 %: ${(e as Error).message}`);
  } finally {
    await app.close();
  }
}
if (failed) process.exitCode = 1;
else console.log("PASS");
