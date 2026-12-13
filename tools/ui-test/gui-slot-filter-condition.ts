/**
 * Q447: a GUI slot has a "Filter condition" procedure field beside "Lock condition" in the widget panel. Picking a
 * procedure saves it to the slot as `filterCondition`; other slots keep none. Args: theme, language. Screenshots in design/447/.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, REPO, run, type App, evidence } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const theme = (process.argv[2] ?? "dark") as "dark" | "light";
const lang = process.argv[3] ?? "en";
const S = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
mkdirSync(join(REPO, evidence("design/447")), { recursive: true });
const project = exampleProject();
addElement(project, "gui", "stove", { type: 1, width: 176, height: 166, components: [
  { kind: "slot", x: 25, y: 30, id: 0 }, { kind: "slot", x: 61, y: 30, id: 1 },
] });
addElement(project, "procedure", "only_fuel", { title: "Only fuel", returnType: "logic" });
type W = { kind: string; id?: number; filterCondition?: string };
const saved = () => (JSON.parse(readFileSync(join(project, "elements", "guis", "stove.json"), "utf8")) as { components: W[] }).components;
const row = `[...document.querySelectorAll(".guiform .frow")].find((r) => r.textContent.includes(${JSON.stringify(S["gui.field.filterCondition"])}))`;

await run(async (app: App) => {
  await app.setTheme(theme);
  await app.waitFor(`document.querySelector(".tile")`);
  await app.click(".tile", "stove", { double: true });
  await app.waitFor(`document.querySelectorAll(".guistage .gwidget.k-slot").length === 2`);
  await app.click(".guilist .lrow", "0");
  await app.waitFor(`!!${row}`);
  const labels = await app.eval<string[]>(`[...document.querySelectorAll(".guiform .frow")].map((r) => r.querySelector("label, .flabel")?.textContent?.trim())`);
  assert(labels.includes(S["gui.field.lockCondition"]) && labels.includes(S["gui.field.filterCondition"]), `slot fields: ${labels}`);
  assert(await app.eval<boolean>(`!!${row}.querySelector(".procpicker")`), "the filter condition is a procedure picker");

  await app.eval(`${row}.querySelector(".procpicked").id = "pp"`);
  await app.click("#pp");
  await app.waitFor(`document.querySelector(".proclist")`);
  await app.type("only_fuel");
  await app.sleep(200);
  await app.key("Enter");
  await app.waitFor(`!document.querySelector(".proclistpop")`);
  await app.sleep(700);
  await app.waitFor(`!document.querySelector(".smsg.saving")`);
  assert(saved().find((w) => w.id === 0)?.filterCondition === "only_fuel", `saved: ${JSON.stringify(saved())}`);
  assert(!saved().find((w) => w.id === 1)?.filterCondition, "the other slot has no filter condition");
  await app.eval(`${row}.scrollIntoView({ block: "center" })`);
  await app.shot(evidence(`design/447/slot-filter-condition-${theme}-${lang}.png`));
  console.log(`gui slot filter condition (${theme}, ${lang}): all checks passed`);
}, { project, language: lang, theme });
