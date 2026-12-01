/**
 * Q352 phase 1 (UI concept A, docs/plans/2026-11-27-ui-concept-a.md): the app shell and the collapsible left menu.
 * - Collapsed (the default): icons only, every section's name is its tooltip and still its accessible name; expanded: the names show.
 * - The toggle button and Ctrl+\ both flip it; Ctrl+\ waits while a dialog is open; Window > "Collapse / expand left menu" lists the key.
 * - The state is kept (a reload, and a restart with the same user data) in the stored flag "rail.wide".
 * - No gear or theme button in the title bar, Preferences in one menu only (Window), one labelled Run split button.
 * - No horizontal overflow at 1280x720, at 100 % and 150 % text, in both states.
 * Screenshots (en/tr, dark/light, expanded/collapsed) go to design/352/phase1/ (UPDATE_EVIDENCE=1) or .ui-out/.
 *   node tools/ui-test/layout-a-shell.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "../test-temp.ts";
import { assert, exampleProject, launchApp, REPO, type App } from "./cdp.ts";

const OUT = "design/352/phase1";
const CTRL = 2;
const SECTIONS = ["elements", "resources", "tags", "variables", "localization", "git", "settings"];
const wide = (app: App) => app.eval<boolean>(`document.querySelector(".rail").classList.contains("wide")`);
const railWidth = (app: App) => app.eval<number>(`Math.round(document.querySelector(".rail").getBoundingClientRect().width)`);
const stored = (app: App) => app.eval<string | null>(`localStorage.getItem("mcedge.ui.rail.wide")`);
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

      // Collapsed by default: icons only, the names are tooltips and accessible names.
      assert(!(await wide(app)) && (await stored(app)) === null, `${tag}: starts collapsed, nothing stored`);
      const collapsedWidth = await railWidth(app);
      assert(collapsedWidth <= 40, `${tag}: collapsed rail is narrow (${collapsedWidth})`);
      const tabs = await app.eval<{ section: string; title: string; name: string; labelW: number }[]>(`[...document.querySelectorAll(".rail .rtab")].map((b) => ({ section: b.dataset.section, title: b.title, name: b.textContent.trim(), labelW: Math.round(b.querySelector(".rlabel").getBoundingClientRect().width) }))`);
      assert(tabs.length === SECTIONS.length, `${tag}: all sections are in the rail: ${tabs.map((x) => x.section)}`);
      for (const x of tabs) assert(x.title === strings[`section.${x.section}`] && x.name === x.title && x.labelW <= 1, `${tag}: ${x.section} has the tooltip and screen-reader name when collapsed: ${JSON.stringify(x)}`);
      const toggle = await app.eval<{ expanded: string; label: string; title: string; keys: string }>(`(() => { const b = document.querySelector(".rtoggle"); return { expanded: b.getAttribute("aria-expanded"), label: b.getAttribute("aria-label"), title: b.title, keys: b.getAttribute("aria-keyshortcuts") }; })()`);
      assert(toggle.expanded === "false" && toggle.label === strings["rail.expand"] && toggle.title.includes("Ctrl+\\") && toggle.keys === "Control+Backslash", `${tag}: toggle is named and shows the key: ${JSON.stringify(toggle)}`);
      assert((await overflow(app)) === 0, `${tag}: no overflow, collapsed`);
      await app.shot(`${OUT}/shell-collapsed-${tag}.png`);

      // The button expands it; the names show and fit.
      await app.click(".rtoggle");
      assert((await wide(app)) && (await stored(app)) === "1", `${tag}: the button expands and stores it`);
      assert((await railWidth(app)) > collapsedWidth + 60, `${tag}: expanded rail is wider`);
      const cut = await app.eval<string[]>(`[...document.querySelectorAll(".rail .rtab")].filter((b) => b.scrollWidth > b.clientWidth).map((b) => b.title)`);
      assert(cut.length === 0 && (await overflow(app)) === 0, `${tag}: expanded names fit: ${cut}`);
      assert(await app.eval<boolean>(`document.querySelector(".rtoggle").getAttribute("aria-expanded") === "true" && document.querySelector(".rtoggle").getAttribute("aria-label") === ${JSON.stringify(strings["rail.collapse"])}`), `${tag}: toggle reports expanded`);
      await app.shot(`${OUT}/shell-expanded-${tag}.png`);

      // Ctrl+\ flips it both ways, from the element grid and from another section.
      await app.eval(`document.activeElement?.blur()`);
      await app.key("\\", CTRL);
      await app.waitFor(`!document.querySelector(".rail").classList.contains("wide")`);
      assert((await stored(app)) === "0", `${tag}: Ctrl+\\ collapses and stores it`);
      await app.click(".rtab", strings["section.resources"]);
      await app.key("\\", CTRL);
      await app.waitFor(`document.querySelector(".rail").classList.contains("wide")`);
      await app.click(".rtab", strings["section.elements"]);

      // Ctrl+\ waits while a dialog is open.
      await app.key(",", CTRL);
      await app.waitFor(`document.querySelector(".prefsdialog")`);
      await app.key("\\", CTRL);
      assert(await wide(app), `${tag}: Ctrl+\\ does nothing behind a dialog`);
      await app.key("Escape");
      await app.waitFor(`!document.querySelector(".prefsdialog")`);

      // Window menu: Preferences once (not in File), the theme switch and the menu toggle with its key.
      await app.click(".menubar .menu", strings["menu.file"]);
      assert(await app.eval<boolean>(`![...document.querySelectorAll(".menulist button")].some((b) => b.textContent.includes(${JSON.stringify(strings["menu.preferences"])}))`), `${tag}: File has no Preferences`);
      await app.key("Escape");
      await app.click(".menubar .menu", strings["menu.window"]);
      const items = await app.eval<string[]>(`[...document.querySelectorAll(".menulist button")].map((b) => b.textContent)`);
      assert(items.some((l) => l.includes(strings["menu.preferences"]) && l.includes("Ctrl+,")) && items.some((l) => l.includes(strings["top.theme"]))
        && items.some((l) => l.includes(strings["menu.toggleRail"]) && l.includes("Ctrl+\\")), `${tag}: Window menu: ${items.join(" | ")}`);
      await app.click(".menulist button", strings["menu.toggleRail"]);
      await app.waitFor(`!document.querySelector(".rail").classList.contains("wide")`);
      await app.click(".rtoggle");

      // Kept across a reload and across a restart.
      await app.eval(`location.reload()`);
      await app.waitFor(`document.querySelector(".welcome")`);
      await app.click(".grid tbody tr", "Hello MCEdge", { double: true });
      await ready(app);
      assert(await wide(app), `${tag}: expanded state survives a reload`);
      await app.close();
      app = await launchApp({ project, userData, language: lang, theme, width: 1280, height: 720 });
      await ready(app);
      assert(await wide(app), `${tag}: expanded state survives a restart`);
      await app.key("\\", CTRL);
      await app.waitFor(`!document.querySelector(".rail").classList.contains("wide")`);
      await app.close();
      app = await launchApp({ project, userData, language: lang, theme, width: 1280, height: 720 });
      await ready(app);
      assert(!(await wide(app)), `${tag}: collapsed state survives a restart`);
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

// 150 % text at 1280x720: both states fit.
{
  const userData = makeTempDir("mcedge-ui-data-");
  const project = exampleProject();
  writeFileSync(join(userData, "app-state.json"), JSON.stringify({ exportFolders: {}, recent: [{ dir: project, name: "UI test", openedAt: new Date().toISOString() }],
    preferences: { language: "en", theme: "dark", fontScale: 1.5, uiFont: "", codeFont: "", level: "java", mode: "advanced" } }));
  const app = await launchApp({ project, userData, width: 1280, height: 720 });
  try {
    await ready(app);
    for (const state of ["collapsed", "expanded"]) {
      if ((state === "expanded") !== (await wide(app))) await app.click(".rtoggle");
      const o = await overflow(app);
      const bar = await app.eval<boolean>(`(() => { const b = document.querySelector(".menubar"); return b.scrollWidth <= b.clientWidth + 1; })()`);
      assert(o === 0 && bar, `150 %, ${state}: no overflow (${o}, menu bar fits: ${bar})`);
      await app.shot(`${OUT}/shell-${state}-en-dark-150.png`);
    }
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
