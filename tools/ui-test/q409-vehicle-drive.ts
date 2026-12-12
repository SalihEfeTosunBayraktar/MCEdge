/**
 * Q409: the driving fields of a vehicle (living entity, Behaviour page). A vehicle shows its movement, steering, turn rate,
 * acceleration, braking, reverse speed and engine-flooding depth; choosing "boat" with the keyboard swaps the depth for the
 * water speed, "plane" shows the flight and stall speeds and hides the reverse speed; the bank angle is there for all. Speeds show their
 * km/h next to the box and the readout follows a typed value. Labels translated, nothing cut off. Args: language (en|tr),
 * theme (dark|light); both of each by default. Screenshots go to design/409/. Needs `npm run build:app`; hidden window.
 *   node tools/ui-test/q409-vehicle-drive.ts [en|tr] [dark|light]
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, evidence, exampleProject, launchApp, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; the test needs the Electron app");

const languages = process.argv[2] ? [process.argv[2]] : ["en", "tr"];
const themes = (process.argv[3] ? [process.argv[3]] : ["dark", "light"]) as ("dark" | "light")[];
const LAND = ["vehicleMovement", "steering", "turnRate", "acceleration", "braking", "reverseSpeed", "maxWaterDepth", "bankAngle"];
const PLANE = ["flightSpeed", "stallSpeed"];

const openTile = async (app: App, id: string) => {
  await app.key("Escape");
  await app.eval(`document.querySelectorAll(".rail .rtab")[0].click()`);
  await app.waitFor(`document.querySelector(".tiles .tile")`);
  await app.eval(`[...document.querySelectorAll(".tile:not(.foldertile)")].find((e) => (e.querySelector("code")?.textContent ?? e.textContent.slice(0, ${id.length})) === ${JSON.stringify(id)}).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
  await app.waitFor(`document.querySelector(".edhead")`, 15000);
  await app.sleep(700);
};
const visible = (app: App) => app.eval<string[]>(`[...document.querySelectorAll(".form .frow[data-field]")].filter((r) => r.getClientRects().length > 0).map((r) => r.dataset.field)`);
const row = (key: string) => `.form .frow[data-field="${key}"]`;
const bringIntoView = async (app: App, key: string) => {
  await app.eval(`document.querySelector('${row(key)}')?.scrollIntoView({ block: "center" })`);
  await app.sleep(400);
};
const kmh = (app: App, key: string) => app.eval<string>(`document.querySelector('${row(key)} .kmh')?.textContent.trim() ?? ""`);
const overflowing = (app: App, keys: string[]) => app.eval<string[]>(`${JSON.stringify(keys)}.flatMap((k) => {
  const r = document.querySelector('.form .frow[data-field="' + k + '"]');
  if (!r) return [];
  return [...r.querySelectorAll(":scope > label, select, input:not([type=checkbox]), .kmh")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== "visible").map((e) => k + ":" + e.className + e.tagName);
})`);

for (const language of languages) {
  for (const theme of themes) {
    const project = exampleProject();
    addElement(project, "living_entity", "kart", { mobName: "Kart", ridable: true, vehicle: true, canControlForward: true, movementSpeed: 0.3, seats: [{ x: 0, y: 1, z: 0 }] });
    const app = await launchApp({ project, language, theme });
    try {
      await app.waitFor(`document.querySelector(".tiles .tile")`, 60000);
      const shot = (what: string) => app.shot(evidence(`design/409/${what}-${theme}-${language}.png`));
      const tag = `${language}/${theme}`;
      const unit = language === "en" ? "km/h" : "km/sa";
      await openTile(app, "kart");
      await app.eval(`document.querySelector('.pgsec[data-page="behaviour"]')?.scrollIntoView()`);
      await app.sleep(600);
      await bringIntoView(app, "vehicleMovement");
      let rows = await visible(app);
      for (const k of LAND) assert(rows.includes(k), `${tag}: ${k} shown for a land vehicle: ${rows}`);
      for (const k of [...PLANE, "waterSpeed"]) assert(!rows.includes(k), `${tag}: ${k} hidden on land: ${rows}`);
      // 0.3 settles at 0.3 / (1 - 0.546) blocks a tick = 13.2 b/s = 48 km/h.
      const ground = await kmh(app, "movementSpeed");
      assert(ground === `≈ 48 ${unit}`, `${tag}: movement speed readout "${ground}"`);
      await bringIntoView(app, "turnRate");
      await shot("land");

      // Keyboard: focus the movement select and step down to "boat".
      await app.eval(`document.querySelector('${row("vehicleMovement")} select').focus()`);
      await app.key("ArrowDown");
      await app.sleep(300);
      assert(await app.eval<string>(`document.querySelector('${row("vehicleMovement")} select').selectedOptions[0].textContent`) === (language === "en" ? "Boat" : "Tekne"), `${tag}: boat chosen`);
      rows = await visible(app);
      assert(rows.includes("waterSpeed") && !rows.includes("maxWaterDepth") && rows.includes("reverseSpeed"), `${tag}: boat rows ${rows}`);
      assert(await kmh(app, "waterSpeed") === `≈ 29 ${unit}`, `${tag}: water speed 8 b/s readout "${await kmh(app, "waterSpeed")}"`);
      // A typed water speed moves the readout: 10 b/s = 36 km/h.
      await app.click(`${row("waterSpeed")} input`);
      await app.key("a", 2);
      await app.type("10");
      await app.sleep(300);
      assert(await kmh(app, "waterSpeed") === `≈ 36 ${unit}`, `${tag}: typed water speed readout "${await kmh(app, "waterSpeed")}"`);
      await bringIntoView(app, "waterSpeed");
      await shot("boat");

      // On to "plane".
      await app.eval(`document.querySelector('${row("vehicleMovement")} select').focus()`);
      await app.key("ArrowDown");
      await app.sleep(300);
      rows = await visible(app);
      for (const k of PLANE) assert(rows.includes(k), `${tag}: ${k} shown for a plane: ${rows}`);
      assert(!rows.includes("reverseSpeed") && !rows.includes("waterSpeed") && rows.includes("maxWaterDepth"), `${tag}: plane rows ${rows}`);
      assert(await kmh(app, "flightSpeed") === `≈ 72 ${unit}`, `${tag}: flight speed 20 b/s readout "${await kmh(app, "flightSpeed")}"`);
      await bringIntoView(app, "bankAngle");
      await shot("plane");

      // Labels translated, nothing cut off, saved.
      const labels = await app.eval<string[]>(`${JSON.stringify([...LAND, ...PLANE].filter((k) => k !== "reverseSpeed"))}.map((k) => document.querySelector('.form .frow[data-field="' + k + '"] > label')?.textContent.trim() ?? "")`);
      for (const l of labels) assert(l.length > 0, `${tag}: every label has text: ${labels}`);
      assert(labels[0].startsWith(language === "en" ? "Moves" : "Hareket"), `${tag}: movement label "${labels[0]}"`);
      const cut = await overflowing(app, ["movementSpeed", ...LAND, ...PLANE]);
      assert(!cut.length, `${tag}: nothing cut off: ${cut}`);
      await app.sleep(1500);
      const folder = readdirSync(join(project, "elements")).find((f) => existsSync(join(project, "elements", f, "kart.json")))!;
      const saved = JSON.parse(readFileSync(join(project, "elements", folder, "kart.json"), "utf8"));
      assert(saved.vehicleMovement === "plane" && saved.waterSpeed === 10, `${tag}: saved ${JSON.stringify({ m: saved.vehicleMovement, w: saved.waterSpeed })}`);
      console.log(`PASS ${tag}`);
    } finally {
      await app.close();
    }
  }
}
console.log("PASS");
