// Q313, Q390: an MCreator workspace as a new MCEdge project: items, blocks, recipes, tools, armor, plants, fluids and loot tables
// with their textures, references and translations, its tags, sounds and global variables, the names of its procedures, a
// report of what was left out, and a project every engine generates code for (no Gradle). The workspace is written here in
// MCreator's own file layout (tool, armor, plant, tag and variable shapes as a real 2026.1 workspace stores them; sound and
// loot table shapes after the generator templates, no real workspace had one).
// usage: node tools/codegen-test/mcreator-import-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { importMcreatorWorkspace } from "../../src/import/mcreator.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { loadTags } from "../../src/tags/tags.ts";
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
    entry("OnUse", "procedure", "on_use"), entry("OnTick", "procedure", "on_tick"), entry("Gone", "item", "gone"), entry("Mob", "livingentity", "mob"),
    entry("RubyPickaxe", "tool", "ruby_pickaxe"), entry("RubyArmor", "armor", "ruby_armor"), entry("HalfArmor", "armor", "half_armor"), entry("ArmorRecipe", "recipe", "armor_recipe"),
    entry("RubyFlower", "plant", "ruby_flower"), entry("Acid", "fluid", "acid"), entry("RubyDrops", "loottable", "ruby_drops"),
  ],
  variable_elements: [
    { name: "coins", type: "number", scope: "player_persistent", value: "5" }, { name: "open", type: "logic", scope: "world", value: "true" },
    { name: "label", type: "string", scope: "map", value: "hi" }, { name: "speed", type: "number", scope: "session", value: "" },
    { name: "heading", type: "vector", scope: "map", value: "" }, { name: "lost", type: "number", scope: "nowhere", value: "1" },
    { name: "bad", type: "number", scope: "map", value: "abc" }, { name: "coins", type: "number", scope: "map", value: "1" },
  ],
  sound_elements: [
    { name: "ding", category: "block", subtitle: "Ding", files: ["ding", "ding_2"] }, { name: "odd", category: "loud", subtitle: "", files: ["ding"] },
    { name: "Bad Name", category: "block", files: ["ding"] }, { name: "nofile", category: "block", files: ["missing"] }, { name: "partial", category: "music", files: ["ding", "gone_too"] },
  ],
  tag_elements: {
    "ITEMS:gems:gems": ["CUSTOM:RubyGem", "Items.DIAMOND", "TAG:forge:ingots", "~CUSTOM:RubyGem", "CUSTOM:Gone", "CUSTOM:Mob", "EXTERNAL:othermod:thing", "CUSTOM:RubyPickaxe", "Items.IRON_INGOT"],
    "BLOCKS:minecraft:mineable/pickaxe": ["CUSTOM:RubyOre", "~CUSTOM:RubyOre"], "BLOCKS:gems:ores": ["CUSTOM:RubyOre", "TAG:gems:more_ores", "Blocks.STONE"],
    "ENTITIES:gems:mobs": ["EXTERNAL:minecraft:zombie", "CUSTOM:Mob"], "ITEMS:minecraft:head_armor": ["CUSTOM:RubyArmor.helmet"], "WEIRD:gems:x": ["CUSTOM:RubyGem"], "ITEMS:gems:empty": [],
  },
  language_map: { en_us: { "item.gems.ruby_gem": "Ruby Gem" }, tr_tr: { "item.gems.ruby_gem": "Yakut", "block.gems.other": "?", "subtitles.ding": "Cin", "subtitles.nothing": "?" } },
  workspaceSettings: { modid: "gems", modName: "Gems", version: "1.2.0", description: "Shiny", author: "Dev", websiteURL: "", license: "MIT", modElementsPackage: "net.mcreator.gems", currentGenerator: "neoforge-1.21.1" },
}));
const png = readFileSync(join(ROOT, "examples/hello/textures/ruby.png"));
put("src/main/resources/assets/gems/textures/item/ruby_gem.png", png);
put("src/main/resources/assets/gems/textures/block/ruby_ore.png", png);
put("src/main/resources/assets/gems/textures/blocks/old.png", png);
for (const path of ["item/ruby_pickaxe", "item/ruby_head", "item/ruby_body", "item/ruby_leggings", "item/ruby_boots", "block/ruby_flower", "block/acid_still", "block/acid_flowing", "item/acid_bucket", "models/armor/ruby_layer_1", "models/armor/ruby_layer_2", "models/armor/half_layer_1"]) {
  put(`src/main/resources/assets/gems/textures/${path}.png`, png);
}
for (const sound of ["ding", "ding_2"]) put(`src/main/resources/assets/gems/sounds/${sound}.ogg`, "OggS");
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
element("OnTick", "procedure", { procedurexml: "<xml></xml>" });
element("Mob", "livingentity", { name: "Mob" });
element("RubyPickaxe", "tool", {
  toolType: "Pickaxe", texture: "ruby_pickaxe", customModelName: "Normal", name: "Ruby Pickaxe", rarity: "COMMON", specialInformation: { fixedValue: [] }, creativeTabs: [v("TOOLS")],
  efficiency: 8.0, attackSpeed: 6.0, enchantability: 14, damageVsEntity: 4.0, usageCount: 500, glowCondition: { fixedValue: false }, repairItems: [v("CUSTOM:RubyGem")],
  immuneToFire: false, blockDropsTier: "NETHERITE", blocksAffected: [], attributeModifiers: [], onEntityHitWith: { name: "OnUse" },
});
element("RubyArmor", "armor", {
  enableHelmet: true, textureHelmet: "ruby_head", enableBody: true, textureBody: "ruby_body", enableLeggings: true, textureLeggings: "ruby_leggings", enableBoots: true, textureBoots: "ruby_boots",
  onHelmetTick: { name: "OnTick" }, creativeTabs: [v("COMBAT")], armorTextureFile: "ruby", helmetName: "Ruby Helmet", bodyName: "Ruby Chestplate", leggingsName: "Ruby Leggings", bootsName: "Ruby Boots",
  helmetModelName: "Default", helmetModelPart: "Helmet", helmetModelTexture: "From armor", bodyModelTexture: "From armor", helmetSpecialInformation: { fixedValue: [] }, helmetItemRenderType: 0,
  maxDamage: 25, damageValueHelmet: 3, damageValueBody: 8, damageValueLeggings: 6, damageValueBoots: 3, enchantability: 12, toughness: 1.5, knockbackResistance: 0.1,
  equipSound: v(""), repairItems: [v("CUSTOM:RubyGem")], rarity: "RARE",
});
element("HalfArmor", "armor", { enableHelmet: true, textureHelmet: "ruby_head", armorTextureFile: "half", helmetName: "Half Helmet", maxDamage: 10, rarity: "COMMON" });
element("ArmorRecipe", "recipe", {
  recipeType: "Crafting", recipeShapeless: false, recipeRetstackSize: 1, recipeReturnStack: v("CUSTOM:RubyArmor.helmet"),
  recipeSlots: ["CUSTOM:RubyGem", "CUSTOM:RubyGem", "CUSTOM:RubyGem", "CUSTOM:RubyGem", "", "CUSTOM:RubyGem", "", "", ""].map(v), namespace: "mod", name: "armor_recipe",
});
element("RubyFlower", "plant", {
  renderType: 12, texture: "ruby_flower", textureBottom: "", customModelName: "Cross model", itemTexture: "", particleTexture: "", tintType: "No tint", isItemTinted: false, plantType: "normal",
  suspiciousStewEffect: "SPEED", suspiciousStewDuration: 100, secondaryTreeChance: 0.1, trees: [null, null], flowerTrees: [null, null], megaTrees: [null, null],
  growapableSpawnType: "Plains", growapableMaxHeight: 3, boundingBoxes: [{ mx: 0.0, my: 0.0, mz: 0.0, Mx: 16.0, My: 8.0, Mz: 16.0, subtract: false }],
  name: "Ruby Flower", specialInformation: { fixedValue: [] }, creativeTabs: [v("DECORATIONS")], hardness: 0.0, resistance: 0.0, luminance: 3, soundOnStep: v("PLANT"),
  breakSound: v("CUSTOM:ding"), placeSound: v("CUSTOM:nope"), customDrop: v("CUSTOM:RubyGem"), dropAmount: 2, canBePlacedOn: [v("Blocks.DIRT"), v("CUSTOM:RubyOre")],
  frequencyOnChunks: 5, generateFeature: true, generationType: "Flower", patchSize: 64, restrictionBiomes: [],
});
element("Acid", "fluid", {
  textureStill: "acid_still", textureFlowing: "acid_flowing", name: "Acid", type: "WATER", luminosity: 5, density: 1200, viscosity: 1000, temperature: 300, flowRate: 5, levelDecrease: 1,
  slopeFindDistance: 4, canMultiply: false, resistance: 100, generateBucket: true, bucketName: "Acid Bucket", textureBucket: "acid_bucket", creativeTabs: [v("MISC")], rarity: "COMMON",
  fogColor: 0x336699, hasFog: true,
});
element("RubyDrops", "loottable", {
  name: "blocks/ruby_ore", namespace: "mod", type: "Block", lootTableToModify: "",
  pools: [{
    minrolls: 1, maxrolls: 2, hasbonusrolls: true, minbonusrolls: 1, maxbonusrolls: 3,
    entries: [
      { type: "item", item: v("CUSTOM:RubyGem"), weight: 3, silkTouchMode: 2, minCount: 1, maxCount: 4, minEnchantmentLevel: 0, maxEnchantmentLevel: 0, explosionDecay: true, affectedByFortune: true },
      { type: "item", item: v("Items.DIAMOND"), weight: 1, silkTouchMode: 0, minCount: 1, maxCount: 1, minEnchantmentLevel: 5, maxEnchantmentLevel: 10, explosionDecay: false, affectedByFortune: false },
    ],
  }],
});

