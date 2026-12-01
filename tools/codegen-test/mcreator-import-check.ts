// Q313: an MCreator workspace as a new MCEdge project: items, blocks and recipes with their textures, references and
// translations, a report of what was left out, and a project every engine generates code for (no Gradle). The workspace is
// written here in MCreator's own file layout.
// usage: node tools/codegen-test/mcreator-import-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { importMcreatorWorkspace } from "../../src/import/mcreator.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const temp = makeTempDir("mcedge-q313-");
const ws = join(temp, "workspace");
const put = (path: string, content: string | Buffer) => {
  mkdirSync(dirname(join(ws, path)), { recursive: true });
  writeFileSync(join(ws, path), content);
};
const element = (name: string, type: string, definition: unknown) => put(`elements/${name}.mod.json`, JSON.stringify({ _fv: 72, _type: type, definition }));
const v = (value: string) => ({ value });

const entry = (name: string, type: string, registry_name: string) => ({ name, type, compiles: true, locked_code: name === "Locked", registry_name, ids: {}, metadata: {} });
put("gems.mcreator", JSON.stringify({
  mod_elements: [
    entry("RubyGem", "item", "ruby_gem"), entry("RubyOre", "block", "ruby_ore"), entry("Statue", "block", "statue"), entry("Locked", "item", "locked"),
    entry("RubyFromOre", "recipe", "ruby_from_ore"), entry("RubyRecipe", "recipe", "ruby_recipe"), entry("Bad", "recipe", "bad"),
    entry("OnUse", "procedure", "on_use"), entry("Gone", "item", "gone"),
  ],
  variable_elements: [{ name: "x" }], sound_elements: [], tag_elements: {},
  language_map: { en_us: { "item.gems.ruby_gem": "Ruby Gem" }, tr_tr: { "item.gems.ruby_gem": "Yakut", "block.gems.other": "?" } },
  workspaceSettings: { modid: "gems", modName: "Gems", version: "1.2.0", description: "Shiny", author: "Dev", websiteURL: "", license: "MIT", modElementsPackage: "net.mcreator.gems", currentGenerator: "neoforge-1.21.1" },
}));
const png = readFileSync(join(ROOT, "examples/hello/textures/ruby.png"));
put("src/main/resources/assets/gems/textures/item/ruby_gem.png", png);
put("src/main/resources/assets/gems/textures/block/ruby_ore.png", png);
put("src/main/resources/assets/gems/textures/blocks/old.png", png);
element("RubyGem", "item", {
  name: "Ruby Gem", texture: "ruby_gem", customModelName: "Normal", rarity: "RARE", creativeTabs: [v("MATERIALS"), v("CUSTOM:GemTab")], stackSize: 16, enchantability: 3,
  toolType: 1.0, glowCondition: { name: null, fixedValue: true }, specialInformation: { fixedValue: ["Line one", "Line two"] }, recipeRemainder: v("Items.COAL#1"),
  repairItems: [v("Items.DIAMOND"), v("CUSTOM:RubyOre")], onRightClickedInAir: { name: "OnUse" }, somethingNew: 5, unused: null, off: false,
});
element("RubyOre", "block", {
  name: "Ruby Ore", texture: "ruby_ore", textureTop: "old", itemTexture: "", customModelName: "Normal", renderType: 10, hardness: 3.5, resistance: 4.0,
  luminance: { name: null, fixedValue: 7 }, soundOnStep: v("METAL"), destroyTool: "pickaxe", customDrop: v("CUSTOM:RubyGem"), dropAmount: 2, requiresCorrectTool: true,
  rotationMode: 1, boundingBoxes: [{ mx: 0, my: 0, mz: 0, Mx: 16, My: 8, Mz: 16, subtract: false }], creativeTabs: [v("BUILDING_BLOCKS")], noSuchSound: "",
});
element("Statue", "block", { name: "Statue", texture: "missing", customModelName: "Statue:JSON", renderType: 2, hardness: 1 });
element("Locked", "item", { name: "Locked", texture: "ruby_gem" });
element("RubyFromOre", "recipe", { recipeType: "Smelting", smeltingInputStack: v("CUSTOM:RubyOre"), smeltingReturnStack: v("CUSTOM:RubyGem"), xpReward: 0.7, cookingTime: 100, namespace: "mod", name: "ruby_from_ore" });
element("RubyRecipe", "recipe", {
  recipeType: "Crafting", recipeShapeless: false, recipeRetstackSize: 4, recipeReturnStack: v("CUSTOM:RubyOre"),
  recipeSlots: ["CUSTOM:RubyGem", "", "Blocks.STONE#1", "TAG:minecraft:planks", "Items.IRON_INGOT", "", "", "", "Blocks.PLANKS#5"].map(v), namespace: "mod", name: "ruby_recipe",
});
element("Bad", "recipe", { recipeType: "Smelting", smeltingInputStack: v("CUSTOM:Unknown"), smeltingReturnStack: v("CUSTOM:RubyGem"), namespace: "mod", name: "bad" });
element("OnUse", "procedure", { procedurexml: "<xml></xml>" });

