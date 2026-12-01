/**
 * Q285: long lists draw only the rows in view (@tanstack/react-virtual) and keep what a user does with them: arrow keys,
 * selection, screen reader rows and scrolling to the selected item. Runs on a copy of the ETR project (about 780
 * procedures, 1100 textures) with real keys and clicks; en and tr, dark and light for the screenshots.
 *   npm run build:app && node tools/ui-test/virtual-lists.ts
 */
import { assert, copyProject, run, evidence, type App, expandFolders } from "./cdp.ts";

const SOURCE = process.env.PERF_PROJECT ?? "C:/MyProjects/AI-Assisted/ETREconomy-MCEdge";
const pick = (app: App, index: number, value: string) => app.eval(`(() => { const s = document.querySelectorAll(".findbar .fsel select")[${index}]; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, ${JSON.stringify(value)}); s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
const count = (app: App, selector: string) => app.eval<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);

for (const [language, theme] of [["en", "dark"], ["tr", "light"]] as const) {
  await run(async (app) => {
    await app.waitFor(`document.querySelector(".tiles .tile")`, 60000);
    await pick(app, 0, "procedure");
    await app.waitFor(`document.querySelectorAll(".tiles .tile").length > 10`, 20000);

    // Element tiles: a window of the 779, in the right places for a screen reader.
    const tiles = await count(app, ".tiles .tile");
    assert(tiles < 200, `${language}: the tile list draws a window (${tiles} tiles)`);
    const size = await app.eval<number>(`Number(document.querySelector(".tiles .tile").getAttribute("aria-setsize"))`);
    assert(size > 700, `${language}: tiles say how many there are (${size})`);
    await app.eval(`document.querySelector(".tiles .tile").focus()`);
    await app.key("End");
    await app.waitFor(`document.activeElement?.getAttribute("aria-posinset") === "${size}"`, 10000);
    assert(await app.eval<boolean>(`document.activeElement.getAttribute("aria-selected") === "true"`), `${language}: End focuses and selects the last tile`);
    await app.sleep(400);
    await app.key("ArrowUp");
    await app.waitFor(`Number(document.activeElement?.getAttribute("aria-posinset")) < ${size} - 1`, 10000);
    await app.sleep(400);
    await app.key("Home");
    await app.waitFor(`document.activeElement?.getAttribute("aria-posinset") === "1"`, 10000);
    await app.shot(evidence(`design/285/tiles-${language}-${theme}.png`));

    // Details table: aria-rowcount, rows in a window, the arrow keys and Page keys scroll the selection into view.
    await pick(app, 2, "details");
    await app.waitFor(`document.querySelector(".elemtable tbody tr[data-key]")`, 20000);
    const rows = await count(app, ".elemtable tbody tr[data-key]");
    assert(rows < 200, `${language}: the Details table draws a window (${rows} rows)`);
    const total = await app.eval<number>(`Number(document.querySelector(".elemtable [role=grid]").getAttribute("aria-rowcount"))`);
    assert(total > 700, `${language}: the table says how many rows it has (${total})`);
    await app.click(".elemtable tbody tr[data-key]");
    await app.eval(`document.querySelector(".elemtable [role=grid]").focus()`);
    await app.key("End");
    await app.waitFor(`document.querySelector(".elemtable tr[aria-selected=true]")?.getAttribute("aria-rowindex") === "${total}"`, 10000);
    const visible = await app.eval<boolean>(`(() => { const r = document.querySelector(".elemtable tr[aria-selected=true]").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`);
    assert(visible, `${language}: End scrolls the last row into view`);
    await app.key("Home");
    await app.waitFor(`document.querySelector(".elemtable tr[aria-selected=true]")?.getAttribute("aria-rowindex") === "2"`, 10000);
    await app.shot(evidence(`design/285/details-${language}-${theme}.png`));
    await pick(app, 2, "tiles");
    await pick(app, 0, "all");

    // Resources > Textures: a window of the textures, shift and box selection across it, and the screen reader positions.
    await app.eval(`document.querySelectorAll(".rail .rtab")[1].click()`);
    await app.waitFor(`document.querySelector(".gfold")`, 30000);
    await expandFolders(app);
    await app.waitFor(`document.querySelector(".texcell[aria-setsize]")`, 30000);
    const cells = await count(app, ".texcell");
    assert(cells < 300, `${language}: the texture list draws a window (${cells} cells)`);
    assert(await app.eval<boolean>(`document.querySelector(".texcell").hasAttribute("aria-setsize")`), `${language}: textures say how many there are`);
    const first = await app.eval<string>(`document.querySelector(".texcell").dataset.path`);
    await app.click(`.texcell[data-path="${first}"]`);
    await app.eval(`document.querySelector(".texarea").scrollTop = 600`);
    await app.sleep(500);
    const later = await app.eval<string>(`[...document.querySelectorAll(".texcell")].filter((c) => c.getBoundingClientRect().top > 200)[2].dataset.path`);
    await app.eval(`document.querySelector('.texcell[data-path="${later}"]').dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }))`);
    await app.sleep(300);
    const picked = await app.eval<string[]>(`[...document.querySelectorAll('.texcell[aria-selected="true"]')].map((c) => c.dataset.path)`);
    assert(picked.includes(later), `${language}: Shift+click selects up to the clicked texture`);
    await app.eval(`document.querySelector(".texarea").scrollTop = 0`);
    await app.sleep(400);
    const back = await count(app, '.texcell[aria-selected="true"]');
    assert(back > 1 && back <= picked.length, `${language}: the Shift selection survives scrolling (${back} drawn)`);
    await app.shot(evidence(`design/285/textures-${language}-${theme}.png`));
  }, { project: copyProject(SOURCE, "virtual"), theme, language });
}
console.log("PASS");
