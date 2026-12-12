/**
 * Q357: the open editors moved to the left menu, and a section view's + New (main action) and crumbs joined its find bar.
 * - A section view has no context bar: the find bar is the first row (y=34, 40 px) and starts with the main action, then
 *   the crumb (section / the grid's path), then the search; nothing overflows.
 * - An editor keeps its 40 px context bar (crumbs and its own actions) without an "Open editors" button.
 * - The open editors are a named group in the left menu: icon only with the name as tooltip when the menu is collapsed,
 *   icon and name when it is expanded (the menu does not get wider); the shown one is marked; a click shows it, the
 *   right-click menu closes it.
 * en/tr x dark/light, menu collapsed and expanded, at 1280x720; then 150 % text. Screenshots: design/357/.
 *   node tools/ui-test/layout-q357.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { makeTempDir } from "../test-temp.ts";
import { assert, evidence, exampleProject, launchApp, REPO, type App } from "./cdp.ts";

const OUT = "design/357";
/** Clips the whole window: a plain screenshot of a zoomed window shows only its top-left corner. */
const shot = async (app: App, name: string) => {
  const r = await app.cdp("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 1280, height: 720, scale: 1 } });
  const path = resolve(REPO, evidence(`${OUT}/${name}.png`));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, Buffer.from(r.data, "base64"));
};
const wide = (app: App) => app.eval<boolean>(`document.querySelector(".rail").classList.contains("wide")`);
const setMenu = async (app: App, expanded: boolean) => {
  if ((await wide(app)) !== expanded) await app.click(".rtoggle");
  await app.waitFor(`document.querySelector(".rail").classList.contains("wide") === ${expanded}`);
  await app.sleep(200);
};
const section = async (app: App, id: string) => {
  await app.click(`.rtab[data-section=${id}]`);
  await app.waitFor(`document.querySelector(".rtab[data-section=${id}]").classList.contains("on") && document.querySelector(".content .findbar")`);
  await app.sleep(300);
};
const openTile = async (app: App, id: string) => {
  await app.eval(`[...document.querySelectorAll(".tile:not(.foldertile)")].find((e) => e.querySelector("code")?.textContent === ${JSON.stringify(id)}).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
  await app.waitFor(`document.querySelector(".ctxbar .here")?.dataset.tab?.endsWith("/${id}")`, 15000);
  await app.sleep(300);
};
/** The first row of a section view: what it is, where it sits, and the order of its first controls. */
const firstRow = (app: App) => app.eval<{ ctxbar: boolean; top: number; h: number; lead: string; crumb: string; current: string | null; trail: string;
  order: boolean; overflow: number; nav: string | null }>(`(() => {
  const bar = document.querySelector(".content .findbar"), r = bar.getBoundingClientRect();
  const lead = bar.querySelector(".ctxlead .abtn"), nav = bar.querySelector(".fcrumbs"), search = bar.querySelector(".search");
  const crumb = nav?.querySelector("[data-crumb=section]");
  return { ctxbar: !!document.querySelector(".content > .ctxbar"), top: Math.round(r.top), h: Math.round(r.height),
    lead: lead?.textContent.trim() ?? "", crumb: crumb?.textContent ?? "", current: crumb?.getAttribute("aria-current") ?? null,
    trail: nav?.querySelector(".ctxtrail")?.textContent ?? "", nav: nav?.getAttribute("aria-label") ?? null,
    order: !!lead && !!nav && lead.getBoundingClientRect().right <= nav.getBoundingClientRect().left && nav.getBoundingClientRect().right <= search.getBoundingClientRect().left,
    overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth) + Math.max(0, bar.scrollWidth - bar.clientWidth) };
})()`);
const editors = (app: App) => app.eval<{ label: string | null; keys: string[]; current: string | null; titles: string[]; names: number[] }>(`(() => {
  const g = document.querySelector(".rail [data-testid=open-editors]");
  return { label: g?.getAttribute("aria-label") ?? null, keys: [...(g?.querySelectorAll(".reshow") ?? [])].map((b) => b.dataset.tab),
    current: g?.querySelector(".reshow[aria-current=true]")?.dataset.tab ?? null, titles: [...(g?.querySelectorAll(".reshow") ?? [])].map((b) => b.title),
    names: [...(g?.querySelectorAll(".reshow .etname") ?? [])].map((n) => Math.round(n.getBoundingClientRect().width)) };
})()`);

let failed = false;
const fail = (tag: string, e: unknown) => ((failed = true), console.error(`FAIL ${tag}: ${(e as Error).message}`));

for (const lang of ["en", "tr"] as const) {
  const s = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
  for (const theme of ["dark", "light"] as const) {
    for (const menu of ["collapsed", "expanded"] as const) {
      const tag = `${lang}-${theme}-${menu}`;
      const app = await launchApp({ project: exampleProject(), userData: makeTempDir("mcedge-ui-data-"), language: lang, theme, width: 1280, height: 720 });
      try {
        await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);
        await setMenu(app, menu === "expanded");
        const railWidth = await app.eval<number>(`Math.round(document.querySelector(".rail").getBoundingClientRect().width)`);

        // The grid: + New, the crumb with the project path, then the search, in one 40 px row at the top.
        const grid = await firstRow(app);
        assert(!grid.ctxbar, `${tag}: the grid has no context bar`);
        assert(grid.top === 34 && grid.h === 40, `${tag}: the find bar is the first row (y=${grid.top}, h=${grid.h})`);
        assert(grid.lead === s["action.new"], `${tag}: + New starts the row (${grid.lead})`);
        assert(grid.crumb === s["section.elements"] && grid.current === "page" && grid.nav === s["ctx.where"], `${tag}: the crumb names the section: ${JSON.stringify(grid)}`);
        assert(grid.trail.includes("hellomcedge"), `${tag}: the path follows the section crumb (${grid.trail})`);
        assert(grid.order, `${tag}: New, crumb and search in that order`);
        assert(grid.overflow === 0, `${tag}: no overflow in the grid's row (${grid.overflow})`);
        assert(!(await app.eval<boolean>(`!!document.querySelector(".rail [data-testid=open-editors]")`)), `${tag}: no open editors group before an editor opens`);
        await shot(app, `grid-${tag}`);

        // Other sections keep the same row: main action, crumb, search.
        for (const [id, action] of [["tags", s["tags.add"]], ["resources", s["resources.create"]]] as const) {
          await section(app, id);
          const row = await firstRow(app);
          assert(!row.ctxbar && row.top === 34 && row.lead === action && row.crumb === s[`section.${id}`] && row.order && row.overflow === 0, `${tag}: ${id} row: ${JSON.stringify(row)}`);
        }
        await shot(app, `resources-${tag}`);
        await section(app, "elements");

        // An editor: the context bar stays (crumbs), without an Open editors button; the editors are in the left menu.
        await openTile(app, "ruby");
        await openTile(app, "ruby_apple").catch(async () => {
          await app.click(".ctxbar [data-crumb=section]");
          await app.waitFor(`document.querySelector(".tiles")`);
          await openTile(app, "ruby_apple");
        });
        const bar = await app.eval<{ top: number; h: number; button: boolean }>(`(() => { const b = document.querySelector(".content > .ctxbar"), r = b.getBoundingClientRect();
          return { top: Math.round(r.top), h: Math.round(r.height), button: !!b.querySelector("[data-testid=open-editors], .ctxopen") }; })()`);
        assert(bar.top === 34 && bar.h === 40 && !bar.button, `${tag}: editor context bar without Open editors: ${JSON.stringify(bar)}`);
        const ed = await editors(app);
        assert(ed.label === s["ctx.openEditorsIn"].replace("{section}", s["section.elements"]).replace("{n}", "2"), `${tag}: the group is named with its section and count (${ed.label})`);
        assert(JSON.stringify(ed.keys) === JSON.stringify(["element:item/ruby", "element:item/ruby_apple"]) && ed.current === "element:item/ruby_apple", `${tag}: entries and the shown one: ${JSON.stringify(ed)}`);
        assert(ed.titles[0] === "Ruby", `${tag}: the entry's tooltip is its name (${ed.titles[0]})`);
        if (menu === "collapsed") assert(ed.names.every((w) => w <= 1), `${tag}: collapsed, entries are icons only (${ed.names})`);
        else assert(ed.names.every((w) => w > 20), `${tag}: expanded, entries show their names (${ed.names})`);
        const after = await app.eval<number>(`Math.round(document.querySelector(".rail").getBoundingClientRect().width)`);
        assert(after === railWidth, `${tag}: the open editors do not widen the left menu (${railWidth} -> ${after})`);
        await shot(app, `editor-${tag}`);

        // A click on an entry shows it; the right-click menu closes it.
        await app.click(`.rail .reshow[data-tab="element:item/ruby"]`);
        await app.waitFor(`document.querySelector(".ctxbar .here")?.dataset.tab === "element:item/ruby"`);
        assert((await editors(app)).current === "element:item/ruby", `${tag}: the clicked entry is shown and marked`);
        await app.click(`.rail .reshow[data-tab="element:item/ruby_apple"]`, undefined, { button: "right" });
        await app.waitFor(`document.querySelector(".ctx")`);
        await shot(app, `editor-menu-${tag}`);
        await app.click(".ctx button", s["ctx.close"]);
        await app.waitFor(`document.querySelectorAll(".rail .reshow").length === 1`);
        assert(await app.eval<boolean>(`document.querySelector(".ctxbar .here")?.dataset.tab === "element:item/ruby"`), `${tag}: closing another entry keeps the shown editor`);

        // Back to the list: the editor stays open in the menu, the row has no context bar again.
        await app.click(".ctxbar [data-crumb=section]");
        await app.waitFor(`document.querySelector(".tiles") && !document.querySelector(".content > .ctxbar")`);
        const back = await editors(app);
        assert(back.keys.length === 1 && back.current === null, `${tag}: the list shows, the editor stays in the menu: ${JSON.stringify(back)}`);
        assert((await firstRow(app)).top === 34, `${tag}: the find bar is the first row again`);
        console.log(`PASS ${tag}`);
      } catch (e) {
        fail(tag, e);
        await app.shot("tools/ui-test/last-failure.png").catch(() => {});
      } finally {
        await app.close();
      }
    }
  }
}

