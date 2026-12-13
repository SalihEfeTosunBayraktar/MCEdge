/**
 * Q441: the multiblock structure pattern editor. On a block's extra page the "Multiblock structure" group shows the
 * pattern only with "Structure controller" on; the editor resizes the pattern, adds a legend character, paints a cell
 * with it and sets what it stands for, and every change saves. English and Turkish, dark and light each; screenshots go
 * to design/441/. usage: UPDATE_EVIDENCE=1 node tools/ui-test/structure-pattern-editor.ts (after npm run build:app)
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, launchApp, evidence } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = evidence("design/441");
mkdirSync(OUT, { recursive: true });
const enType = JSON.parse(readFileSync("element-types/block/type.json", "utf8")) as { pages: { id: string; title: string }[] };
const trType = JSON.parse(readFileSync("config/element-types/tr.json", "utf8")).block as { pages: Record<string, string>; groups: Record<string, string>; fields: Record<string, { label?: string }> };
const strings = { en: JSON.parse(readFileSync("config/ui-strings/en.json", "utf8")), tr: JSON.parse(readFileSync("config/ui-strings/tr.json", "utf8")) } as Record<"en" | "tr", Record<string, string>>;

for (const language of ["en", "tr"] as const) {
  const theme = language === "en" ? "dark" : "light";
  const other = theme === "dark" ? "light" : "dark";
  const s = strings[language];
  const group = (title: string) => (language === "en" ? title : trType.groups[title] ?? title);
  const page = (id: string) => (language === "en" ? enType.pages.find((p) => p.id === id)!.title : trType.pages[id]);
  const project = exampleProject();
  addElement(project, "block", "furnace_core", { name: "Furnace Core", texture: "textures/ruby_block.png", hasInventory: true });
  const stored = () => JSON.parse(readFileSync(join(project, "elements", "blocks", "furnace_core.json"), "utf8")) as Record<string, any>;
  const waitStored = async (what: string, check: (e: Record<string, any>) => boolean) => {
    for (let i = 0; i < 60 && !check(stored()); i++) await new Promise((r) => setTimeout(r, 100));
    assert(check(stored()), `${language}: saved ${what}: ${JSON.stringify(stored().structurePattern)}`);
  };
  const shots = async (name: string, selector: string) => {
    await app.eval(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "center" })`);
    await app.sleep(500);
    await app.shot(`${OUT}/${name}-${language}-${theme}.png`);
    await app.setTheme(other);
    await app.sleep(400);
    await app.shot(`${OUT}/${name}-${language}-${other}.png`);
    await app.setTheme(theme);
  };
  const app = await launchApp({ project, language, theme, width: 1440, height: 900 });
  try {
    await app.waitFor(`document.querySelector(".tile")`);
    await app.click(".tile", "Furnace Core", { double: true });
    await app.waitFor(`document.querySelector(".edname")?.textContent === "Furnace Core"`);
    await app.click(".pageindex .pgi", page("extra"));
    await app.waitFor(`document.querySelector(".pgsec[data-page=extra] .fgp.fold")`);
    await app.click(".fgtoggle", group("Multiblock structure"));
    await app.waitFor(`document.querySelector(".form [data-field=structureController]")`);

    // The pattern shows only for a controller.
    assert(!(await app.eval<boolean>(`!!document.querySelector(".form [data-field=structurePattern]")`)), `${language}: the pattern is hidden until the block is a controller`);
    const label = await app.eval<string>(`document.querySelector(".form [data-field=structureController]").textContent.trim()`);
    const expected = language === "en" ? "Structure controller" : trType.fields.structureController.label!;
    assert(label.includes(expected), `${language}: label ${label}`);
    await app.click(".form [data-field=structureController] input");
    await waitStored("controller on", (e) => e.structureController === true);
    await app.waitFor(`document.querySelector(".form [data-field=structurePattern] .spattern")`);

    // Size: three layers of the default 3 by 3.
    await app.setValue(".spattern-size label:nth-child(3) input", "3");
    await waitStored("three layers", (e) => e.structurePattern?.layers?.length === 3);
    const tabs = await app.eval<string[]>(`[...document.querySelectorAll(".spattern-layers [role=tab]")].map((b) => b.textContent.trim())`);
    assert(JSON.stringify(tabs) === JSON.stringify([1, 2, 3].map((n) => s["pattern.layer"].replace("{n}", String(n)))), `${language}: layer tabs ${JSON.stringify(tabs)}`);

    // A new character "a" painted on the first cell of layer 1, then set to stand for any block.
    await app.click(".minibar .mbtn", s["pattern.addKey"]);
    await waitStored("new character", (e) => e.structurePattern?.legend?.some((l: any) => l.key === "a"));
    await app.click(".spattern-key", "a");
    await app.click(".spattern-grid .spattern-cell:nth-child(1)");
    await waitStored("painted cell", (e) => e.structurePattern.layers[0][0] === "a  ");
    await app.setValue(".spattern-legend .fpair:last-of-type select", "controller");
    await waitStored("character kind", (e) => e.structurePattern.legend.find((l: any) => l.key === "a")?.block === "controller");
    // Two controllers is a problem the form reports.
    await app.waitFor(`document.querySelector(".form [data-field=structurePattern] .ferr")`, 5000);
    const problem = await app.eval<string>(`document.querySelector(".form [data-field=structurePattern] .ferr").textContent.trim()`);
    assert(problem.length > 0, `${language}: two controllers are reported`);
    await shots("pattern-problem", ".form [data-field=structurePattern]");
    // Only the controller and any blocks: the pattern still needs a block to check.
    await app.setValue(".spattern-legend .fpair:last-of-type select", "any");
    await waitStored("any block", (e) => e.structurePattern.legend.find((l: any) => l.key === "a")?.block === "any");
    await app.waitFor(`document.querySelector(".form [data-field=structurePattern] .ferr")?.textContent.includes(${JSON.stringify(s["check.patternEmpty"])})`, 5000);
    // A block picked for "a" makes the pattern complete.
    await app.setValue(".spattern-legend .fpair:last-of-type select", "block");
    await app.click(".spattern-legend .fpair:last-of-type .regpicked");
    await app.setValue(".regpop .regsearch input", "iron_block");
    await app.click(`.regpop .regcells [data-value="minecraft:iron_block"]`);
    await waitStored("a block", (e) => e.structurePattern.legend.find((l: any) => l.key === "a")?.block === "minecraft:iron_block");
    await app.waitFor(`!document.querySelector(".form [data-field=structurePattern] .ferr")`, 5000);
    await app.click(".spattern-layers [role=tab]", s["pattern.layer"].replace("{n}", "2"));
    await app.waitFor(`document.querySelector(".spattern-layers [aria-selected=true]")?.textContent.trim() === ${JSON.stringify(s["pattern.layer"].replace("{n}", "2"))}`);
    await app.click(".spattern-layers [role=tab]", s["pattern.layer"].replace("{n}", "1"));
    await shots("pattern", ".form [data-field=structurePattern]");
    console.log(`PASS ${language}`);
  } finally {
    await app.close();
  }
}
console.log("PASS structure-pattern-editor");
