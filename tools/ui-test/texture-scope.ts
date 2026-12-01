/**
 * Q356: Resources > Textures and the texture pickers list only the PNGs under textures/ and models/. PNGs under docs/, tools/
 * and other project folders (screenshots, recipe images) are not mod textures and are never scanned. The MCP list_textures
 * and the app share one scan (src/resources/projectPngs.ts), so it is checked there as well.
 */
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { assert, exampleProject, expandFolders, run } from "./cdp.ts";
import { projectPngs } from "../../src/resources/projectPngs.ts";

const project = exampleProject();
const junk = ["docs/shot.png", "docs/showcase/recipes/recipe.png", "tools/probe.png", "screens/a/b.png", "root.png"];
for (const file of junk) {
  mkdirSync(dirname(join(project, file)), { recursive: true });
  copyFileSync(join(project, "textures", "ruby.png"), join(project, file));
}
const expected = ["textures/ruby.png", "textures/ruby_apple.png", "textures/ruby_block.png", "textures/ruby_pickaxe.png"];
assert(projectPngs(project).join() === expected.join(), `shared scan: ${projectPngs(project).join()}`);

await run(async (app) => {
  await app.waitFor(`document.querySelector(".tile")`, 60000);
  await app.click(".rtab", "Resources");
  await app.waitFor(`document.querySelector(".gfold")`);
  await expandFolders(app);
  await app.waitFor(`document.querySelector(".texcell")`);
  const shown = await app.eval<string[]>(`[...document.querySelectorAll(".texcell")].map((c) => c.getAttribute("data-path")).sort()`);
  assert(shown.join() === expected.join(), `Resources > Textures shows ${shown.join()}`);
  // The texture picker of an element field.
  await app.click(".rtab", "Mod elements");
  await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 20000);
  await app.eval(`(() => { const s = document.querySelector(".fsel select"); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, "item"); s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  await app.sleep(500);
  await app.eval(`document.querySelector(".tile").setAttribute("id", "target")`);
  await app.click("#target", undefined, { double: true });
  await app.waitFor(`!!document.querySelector(".texpicked")`, 20000);
  await app.click(".texpicked");
  await app.waitFor(`document.querySelectorAll(".texpop .texcell").length > 0`, 10000);
  const picked = await app.eval<string[]>(`[...document.querySelectorAll(".texpop .texcell")].map((c) => c.getAttribute("data-path") ?? "")`);
  assert(picked.length > 0 && picked.every((p) => expected.includes(p) || p === ""), `picker shows ${picked.join()}`);
  console.log("texture scope ok", shown.length, "resources cells,", picked.length, "picker cells");
}, { project });
