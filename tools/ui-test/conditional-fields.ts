/**
 * Q388 / Q393 / Q394: the form fields that depend on another field. The advancement's Trigger group shows only the
 * parameters of the chosen trigger; the enchantment's Effects page shows a target / kind field only while its value is
 * above 0; the procedure editor offers the vector blocks (Math category) and the vector return type. Args: language
 * (en|tr), theme (dark|light); both of each by default. Screenshots go to design/conditional-fields/. Needs
 * `npm run build:app`; hidden window.
 *   node tools/ui-test/conditional-fields.ts [en|tr] [dark|light]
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
/** All pages are sections of one scrolling form; bring a page's section into view (its fields render when it is near). */
const pageTab = async (app: App, id: string) => {
  await app.eval(`document.querySelector('.pgsec[data-page="${id}"]')?.scrollIntoView()`);
  await app.sleep(600);
};
const TRIGGERS = ["custom", "tick", "inventory_changed", "consume_item", "enchanted_item", "player_killed_entity", "summoned_entity", "location", "changed_dimension", "placed_block"];
const setField = (app: App, key: string, value: string) => app.setValue(`.form .frow[data-field="${key}"] input, .form .frow[data-field="${key}"] select`, value);

for (const language of languages) {
  for (const theme of themes) {
    const project = exampleProject();
    addElement(project, "advancement", "first_steps", {});
    addElement(project, "enchantment", "sharp_edge", {});
    addElement(project, "procedure", "swirl", {});
    const app = await launchApp({ project, language, theme });
    try {
      await app.waitFor(`document.querySelector(".tiles .tile")`, 60000);
      const shot = (what: string) => app.shot(evidence(`design/conditional-fields/${what}-${theme}-${language}.png`));
      const tag = `${language}/${theme}`;

      // Q388: the Trigger group. "Custom" shows no parameter; each trigger shows its own.
      await openTile(app, "first_steps");
      let rows = await visible(app);
      assert(rows.includes("trigger"), `${tag}: trigger select shown: ${rows}`);
      assert(!rows.some((r) => r.startsWith("trigger") && r !== "trigger"), `${tag}: custom trigger has no parameter rows: ${rows}`);
      await shot("advancement-custom");
      const expected: Record<string, string[]> = {
        inventory_changed: ["triggerItem", "triggerCount"],
        consume_item: ["triggerItem"],
        player_killed_entity: ["triggerEntity"],
        location: ["triggerBiome"],
        changed_dimension: ["triggerDimension"],
        placed_block: ["triggerBlock"],
        tick: [],
      };
      for (const [trigger, params] of Object.entries(expected)) {
        await setField(app, "trigger", String(TRIGGERS.indexOf(trigger)));
        await app.sleep(300);
        rows = (await visible(app)).filter((r) => r.startsWith("trigger") && r !== "trigger");
        assert(JSON.stringify(rows.sort()) === JSON.stringify([...params].sort()), `${tag}: trigger ${trigger} shows ${params.join(",") || "nothing"}, got ${rows}`);
        if (trigger === "inventory_changed") await shot("advancement-inventory-changed");
      }

      // Q393: the Effects page. Target and kind rows appear only while the value is above 0.
      await openTile(app, "sharp_edge");
      await pageTab(app, "effects");
      rows = await visible(app);
      for (const key of ["bonusDamage", "protection", "knockbackBonus", "speedBonus"]) assert(rows.includes(key), `${tag}: Effects page shows ${key}: ${rows}`);
      assert(!rows.includes("bonusDamageTarget") && !rows.includes("protectionAgainst"), `${tag}: target and kind rows hidden at 0: ${rows}`);
      await shot("enchantment-effects-off");
      await setField(app, "bonusDamage", "2");
      await setField(app, "protection", "1");
      await app.sleep(300);
      rows = await visible(app);
      assert(rows.includes("bonusDamageTarget") && rows.includes("protectionAgainst"), `${tag}: target and kind rows shown above 0: ${rows}`);
      await shot("enchantment-effects-on");
      await setField(app, "bonusDamage", "0");
      await app.sleep(300);
      assert(!(await visible(app)).includes("bonusDamageTarget"), `${tag}: target row hides again at 0`);

      // Q394: the procedure editor offers the vector blocks and the vector return type.
      await openTile(app, "swirl");
      await app.waitFor(`document.querySelector(".blocklyhost")?.blocklyWorkspace`, 15000);
      const WS = `document.querySelector(".blocklyhost").blocklyWorkspace`;
            const found = await app.eval<string[]>(`(async () => {
        const out = new Set();
        const tb = ${WS}.getToolbox();
        for (const item of tb.getToolboxItems()) {
          if (!item.getContents) continue;
          tb.setSelectedItem(item);
          await new Promise((r) => setTimeout(r, 150));
          for (const b of tb.getFlyout().getWorkspace().getTopBlocks(false)) out.add(b.type);
        }
        return [...out].filter((t) => t.includes("vector"));
      })()`);
      for (const block of ["vector_create", "vector_component", "return_vector"]) assert(found.includes(block), `${tag}: toolbox offers ${block}: ${found}`);
      await shot("procedure-vector-blocks");
      const returnTypes = await app.eval<string[]>(`[...document.querySelectorAll("[data-field=returnType] option")].map((o) => o.textContent.toLowerCase())`);
      assert(returnTypes.some((o) => o.includes("vector") || o.includes("vektör")), `${tag}: returnType offers vector: ${returnTypes}`);
      console.log(`PASS ${tag}`);
    } finally {
      await app.close();
    }
  }
}
console.log("PASS");
