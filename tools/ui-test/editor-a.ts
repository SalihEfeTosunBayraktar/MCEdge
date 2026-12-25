/**
 * Q352 phase 4 (UI concept A, docs/plans/2026-11-27-ui-concept-a.md): the element editor is one scroll with a page index.
 * - No page tab row: the pages are sections of one scroll (plain headings) and a page index at the left jumps to them.
 * - Sections mount lazily (a type of 11 pages mounts a few); the index mounts the page it jumps to and marks the page at the top.
 * - Field help shows while the field has the focus.
 * - Advanced groups are folds; a section heading (Block features) is a plain heading, not a nested collapsible.
 * - A build error that points at a field jumps to its page and highlights the row (Q246), also inside a fold.
 * - The form keeps its width at 1100 px (the index becomes a row above it) and nothing overflows at 150 % text.
 * Screenshots go to design/352/phase4/ (UPDATE_EVIDENCE=1) or .ui-out/.
 *   node tools/ui-test/editor-a.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "../test-temp.ts";
import { assert, evidence, exampleProject, launchApp, REPO, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = "design/352/phase4";
let failed = false;
const fail = (tag: string, e: unknown) => ((failed = true), console.error(`FAIL ${tag}: ${(e as Error).message}`));
const ipc = (code: string) => `(() => { const { BrowserWindow, ipcMain } = (process.mainModule ? process.mainModule.require : require)("electron"); ${code} })()`;

const project = () => {
  const dir = exampleProject();
  addElement(dir, "living_entity", "worker", { mobName: "Worker One" });
  addElement(dir, "block", "lamp", { name: "Ruby Lamp" });
  return dir;
};
const open = async (app: App, name: string) => {
  await app.eval(`document.getElementById("target")?.removeAttribute("id"); [...document.querySelectorAll(".tile")].find((t) => t.querySelector(".tname")?.textContent === ${JSON.stringify(name)}).id = "target"`);
  await app.click("#target", undefined, { double: true });
  await app.waitFor(`document.querySelector(".edname")?.textContent === ${JSON.stringify(name)}`, 15000);
  await app.waitFor(`document.querySelector(".pgsec")`, 15000);
};
const home = async (app: App) => {
  await app.click(".ctxbar [data-crumb=section]");
  await app.waitFor(`document.querySelector(".tiles")`);
};
interface Frame { tabs: number; row: boolean; index: number; sections: number; mounted: number; heads: number; overflow: number }
const frame = (app: App) => app.eval<Frame>(`({ tabs: document.querySelectorAll(".view [role=tab]").length, row: !!document.querySelector(".pagetabbar"),
  index: document.querySelectorAll(".pageindex .pgi").length, sections: document.querySelectorAll(".pgsec").length,
  mounted: document.querySelectorAll(".pgsec[data-mounted=true]").length, heads: document.querySelectorAll(".pgsec > h2.pghead").length,
  overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth) + Math.max(0, document.querySelector(".formscroll").scrollWidth - document.querySelector(".formscroll").clientWidth) })`);
/** How far the top of a page section is from the top of the scroll area. */
const topOf = (app: App, id: string) => app.eval<number>(`document.querySelector('.pgsec[data-page="${id}"]').getBoundingClientRect().top - document.querySelector(".formscroll").getBoundingClientRect().top`);
const activeOf = (app: App) => app.eval<string>(`document.querySelector(".pageindex .pgi.on")?.dataset.page ?? ""`);

