/**
 * Q505: a toast, radial menu and painting have a title of their own, which the game shows: their editor has one Title
 * row, not two, and a duplicate keeps that title instead of getting "<title> copy".
 *   node tools/ui-test/q505-own-title.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import en from "../../config/ui-strings/en.json" with { type: "json" };
import { typeRegistry } from "../../src/elements/registry.ts";
import { assert, evidence, exampleProject, run } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = evidence("design/q505");
for (const type of ["toast", "radial_menu", "painting"]) {
  const project = exampleProject();
  addElement(project, type, `${type}_one`, { title: "First" });
  const file = join(project, "elements", typeRegistry().byId.get(type)!.folder, `${type}_one_copy.json`);
  await run(async (app) => {
    await app.waitFor(`document.querySelector(".tile")`, 30000);
    await app.click(".tile", "First", { double: true });
    await app.waitFor(`document.querySelector(".elementmenu button")`, 15000);
    const titles = await app.eval<number>(`[...document.querySelectorAll(".frow > label")].filter((l) => l.textContent.trim() === ${JSON.stringify(en["field.title"])}).length`);
    assert(titles === 1, `${type}: one Title row (${titles})`);
    await app.shot(`${OUT}/${type}.png`);
    await app.click(".elementmenu button");
    await app.click(".menulist button", en["action.duplicate"]);
    await app.waitFor(`document.body.innerText.includes(${JSON.stringify(`${type}_one_copy`)})`, 15000);
    const copy = JSON.parse(readFileSync(file, "utf8")) as { title?: string };
    assert(copy.title === "First", `${type}: the copy keeps the title the game shows (${copy.title})`);
  }, { project, language: "en", theme: "dark", width: 1500, height: 950 });
}
