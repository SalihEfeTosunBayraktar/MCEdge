/**
 * Q518: a world map is set up in the app. New element > World map creates one; its editor shows the minimap in its part of
 * the screen and, on a second tab, the large map; both follow the form, and without a minimap only the large map is left. A
 * second map is a problem of the project, and a procedure's Map category holds the seven blocks. Screenshots go to
 * design/518/. usage: node tools/ui-test/world-map.ts [dark|light] [en|tr] (after npm run build:app)
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, evidence, exampleProject, launchApp, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";
import { minimapBox, worldMapStyle } from "../../src/elements/worldMapLayout.ts";

const [theme, language] = [process.argv[2] === "light" ? "light" : "dark", process.argv[3] === "tr" ? "tr" : "en"] as const;
const OUT = evidence("design/518");
mkdirSync(OUT, { recursive: true });
const type = JSON.parse(readFileSync("element-types/world_map/type.json", "utf8")) as { name: string; pages: { groups: { fields: { key: string; label: string }[] }[] }[] };
const tr = JSON.parse(readFileSync("config/element-types/tr.json", "utf8")).world_map as { name: string; fields: Record<string, { label: string }> };
const label = (key: string) => (language === "tr" ? tr.fields[key].label : type.pages.flatMap((p) => p.groups.flatMap((g) => g.fields)).find((f) => f.key === key)!.label);
const typeName = language === "tr" ? tr.name : type.name;
const category = (JSON.parse(readFileSync(`config/procedure-blocks/${language}.json`, "utf8")) as { categories: Record<string, string> }).categories.map;

const CANVAS = `document.querySelector('[data-testid="map-preview"]')`;
const picture = (app: App) => app.eval<string>(`${CANVAS}.toDataURL()`);
const WS = `document.querySelector(".blocklyhost").blocklyWorkspace`;

const project = exampleProject();
addElement(project, "procedure", "main", { program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }] }] } });
const saved = () => JSON.parse(readFileSync(join(project, "elements/world_maps/atlas.json"), "utf8")) as Record<string, unknown>;
const app = await launchApp({ project, language, width: 1440, height: 900 });
const waitSaved = async (key: string, value: unknown) => {
  for (let i = 0; i < 50 && saved()[key] !== value; i++) await app.sleep(100);
  assert(saved()[key] === value, `${key} is saved as ${JSON.stringify(saved()[key])}, expected ${JSON.stringify(value)}`);
  await app.sleep(250);
};
const toggle = (key: string) => app.eval(`[...document.querySelectorAll(".frow")].find((r) => r.querySelector(":scope > label")?.textContent.trim() === ${JSON.stringify(label(key))}).querySelector('input[type="checkbox"], [role="switch"]').click()`);
try {
  await app.waitFor(`document.querySelector(".tile")`);
  await app.setTheme(theme);
  await app.click(".ctxlead .abtn.primary");
  await app.waitFor(`document.querySelector(".addpop")`);
  await app.setValue(".addpop .popsearch input", typeName);
  await app.sleep(200);
  await app.eval(`[...document.querySelectorAll(".addpop .ptype")].find((b) => b.querySelector(".pname").textContent === ${JSON.stringify(typeName)}).click()`);
  await app.waitFor(`document.querySelector(".popform input")`);
  await app.setValue(".popform input", "atlas");
  await app.key("Enter");
  await app.waitFor(CANVAS, 15000);
  await app.sleep(600);

  // The minimap where the game puts it: the canvas shows the 296 x 200 pixels of a 480 x 270 screen it is in.
  const box = () => app.eval<{ x: number; y: number; size: number }>(`JSON.parse(${CANVAS}.dataset.box)`);
  const first = await box(), at = minimapBox(worldMapStyle(saved()), 480, 270);
  assert(first.size === 96 && first.x === at.x - (480 - 296) && first.y === at.y, `top right: ${JSON.stringify(first)}`);
  const colors = await app.eval<number>(`(() => { const d = ${CANVAS}.getContext("2d").getImageData(${first.x * 2}, ${first.y * 2}, 192, 192).data, seen = new Set(); for (let i = 0; i < d.length; i += 4) seen.add(d[i] << 16 | d[i + 1] << 8 | d[i + 2]); return seen.size; })()`);
  assert(colors > 10, `the minimap shows land: ${colors} colours`);
  await app.shot(`${OUT}/editor-minimap-${theme}-${language}.png`);

  let before = await picture(app);
  await app.setField(label("size"), "140");
  await waitSaved("size", 140);
  // At most half the screen's height.
  assert((await box()).size === 135 && await picture(app) !== before, "a larger minimap, at most half the screen");
  await toggle("showCoordinates");
  await waitSaved("showCoordinates", false);
  // The select holds option indexes: 6 is bottom left.
  before = await picture(app);
  await app.setField(label("anchor"), "6");
  await waitSaved("anchor", "bottom_left");
  assert((await box()).x === 6 && (await box()).y === 200 - 135 - 6 && await picture(app) !== before, `bottom left: ${JSON.stringify(await box())}`);

  await app.click('[data-testid="map-tab-full"]');
  await app.sleep(300);
  assert(await app.eval<string>(`${CANVAS}.dataset.tab`) === "full" && await picture(app) !== before, "the large map's tab");
  await app.shot(`${OUT}/editor-large-${theme}-${language}.png`);
  await toggle("minimap");
  await waitSaved("minimap", false);
  assert(await app.eval<number>(`document.querySelectorAll('[data-testid^="map-tab-"]').length`) === 0 && await app.eval<string>(`${CANVAS}.dataset.tab`) === "full", "without a minimap only the large map");

  // The Map category of a procedure.
  await app.click(".ctxbar [data-crumb=section]");
  await app.waitFor(`document.querySelector(".tile")`);
  await app.click(".tile", "main", { double: true });
  await app.waitFor(`document.querySelector(".blocklyhost")?.dataset.blocks`);
  await app.click(".blocklyToolboxCategory", category);
  await app.sleep(500);
  const types = await app.eval<string[]>(`${WS}.getToolbox().getFlyout().getWorkspace().getTopBlocks(true).map((b) => b.type)`);
  assert(JSON.stringify(types) === JSON.stringify(["waypoint_set", "waypoint_set_all", "waypoint_remove", "waypoint_remove_all", "waypoint_show", "waypoint_exists", "map_open"]), `the Map category: ${types}`);
  await app.shot(`${OUT}/blocks-${theme}-${language}.png`);
} finally {
  await app.close();
}
console.log(`PASS world-map ${theme} ${language}`);
