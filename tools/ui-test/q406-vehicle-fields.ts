/**
 * Q406: the vehicle fields of a living entity (Behaviour page, Movement group). Turning "vehicle" on with a click shows
 * the hull length, hull boxes, show vehicle health, breaks into its spawn egg and hide other riders fields; a seat row
 * has its exit side; typing a hull length and ticking a box keep the values; the labels are translated and nothing
 * overflows. Args: language (en|tr), theme (dark|light); both of each by default. Screenshots go to design/406/.
 * Needs `npm run build:app`; hidden window.
 *   node tools/ui-test/q406-vehicle-fields.ts [en|tr] [dark|light]
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, evidence, exampleProject, launchApp, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; the test needs the Electron app");

const languages = process.argv[2] ? [process.argv[2]] : ["en", "tr"];
const themes = (process.argv[3] ? [process.argv[3]] : ["dark", "light"]) as ("dark" | "light")[];
const FIELDS = ["modelLength", "hullBoxes", "showVehicleHealth", "breaksIntoItem", "hideRidersInFirstPerson"];

const openTile = async (app: App, id: string) => {
  await app.key("Escape");
  await app.eval(`document.querySelectorAll(".rail .rtab")[0].click()`);
  await app.waitFor(`document.querySelector(".tiles .tile")`);
  await app.eval(`[...document.querySelectorAll(".tile:not(.foldertile)")].find((e) => (e.querySelector("code")?.textContent ?? e.textContent.slice(0, ${id.length})) === ${JSON.stringify(id)}).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
  await app.waitFor(`document.querySelector(".edhead")`, 15000);
  await app.sleep(700);
};
/** Data-field keys of the rows that are on screen now. */
const visible = (app: App) => app.eval<string[]>(`[...document.querySelectorAll(".form .frow[data-field]")].filter((r) => r.getClientRects().length > 0).map((r) => r.dataset.field)`);
const row = (key: string) => `.form .frow[data-field="${key}"]`;
const bringIntoView = async (app: App, key: string) => {
  await app.eval(`document.querySelector('${row(key)}')?.scrollIntoView({ block: "center" })`);
  await app.sleep(400);
};
/** Rows whose label or control is cut off (wider content than its box). */
const overflowing = (app: App, keys: string[]) => app.eval<string[]>(`${JSON.stringify(keys)}.flatMap((k) => {
  const r = document.querySelector('.form .frow[data-field="' + k + '"]');
  if (!r) return [];
  return [...r.querySelectorAll(":scope > label, select, input:not([type=checkbox])")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== "visible").map((e) => k + ":" + e.tagName);
})`);

