/**
 * Q500: a duplicated procedure, GUI or overlay (types without a name field) can be renamed in its editor: the copy gets
 * "<name> copy" and the Title field of the editor replaces it, in the file and in the element's name on screen.
 *   node tools/ui-test/q500-element-title.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import en from "../../config/ui-strings/en.json" with { type: "json" };
import { assert, evidence, exampleProject, run } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = evidence("design/q500");
const CASES = [
  { type: "procedure", folder: "procedures", settings: false },
  { type: "gui", folder: "guis", settings: true },
  { type: "overlay", folder: "overlays", settings: true },
] as const;

for (const { type, folder, settings } of CASES) {
  const project = exampleProject();
  addElement(project, type, `${type}_one`, { title: "First" });
  await run(async (app) => {
    await app.waitFor(`document.querySelector(".tile")`, 30000);
    await app.click(".tile", "First", { double: true });
    await app.click(".elementmenu button");
    await app.click(".menulist button", en["action.duplicate"]);
    await app.waitFor(`document.body.innerText.includes("First copy")`, 15000);
    if (settings) await app.click('.ctxpage[data-page="settings"]');
    await app.setValue('.frow[data-field="title"] input', "Renamed");
    await app.waitFor(`document.body.innerText.includes("Renamed") && !document.body.innerText.includes("First copy")`, 10000);
    const stored = () => (JSON.parse(readFileSync(join(project, "elements", folder, `${type}_one_copy.json`), "utf8")) as { title?: string }).title;
    for (let i = 0; i < 50 && stored() !== "Renamed"; i++) await app.sleep(100);
    assert(stored() === "Renamed", `${type}: the file has the new title (${stored()})`);
    await app.shot(`${OUT}/${type}-renamed.png`);
  }, { project, language: "en", theme: "dark", width: 1500, height: 950 });
}
