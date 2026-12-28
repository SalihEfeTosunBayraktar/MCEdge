/**
 * Q522: a feature element gets a terrain shape in the app. Choosing one shows its own fields and a cross-section that
 * follows them, "show another one" draws another size; without a shape the form is as before. A dimension's ground height
 * and hills show for the normal world type only. The Camera category of Q521 is pictured too.
 * English dark and Turkish light; screenshots go to design/522/. usage: node tools/ui-test/feature-shape-editor.ts
 * (after npm run build:app)
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, evidence, exampleProject, launchApp } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = evidence("design/522");
mkdirSync(OUT, { recursive: true });
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const trTypes = json("config/element-types/tr.json");
type Field = { key: string; label: string };
const enLabels = (type: string): Record<string, string> => Object.fromEntries(json(`element-types/${type}/type.json`).pages.flatMap((p: { groups: { fields: Field[] }[] }) => p.groups.flatMap((g) => g.fields.map((f) => [f.key, f.label]))));

for (const [language, theme] of [["en", "dark"], ["tr", "light"]] as const) {
  const label = (type: string, key: string): string => (language === "en" ? enLabels(type)[key] : trTypes[type].fields[key].label);
  const project = exampleProject();
  addElement(project, "feature", "old_ore", {});
  addElement(project, "feature", "moon_crater", { shape: "crater", shapeRadius: { min: 14, max: 20 }, craterDepth: 9, craterRim: 3 });
  addElement(project, "feature", "moon_spike", { shape: "spike", shapeRadius: { min: 4, max: 6 }, shapeHeight: { min: 18, max: 26 } });
  addElement(project, "feature", "moon_blob", { shape: "blob", shapeRadius: { min: 6, max: 10 }, blobSink: 30 });
  addElement(project, "feature", "moon_rubble", { shape: "scatter", shapeRadius: { min: 8, max: 12 }, scatterPieces: 16, scatterHeight: { min: 1, max: 3 } });
  addElement(project, "dimension", "moon", { terrainShape: "hills", biomesInDimension: [{ biome: "minecraft:desert" }] });
  addElement(project, "procedure", "main", { program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }] }] } });
  const app = await launchApp({ project, language, width: 1440, height: 900 });
  const shown = (text: string) => app.eval<boolean>(`[...document.querySelectorAll("label, .flabel, .fname")].some((l) => l.offsetParent && l.textContent.trim().startsWith(${JSON.stringify(text)}))`);
  const open = async (id: string) => {
    if (await app.eval<boolean>(`!!document.querySelector(".ctxbar [data-crumb=section]")`)) await app.click(".ctxbar [data-crumb=section]");
    await app.waitFor(`document.querySelector(".tile")`);
    await app.click(".tile", id, { double: true });
    await app.sleep(900);
  };
  const drawn = () => app.eval<{ kind: string; radius: number; low: number; high: number }>(`JSON.parse(document.querySelector('[data-testid="shape-preview"]').dataset.shape)`);
  try {
    await app.waitFor(`document.querySelector(".tile")`);
    await app.setTheme(theme);
    await open("old_ore");
    assert(!(await app.eval<boolean>(`!!document.querySelector('[data-testid="shape-preview"]')`)), `${language}: no shape, no cross-section`);
    assert(!(await shown(label("feature", "craterDepth"))), `${language}: no shape, no shape fields`);
    await app.shot(`${OUT}/none-${language}-${theme}.png`);

    await open("moon_crater");
    assert(await shown(label("feature", "craterDepth")) && !(await shown(label("feature", "blobSink"))) && !(await shown(label("feature", "spikeTip"))), `${language}: a crater has its own fields only`);
    const crater = await drawn();
    assert(crater.kind === "crater" && crater.low <= -6 && crater.low >= -9 && crater.high >= 2 && crater.high <= 3, `${language}: the crater ${JSON.stringify(crater)}`);
    await app.shot(`${OUT}/crater-${language}-${theme}.png`);
    await app.click('[data-testid="shape-another"]');
    await app.sleep(200);
    assert((await drawn()).radius !== crater.radius, `${language}: another one has another size`);
    await app.setField(label("feature", "craterDepth"), "30");
    await app.sleep(400);
    assert((await drawn()).low < -15, `${language}: a deeper crater is drawn deeper`);
    await app.sleep(800);
    assert(json(join(project, "elements/features/moon_crater.json")).craterDepth === 30, `${language}: saved`);
    for (const id of ["moon_spike", "moon_blob", "moon_rubble"]) {
      await open(id);
      const seen = await drawn();
      assert(seen.high > 0, `${language}: ${id} stands above the ground ${JSON.stringify(seen)}`);
      await app.shot(`${OUT}/${id}-${language}-${theme}.png`);
    }

    await open("moon");
    assert(await shown(label("dimension", "terrainHeight")) && await shown(label("dimension", "terrainHillWidth")), `${language}: the ground's height and hills`);
    await app.shot(`${OUT}/dimension-${language}-${theme}.png`);

    await open("main");
    await app.waitFor(`document.querySelector(".blocklyhost")?.dataset.blocks`);
    await app.click(".blocklyToolboxCategory", json(`config/procedure-blocks/${language}.json`).categories.camera);
    await app.sleep(500);
    const types = await app.eval<string[]>(`document.querySelector(".blocklyhost").blocklyWorkspace.getToolbox().getFlyout().getWorkspace().getTopBlocks(true).map((b) => b.type)`);
    assert(["camera_shake", "screen_flash", "screen_fade"].every((id) => types.includes(id)), `${language}: the Camera category: ${types}`);
    await app.shot(`${OUT}/camera-${language}-${theme}.png`);
  } finally {
    await app.close();
  }
}
console.log("PASS feature-shape-editor");