const before = readdirSync(ws, { recursive: true }).length;
const result = importMcreatorWorkspace(join(ws, "gems.mcreator"), join(temp, "out"));
assert.equal(readdirSync(ws, { recursive: true }).length, before, "the workspace is only read");
assert.deepEqual(result.imported, { item: 2, block: 2, recipe: 4, tool: 1, armor: 2, plant: 1, fluid: 1, loot_table: 1, tags: 4, sounds: 3, variables: 4 });
assert.equal(result.textures, 14);
assert.deepEqual(result.procedures, ["OnUse", "OnTick"]);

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
assert.deepEqual(project.localization.tr_tr, { "item.gems.ruby_gem": "Yakut", "subtitles.gems.ding": "Cin" });
assert.equal(project.localization.en_us["subtitles.gems.ding"], "Ding");

// Tools, armor, plants, fluids and loot tables go through the type files' mcreator keys.
assert.deepEqual(some(get("tool", "ruby_pickaxe"), ["toolType", "texture", "blockDropsTier", "efficiency", "usageCount", "enchantability", "damageVsEntity", "attackSpeed", "repairItems", "creativeTabs", "onEntityHitWith"]), {
  toolType: "Pickaxe", texture: "textures/item/ruby_pickaxe.png", blockDropsTier: "NETHERITE", efficiency: 8, usageCount: 500, enchantability: 14, damageVsEntity: 4, attackSpeed: 6,
  repairItems: [{ item: "ruby_gem" }], creativeTabs: ["TOOLS"], onEntityHitWith: "",
});
assert.deepEqual(some(get("armor", "ruby_armor"), ["enableHelmet", "textureHelmet", "textureBoots", "armorTextureFile", "helmetModelTexture", "maxDamage", "damageValueBody", "toughness", "knockbackResistance", "repairItems", "rarity", "onHelmetTick"]), {
  enableHelmet: true, textureHelmet: "textures/item/ruby_head.png", textureBoots: "textures/item/ruby_boots.png", armorTextureFile: "textures/armor/ruby_layer_1.png", helmetModelTexture: "",
  maxDamage: 25, damageValueBody: 8, toughness: 1.5, knockbackResistance: 0.1, repairItems: [{ item: "ruby_gem" }], rarity: "RARE", onHelmetTick: "",
});
for (const layer of [1, 2]) assert.ok(existsSync(join(result.dir, `textures/armor/ruby_layer_${layer}.png`)), `armor layer ${layer} copied`);
assert.equal(get("armor", "half_armor").armorTextureFile, "", "a pair with one layer missing is not imported");
assert.ok(!existsSync(join(result.dir, "textures/armor/half_layer_1.png")));
assert.equal(get("recipe", "armor_recipe").recipeReturnStack, "gems:ruby_armor_helmet", "a piece of an armor element");
assert.deepEqual(some(get("plant", "ruby_flower"), ["texture", "model", "plantType", "suspiciousStewEffect", "customDrop", "dropAmount", "luminance", "soundOnStep", "breakSound", "placeSound", "generateFeature", "generationType", "trees1", "growapableMaxHeight"]), {
  texture: "textures/block/ruby_flower.png", model: "Cross model", plantType: "normal", suspiciousStewEffect: "", customDrop: "ruby_gem", dropAmount: 2, luminance: 3, soundOnStep: "PLANT",
  breakSound: "gems:ding", placeSound: "", generateFeature: true, generationType: "Flower", trees1: "", growapableMaxHeight: 3,
});
assert.equal(get("plant", "ruby_flower").canBePlacedOn.length, 2);
assert.deepEqual(some(get("fluid", "acid"), ["textureStill", "textureFlowing", "type", "luminosity", "density", "flowRate", "generateBucket", "bucketName", "textureBucket", "fogColor", "hasFog"]), {
  textureStill: "textures/block/acid_still.png", textureFlowing: "textures/block/acid_flowing.png", type: "WATER", luminosity: 5, density: 1200, flowRate: 5, generateBucket: true,
  bucketName: "Acid Bucket", textureBucket: "textures/item/acid_bucket.png", fogColor: "#336699", hasFog: true,
});
assert.deepEqual(some(get("loot_table", "ruby_drops"), ["name", "namespace", "type", "pools"]), {
  name: "blocks/ruby_ore", namespace: "mod", type: "Block",
  pools: [{
    minrolls: 1, maxrolls: 2, hasbonusrolls: true, minbonusrolls: 1, maxbonusrolls: 3,
    entries: [
      { type: "item", item: "ruby_gem", weight: 3, silkTouchMode: 2, minCount: 1, maxCount: 4, minEnchantmentLevel: 0, maxEnchantmentLevel: 0, explosionDecay: true, affectedByFortune: true },
      { type: "item", item: "minecraft:diamond", weight: 1, silkTouchMode: 0, minCount: 1, maxCount: 1, minEnchantmentLevel: 5, maxEnchantmentLevel: 10, explosionDecay: false, affectedByFortune: false },
    ],
  }],
});

