/**
 * Q438: the machine recipe element. New element lists "Machine recipe" (in the language of the app), its editor shows the
 * Machine group (machine id, input and output lists) and the Processing group, whose energy row stays hidden until
 * "uses energy" is on, and the changes are saved to the element's JSON. Args: language (en|tr), theme (dark|light); both
 * of each by default. Screenshots go to design/438/. Needs `npm run build:app`; hidden window.
 *   node tools/ui-test/machine-recipe-editor.ts [en|tr] [dark|light]
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, evidence, exampleProject, launchApp, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; the test needs the Electron app");

const languages = process.argv[2] ? [process.argv[2]] : ["en", "tr"];
const themes = (process.argv[3] ? [process.argv[3]] : ["dark", "light"]) as ("dark" | "light")[];
const typeName = (language: string) =>
  language === "en"
    ? (JSON.parse(readFileSync("element-types/machine_recipe/type.json", "utf8")) as { name: string }).name
    : (JSON.parse(readFileSync("config/element-types/tr.json", "utf8")).machine_recipe as { name: string }).name;

const visible = (app: App) => app.eval<string[]>(`[...document.querySelectorAll(".form .frow[data-field]")].filter((r) => r.getClientRects().length > 0).map((r) => r.dataset.field)`);
const saved = (project: string) => JSON.parse(readFileSync(join(project, "elements", "machine_recipes", "grind_logs.json"), "utf8")) as Record<string, unknown>;

for (const language of languages) {
  for (const theme of themes) {
    const project = exampleProject();
    addElement(project, "machine_recipe", "grind_logs", { machine: "grinder", time: 60 });
    const app = await launchApp({ project, language, theme });
    try {
      await app.waitFor(`document.querySelector(".tiles .tile")`, 60000);
      const tag = `${language}/${theme}`;
      const shot = (what: string) => app.shot(evidence(`design/438/${what}-${theme}-${language}.png`));
      const name = typeName(language);

      // New element lists the type by its name.
      await app.click(".ctxlead .abtn.primary");
      await app.waitFor(`document.querySelector(".addpop")`);
      await app.setValue(".addpop .popsearch input", name);
      await app.sleep(300);
      assert(await app.eval<boolean>(`!![...document.querySelectorAll(".addpop .ptype")].find((b) => b.querySelector(".pname").textContent === ${JSON.stringify(name)} && !b.disabled)`), `${tag}: ${name} is in New element`);
      await shot("new-element");
      await app.key("Escape");

      // The editor: the energy row is hidden until "uses energy" is on.
      await app.eval(`[...document.querySelectorAll(".tile:not(.foldertile)")].find((e) => e.textContent.includes("grind_logs")).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
      await app.waitFor(`document.querySelector(".edhead")`, 15000);
      await app.sleep(700);
      let rows = await visible(app);
      for (const key of ["machine", "inputs", "outputs", "time", "usesEnergy"]) assert(rows.includes(key), `${tag}: the editor shows ${key}: ${rows}`);
      assert(!rows.includes("energy"), `${tag}: energy hidden while uses energy is off: ${rows}`);
      await shot("editor-energy-off");

      await app.eval(`document.querySelector('.form .frow[data-field="usesEnergy"] input').click()`);
      await app.sleep(400);
      rows = await visible(app);
      assert(rows.includes("energy"), `${tag}: energy row shown once uses energy is on: ${rows}`);
      for (let i = 0; i < 50 && saved(project).usesEnergy !== true; i++) await app.sleep(100);
      assert(saved(project).usesEnergy === true, `${tag}: usesEnergy saved: ${JSON.stringify(saved(project))}`);
      assert(saved(project).machine === "grinder" && saved(project).time === 60, `${tag}: other values kept`);
      await shot("editor-energy-on");
    } finally {
      await app.close();
    }
  }
}
console.log("machine-recipe-editor OK");
