// A throwaway project in which every kind of reference points at something missing (Q399), next to references that are fine.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addElement } from "../ui-test/fixtures.ts";

const START = { block: "start" };
const program = (...blocks: object[]) => ({ format: 1, variables: [], stacks: [{ x: 0, y: 0, blocks: [START, ...blocks] }] });
const widget = (extra: Record<string, unknown>) => ({ kind: "button", x: 0, y: 0, ...extra });

/** One broken reference: where Problems must show it (project path prefix) and what it is. */
export interface BrokenCase { name: string; path: string; code: string }
/** References that are fine and must stay out of Problems. */
/** Checks that report a reference to something missing (the controls may still have other problems, such as an empty name). */
export const REFERENCE_CODES = ["unknownRef", "unknownElement", "unknownProcedure", "fileNotFound", "tagNoElement", "soundMissing", "modelMissing", "structureMissing", "translationKeyMissing"];
export const FINE_PREFIXES = [
  "item/ok_item", "block/ok_snd", "block/ok_model", "structure/ok_struct", "block/ok_derived", "block/ok_hidden", "procedure/ok_prog", "gui/ok_gui", "creative_tab/ok_tab",
];

export const BROKEN: BrokenCase[] = [
  { name: "element field -> missing GUI", path: "block/b_gui.guiBoundTo", code: "unknownElement" },
  { name: "procedure field -> missing procedure", path: "block/b_proc.onRightClicked", code: "unknownProcedure" },
  { name: "registry field, bare id", path: "block/b_reg_bare.creativePickItem", code: "unknownRef" },
  { name: "registry field, modid:id", path: "block/b_reg_ns.creativePickItem", code: "unknownRef" },
  { name: "recipe slot", path: "recipe/b_recipe.recipeSlots[1]", code: "unknownRef" },
  { name: "texture file", path: "item/b_tex.texture", code: "fileNotFound" },
  { name: "sound event", path: "block/b_snd.breakSound", code: "soundMissing" },
  { name: "model file", path: "block/b_mdl.customModelName", code: "modelMissing" },
  { name: "structure template", path: "structure/b_struct.structure", code: "structureMissing" },
  { name: "GUI widget procedure", path: "gui/b_wproc.components[0].procedure", code: "unknownProcedure" },
  { name: "GUI widget slot item", path: "gui/b_wlim.components[0].limit", code: "unknownRef" },
  { name: "GUI widget image", path: "gui/b_wimg.components[0].image", code: "fileNotFound" },
  { name: "creative tab order entry", path: "creative_tab/b_tab.order[0].id", code: "unknownElement" },
  { name: "tag entry", path: "tags[0].entries[0]", code: "tagNoElement" },
  { name: "program: call_procedure", path: "procedure/b_prog.program.stacks[0].blocks[1].fields.procedure", code: "unknownProcedure" },
  { name: "program: gui_open", path: "procedure/b_prog.program.stacks[0].blocks[2].fields.gui", code: "unknownRef" },
  { name: "program: item id", path: "procedure/b_prog.program.stacks[0].blocks[3].fields.item", code: "unknownRef" },
  { name: "program: sound", path: "procedure/b_prog.program.stacks[0].blocks[4].fields.sound", code: "soundMissing" },
  { name: "program: translation key", path: "procedure/b_prog.program.stacks[0].blocks[5].inputs.key", code: "translationKeyMissing" },
];

export function buildBrokenProject(dir: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "brk", name: "Brk", version: "1.0.0", package: "brk", authors: [], description: "", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }));
  for (const sub of ["textures/items", "sounds", "models", "structures", "localization"]) mkdirSync(join(dir, sub), { recursive: true });
  for (const p of ["textures/items/ok_item.png", "sounds/ding.ogg", "models/good_model.json", "structures/hut.nbt"]) writeFileSync(join(dir, p), p.endsWith(".json") ? "{}" : "x");
  writeFileSync(join(dir, "localization/en_us.json"), JSON.stringify({ "item.brk.ok_item": "Ok" }));

  // Fine references (controls).
  addElement(dir, "item", "ok_item", { texture: "textures/items/ok_item.png" });
  addElement(dir, "block", "ok_snd", { isCustomSoundType: true, breakSound: "brk:ding", stepSound: "minecraft:block.stone.step", hitSound: "ding", fallSound: "brk:ding", placeSound: "brk:ding" });
  addElement(dir, "block", "ok_model", { customModelName: "good_model" });
  addElement(dir, "structure", "ok_struct", { structure: "hut" });
  addElement(dir, "fluid", "fl", { generateBucket: true });
  addElement(dir, "block", "ok_derived", { creativePickItem: "brk:fl_bucket" });
  addElement(dir, "block", "ok_hidden", { hasInventory: false, guiBoundTo: "ghost_gui" });
  addElement(dir, "procedure", "ok_prog", { program: program({ block: "call_procedure", fields: { procedure: "ok_prog" } }, { block: "text_translate", inputs: { key: "item.brk.ok_item" } }) });
  addElement(dir, "gui", "ok_gui", { components: [widget({ procedure: "ok_prog" })] });
  addElement(dir, "creative_tab", "ok_tab", { order: [{ kind: "element", type: "item", id: "ok_item" }, { kind: "section", title: "x" }] });

  // Broken references.
  addElement(dir, "block", "b_gui", { hasInventory: true, guiBoundTo: "ghost_gui" });
  addElement(dir, "block", "b_proc", { onRightClicked: "ghost_proc" });
  addElement(dir, "block", "b_reg_bare", { creativePickItem: "ghost_item" });
  addElement(dir, "block", "b_reg_ns", { creativePickItem: "brk:ghost_item" });
  addElement(dir, "recipe", "b_recipe", { recipeSlots: ["", "brk:ghost_item", "", "", "brk:ok_item", "", "", "", ""], recipeReturnStack: "ok_item" });
  addElement(dir, "item", "b_tex", { texture: "textures/items/nope.png" });
  addElement(dir, "block", "b_snd", { isCustomSoundType: true, breakSound: "brk:ghost_sound" });
  addElement(dir, "block", "b_mdl", { customModelName: "ghost_model" });
  addElement(dir, "structure", "b_struct", { structure: "ghost_struct" });
  addElement(dir, "gui", "b_wproc", { components: [widget({ procedure: "ghost_proc" })] });
  addElement(dir, "gui", "b_wlim", { components: [widget({ kind: "slot", id: 0, limit: "ghost_item" })] });
  addElement(dir, "gui", "b_wimg", { components: [widget({ kind: "image", image: "textures/gui/nope.png" })] });
  addElement(dir, "creative_tab", "b_tab", { order: [{ kind: "element", type: "item", id: "ghost_item" }] });
  writeFileSync(join(dir, "tags.json"), JSON.stringify({ tags: [{ type: "item", id: "brk:gems", entries: ["brk:ghost_item"] }] }));
  addElement(dir, "procedure", "b_prog", {
    program: program(
      { block: "call_procedure", fields: { procedure: "ghost_proc" } },
      { block: "gui_open", fields: { gui: "ghost_gui" } },
      { block: "player_has_item", fields: { item: "brk:ghost_item" } },
      { block: "sound_play", fields: { sound: "brk:ghost_sound" } },
      { block: "text_translate", inputs: { key: "brk.ghost.key" } },
    ),
  });
}
