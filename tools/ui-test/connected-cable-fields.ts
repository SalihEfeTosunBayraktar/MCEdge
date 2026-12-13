/**
 * Q449: the connected cable fields. "Connected model" offers Cable; choosing it shows the arm model and the three connect
 * toggles (and hides the table leg model), and the choices save. English dark and Turkish light, both themes each;
 * screenshots go to design/449/. usage: UPDATE_EVIDENCE=1 node tools/ui-test/connected-cable-fields.ts (after npm run build:app)
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, launchApp, evidence } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = evidence("design/449");
mkdirSync(OUT, { recursive: true });
const enType = JSON.parse(readFileSync("element-types/block/type.json", "utf8")) as { pages: { id: string; title: string }[] };
const trType = JSON.parse(readFileSync("config/element-types/tr.json", "utf8")).block as { pages: Record<string, string>; groups: Record<string, string>; fields: Record<string, { label?: string; options?: Record<string, string> }> };

for (const language of ["en", "tr"] as const) {
  const theme = language === "en" ? "dark" : "light";
  const other = theme === "dark" ? "light" : "dark";
  const group = (title: string) => (language === "en" ? title : trType.groups[title] ?? title);
  const page = (id: string) => (language === "en" ? enType.pages.find((p) => p.id === id)!.title : trType.pages[id]);
  const project = exampleProject();
  addElement(project, "block", "pipe_ui", { name: "Pipe", texture: "textures/ruby_block.png" });
  const stored = () => JSON.parse(readFileSync(join(project, "elements", "blocks", "pipe_ui.json"), "utf8")) as Record<string, any>;
  const waitStored = async (what: string, check: (e: Record<string, any>) => boolean) => {
    for (let i = 0; i < 60 && !check(stored()); i++) await new Promise((r) => setTimeout(r, 100));
    assert(check(stored()), `saved ${what}: ${stored().connectedPattern} ${stored().connectedItems}`);
  };
  const app = await launchApp({ project, language, theme, width: 1440, height: 900 });
  try {
    await app.waitFor(`document.querySelector(".tile")`);
    await app.click(".tile", "Pipe", { double: true });
    await app.waitFor(`document.querySelector(".edname")?.textContent === "Pipe"`);
    await app.click(".pageindex .pgi", page("visual"));
    await app.waitFor(`document.querySelector(".pgsec[data-page=visual]")`);
    if (!(await app.eval<boolean>(`!!document.querySelector(".form [data-field=connectedPattern]")`))) await app.click(".fgtoggle", group("Built-in states"));
    await app.waitFor(`document.querySelector(".form [data-field=connectedPattern]")`);
    const select = `.form [data-field=connectedPattern] select`;
    const options = await app.eval<string[]>(`[...document.querySelector(${JSON.stringify(select)}).options].map((o) => o.textContent.trim())`);
    assert(options.length === 4, `${language}: four choices ${JSON.stringify(options)}`);
    assert(options[3] === (language === "en" ? "Cable or pipe" : trType.fields.connectedPattern.options!.Cable), `${language}: cable choice ${options[3]}`);
    const shown = (key: string) => app.eval<boolean>(`!!document.querySelector(".form [data-field=${key}]")`);
    for (const key of ["connectedArmModel", "connectedEnergy", "connectedItems", "connectedSame"]) assert(!(await shown(key)), `${language}: ${key} hidden before choosing Cable`);
    await app.setValue(select, "3");
    await waitStored("cable pattern", (e) => e.connectedPattern === "Cable");
    for (const key of ["connectedArmModel", "connectedEnergy", "connectedItems", "connectedSame"]) await app.waitFor(`document.querySelector(".form [data-field=${key}]")`, 8000);
    assert(!(await shown("connectedLegModel")), `${language}: the table leg model is hidden for a cable`);
    const label = await app.eval<string>(`document.querySelector(".form [data-field=connectedItems]").textContent.trim()`);
    assert(label.includes(language === "en" ? "Connect to item blocks" : trType.fields.connectedItems.label!), `${language}: label ${label}`);
    await app.click(`.form [data-field=connectedItems] input`);
    await waitStored("items on", (e) => e.connectedItems === true);
    await app.eval(`document.querySelector(".form [data-field=connectedItems]").scrollIntoView({ block: "center" })`);
    await app.sleep(500);
    await app.shot(`${OUT}/cable-${language}-${theme}.png`);
    await app.setTheme(other);
    await app.sleep(400);
    await app.shot(`${OUT}/cable-${language}-${other}.png`);
    await app.setTheme(theme);
    console.log(`PASS ${language}`);
  } finally {
    await app.close();
  }
}
console.log("PASS connected-cable-fields");