// Tag lists, global variables and sound events of the workspace.
assert.deepEqual(loadTags(result.dir), [
  { type: "block", id: "gems:ores", entries: ["ruby_ore", "#gems:more_ores", "minecraft:stone"] },
  { type: "block", id: "minecraft:mineable/pickaxe", entries: ["ruby_ore"] },
  { type: "entity_type", id: "gems:mobs", entries: ["minecraft:zombie"] },
  { type: "item", id: "gems:gems", entries: ["ruby_gem", "minecraft:diamond", "#forge:ingots", "othermod:thing", "ruby_pickaxe", "minecraft:iron_ingot"] },
]);
assert.deepEqual(project.variables, [
  { name: "coins", type: "number", scope: "player_persistent", initial: "5" }, { name: "open", type: "logic", scope: "global_world", initial: "true" },
  { name: "label", type: "string", scope: "global_map", initial: "hi" }, { name: "speed", type: "number", scope: "global_session", initial: "0" },
]);
assert.deepEqual(JSON.parse(readFileSync(join(result.dir, "sound_events.json"), "utf8")), {
  ding: { category: "block", subtitle: true, files: ["ding", "ding_2"] }, odd: { category: "neutral", files: ["ding"] }, partial: { category: "music", files: ["ding"] },
});
for (const sound of ["ding", "ding_2"]) assert.ok(existsSync(join(result.dir, `sounds/${sound}.ogg`)), `sound file ${sound} copied`);

