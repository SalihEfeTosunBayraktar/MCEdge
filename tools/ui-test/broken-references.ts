/**
 * Q399: references to something the project does not have show up in the Problems panel with their source: a block's
 * pick item that names no item (error), its model file that is not there, a procedure that plays a sound no event makes
 * and uses a translation key nothing provides (warnings), a GUI widget whose procedure was deleted. A copy of
 * examples/hello gets them; the messages are in the UI language. Screenshots go to design/399/ (LIGHT=1 light theme, TR=1 Turkish).
 *   node tools/ui-test/broken-references.ts
 */
import en from "../../config/ui-strings/en.json" with { type: "json" };
import tr from "../../config/ui-strings/tr.json" with { type: "json" };
import { addElement } from "./fixtures.ts";
import { assert, evidence, exampleProject, run } from "./cdp.ts";

const OUT = evidence("design/399");
const theme = process.env.LIGHT ? "light" : "dark";
const language = process.env.TR ? "tr" : "en";
const s = (language === "tr" ? tr : en) as Record<string, string>;
const fill = (key: string, values: Record<string, string>) => s[key].replace(/\{(\w+)\}/g, (_, n: string) => values[n] ?? "");
const suffix = `${language === "tr" ? "tr-" : ""}${theme}`;

const project = exampleProject();
const mod = "hellomcedge";
const start = { block: "start" };
addElement(project, "block", "broken_pick", { name: "Broken", texture: "textures/blocks/ruby_block.png", creativePickItem: `${mod}:ghost_item`, customModelName: "ghost_model" });
addElement(project, "procedure", "broken_prog", {
  program: { format: 1, variables: [], stacks: [{ x: 0, y: 0, blocks: [start, { block: "sound_play", fields: { sound: `${mod}:ghost_sound` } }, { block: "text_translate", inputs: { key: `${mod}.ghost.key` } }] }] },
});
addElement(project, "gui", "broken_gui", { components: [{ kind: "button", x: 0, y: 0, procedure: "ghost_proc" }] });

const rows = `[...document.querySelectorAll(".problems li[data-severity]")]`;
const row = (path: string) => `${rows}.find((li) => li.querySelector("code").textContent === ${JSON.stringify(path)})`;
const expected: [string, string, string][] = [
  ["block/broken_pick.texture", "error", fill("check.fileNotFound", { path: "textures/blocks/ruby_block.png" })],
  ["block/broken_pick.creativePickItem", "error", fill("check.unknownRef", { kind: s["check.kind.item"], value: `${mod}:ghost_item` })],
  ["block/broken_pick.customModelName", "warning", fill("check.modelMissing", { value: "ghost_model" })],
  ["procedure/broken_prog.program.stacks[0].blocks[1].fields.sound", "warning", fill("check.soundMissing", { value: `${mod}:ghost_sound` })],
  ["procedure/broken_prog.program.stacks[0].blocks[2].inputs.key", "warning", fill("check.translationKeyMissing", { value: `${mod}.ghost.key` })],
  ["gui/broken_gui.components[0].procedure", "error", fill("check.unknownProcedure", { value: "ghost_proc" })],
];

await run(async (app) => {
  await app.waitFor(`document.querySelector(".tile")`);
  if (theme === "light") await app.setTheme("light");
  await app.waitFor(`[...document.querySelectorAll(".sitem")].some((i) => /problem|sorun/i.test(i.textContent))`);
  await app.eval(`[...document.querySelectorAll(".sitem")].find((i) => /problem|sorun/i.test(i.textContent)).click()`);
  await app.waitFor(`${rows}.length > 0`);
  assert(await app.eval(`${rows}.length === ${expected.length}`), "one row per broken reference");
  for (const [path, severity, message] of expected) {
    assert(await app.eval(`!!${row(path)}`), `no problem row for ${path}`);
    assert(await app.eval(`${row(path)}.dataset.severity === ${JSON.stringify(severity)}`), `${path} is ${severity}`);
    assert(await app.eval(`${row(path)}.textContent.includes(${JSON.stringify(message)})`), `${path}: message "${message}"`);
  }
  await app.shot(`${OUT}/problems-${suffix}.png`);
}, { project, language });