for (const lang of ["en", "tr"] as const) {
  const s = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
  for (const theme of ["dark", "light"] as const) {
    const tag = `${lang}-${theme}`;
    const app = await launchApp({ project: project(), userData: makeTempDir("mcedge-ui-data-"), language: lang, theme, width: 1280, height: 720 });
    try {
      await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);

      // 1. An item: no tab row, one section per page with a plain heading, the index lists them all.
      await open(app, "Ruby");
      const f = await frame(app);
      assert(f.tabs === 0 && !f.row, `${tag}: no page tab row: ${JSON.stringify(f)}`);
      assert(f.index === 8 && f.sections === 8 && f.heads === 8, `${tag}: 8 pages are 8 sections with a heading and 8 index entries: ${JSON.stringify(f)}`);
      assert(await app.eval<boolean>(`!!document.querySelector("nav.pageindex")?.getAttribute("aria-label") && document.querySelector(".pageindex .pgi.on")?.getAttribute("aria-current") === "location"`), `${tag}: the index is a labelled nav and marks the page`);
      assert(await app.eval<boolean>(`!document.querySelector(".form legend, .form fieldset.fgroup") && [...document.querySelectorAll(".pghead, .fgh")].every((h) => getComputedStyle(h).textTransform === "none")`), `${tag}: headings are plain, not caps group headers`);

      // 2. Jump: the Properties page (Stack size) mounts, comes to the top and is marked; scrolling back marks the first again.
      await app.click(`.pageindex .pgi[data-page=properties]`);
      await app.waitFor(`document.querySelector(".pgsec[data-page=properties][data-mounted=true] [data-field=stackSize]")`, 5000);
      await app.sleep(200);
      const top = await topOf(app, "properties");
      assert(Math.abs(top) < 8, `${tag}: the jumped page is at the top of the scroll: ${top}`);
      assert((await activeOf(app)) === "properties", `${tag}: the index marks the page jumped to: ${await activeOf(app)}`);
      await app.shot(evidence(`${OUT}/editor-item-${tag}.png`));
      await app.eval(`document.querySelector(".formscroll").scrollTop = 0`);
      await app.waitFor(`document.querySelector(".pageindex .pgi.on")?.dataset.page === "visual"`, 3000);
      // The last page is short: jumping to it marks it although the view cannot scroll it to the top.
      await app.click(`.pageindex .pgi:last-child`);
      await app.sleep(250);
      const last = await app.eval<string>(`document.querySelector(".pageindex .pgi:last-child").dataset.page`);
      assert((await activeOf(app)) === last, `${tag}: the last page is marked after a jump: ${await activeOf(app)} vs ${last}`);
      await app.eval(`document.querySelector(".formscroll").scrollTop = 0`);
      await app.sleep(150);

      // 3. Help shows on focus: clipped while the row has no focus, readable once a field of it is focused.
      await app.click(`.pageindex .pgi[data-page=properties]`);
      await app.waitFor(`document.querySelector(".pgsec[data-page=properties] .frow > .fctl > .fhelp")`, 5000);
      const help = await app.eval<{ before: number; after: number; field: string }>(`(() => {
        const p = document.querySelector(".pgsec[data-page=properties] .frow > .fctl > .fhelp").parentElement.parentElement;
        const h = p.querySelector(":scope > .fctl > .fhelp");
        const before = h.getBoundingClientRect().height;
        p.querySelector("input, select, textarea, button").focus();
        return { before, after: h.getBoundingClientRect().height, field: p.dataset.field };
      })()`);
      assert(help.before <= 1 && help.after > 8, `${tag}: help of ${help.field} is hidden until focus: ${JSON.stringify(help)}`);
      await app.eval(`document.activeElement.blur()`);

      // 4. A long type mounts a few of its pages and keeps every page reachable.
      await home(app);
      await open(app, "Worker One");
      const w = await frame(app);
      assert(w.index === 11 && w.sections === 11 && w.mounted < 11, `${tag}: 11 pages, fewer mounted at the start: ${JSON.stringify(w)}`);
      await app.click(`.pageindex .pgi:nth-child(9)`);
      await app.sleep(250);
      assert(Math.abs(await topOf(app, await app.eval<string>(`document.querySelector(".pageindex .pgi:nth-child(9)").dataset.page`))) < 8, `${tag}: page 9 jumped to`);
      assert((await frame(app)).overflow === 0, `${tag}: no horizontal overflow on the long type`);
      await app.shot(evidence(`${OUT}/editor-long-${tag}.png`));

      // 5. A block: the Extra settings page folds its groups; Block features is a heading with folded groups, no nested collapsible.
      await home(app);
      await open(app, "Ruby Lamp");
      await app.click(`.pageindex .pgi[data-page=extra]`);
      await app.waitFor(`document.querySelector(".pgsec[data-page=extra][data-mounted=true] .fgp.fold")`, 5000);
      const fold = await app.eval<{ folds: number; closed: number; inner: number; heading: string; headingIsButton: boolean; fields: number }>(`(() => {
        const sec = document.querySelector(".pgsec[data-page=extra]");
        const head = sec.querySelector(".fgsec > .fgh");
        return { folds: sec.querySelectorAll(".fgp.fold").length, closed: sec.querySelectorAll(".fgp.fold.closed .fgtoggle[aria-expanded=false]").length,
          inner: sec.querySelectorAll(".fgp.fold .fgp").length, heading: head?.textContent ?? "", headingIsButton: !!head?.closest("button"), fields: sec.querySelectorAll(".frow").length };
      })()`);
      assert(fold.folds === 10 && fold.closed === 10 && fold.inner === 0, `${tag}: ten advanced folds, closed, none nested: ${JSON.stringify(fold)}`);
      assert(fold.heading.length > 0 && !fold.headingIsButton, `${tag}: Block features is a plain heading: ${JSON.stringify(fold)}`);
      assert(fold.fields === 0, `${tag}: folded groups show no fields: ${fold.fields}`);
      await app.click(`.pgsec[data-page=extra] .fgtoggle`);
      await app.waitFor(`document.querySelector(".pgsec[data-page=extra] .fgp.fold.open .frow")`, 3000);
      assert(await app.eval<boolean>(`document.querySelector(".pgsec[data-page=extra] .fgp.fold.open .fgtoggle").getAttribute("aria-expanded") === "true"`), `${tag}: the fold opens`);
      await app.shot(evidence(`${OUT}/editor-folds-${tag}.png`));

      // 6. Build error: a field in a closed fold of an unmounted page; its page mounts, the fold opens, the row is highlighted and in view.
      if (tag === "en-dark") {
        await app.mainEval(ipc(`
          ipcMain.removeHandler("build:explain");
          ipcMain.handle("build:explain", () => ({ diagnostics: [{ severity: "error", message: "cannot find symbol", file: "RubyLamp.java", line: 3, detail: [],
            element: "block/lamp", fields: ["tickRate"], explain: { id: "cannotFindSymbol", params: { symbol: "tickRate" }, fix: "" } }], failures: [] }));
          const web = BrowserWindow.getAllWindows()[0].webContents;
          web.send("build:event", { type: "start", engineId: "neoforge-1.21.5" });
          web.send("build:event", { type: "line", engineId: "neoforge-1.21.5", line: "error: stub" });
          web.send("build:event", { type: "done", engineId: "neoforge-1.21.5", ok: false });
          return true;`));
        await home(app);
        await app.click(".menu", s["menu.window"]);
        await app.click(".menulist button", s["panel.build"]);
        await app.waitFor(`document.querySelector("[data-testid=build-explain-go]")?.textContent.includes("tickRate")`, 15000);
        await app.click("[data-testid=build-explain-go]");
        await app.waitFor(`document.querySelector(".formscroll .frow[data-field=tickRate].revealed")`, 8000);
        await app.sleep(300);
        const seen = await app.eval<boolean>(`(() => { const r = document.querySelector(".frow[data-field=tickRate]").getBoundingClientRect(), v = document.querySelector(".formscroll").getBoundingClientRect(); return r.top >= v.top && r.bottom <= v.bottom; })()`);
        assert(seen, `${tag}: the field of a build error is scrolled into view`);
        assert((await activeOf(app)) === "extra", `${tag}: the index marks the page of the field: ${await activeOf(app)}`);
        await app.shot(evidence(`${OUT}/build-error-jump-${tag}.png`));
      }
      console.log(`${tag}: OK`);
    } catch (e) {
      fail(tag, e);
      await app.shot(evidence(`${OUT}/fail-${tag}.png`)).catch(() => {});
    } finally {
      await app.close();
    }
  }
}

