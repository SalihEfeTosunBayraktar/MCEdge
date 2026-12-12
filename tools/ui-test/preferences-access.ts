/**
 * Q254: the preferences are reachable from the top bar, with real clicks and keys.
 * 1. Q352: no gear or theme button in the title bar. 2. Preferences is in the Window menu only (with Ctrl+,), not repeated in File.
 * 3. Ctrl+, opens Preferences anywhere; Help > Keyboard shortcuts lists it.
 * Screenshots in design/254/ (en/tr, dark/light).
 *   node tools/ui-test/preferences-access.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, launchApp, REPO, type App, evidence } from "./cdp.ts";

const OUT = evidence("design/254");
const CTRL = 2;
const open = `!!document.querySelector("[data-testid=pref-level]")`;
const closePrefs = async (app: App) => {
  await app.key("Escape");
  await app.waitFor(`!document.querySelector("[data-testid=pref-level]")`);
};

let failed = false;
for (const lang of ["en", "tr"]) {
  const strings = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
  for (const theme of ["dark", "light"] as const) {
    for (const withProject of [true, false]) {
      const app = await launchApp({ project: withProject ? exampleProject() : undefined, theme, language: lang });
      const tag = `${lang}-${theme}-${withProject ? "project" : "welcome"}`;
      try {
        // The language loads after the first paint: wait until the menu bar carries this language's names.
        await app.waitFor(`[...document.querySelectorAll(".menubar .menu")].some((b) => b.textContent === ${JSON.stringify(strings["menu.file"])})`);
        // 1. Q352: the title bar has no gear and no theme button; Preferences lives in the Window menu only (with Ctrl+,).
        assert(await app.eval<boolean>(`!document.querySelector("[data-testid=top-preferences], .prefsbtn, .themebtn")`), `${tag}: no gear or theme button in the title bar`);
        await app.shot(`${OUT}/header-${tag}.png`);
        const itemIn = (menu: string) => `[...document.querySelectorAll(".menulist button")].find((b) => b.textContent.includes(${JSON.stringify(strings["menu.preferences"])}))?.textContent ?? null`;
        await app.click(".menubar .menu", strings["menu.file"]);
        assert((await app.eval<string | null>(itemIn("file"))) === null, `${tag}: File menu no longer repeats Preferences`);
        await app.key("Escape");
        await app.click(".menubar .menu", strings["menu.window"]);
        const item = await app.eval<string | null>(itemIn("window"));
        assert(item?.includes("Ctrl+,"), `${tag}: Window menu lists Preferences with Ctrl+, (${item})`);
        await app.shot(`${OUT}/window-menu-${tag}.png`);
        await app.click(".menulist button", strings["menu.preferences"]);
        await app.waitFor(open);
        if (withProject) await app.shot(`${OUT}/dialog-${lang}-${theme}.png`);
        await closePrefs(app);

        // 3. Ctrl+, and the shortcut list.
        await app.key(",", CTRL);
        await app.waitFor(open);
        await closePrefs(app);
        await app.click(".menubar .menu", strings["menu.help"]);
        await app.click(".menulist button", strings["menu.shortcuts"]);
        await app.waitFor(`document.body.textContent.includes(${JSON.stringify(strings["keys.preferences"])})`);
        await app.key("Escape");
        console.log(`PASS ${tag}`);
      } catch (e) {
        failed = true;
        console.error(`FAIL ${tag}: ${(e as Error).message}`);
      } finally {
        await app.close();
      }
    }
  }
}
if (failed) process.exit(1);
console.log("PASS preferences-access");
