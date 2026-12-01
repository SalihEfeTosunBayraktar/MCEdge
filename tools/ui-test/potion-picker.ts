/**
 * Q347: a recipe slot holding a potion item can name its potion type. Runs on a copy of examples/hello: picking
 * minecraft:potion in a recipe slot keeps the picker open with a potion type list; choosing Water saves
 * "minecraft:potion{potion:minecraft:water}", the slot is marked and its title names the type; "Any potion" goes back
 * to the plain item. A field that takes no potion type (the result) shows no list.
 * Args: theme (dark/light), language (en/tr). Screenshots go to design/347/.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, run, type App, evidence } from "./cdp.ts";

const theme = (process.argv[2] ?? "dark") as "dark" | "light";
const lang = process.argv[3] ?? "en";
const project = exampleProject();
const read = (path: string) => JSON.parse(readFileSync(join(project, "elements", path), "utf8"));
const shot = (app: App, name: string) => app.shot(evidence(`design/347/${name}-${theme}-${lang}.png`));
const slot = (n: number) => `document.querySelectorAll("[data-field=recipeSlots] .rslot")[${n}]`;
const popOpen = `document.querySelector(".regpop")`;
const saved = async (check: () => boolean, what: string) => {
  for (let i = 0; i < 40 && !check(); i++) await new Promise((r) => setTimeout(r, 100));
  assert(check(), what);
};

await run(async (app) => {
  await app.setTheme(theme);
  await app.eval(`document.querySelectorAll(".rail .rtab")[0].click()`);
  await app.waitFor(`document.querySelector(".tiles .tile")`);
  await app.eval(`[...document.querySelectorAll(".tile:not(.foldertile)")].find((e) => e.querySelector("code")?.textContent === "ruby_pickaxe")?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
  await app.waitFor(`document.querySelector(".edhead")`, 15000);
  await app.sleep(500);

  // 1. A potion item picked in a slot keeps the picker open on the potion type list.
  await app.eval(`${slot(3)}.click()`);
  await app.waitFor(popOpen);
  assert(!(await app.eval<boolean>(`!!document.querySelector(".regpop .regpotion")`)), "no potion list for an empty slot");
  await app.setValue(".regpop .regsearch input", "minecraft:potion");
  await app.sleep(150);
  await app.eval(`([...document.querySelectorAll(".regpop .texcell")].find((c) => c.dataset.value === "minecraft:potion") ?? document.querySelector(".regpop .texcell.typed")).click()`);
  await saved(() => read("recipes/ruby_pickaxe.json").recipeSlots[3] === "minecraft:potion", "slot 4 saved as minecraft:potion");
  await app.waitFor(`document.querySelector(".regpop .regpotion select")`);
  const options = await app.eval<string[]>(`[...document.querySelectorAll(".regpop .regpotion option")].map((o) => o.value)`);
  assert(options[0] === "" && options.includes("minecraft:water") && options.includes("minecraft:long_swiftness"), `potion types: ${options.slice(0, 5).join(", ")}`);
  await shot(app, "potion-type");

  // 2. Water is saved as the potion type; the slot is marked and named.
  await app.setValue(".regpop .regpotion select", "minecraft:water");
  await saved(() => read("recipes/ruby_pickaxe.json").recipeSlots[3] === "minecraft:potion{potion:minecraft:water}", "slot 4 saved as a water bottle");
  await app.waitFor(`!${popOpen}`);
  assert(await app.eval<boolean>(`!!${slot(3)}.querySelector(".rslot-potion")`), "the slot marks the potion type");
  assert(!(await app.eval<boolean>(`${slot(3)}.classList.contains("unknown")`)), "a water bottle is a known entry");
  const title = await app.eval<string>(`${slot(3)}.title`);
  assert(title.includes(":") && title.includes("minecraft:potion{potion:minecraft:water}"), `slot title names the type: ${title}`);
  await app.eval(`document.querySelector("[data-field=recipeSlots]").scrollIntoView({ block: "center" })`);
  await shot(app, "water-slot");

  // 3. Reopening shows the chosen type; Any potion goes back to the plain item.
  await app.eval(`${slot(3)}.click()`);
  await app.waitFor(`document.querySelector(".regpop .regpotion select")?.value === "minecraft:water"`);
  await app.setValue(".regpop .regpotion select", "");
  await saved(() => read("recipes/ruby_pickaxe.json").recipeSlots[3] === "minecraft:potion", "Any potion saves the plain item");

  // 4. The result field takes no potion type: no list there.
  await app.eval(`document.querySelector("[data-field=recipeReturnStack] .regpicked").click()`);
  await app.waitFor(popOpen);
  await app.setValue(".regpop .regsearch input", "minecraft:potion");
  await app.sleep(150);
  await app.key("Enter");
  await app.waitFor(`!${popOpen}`);
  await saved(() => read("recipes/ruby_pickaxe.json").recipeReturnStack === "minecraft:potion", "result saved as minecraft:potion");
  await app.eval(`document.querySelector("[data-field=recipeReturnStack] .regpicked").click()`);
  await app.waitFor(popOpen);
  assert(!(await app.eval<boolean>(`!!document.querySelector(".regpop .regpotion")`)), "no potion list on the result field");
  await app.key("Escape");
  console.log(`potion picker OK (${theme}, ${lang})`);
}, { project, theme, language: lang });
