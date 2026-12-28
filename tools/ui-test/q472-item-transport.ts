/**
 * Q472: the item_transport add-on in the app. A path block without the add-on has no transport field; with it "Moves items"
 * shows, turning it on saves and shows the other fields, a choice and a switch save, and every label is in the UI language.
 * Then the belt block of the starter opens with its values. Hidden window; English dark and Turkish light, both themes each.
 * Screenshots go to design/472/. usage: npx tsx tools/ui-test/q472-item-transport.ts (after npm run build:app)
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { applyStarter } from "../../src/ir/starters.ts";
import { assert, evidence, exampleProject, launchApp, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

type Field = { key: string; label: string; options?: { value: string; label: string }[] };
const OUT = evidence("design/472");
mkdirSync(OUT, { recursive: true });
const FIELDS = (JSON.parse(readFileSync("config/project-addons/item_transport.json", "utf8")).fields as { fields: Field[] }[]).flatMap((g) => g.fields);
const enType = JSON.parse(readFileSync("element-types/block/type.json", "utf8")) as { pages: { id: string; title: string }[] };
const trType = JSON.parse(readFileSync("config/element-types/tr.json", "utf8")).block as { pages: Record<string, string>; groups: Record<string, string>; fields: Record<string, { label?: string; options?: Record<string, string> }> };

for (const language of ["en", "tr"] as const) {
  const theme = language === "en" ? "dark" : "light";
  const other = theme === "dark" ? "light" : "dark";
  const page = language === "en" ? enType.pages.find((p) => p.id === "tile_entity")!.title : trType.pages.tile_entity;
  const group = language === "en" ? "Inventory" : trType.groups.Inventory;
  const label = (f: Field) => (language === "en" ? f.label : trType.fields[f.key].label!);
  const shown = (app: App, key: string) => app.eval<boolean>(`!!document.querySelector(".form [data-field=${key}]")`);
  const open = async (app: App, name: string) => {
    await app.waitFor(`document.querySelector(".tile")`);
    await app.click(".tile", name, { double: true });
    await app.waitFor(`document.querySelector(".edname")?.textContent === ${JSON.stringify(name)}`);
    await app.click(".pageindex .pgi", page);
    await app.waitFor(`document.querySelector(".pgsec[data-page=tile_entity]")`);
    if (!(await shown(app, "hasInventory"))) await app.click(".fgtoggle", group);
    await app.waitFor(`document.querySelector(".form [data-field=hasInventory]")`);
  };
  const shots = async (app: App, key: string, name: string) => {
    await app.eval(`document.querySelector(".form [data-field=${key}]").scrollIntoView({ block: "center" })`);
    for (const t of [other, theme] as const) {
      await app.setTheme(t);
      await app.sleep(500);
      await app.shot(`${OUT}/${name}-${language}-${t}.png`);
    }
  };

  // Without the add-on.
  const plain = exampleProject();
  addElement(plain, "block", "conveyor", { name: "Conveyor", texture: "textures/ruby_block.png", connectedPattern: "Path" });
  const without = await launchApp({ project: plain, language, theme, width: 1440, height: 900 });
  try {
    await open(without, "Conveyor");
    assert(!(await shown(without, "transportItems")), `${language}: no transport field without the add-on`);
  } finally {
    await without.close();
  }

  const project = exampleProject();
  addElement(project, "block", "conveyor", { name: "Conveyor", texture: "textures/ruby_block.png", connectedPattern: "Path" });
  assert(applyStarter(project, "belt", { name: "iron" }).applied, "the belt starter adds");
  assert((JSON.parse(readFileSync(join(project, "mcedge.json"), "utf8")).mod.addons as string[]).includes("item_transport"), "the starter turned the add-on on");
  const stored = () => JSON.parse(readFileSync(join(project, "elements", "blocks", "conveyor.json"), "utf8")) as Record<string, unknown>;
  const saved = async (key: string, value: unknown) => {
    for (let i = 0; i < 60 && stored()[key] !== value; i++) await new Promise((r) => setTimeout(r, 100));
    assert(stored()[key] === value, `${language}: ${key} saved as ${JSON.stringify(stored()[key])}`);
  };
  const app = await launchApp({ project, language, theme, width: 1440, height: 900 });
  try {
    await open(app, "Conveyor");
    await app.waitFor(`document.querySelector(".form [data-field=transportItems]")`);
    for (const f of FIELDS.slice(1)) assert(!(await shown(app, f.key)), `${language}: ${f.key} hidden before items move`);
    await app.click(".form [data-field=transportItems] input");
    await saved("transportItems", true);
    for (const f of FIELDS) {
      await app.waitFor(`document.querySelector(".form [data-field=${f.key}]")`, 8000);
      const text = await app.eval<string>(`document.querySelector(".form [data-field=${f.key}]").textContent`);
      assert(text.includes(label(f)), `${language}: label of ${f.key}: ${text}`);
      if (!f.options) continue;
      const options = await app.eval<string[]>(`[...document.querySelector(".form [data-field=${f.key}] select").options].map((o) => o.textContent.trim())`);
      assert(JSON.stringify(options) === JSON.stringify(f.options.map((o) => (language === "en" ? o.label : trType.fields[f.key].options![o.value]))), `${language}: choices of ${f.key}: ${options}`);
    }
    await app.setValue(".form [data-field=transportOutputs] select", "1");
    await saved("transportOutputs", "All");
    await app.click(".form [data-field=transportEntities] input");
    await saved("transportEntities", false);
    assert(await app.eval<boolean>(`!document.querySelector(".form [data-field^=transport] .genmark")`), `${language}: no field is marked as not generated`);
    assert(await app.eval<boolean>(`[...document.querySelectorAll(".form [data-field^=transport]")].every((e) => e.scrollWidth <= e.clientWidth + 1)`), `${language}: no field overflows`);
    await shots(app, "transportOutputs", "fields");
  } finally {
    await app.close();
  }
  const belt = await launchApp({ project, language, theme, width: 1440, height: 900 });
  try {
    await open(belt, "Iron Belt");
    await belt.waitFor(`document.querySelector(".form [data-field=transportStoppedTexture]")`);
    await shots(belt, "transportStoppedTexture", "starter");
  } finally {
    await belt.close();
  }
  console.log(`PASS ${language}`);
}
console.log("PASS q472 item transport");
