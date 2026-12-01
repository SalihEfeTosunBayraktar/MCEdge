/**
 * Q379: the left menu keeps at most config/performance.json openEditors.max editors open (the most recently used).
 * - 30 elements opened: only the cap stay, the 10 least recently used closed, in order.
 * - A shown-again editor is more recent: it survives the next open, the next oldest closes instead.
 * - An editor with unsaved strokes (a texture left as a draft) is skipped; the next clean one closes.
 * - The shown editor is never picked (checked on the pure function too).
 * - With the cap's worth of unsaved textures open, a further editor opens over the cap and a notice says so once.
 *   node tools/ui-test/editor-cap.ts [en|tr]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writePng } from "../../src/generator/png.ts";
import { editorsToClose, MAX_OPEN_EDITORS } from "../../app/renderer/src/openEditorCap.ts";
import { makeTempDir } from "../test-temp.ts";
import { assert, exampleProject, expandFolders, launchApp, REPO, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const CAP = MAX_OPEN_EDITORS;
const id = (n: number) => `cap_${String(n).padStart(2, "0")}`;
const item = (n: number) => `element:item/${id(n)}`;
const lang = process.argv[2] ?? "en";
const s = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;

// The pure rule: the shown editor is never picked, even when it is the oldest; a dirty one is skipped.
{
  const tabs = ["a", "b", "c", "d"];
  const pick = (active: string | undefined, dirty: string[]) => editorsToClose(tabs, ["a", "b", "c", "d"], active, (k) => dirty.includes(k), 3);
  assert(JSON.stringify(pick("d", [])) === JSON.stringify({ close: ["a"], overCap: false }), "the least recently used closes");
  assert(JSON.stringify(pick("a", [])) === JSON.stringify({ close: ["b"], overCap: false }), "the shown editor is never picked, even the oldest");
  assert(JSON.stringify(pick("d", ["a"])) === JSON.stringify({ close: ["b"], overCap: false }), "a dirty editor is skipped");
  assert(pick("d", ["a", "b", "c"]).overCap && pick("d", ["a", "b", "c"]).close.length === 0, "all dirty: nothing closes, over the cap");
}

const project = exampleProject();
for (let n = 1; n <= 32; n++) addElement(project, "item", id(n));
mkdirSync(join(project, "textures", "entity"), { recursive: true });
const solid = () => {
  const data = new Uint8Array(16 * 16 * 4);
  for (let i = 0; i < data.length; i++) data[i] = i % 4 === 3 ? 255 : 120 + (i % 7);
  return writePng({ width: 16, height: 16, data });
};
const tex = (n: number) => `capt_${String(n).padStart(2, "0")}.png`;
for (let n = 1; n <= CAP; n++) writeFileSync(join(project, "textures", "entity", tex(n)), solid());

const go = async (app: App, section: string) => {
  await app.click(`.rtab[data-section=${section}]`);
  await app.waitFor(`document.querySelector(".rtab[data-section=${section}]").classList.contains("on") && !document.querySelector(".content > .ctxbar")`);
  await app.sleep(150);
};
const openTile = async (app: App, name: string) => {
  await go(app, "elements");
  await app.waitFor(`document.querySelector(".tiles .tile")`);
  await app.eval(`[...document.querySelectorAll(".tile:not(.foldertile)")].find((e) => e.querySelector("code")?.textContent === ${JSON.stringify(name)}).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
  await app.waitFor(`document.querySelector(".ctxbar .here")?.dataset.tab?.endsWith("/${name}")`, 15000);
  await app.sleep(150);
};
const keys = (app: App) => app.eval<string[]>(`[...document.querySelectorAll(".rail .reshow[data-tab]")].map((b) => b.dataset.tab)`);
const shown = (app: App) => app.eval<string | null>(`document.querySelector(".ctxbar .here")?.dataset.tab ?? null`);
const entry = (key: string) => `.rail .reshow[data-tab="${key}"]`;
const same = (a: string[], b: string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => item(from + i));
const notes = (app: App) => app.eval<number>(`document.querySelectorAll("[data-testid=editor-cap-note]").length`);
/** Opens a texture and paints one stroke, leaving it unsaved. */
const openDirtyTexture = async (app: App, name: string) => {
  await go(app, "resources");
  await app.waitFor(`document.querySelector(".gfold")`, 30000);
  await expandFolders(app);
  await app.click(".texcell", name, { double: true });
  await app.waitFor(`document.querySelector(".paintcanvas")`, 15000);
  await app.sleep(250);
  const r = await app.rect(".paintcanvas");
  const at: [number, number] = [r.x + r.width * 0.3, r.y + r.width * 0.3];
  await app.mouse("mouseMoved", ...at, 0);
  await app.mouse("mousePressed", ...at);
  await app.mouse("mouseReleased", ...at);
  await app.waitFor(`!!document.querySelector(".ctxbar .edname .unsaved")`, 5000);
};

