/**
 * Q434: the energy fields of items, tools and blocks. An item and a tool show "Stores energy" and, once it is on, capacity,
 * max input, max output, "Show charge bar" and (while the bar is on) the bar colour; a block with energy shows the charging
 * station fields (slot, rate while the slot is not -1). Args: language (en|tr), theme (dark|light); both of each by default.
 * Screenshots go to design/434/. Needs `npm run build:app`; hidden window.
 *   node tools/ui-test/item-energy-fields.ts [en|tr] [dark|light]
 */
import { existsSync } from "node:fs";
import { assert, evidence, exampleProject, launchApp, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; the test needs the Electron app");

const languages = process.argv[2] ? [process.argv[2]] : ["en", "tr"];
const themes = (process.argv[3] ? [process.argv[3]] : ["dark", "light"]) as ("dark" | "light")[];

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
/** The page's section scrolls into view; its fields render when it is near. */
const pageTab = async (app: App, id: string) => {
  await app.eval(`document.querySelector('.pgsec[data-page="${id}"]')?.scrollIntoView()`);
  await app.sleep(600);
};
/** Brings one field's row to the middle of the form, so the screenshot shows the group around it. */
const show = async (app: App, key: string) => {
  await app.eval(`document.querySelector('.form .frow[data-field="${key}"]')?.scrollIntoView({ block: "center" })`);
  await app.sleep(500);
};
const click = (app: App, key: string) => app.click(`.form .frow[data-field="${key}"] input[type=checkbox]`);
const set = (app: App, key: string, value: string) => app.setValue(`.form .frow[data-field="${key}"] input, .form .frow[data-field="${key}"] select`, value);
const FIELDS = ["energyCapacity", "energyMaxReceive", "energyMaxExtract", "energyShowBar", "energyBarColor"];

for (const language of languages) {
  for (const theme of themes) {
    const project = exampleProject();
    addElement(project, "item", "cell", {});
    addElement(project, "tool", "drill", {});
    addElement(project, "block", "charger", { hasInventory: true, hasEnergyStorage: true });
    const app = await launchApp({ project, language, theme });
    try {
      await app.waitFor(`document.querySelector(".tiles .tile")`, 60000);
      const shot = (what: string) => app.shot(evidence(`design/434/${what}-${theme}-${language}.png`));
      const tag = `${language}/${theme}`;

      for (const [type, id, page] of [["item", "cell", "advanced"], ["tool", "drill", "properties"]] as const) {
        await openTile(app, id);
        await pageTab(app, page);
        let rows = await visible(app);
        assert(rows.includes("hasEnergyStorage"), `${tag}: ${type} shows Stores energy: ${rows}`);
        for (const key of FIELDS) assert(!rows.includes(key), `${tag}: ${type} hides ${key} while the item stores no energy`);
        await show(app, "hasEnergyStorage");
        await shot(`${type}-energy-off`);
        await click(app, "hasEnergyStorage");
        await app.sleep(400);
        rows = await visible(app);
        for (const key of FIELDS) assert(rows.includes(key), `${tag}: ${type} shows ${key} once it stores energy: ${rows}`);
        await show(app, "energyBarColor");
        await shot(`${type}-energy-on`);
        // The bar colour goes with the bar.
        await click(app, "energyShowBar");
        await app.sleep(300);
        rows = await visible(app);
        assert(!rows.includes("energyBarColor") && rows.includes("energyCapacity"), `${tag}: ${type} hides the colour without the bar: ${rows}`);
        await show(app, "energyShowBar");
        await shot(`${type}-energy-no-bar`);
      }

      // The charging station: a block with energy and an inventory.
      await openTile(app, "charger");
      await pageTab(app, "extra");
      // Block features: every group starts collapsed; opening Energy storage shows its fields.
      await app.click(".fgtoggle", language === "tr" ? "Enerji depolama" : "Energy storage");
      await app.waitFor(`document.querySelector(".form [data-field=energyChargeSlot]")`);
      let rows = await visible(app);
      assert(rows.includes("energyChargeSlot") && !rows.includes("energyChargeRate"), `${tag}: the charge slot is shown, the rate waits for a slot: ${rows}`);
      await show(app, "energyChargeSlot");
      await shot("block-charge-off");
      await set(app, "energyChargeSlot", "0");
      await app.sleep(400);
      rows = await visible(app);
      assert(rows.includes("energyChargeRate"), `${tag}: the rate shows once a slot is chosen: ${rows}`);
      await show(app, "energyChargeRate");
      await shot("block-charge-on");
      console.log(`PASS ${tag}`);
    } finally {
      await app.close();
    }
  }
}
console.log("PASS");