for (const language of languages) {
  for (const theme of themes) {
    const project = exampleProject();
    // The vehicle fields belong to the Vehicles add-on, which a project turns on (Q454).
    const header = JSON.parse(readFileSync(join(project, "mcedge.json"), "utf8"));
    header.mod.addons = ["vehicles"];
    writeFileSync(join(project, "mcedge.json"), JSON.stringify(header, null, 2) + "\n");
    addElement(project, "living_entity", "bus", { mobName: "Bus", ridable: true, vehicle: false, seats: [{ x: 0, y: 1, z: 1 }] });
    const app = await launchApp({ project, language, theme });
    try {
      await app.waitFor(`document.querySelector(".tiles .tile")`, 60000);
      const shot = (what: string) => app.shot(evidence(`design/406/${what}-${theme}-${language}.png`));
      const tag = `${language}/${theme}`;
      await openTile(app, "bus");
      await app.eval(`document.querySelector('.pgsec[data-page="behaviour"]')?.scrollIntoView()`);
      await app.sleep(600);
      await bringIntoView(app, "vehicle");
      let rows = await visible(app);
      assert(rows.includes("vehicle"), `${tag}: the vehicle checkbox is shown: ${rows}`);
      assert(!FIELDS.some((k) => rows.includes(k)), `${tag}: hull fields hidden while vehicle is off: ${rows}`);

      // A real click on the vehicle checkbox shows the hull fields.
      await app.click(`${row("vehicle")} input[type=checkbox]`);
      await app.sleep(300);
      rows = await visible(app);
      for (const k of FIELDS) assert(rows.includes(k), `${tag}: ${k} shown for a vehicle: ${rows}`);

      // The seat row has its exit side, five choices.
      const exits = await app.eval<string[]>(`[...document.querySelectorAll('${row("seats")} select')].flatMap((s) => [...s.options].map((o) => o.textContent.trim()))`);
      const sides = language === "en" ? ["Seat side", "Left", "Right", "Front", "Back"] : ["Koltuğun tarafı", "Sol", "Sağ", "Ön", "Arka"];
      for (const v of sides) assert(exits.includes(v), `${tag}: seat exit offers ${v}: ${exits}`);

      // From the vehicle checkbox the keyboard goes on: Tab to the hull length, type it, Tab on to "show vehicle health" and
      // tick it with Space. (A click would miss: a row shows its help text while it has focus, so the focus leaving the
      // vehicle row on mousedown moves the rows under it before mouseup.)
      const tabTo = async (key: string) => {
        for (let i = 0; i < 20 && !(await app.eval<boolean>(`!!document.activeElement?.closest('${row(key)}')`)); i++) await app.key("Tab");
        assert(await app.eval<boolean>(`!!document.activeElement?.closest('${row(key)}')`), `${tag}: Tab reaches ${key}`);
      };
      await tabTo("modelLength");
      await app.key("a", 2);
      await app.type("5");
      assert(await app.eval<string>(`document.querySelector('${row("modelLength")} input').value`) === "5", `${tag}: hull length typed`);
      await tabTo("showVehicleHealth");
      await app.key("Space");
      await app.sleep(300);
      assert(await app.eval<boolean>(`document.querySelector('${row("showVehicleHealth")} input[type=checkbox]').checked`), `${tag}: show vehicle health ticked`);

      // Saved: the typed length, the ticked box, and the seat row stored before the exit column (no outside-change merge).
      await app.sleep(1500);
      const folder = readdirSync(join(project, "elements")).find((f) => existsSync(join(project, "elements", f, "bus.json")))!;
      const saved = JSON.parse(readFileSync(join(project, "elements", folder, "bus.json"), "utf8"));
      assert(saved.modelLength === 5 && saved.showVehicleHealth === true && saved.vehicle === true, `${tag}: saved ${JSON.stringify({ l: saved.modelLength, h: saved.showVehicleHealth, v: saved.vehicle })}`);
      assert(!(await app.eval<boolean>(`!!document.querySelector(".livechip")`)), `${tag}: no "changed by the agent" chip for its own save`);

      // Labels in the chosen language.
      const labels = await app.eval<string[]>(`${JSON.stringify(FIELDS)}.map((k) => document.querySelector('.form .frow[data-field="' + k + '"] > label')?.textContent.trim() ?? "")`);
      const english = ["Hull length (blocks)", "Hull boxes", "Show vehicle health", "Breaks into its spawn egg", "Hide other riders in first person"];
      labels.forEach((l, i) => assert(language === "en" ? l.startsWith(english[i]) : l.length > 0 && !l.startsWith(english[i]), `${tag}: ${FIELDS[i]} label "${l}"`));
      const cut = await overflowing(app, ["vehicle", "seats", ...FIELDS]);
      assert(!cut.length, `${tag}: nothing cut off: ${cut}`);
      await bringIntoView(app, "seats");
      await shot("seats");
      await bringIntoView(app, "hullBoxes");
      await shot("hull-fields");

      // Off again: the hull fields go.
      await bringIntoView(app, "vehicle");
      await app.click(`${row("vehicle")} input[type=checkbox]`);
      await app.sleep(300);
      rows = await visible(app);
      assert(!FIELDS.some((k) => rows.includes(k)), `${tag}: hull fields hide again: ${rows}`);
      console.log(`PASS ${tag}`);
    } finally {
      await app.close();
    }
  }
}
console.log("PASS");
