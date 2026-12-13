/**
 * Q439 + Q440: the new block fields render and save. Energy storage group: "Comparator output" (energyComparatorPower)
 * shows only with "Stores energy" on and saves; a state override row has a "Glowing texture" choice (states.emissive:
 * same as the block / glows / does not glow) that saves. English dark and Turkish light, both themes each; screenshots go
 * to design/439/. usage: UPDATE_EVIDENCE=1 node tools/ui-test/comparator-glow-fields.ts (after npm run build:app)
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, launchApp, evidence } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = evidence("design/439");
mkdirSync(OUT, { recursive: true });
const enType = JSON.parse(readFileSync("element-types/block/type.json", "utf8")) as { pages: { id: string; title: string }[] };
const trType = JSON.parse(readFileSync("config/element-types/tr.json", "utf8")).block as { pages: Record<string, string>; groups: Record<string, string>; fields: Record<string, { label?: string; options?: Record<string, string> }> };

for (const language of ["en", "tr"] as const) {
  const theme = language === "en" ? "dark" : "light";
  const other = theme === "dark" ? "light" : "dark";
  const group = (title: string) => (language === "en" ? title : trType.groups[title] ?? title);
  const page = (id: string) => (language === "en" ? enType.pages.find((p) => p.id === id)!.title : trType.pages[id]);
  const project = exampleProject();
  addElement(project, "block", "glow_machine", {
    name: "Glow Machine", texture: "textures/ruby_block.png", hasInventory: true, hasEnergyStorage: true,
    customProperties: [{ name: "lit", type: "logic", value: "false" }],
    states: [{ stateMap: { lit: "true" }, texture: "textures/ruby_block.png" }],
  });
  const stored = () => JSON.parse(readFileSync(join(project, "elements", "blocks", "glow_machine.json"), "utf8")) as Record<string, any>;
  const waitStored = async (what: string, check: (e: Record<string, any>) => boolean) => {
    for (let i = 0; i < 60 && !check(stored()); i++) await new Promise((r) => setTimeout(r, 100));
    assert(check(stored()), `saved ${what}: ${JSON.stringify(stored().states) + " " + stored().energyComparatorPower}`);
  };
  const app = await launchApp({ project, language, theme, width: 1440, height: 900 });
  try {
    await app.waitFor(`document.querySelector(".tile")`);
    await app.click(".tile", "Glow Machine", { double: true });
    await app.waitFor(`document.querySelector(".edname")?.textContent === "Glow Machine"`);

    // Energy storage: the new toggle is there, off by default, and saves.
    await app.click(".pageindex .pgi", page("extra"));
    await app.waitFor(`document.querySelector(".pgsec[data-page=extra] .fgp.fold")`);
    await app.click(".fgtoggle", group("Energy storage"));
    await app.waitFor(`document.querySelector(".form [data-field=energyComparatorPower]")`);
    const toggle = `.form [data-field=energyComparatorPower] input`;
    assert(await app.eval<boolean>(`document.querySelector(${JSON.stringify(toggle)}).checked === false`), `${language}: comparator output starts off`);
    const label = await app.eval<string>(`document.querySelector(".form [data-field=energyComparatorPower]").textContent.trim()`);
    const expected = language === "en" ? "Comparator output" : trType.fields.energyComparatorPower.label!;
    assert(label.includes(expected), `${language}: label ${label}`);
    await app.click(toggle);
    await waitStored("comparator on", (e) => e.energyComparatorPower === true);
    await app.eval(`document.querySelector(".form [data-field=energyComparatorPower]").scrollIntoView({ block: "center" })`);
    await app.sleep(500);
    await app.shot(`${OUT}/energy-${language}-${theme}.png`);
    await app.setTheme(other);
    await app.sleep(400);
    await app.shot(`${OUT}/energy-${language}-${other}.png`);
    await app.setTheme(theme);

    // With the energy off the toggle is hidden again.
    await app.click(".fgtoggle", group("Energy storage"));

    // State overrides: the row has the glow choice.
    await app.click(".pageindex .pgi", page("states"));
    await app.waitFor(`document.querySelector("[data-field=states]")`);
    await app.waitFor(`document.querySelector("[data-field='states[0].emissive']")`, 8000);
    const select = `[data-field="states[0].emissive"] select`;
    const options = await app.eval<string[]>(`[...document.querySelector(${JSON.stringify(select)}).options].map((o) => o.textContent.trim())`);
    const want = language === "en" ? ["Same as the block", "Glows", "Does not glow"] : ["inherit", "on", "off"].map((v) => trType.fields["states.emissive"].options![v]);
    assert(JSON.stringify(options) === JSON.stringify(want), `${language}: glow options ${JSON.stringify(options)} want ${JSON.stringify(want)}`);
    await app.setValue(select, "1");
    await waitStored("state glows", (e) => e.states?.[0]?.emissive === "on");
    await app.eval(`document.querySelector(${JSON.stringify(select)}).scrollIntoView({ block: "center" })`);
    await app.sleep(500);
    await app.shot(`${OUT}/states-${language}-${theme}.png`);
    await app.setTheme(other);
    await app.sleep(400);
    await app.shot(`${OUT}/states-${language}-${other}.png`);
    await app.setTheme(theme);
    console.log(`PASS ${language}`);
  } finally {
    await app.close();
  }
}
console.log("PASS comparator-glow-fields");