// 150 % text at 1280x720, both menu states: the grid's row and the editor's bar fit.
{
  const userData = makeTempDir("mcedge-ui-data-");
  const project = exampleProject();
  writeFileSync(join(userData, "app-state.json"), JSON.stringify({ exportFolders: {}, recent: [{ dir: project, name: "UI test", openedAt: new Date().toISOString() }],
    preferences: { language: "tr", theme: "dark", fontScale: 1.5, uiFont: "", codeFont: "", level: "java", mode: "advanced" } }));
  const app = await launchApp({ project, userData, width: 1280, height: 720 });
  try {
    await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);
    for (const menu of ["collapsed", "expanded"] as const) {
      await setMenu(app, menu === "expanded");
      const row = await firstRow(app);
      assert(!row.ctxbar && row.order && row.overflow === 0, `150 % ${menu}: grid row fits: ${JSON.stringify(row)}`);
      await shot(app, `grid-tr-dark-150-${menu}`);
      await openTile(app, "ruby");
      const o = await app.eval<number>(`Math.max(0, document.documentElement.scrollWidth - innerWidth) + (() => { const b = document.querySelector(".ctxbar"); return Math.max(0, b.scrollWidth - b.clientWidth); })()
        + (() => { const r = document.querySelector(".rail"); return Math.max(0, r.scrollWidth - r.clientWidth); })()`);
      assert(o === 0, `150 % ${menu}: editor bar and menu fit (${o})`);
      await shot(app, `editor-tr-dark-150-${menu}`);
      await app.click(".ctxbar [data-crumb=section]");
      await app.waitFor(`document.querySelector(".tiles")`);
    }
    console.log("PASS 150 %");
  } catch (e) {
    fail("150 %", e);
    await app.shot("tools/ui-test/last-failure.png").catch(() => {});
  } finally {
    await app.close();
  }
}
if (failed) process.exitCode = 1;
else console.log("PASS");
