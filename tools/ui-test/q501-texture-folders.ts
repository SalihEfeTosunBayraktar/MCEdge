/**
 * Q501: the texture import menu offers textures/particle before the project has a particle texture, and the folder
 * headings are words of the language (no "entitys" or "blocks dokuları" made in code), in English and Turkish.
 *   node tools/ui-test/q501-texture-folders.ts
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import en from "../../config/ui-strings/en.json" with { type: "json" };
import tr from "../../config/ui-strings/tr.json" with { type: "json" };
import { assert, evidence, exampleProject, run } from "./cdp.ts";
import { PIXEL } from "./fixtures.ts";

const OUT = evidence("design/q501");

for (const language of ["en", "tr"] as const) {
  const strings: Record<string, string> = language === "en" ? en : tr;
  const project = exampleProject();
  for (const folder of ["entity", "items", "mine"]) {
    mkdirSync(join(project, "textures", folder), { recursive: true });
    writeFileSync(join(project, "textures", folder, "q501.png"), PIXEL);
  }
  await run(async (app) => {
    await app.waitFor(`document.querySelector(".tile")`, 30000);
    await app.click(".rtab", strings["section.resources"]);
    await app.waitFor(`document.querySelector(".tgroup")`);
    const heading = (group: string) => app.eval<string>(`document.querySelector('.tgroup[data-group="${group}"] .gtitle')?.textContent ?? ""`);
    for (const [group, title] of [["entity", strings["resources.group.entity"]], ["items", strings["resources.group.item"]], ["mine", strings["resources.texturesFor"].replace("{folder}", "mine")]]) {
      const shown = await heading(group);
      assert(shown.includes(title), `${language}: heading of ${group} is "${title}" (${shown})`);
    }
    await app.click(`.findbar .abtn[aria-haspopup]`, strings["resources.import"]);
    await app.waitFor(`document.querySelector(".menulist")`);
    const entry = strings["resources.importInto"].replace("{folder}", "textures/particle");
    await app.shot(`${OUT}/import-menu-${language}.png`);
    const png = join(project, "spark.png");
    writeFileSync(png, PIXEL);
    await app.mockDialogs({ open: [png] });
    await app.click(".menulist button", entry);
    const target = join(project, "textures", "particle", "spark.png");
    for (let i = 0; i < 50 && !existsSync(target); i++) await app.sleep(100);
    assert(existsSync(target), `${language}: "${entry}" imports into textures/particle`);
  }, { project, language, theme: "dark", width: 1500, height: 950 });
}
