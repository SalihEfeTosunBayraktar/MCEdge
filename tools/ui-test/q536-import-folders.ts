/**
 * Q536: a new project's texture import menu offers the folders the element fields and GUIs take textures from,
 * textures/gui among them, before the project has a texture in any of them.
 *   node tools/ui-test/q536-import-folders.ts
 */
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import en from "../../config/ui-strings/en.json" with { type: "json" };
import { assert, exampleProject, run } from "./cdp.ts";
import { PIXEL } from "./fixtures.ts";

const project = exampleProject();
await run(async (app) => {
  await app.waitFor(`document.querySelector(".tile")`, 30000);
  await app.click(".rtab", en["section.resources"]);
  await app.waitFor(`document.querySelector(".tgroup")`);
  await app.click(`.findbar .abtn[aria-haspopup]`, en["resources.import"]);
  await app.waitFor(`document.querySelector(".menulist")`);
  const entry = (folder: string) => en["resources.importInto"].replace("{folder}", `textures/${folder}`);
  const offered = await app.eval<string>(`document.querySelector(".menulist").textContent`);
  const missing = ["block", "item", "entity", "particle", "armor", "effect", "gui", "painting", "screens"].filter((f) => !offered.includes(entry(f)));
  assert(!missing.length, `the import menu offers every folder (missing: ${missing.join(", ")})`);
  const png = join(project, "panel.png");
  writeFileSync(png, PIXEL);
  await app.mockDialogs({ open: [png] });
  await app.click(".menulist button", entry("gui"));
  const target = join(project, "textures", "gui", "panel.png");
  for (let i = 0; i < 50 && !existsSync(target); i++) await app.sleep(100);
  assert(existsSync(target), `"${entry("gui")}" imports into textures/gui`);
}, { project, language: "en", theme: "dark", width: 1500, height: 950 });