// 1100 px: the form keeps its width, the index is a row above it; 150 % text: nothing overflows.
for (const [name, width, scale] of [["narrow", 1100, 1], ["150", 1280, 1.5]] as const) {
  const userData = makeTempDir("mcedge-ui-data-");
  const dir = project();
  writeFileSync(join(userData, "app-state.json"), JSON.stringify({ exportFolders: {}, recent: [{ dir, name: "UI test", openedAt: new Date().toISOString() }],
    preferences: { language: "tr", theme: "dark", fontScale: scale, uiFont: "", codeFont: "", level: "java", mode: "advanced" } }));
  const app = await launchApp({ project: dir, userData, width, height: 720 });
  try {
    await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);
    await open(app, "Worker One");
    await app.sleep(300);
    const m = await app.eval<{ form: number; row: boolean; indexHeight: number; overflow: number }>(`(() => { const idx = document.querySelector(".pageindex");
      return { form: document.querySelector(".formcols > .form").getBoundingClientRect().width, row: getComputedStyle(idx).flexDirection === "row", indexHeight: idx.getBoundingClientRect().height,
        overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth) + Math.max(0, document.querySelector(".formscroll").scrollWidth - document.querySelector(".formscroll").clientWidth) }; })()`);
    assert(m.form >= 600 && m.overflow === 0, `${name}: the form keeps its width and nothing overflows: ${JSON.stringify(m)}`);
    await app.shot(evidence(`${OUT}/editor-${name}-tr-dark.png`));
    console.log(`${name}: OK ${JSON.stringify(m)}`);
  } catch (e) {
    fail(name, e);
  } finally {
    await app.close();
  }
}

if (failed) process.exit(1);
console.log("PASS");
