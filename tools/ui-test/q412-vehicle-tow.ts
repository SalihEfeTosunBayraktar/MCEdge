/**
 * Q412: the towing fields of a vehicle (living entity, Behaviour page). A vehicle shows "Can tow" and "Can be towed"; the
 * tow hitch and towable list appear once "Can tow" is ticked, the trailer hitch, hitch item and reach once "Can be towed"
 * is; a living entity that is no vehicle has none. Clicks and typed values are saved; labels translated, nothing cut off.
 * Args: language (en|tr), theme (dark|light); both of each by default. Screenshots go to design/412/. Needs
 * `npm run build:app`; hidden window.
 *   node tools/ui-test/q412-vehicle-tow.ts [en|tr] [dark|light]
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, evidence, exampleProject, launchApp, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; the test needs the Electron app");

const languages = process.argv[2] ? [process.argv[2]] : ["en", "tr"];
const themes = (process.argv[3] ? [process.argv[3]] : ["dark", "light"]) as ("dark" | "light")[];
const SWITCHES = ["canTow", "canBeTowed"];
const TOW = ["towHitchX", "towHitchY", "towHitchZ", "towableEntities"];
const TRAILER = ["trailerHitchX", "trailerHitchY", "trailerHitchZ", "hitchItem", "hitchReach"];
const LABELS: Record<string, string[]> = {
  en: ["Can tow a trailer", "Can be towed (trailer)", "Tow hitch Z", "Hitch item", "Hitch reach (blocks)"],
  tr: ["Römork çekebilir", "Çekilebilir (römork)", "Çeki demiri Z", "Çeki eşyası", "Bağlantı menzili (blok)"],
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
const tick = async (app: App, key: string) => {
  await bringIntoView(app, key);
  // The focused row shows its help: a click on the row's label first lets the help above collapse, so the checkbox does
  // not move between the press and the release.
  await app.click(`${row(key)} > label`);
  await app.sleep(300);
  await app.click(`${row(key)} input[type=checkbox]`);
  await app.sleep(500);
};
const overflowing = (app: App, keys: string[]) => app.eval<string[]>(`${JSON.stringify(keys)}.flatMap((k) => {
  const r = document.querySelector('.form .frow[data-field="' + k + '"]');
  if (!r) return [];
  return [...r.querySelectorAll(":scope > label, input:not([type=checkbox])")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== "visible").map((e) => k + ":" + e.className + e.tagName);
})`);

for (const language of languages) {
  for (const theme of themes) {
    const project = exampleProject();
    addElement(project, "living_entity", "truck", { mobName: "Truck", ridable: true, vehicle: true, canControlForward: true, movementSpeed: 0.3, seats: [{ x: 0, y: 1, z: 0 }] });
    addElement(project, "living_entity", "mule", { mobName: "Mule", ridable: true, canControlForward: true });
    const app = await launchApp({ project, language, theme });
    try {
      await app.waitFor(`document.querySelector(".tiles .tile")`, 60000);
      const shot = (what: string) => app.shot(evidence(`design/412/${what}-${theme}-${language}.png`));
      const tag = `${language}/${theme}`;
      // A ridable mob that is no vehicle has none of the fields.
      await openTile(app, "mule");
      await app.eval(`document.querySelector('.pgsec[data-page="behaviour"]')?.scrollIntoView()`);
      await app.sleep(600);
      let rows = await visible(app);
      for (const k of [...SWITCHES, ...TOW, ...TRAILER]) assert(!rows.includes(k), `${tag}: ${k} hidden on a mob that is no vehicle: ${rows}`);
      // A vehicle shows the two switches; the hitch fields wait for them.
      await openTile(app, "truck");
      await app.eval(`document.querySelector('.pgsec[data-page="behaviour"]')?.scrollIntoView()`);
      await app.sleep(600);
      rows = await visible(app);
      for (const k of SWITCHES) assert(rows.includes(k), `${tag}: ${k} shown for a vehicle: ${rows}`);
      for (const k of [...TOW, ...TRAILER]) assert(!rows.includes(k), `${tag}: ${k} hidden until its switch is on`);
      // Clicks: can tow, can be towed.
      await tick(app, "canTow");
      rows = await visible(app);
      for (const k of TOW) assert(rows.includes(k), `${tag}: ${k} shown with "can tow": ${rows}`);
      for (const k of TRAILER) assert(!rows.includes(k), `${tag}: ${k} still hidden`);
      await tick(app, "canBeTowed");
      rows = await visible(app);
      for (const k of TRAILER) assert(rows.includes(k), `${tag}: ${k} shown with "can be towed": ${rows}`);
      const labels = await app.eval<string[]>(`["canTow", "canBeTowed", "towHitchZ", "hitchItem", "hitchReach"].map((k) => document.querySelector('.form .frow[data-field="' + k + '"] > label')?.textContent.trim() ?? "")`);
      LABELS[language].forEach((l, i) => assert(labels[i].startsWith(l), `${tag}: label "${labels[i]}" starts with "${l}"`));
      const reach = await app.eval<string>(`document.querySelector('${row("hitchReach")} input').value`);
      assert(reach === "3", `${tag}: default reach 3, got ${reach}`);
      // Keyboard: the tow hitch 3 blocks back, a 4 block reach.
      await typeInto(app, "towHitchZ", "-3");
      await typeInto(app, "hitchReach", "4");
      await app.key("Tab");
      await bringIntoView(app, "towHitchZ");
      await shot("tow-fields");
      await bringIntoView(app, "hitchItem");
      await shot("trailer-fields");
      const cut = await overflowing(app, [...SWITCHES, ...TOW, ...TRAILER]);
      assert(!cut.length, `${tag}: nothing cut off: ${cut}`);
      await app.sleep(1500);
      const folder = readdirSync(join(project, "elements")).find((f) => existsSync(join(project, "elements", f, "truck.json")))!;
      const saved = JSON.parse(readFileSync(join(project, "elements", folder, "truck.json"), "utf8"));
      assert(saved.canTow === true && saved.canBeTowed === true && saved.towHitchZ === -3 && saved.hitchReach === 4 && saved.hitchItem === "minecraft:tripwire_hook",
        `${tag}: saved ${JSON.stringify({ a: saved.canTow, b: saved.canBeTowed, z: saved.towHitchZ, r: saved.hitchReach, i: saved.hitchItem })}`);
      console.log(`PASS ${tag}`);
    } finally {
      await app.close();
    }
  }
}
console.log("PASS");