const app = await launchApp({ project, userData: makeTempDir("mcedge-ui-data-"), language: lang, theme: "dark", width: 1280, height: 720 });
try {
  await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);

  // 1. 30 elements: only the cap stay, the most recently opened.
  for (let n = 1; n <= 30; n++) {
    await openTile(app, id(n));
    const open = await keys(app);
    assert(open.length <= CAP, `after ${n} opens: ${open.length} open (cap ${CAP})`);
    assert(open.includes(item(n)) && (await shown(app)) === item(n), `the shown editor ${id(n)} stays open`);
  }
  assert(same(await keys(app), range(31 - CAP, 30)), `the ${CAP} most recently used stay: ${(await keys(app)).join(", ")}`);

  // 2. Showing an old editor again makes it recent: the next open closes the next oldest instead.
  const oldest = item(31 - CAP);
  await app.click(entry(oldest));
  await app.waitFor(`document.querySelector(".ctxbar .here")?.dataset.tab === ${JSON.stringify(oldest)}`);
  await openTile(app, id(31));
  const after = await keys(app);
  assert(after.length === CAP && after.includes(oldest) && !after.includes(item(32 - CAP)), `least recently used order: ${oldest} stayed, ${item(32 - CAP)} closed (${after.join(", ")})`);

  // 3. A dirty editor survives: a texture with unsaved strokes becomes the oldest, and the cap's worth of opens do not close it.
  await openDirtyTexture(app, tex(1));
  const dirtyTab = (await shown(app))!;
  for (let n = 1; n <= CAP; n++) await openTile(app, id(n));
  const dirtyKeys = await keys(app);
  assert(dirtyKeys.length === CAP && dirtyKeys.includes(dirtyTab), `the dirty texture survived: ${dirtyKeys.length} open, texture ${dirtyKeys.includes(dirtyTab)}`);
  assert(await notes(app) === 0, "no notice while clean editors could close");

  // 4. All dirty: close everything, leave the cap's worth of textures unsaved, then open one more.
  await app.click(entry(dirtyTab), undefined, { button: "right" });
  await app.waitFor(`document.querySelector(".ctx [role=menuitem]")`);
  await app.click(".ctx [role=menuitem]", s["ctx.closeAll"]);
  await app.waitFor(`document.querySelectorAll(".rail .reshow[data-tab]").length === 0`);
  for (let n = 1; n <= CAP; n++) await openDirtyTexture(app, tex(n));
  assert((await keys(app)).length === CAP && await notes(app) === 0, `${CAP} unsaved textures fit the cap, no notice (${(await keys(app)).length})`);
  await openTile(app, id(1));
  await app.waitFor(`document.querySelectorAll("[data-testid=editor-cap-note]").length === 1`, 5000);
  const over = await keys(app);
  assert(over.length === CAP + 1 && over.includes(item(1)), `all unsaved: nothing closed, one over the cap (${over.length})`);
  const text = await app.eval<string>(`document.querySelector("[data-testid=editor-cap-note]").textContent`);
  assert(text === s["ctx.capNote"].replace("{max}", String(CAP)), `the notice text: ${text}`);
  await openTile(app, id(2));
  // The clean item that went over the cap is now the one to close; the unsaved textures stay.
  const next = await keys(app);
  assert(next.length === CAP + 1 && !next.includes(item(1)) && next.includes(item(2)), `the clean editor over the cap closed, the unsaved stay (${next.length})`);
  assert(await notes(app) === 1, "no second notice");
  console.log(`editor cap OK (${lang}, cap ${CAP})`);
  console.log("PASS");
} catch (error) {
  console.error("FAIL", error);
  await app.shot("tools/ui-test/last-failure.png");
  process.exitCode = 1;
} finally {
  await app.close();
}