const before = readdirSync(ws, { recursive: true }).length;
const result = importMcreatorWorkspace(join(ws, "gems.mcreator"), join(temp, "out"));
assert.equal(readdirSync(ws, { recursive: true }).length, before, "the workspace is only read");
assert.deepEqual(result.imported, { item: 2, block: 2, recipe: 3 });
assert.equal(result.textures, 3);

const project = loadProject(result.dir);
assert.deepEqual([project.mod.id, project.mod.name, project.mod.version, project.mod.package, project.mod.license, project.mod.authors], ["gems", "Gems", "1.2.0", "net.mcreator.gems", "MIT", ["Dev"]]);
const get = (type: string, id: string) => project.elements[type].find((e) => e.id === id)!;
const some = (from: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.map((k) => [k, from[k]]));
assert.deepEqual(some(get("item", "ruby_gem"), ["name", "texture", "rarity", "stackSize", "enchantability", "glowCondition", "specialInformation", "recipeRemainder", "repairItems", "creativeTabs", "onRightClickedInAir"]), {
  name: "Ruby Gem", texture: "textures/item/ruby_gem.png", rarity: "RARE", stackSize: 16, enchantability: 3, glowCondition: true, specialInformation: "Line one\nLine two",
  recipeRemainder: "minecraft:charcoal", repairItems: [{ item: "minecraft:diamond" }, { item: "ruby_ore" }], creativeTabs: ["MATERIALS"], onRightClickedInAir: "",
});
assert.deepEqual(some(get("block", "ruby_ore"), ["texture", "textureTop", "hardness", "luminance", "soundOnStep", "destroyTool", "customDrop", "dropAmount", "rotationMode", "boundingBoxes"]), {
  texture: "textures/block/ruby_ore.png", textureTop: "textures/block/old.png", hardness: 3.5, luminance: 7, soundOnStep: "METAL", destroyTool: "pickaxe", customDrop: "ruby_gem", dropAmount: 2,
  rotationMode: 1, boundingBoxes: [{ mx: 0, my: 0, mz: 0, Mx: 16, My: 8, Mz: 16, subtract: false }],
});
assert.deepEqual(some(get("block", "statue"), ["texture", "customModelName", "renderType"]), { texture: "", customModelName: "Normal", renderType: 10 });
assert.deepEqual(some(get("recipe", "ruby_from_ore"), ["recipeType", "smeltingInputStack", "smeltingReturnStack", "xpReward", "cookingTime"]), {
  recipeType: "Smelting", smeltingInputStack: "ruby_ore", smeltingReturnStack: "ruby_gem", xpReward: 0.7, cookingTime: 100,
});
assert.deepEqual(get("recipe", "ruby_recipe").recipeSlots, ["ruby_gem", "", "minecraft:granite", "#minecraft:planks", "minecraft:iron_ingot", "", "", "", "minecraft:dark_oak_planks"]);
assert.deepEqual(project.localization.tr_tr, { "item.gems.ruby_gem": "Yakut" });

const left = (name: string) => result.leftOut.filter((l) => l.element === name).flatMap((l) => l.what).join(" | ");
assert.match(left("RubyGem"), /CUSTOM:GemTab.*OnUse.*somethingNew/);
assert.ok(!/unused|off|noSuchSound/.test(left("RubyGem") + left("RubyOre")), "values nobody set are not listed");
assert.equal(left("RubyOre"), "");
assert.match(left("Statue"), /missing.*Statue:JSON|Statue:JSON.*missing/);
assert.match(left("Locked"), /locked/);
assert.match(left("Bad"), /Unknown/);
assert.match(left("OnUse"), /procedure/);
assert.match(left("Gone"), /elements\/Gone\.mod\.json/);
assert.match(left("Gems"), /variables: 1/);
assert.ok(readFileSync(join(result.dir, result.report), "utf8").includes("### Statue (block)"));
const problems = validateProject(project, result.dir).filter((p) => p.severity === "error");
assert.ok(problems.every((p) => /statue|bad/.test(p.path)), `only what was left out is missing: ${JSON.stringify(problems)}`);

assert.throws(() => importMcreatorWorkspace(join(ws, "gems.mcreator"), join(temp, "out")), /exist|empty/i, "an existing folder is not replaced");
put("other.mcreator", "{}");
assert.throws(() => importMcreatorWorkspace(join(ws, "other.mcreator"), join(temp, "other")), /not an MCreator workspace/);
put("broken.mcreator", "{");
assert.throws(() => importMcreatorWorkspace(join(ws, "broken.mcreator"), join(temp, "other")), /cannot be read/);
assert.ok(!existsSync(join(temp, "other")), "a broken workspace leaves nothing behind");

// Without the block and the recipe that need something left out, every engine generates the project.
for (const [folder, id] of [["blocks", "statue"], ["recipes", "bad"]]) spawnSync("node", ["-e", `require("fs").rmSync(${JSON.stringify(join(result.dir, "elements", folder, `${id}.json`))})`], { windowsHide: true });
const out = spawnSync("node", ["src/cli.ts", "build", result.dir, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
assert.equal(out.status, 0, `${out.stdout}${out.stderr}`);
assert.ok(!/not generated|skipped/.test(out.stdout), out.stdout);
console.log(`mcreator-import-check OK (${result.dir})`);
