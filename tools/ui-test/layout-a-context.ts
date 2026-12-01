/**
 * Q352 phase 2 (UI concept A, docs/plans/2026-11-27-ui-concept-a.md): the context bar replaces the editor tab row.
 * - No tab row and no separate Back button in the element editor; the first crumb (the section) is the way back.
 * - The bar is one 40 px row: breadcrumb (section / open element with its type); the open editors are in the left menu
 *   since Q357 (a named group), not in the bar, and a section view has no bar (its find bar carries the crumb).
 * - Screen reader and keyboard: the breadcrumb is a named navigation, the shown crumb has aria-current; the shown editor's
 *   entry in the left menu has aria-current, Shift+F10 opens its menu, Escape closes it and returns the focus.
 * - Nothing overflows at 1280x720 at 100 % and 150 % text, in en/tr and dark/light.
 * Screenshots go to design/352/phase2/ (UPDATE_EVIDENCE=1) or .ui-out/.
 *   node tools/ui-test/layout-a-context.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "../test-temp.ts";
import { assert, evidence, exampleProject, launchApp, REPO, type App } from "./cdp.ts";

const OUT = "design/352/phase2";
const overflow = (app: App) => app.eval<number>(`Math.max(0, document.documentElement.scrollWidth - innerWidth) + (() => { const b = document.querySelector(".ctxbar") ?? document.querySelector(".content .findbar"); return Math.max(0, b.scrollWidth - b.clientWidth); })()`);
const openTile = async (app: App, id: string) => {
  await app.eval(`[...document.querySelectorAll(".tile:not(.foldertile)")].find((e) => e.querySelector("code")?.textContent === ${JSON.stringify(id)}).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
  await app.waitFor(`document.querySelector(".ctxbar .here")?.dataset.tab?.endsWith("/${id}")`, 15000);
  await app.sleep(300);
};

let failed = false;
const fail = (tag: string, e: unknown) => ((failed = true), console.error(`FAIL ${tag}: ${(e as Error).message}`));

for (const lang of ["en", "tr"] as const) {
  const s = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
  for (const theme of ["dark", "light"] as const) {
    const tag = `${lang}-${theme}`;
    const app = await launchApp({ project: exampleProject(), userData: makeTempDir("mcedge-ui-data-"), language: lang, theme, width: 1280, height: 720 });
    try {
      await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);
      assert(await app.eval<boolean>(`!document.querySelector("[data-testid=open-editors]") && !document.querySelector(".content > .ctxbar")`), `${tag}: no open editors and no context bar before an editor opens (the grid's find bar carries + New and the path, Q357)`);
      await openTile(app, "ruby");

      // No tab row, no Back button, one 40 px bar.
      const bar = await app.eval<{ edtabs: boolean; backBtn: boolean; h: number; nav: string | null; crumbs: string[]; cur: string; open: string; expanded: string | null }>(`(() => {
        const bar = document.querySelector(".ctxbar");
        return { edtabs: !!document.querySelector(".edtabs, .edtab"), backBtn: [...document.querySelectorAll(".edhead .abtn")].some((b) => /Back to|\bdön/i.test(b.textContent + b.title)),
          h: Math.round(bar.getBoundingClientRect().height), nav: bar.querySelector("nav").getAttribute("aria-label"),
          crumbs: [...bar.querySelectorAll(".crumbs li")].map((li) => li.textContent.trim()), cur: bar.querySelector("[aria-current=page]").textContent.trim(),
          open: document.querySelector(".rail [data-testid=open-editors]").getAttribute("aria-label"), expanded: bar.querySelector("[data-testid=open-editors], .ctxopen") ? "in bar" : null };
      })()`);
      assert(!bar.edtabs && !bar.backBtn, `${tag}: no tab row, no Back button: ${JSON.stringify(bar)}`);
      assert(bar.h === 40, `${tag}: bar is 40 px (${bar.h})`);
      assert(bar.nav === s["ctx.where"], `${tag}: breadcrumb is a named navigation (${bar.nav})`);
      assert(bar.crumbs[0] === s["section.elements"] && bar.crumbs[1].includes("Ruby"), `${tag}: breadcrumb is section / element: ${bar.crumbs}`);
      assert(bar.cur.includes("Ruby"), `${tag}: the shown crumb carries aria-current (${bar.cur})`);
      const inMenu = s["ctx.openEditorsIn"].replace("{section}", s["section.elements"]).replace("{n}", "1");
      assert(bar.open === inMenu && bar.expanded === null, `${tag}: the open editor is in the left menu, not in the bar: ${bar.open}`);
      await app.shot(evidence(`${OUT}/context-bar-element-${tag}.png`));

      // Keyboard: the shown editor's entry is current; Shift+F10 opens its menu on the first command; Escape closes it and returns the focus.
      const ENTRY = `.rail .reshow[data-tab="element:item/ruby"]`;
      assert(await app.eval<boolean>(`document.querySelector('${ENTRY}').getAttribute("aria-current") === "true"`), `${tag}: the shown editor's entry is current`);
      await app.eval(`document.querySelector('${ENTRY}').focus()`);
      await app.key("F10", 8);
      await app.waitFor(`document.querySelector(".ctx [role=menuitem]")`);
      assert(await app.eval<boolean>(`document.activeElement?.getAttribute("role") === "menuitem" && document.activeElement.textContent.includes(${JSON.stringify(s["ctx.close"])})`), `${tag}: the menu opens on Close editor`);
      await app.key("ArrowDown");
      assert(await app.eval<boolean>(`document.activeElement?.textContent.includes(${JSON.stringify(s["ctx.saveClose"])})`), `${tag}: ArrowDown moves to Save and close`);
      await app.key("Escape");
      await app.waitFor(`!document.querySelector(".ctx [role=menuitem]")`);
      assert(await app.eval<boolean>(`document.activeElement === document.querySelector('${ENTRY}')`), `${tag}: Escape returns the focus to the entry`);

      // The section crumb is the way back: the list shows (its find bar carries the crumb, Q357), the editor stays open (Open editors (1)).
      await app.click(".ctxbar [data-crumb=section]");
      await app.waitFor(`document.querySelector(".tiles") && !document.querySelector(".ctxbar")`);
      assert(await app.eval<boolean>(`document.querySelector(".findbar [data-crumb=section]").getAttribute("aria-current") === "page" && document.querySelectorAll(".findbar .crumbs li:not(.ctxtrail)").length === 1`), `${tag}: the section crumb is current in the list`);
      assert((await app.eval<string>(`document.querySelector("[data-testid=open-editors]").getAttribute("aria-label")`)) === inMenu, `${tag}: the editor stays open`);
      assert((await overflow(app)) === 0, `${tag}: no overflow`);
      await app.shot(evidence(`${OUT}/context-bar-section-${tag}.png`));
      console.log(`PASS ${tag}`);
    } catch (e) {
      fail(tag, e);
      await app.shot("tools/ui-test/last-failure.png");
    } finally {
      await app.close();
    }
  }
}

// 150 % text at 1280x720.
{
  const userData = makeTempDir("mcedge-ui-data-");
  const project = exampleProject();
  writeFileSync(join(userData, "app-state.json"), JSON.stringify({ exportFolders: {}, recent: [{ dir: project, name: "UI test", openedAt: new Date().toISOString() }],
    preferences: { language: "en", theme: "dark", fontScale: 1.5, uiFont: "", codeFont: "", level: "java", mode: "advanced" } }));
  const app = await launchApp({ project, userData, width: 1280, height: 720 });
  try {
    await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);
    await openTile(app, "ruby");
    const o = await overflow(app);
    assert(o === 0, `150 %: no overflow (${o})`);
    await app.shot(evidence(`${OUT}/context-bar-element-en-dark-150.png`));
    console.log("PASS 150 %");
  } catch (e) {
    fail("150 %", e);
  } finally {
    await app.close();
  }
}
if (failed) process.exitCode = 1;
else console.log("PASS");
