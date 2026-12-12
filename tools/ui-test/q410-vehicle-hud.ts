/**
 * Q410: the fuel tank, camera distance and engine sound fields of a vehicle (living entity, Behaviour page). A vehicle
 * shows them next to its fuel list and bank angle, a living entity that is no vehicle does not; values typed with the
 * keyboard are saved; labels translated, nothing cut off. Args: language (en|tr), theme (dark|light); both of each by
 * default. Screenshots go to design/410/. Needs `npm run build:app`; hidden window.
 *   node tools/ui-test/q410-vehicle-hud.ts [en|tr] [dark|light]
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, evidence, exampleProject, launchApp, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; the test needs the Electron app");

const languages = process.argv[2] ? [process.argv[2]] : ["en", "tr"];
const themes = (process.argv[3] ? [process.argv[3]] : ["dark", "light"]) as ("dark" | "light")[];
const NEW = ["fuelTank", "cameraDistance", "engineSound"];
const LABELS: Record<string, string[]> = {
  en: ["Tank size (seconds of driving)", "Camera distance for riders (blocks)", "Engine sound"],
  tr: ["Depo boyutu (sürüş saniyesi)", "Yolcular için kamera uzaklığı (blok)", "Motor sesi"],
};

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
const typeInto = async (app: App, key: string, text: string) => {
  await bringIntoView(app, key);
  await app.click(`${row(key)} input`);
  await app.key("a", 2);
  await app.type(text);
  await app.sleep(300);
};
const overflowing = (app: App, keys: string[]) => app.eval<string[]>(`${JSON.stringify(keys)}.flatMap((k) => {
  const r = document.querySelector('.form .frow[data-field="' + k + '"]');
  if (!r) return [];
  return [...r.querySelectorAll(":scope > label, input:not([type=checkbox])")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== "visible").map((e) => k + ":" + e.className + e.tagName);
})`);

for (const language of languages) {
  for (const theme of themes) {
    const project = exampleProject();
    addElement(project, "living_entity", "truck", { mobName: "Truck", ridable: true, vehicle: true, canControlForward: true, movementSpeed: 0.3, seats: [{ x: 0, y: 1, z: 0 }], fuel: [{ item: "minecraft:coal", seconds: 60 }] });
    addElement(project, "living_entity", "mule", { mobName: "Mule", ridable: true, canControlForward: true });
    const app = await launchApp({ project, language, theme });
    try {
      await app.waitFor(`document.querySelector(".tiles .tile")`, 60000);
      const shot = (what: string) => app.shot(evidence(`design/410/${what}-${theme}-${language}.png`));
      const tag = `${language}/${theme}`;
      // A ridable mob that is no vehicle has none of the fields.
      await openTile(app, "mule");
      await app.eval(`document.querySelector('.pgsec[data-page="behaviour"]')?.scrollIntoView()`);
      await app.sleep(600);
      let rows = await visible(app);
      for (const k of NEW) assert(!rows.includes(k), `${tag}: ${k} hidden on a mob that is no vehicle: ${rows}`);
      // The vehicle shows them.
      await openTile(app, "truck");
      await app.eval(`document.querySelector('.pgsec[data-page="behaviour"]')?.scrollIntoView()`);
      await app.sleep(600);
      rows = await visible(app);
      for (const k of NEW) assert(rows.includes(k), `${tag}: ${k} shown for a vehicle: ${rows}`);
      const labels = await app.eval<string[]>(`${JSON.stringify(NEW)}.map((k) => document.querySelector('.form .frow[data-field="' + k + '"] > label')?.textContent.trim() ?? "")`);
      LABELS[language].forEach((l, i) => assert(labels[i].startsWith(l), `${tag}: label "${labels[i]}" starts with "${l}"`));
      const tank = await app.eval<string>(`document.querySelector('${row("fuelTank")} input').value`);
      assert(tank === "600", `${tag}: default tank 600 s, got ${tank}`);
      // Keyboard: a 720 second tank, a camera 12 blocks back, an engine sound.
      await typeInto(app, "fuelTank", "720");
      await typeInto(app, "cameraDistance", "12");
      await typeInto(app, "engineSound", "minecraft:entity.minecart.riding");
      await app.key("Tab");
      await bringIntoView(app, "cameraDistance");
      await shot("fields");
      const cut = await overflowing(app, NEW);
      assert(!cut.length, `${tag}: nothing cut off: ${cut}`);
      await app.sleep(1500);
      const folder = readdirSync(join(project, "elements")).find((f) => existsSync(join(project, "elements", f, "truck.json")))!;
      const saved = JSON.parse(readFileSync(join(project, "elements", folder, "truck.json"), "utf8"));
      assert(saved.fuelTank === 720 && saved.cameraDistance === 12 && saved.engineSound === "minecraft:entity.minecart.riding", `${tag}: saved ${JSON.stringify({ t: saved.fuelTank, c: saved.cameraDistance, s: saved.engineSound })}`);
      console.log(`PASS ${tag}`);
    } finally {
      await app.close();
    }
  }
}
console.log("PASS");