const left = (name: string) => result.leftOut.filter((l) => l.element === name).flatMap((l) => l.what).join(" | ");
assert.match(left("RubyGem"), /CUSTOM:GemTab.*OnUse.*somethingNew/);
assert.ok(!/unused|off|noSuchSound/.test(left("RubyGem") + left("RubyOre")), "values nobody set are not listed");
assert.equal(left("RubyOre"), "");
assert.match(left("Statue"), /missing.*Statue:JSON|Statue:JSON.*missing/);
assert.match(left("Locked"), /locked/);
assert.match(left("Bad"), /Unknown/);
assert.equal(left("OnUse"), "", "procedures are listed by name in one line, not one row each");
assert.match(left("Gone"), /elements\/Gone\.mod\.json/);
const general = left("Gems");
for (const pattern of [/procedures.*\(2\).*OnUse, OnTick/, /automatic.*\(2\)/, /"heading".*vector/, /"lost".*nowhere/, /"bad".*abc/, /"coins".*twice/, /"Bad Name"/, /"nofile".*none of its files/, /"partial".*gone_too/, /"odd".*loud/, /WEIRD:gems:x/, /tag ITEMS:gems:gems: Mob/, /"gone" in this mod/, /ruby_armor_helmet/]) {
  assert.match(general, pattern);
}
assert.match(left("RubyFlower"), /Suspicious stew effect.*Place sound/);
assert.match(left("HalfArmor"), /half_layer_2/);
assert.match(left("Mob"), /livingentity/);
assert.ok(readFileSync(join(result.dir, result.report), "utf8").includes("### Statue (block)"));
const problems = validateProject(project, result.dir).filter((p) => p.severity === "error");
assert.ok(problems.every((p) => /statue|bad|half_armor/.test(p.path)), `only what was left out is missing: ${JSON.stringify(problems)}`);

assert.throws(() => importMcreatorWorkspace(join(ws, "gems.mcreator"), join(temp, "out")), /exist|empty/i, "an existing folder is not replaced");
put("other.mcreator", "{}");
assert.throws(() => importMcreatorWorkspace(join(ws, "other.mcreator"), join(temp, "other")), /not an MCreator workspace/);
put("broken.mcreator", "{");
assert.throws(() => importMcreatorWorkspace(join(ws, "broken.mcreator"), join(temp, "other")), /cannot be read/);
assert.ok(!existsSync(join(temp, "other")), "a broken workspace leaves nothing behind");

// Without the block and the recipe that need something left out, every engine generates the project.
for (const [folder, id] of [["blocks", "statue"], ["recipes", "bad"], ["armors", "half_armor"]]) spawnSync("node", ["-e", `require("fs").rmSync(${JSON.stringify(join(result.dir, "elements", folder, `${id}.json`))})`], { windowsHide: true });
const out = spawnSync("node", ["src/cli.ts", "build", result.dir, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
assert.equal(out.status, 0, `${out.stdout}${out.stderr}`);
assert.ok(!/not generated|skipped/.test(out.stdout), out.stdout);
console.log(`mcreator-import-check OK (${result.dir})`);
