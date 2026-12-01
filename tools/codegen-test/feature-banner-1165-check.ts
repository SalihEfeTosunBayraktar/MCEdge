// Q342: feature and banner_pattern elements are generated on forge-1.16.5 (no skip): the feature as a Feature of the mod
// with the placements as decorators (outermost first in the definition), registered as a configured feature and added
// to the chosen biomes; the banner pattern as a BannerPattern enum entry with its textures and names, its item a
// BannerPatternItem. Unsupported definitions and item-less patterns are warned. Temp project, no Gradle.
// usage: node tools/codegen-test/feature-banner-1165-check.ts
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { generateTarget } from "../../src/generator/generate.ts";
import { createProject } from "../../src/ir/createProject.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { addElement } from "../ui-test/fixtures.ts";
import { makeTempDir } from "../test-temp.ts";

const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const dir = createProject({ parent: makeTempDir("mcedge-q342-"), modId: "fb", name: "FB", package: "dev.mcedge.fb", template: "empty" });
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/p.png"), PIXEL);

const xml = (feature: string, placements: string[]) => {
  let next = "";
  for (const p of [...placements].reverse()) next = `<next>${p.slice(0, p.lastIndexOf("</block>"))}${next}</block></next>`;
  return `<xml xmlns="https://developers.google.com/blockly/xml"><block type="feature_container" deletable="false" x="40" y="40"><value name="feature">${feature}</value>${next}</block></xml>`;
};
const state = (block: string, props = "") => `<block type="blockstate_selector"><field name="block">${block}</field>${props}</block>`;
const anchor = (type: string, v: number) => `<block type="${type}"><field name="value">${v}</field></block>`;
const target = (rule: string, block: string) => `<block type="ore_target"><value name="target">${rule}</value><value name="state">${state(block)}</value></block>`;
const ore = (type: string, targets: string[]) => `<block type="${type}"><field name="size">9</field><field name="discardOnAirChance">0</field>${targets.map((t, i) => `<value name="target${i}">${t}</value>`).join("")}</block>`;

// Ore: two targets (block and tag) placing one block; count 2..5, square, triangular 10..50, biome filter.
addElement(dir, "feature", "gem_ore", { generationStep: "UNDERGROUND_ORES", restrictionBiomes: [{ biome: "minecraft:plains" }, { biome: "#minecraft:is_nether" }],
  featurexml: xml(ore("feature_ore", [target('<block type="rule_test_block_match"><field name="block">Blocks.STONE</field></block>', "Blocks.GOLD_ORE"), target('<block type="rule_test_tag_match"><field name="tag">base_stone_nether</field></block>', "Blocks.GOLD_ORE")]), [
    '<block type="placement_count"><value name="count"><block type="int_provider_uniform"><field name="min">2</field><field name="max">5</field></block></value></block>',
    '<block type="placement_in_square"></block>',
    `<block type="placement_height_triangular"><value name="min">${anchor("vertical_anchor_absolute", 10)}</value><value name="max">${anchor("vertical_anchor_below_top", 205)}</value></block>`,
    '<block type="placement_biome_filter"></block>',
  ]) });
// Simple block with a property on the surface, rarely, every overworld biome, fluid springs step.
addElement(dir, "feature", "lantern_spot", { generationStep: "FLUID_SPRINGS", restrictionBiomes: [{ biome: "#minecraft:is_overworld" }],
  featurexml: xml(`<block type="feature_simple_block"><value name="block">${state("Blocks.LANTERN", '<field name="property0">hanging</field><field name="value0">true</field>')}</value></block>`, [
    '<block type="placement_rarity"><field name="rarity">7</field></block>', '<block type="placement_in_square"></block>', '<block type="placement_heightmap"><field name="heightmap">WORLD_SURFACE_WG</field></block>',
  ]) });
// A vanilla configured feature, configured only (not placed).
addElement(dir, "feature", "ref_only", { skipPlacement: true, featurexml: xml('<block type="configured_feature_reference"><field name="feature">minecraft:ore_iron</field></block>', []) });
// Unsupported on 1.16.5: scattered ore; an ore whose targets place different blocks.
addElement(dir, "feature", "scattered", { featurexml: xml(ore("feature_scattered_ore", [target('<block type="rule_test_always_true"></block>', "Blocks.STONE")]), []) });
addElement(dir, "feature", "two_states", { featurexml: xml(ore("feature_ore", [target('<block type="rule_test_always_true"></block>', "Blocks.STONE"), target('<block type="rule_test_always_true"></block>', "Blocks.DIRT")]), []) });
addElement(dir, "banner_pattern", "gem", { name: "Gem", texture: "textures/p.png", shieldTexture: "textures/p.png", requireItem: true });
addElement(dir, "banner_pattern", "free", { name: "Free", texture: "textures/p.png", shieldTexture: "textures/p.png", requireItem: false });
addElement(dir, "item", "gem_pattern", { name: "Gem Pattern", texture: "textures/p.png", providedBannerPatterns: [{ pattern: "gem" }] });

const project = loadProject(dir);
const engine = listEngines().find((e) => e.id === "forge-1.16.5")!;
const out = join(dir, "out", engine.id);
const result = generateTarget(project, dir, engine, out);
assert.deepEqual(result.skipped.filter((s) => s.typeId === "feature" || s.typeId === "banner_pattern"), [], "nothing skipped");
const warned = (re: RegExp) => result.warnings.some((w) => re.test(w));
assert.ok(warned(/feature\/scattered: feature definition not generated \(feature_scattered_ore\)/), "scattered ore warned");
assert.ok(warned(/feature\/two_states: feature definition not generated \(ore targets placing different blocks\)/), "different ore states warned");
assert.ok(!warned(/feature\/(gem_ore|lantern_spot|ref_only)/), `supported features warn nothing: ${result.warnings.filter((w) => w.includes("feature/")).join("; ")}`);
assert.ok(warned(/banner_pattern\/free: .*pattern item/), "item-less pattern warned");
assert.ok(!warned(/banner_pattern\/gem|item\/gem_pattern/), "pattern with item warns nothing");

const java = join(out, "src/main/java/dev/mcedge/fb");
const read = (path: string) => readFileSync(join(java, path), "utf8");
const mod = read("FbMod.java");
const gem = read("worldgen/GemOreFeature.java");
// Decorators: the first placement is outermost, so it is the last call.
const P = "net.minecraft.world.gen.placement";
assert.ok(gem.includes(`.configured(net.minecraft.world.gen.feature.IFeatureConfig.NONE).decorated(${P}.Placement.DEPTH_AVERAGE.configured(new ${P}.DepthAverageConfig(30, 20))).squared().decorated(${P}.Placement.COUNT.configured(new net.minecraft.world.gen.feature.FeatureSpreadConfig(net.minecraft.world.gen.feature.FeatureSpread.of(2, 3))));`), gem);
assert.ok(gem.includes("return state.getBlock() == block0 || state.getBlock().getTags().contains(TAG1);"), "both rule tests");
assert.ok(gem.includes('TAG1 = new net.minecraft.util.ResourceLocation("minecraft:base_stone_nether")'));
assert.ok(gem.includes('new net.minecraft.world.gen.feature.OreFeatureConfig(TARGET, state("minecraft:gold_ore"), 9)'));
assert.ok(gem.includes('WorldGenRegistries.CONFIGURED_FEATURE, new net.minecraft.util.ResourceLocation("fb:gem_ore"), configured)'), "registered as fb:gem_ore");
assert.ok(gem.includes('new net.minecraft.util.ResourceLocation("minecraft:plains").equals(event.getName()) || event.getCategory() == net.minecraft.world.biome.Biome.Category.NETHER'), "biomes");
assert.ok(gem.includes("GenerationStage.Decoration.UNDERGROUND_ORES, configured"));
const lantern = read("worldgen/LanternSpotFeature.java");
assert.ok(lantern.includes('toPlace = state("minecraft:lantern", "hanging", "true");'), "state with property");
assert.ok(lantern.includes(`.decorated(${P}.Placement.HEIGHTMAP_WORLD_SURFACE.configured(${P}.IPlacementConfig.NONE)).squared().decorated(${P}.Placement.CHANCE.configured(new ${P}.ChanceConfig(7)))`), lantern);
assert.ok(lantern.includes("Decoration.VEGETAL_DECORATION") && lantern.includes("Biome.Category.NETHER || "), "springs step, overworld test");
const ref = read("worldgen/RefOnlyFeature.java");
assert.ok(ref.includes('referenced = net.minecraft.util.registry.WorldGenRegistries.CONFIGURED_FEATURE.get(new net.minecraft.util.ResourceLocation("minecraft:ore_iron"));'));
assert.ok(!ref.includes("addToBiome"), "configured only: not added to biomes");
assert.ok(!existsSync(join(java, "worldgen/ScatteredFeature.java")) && !existsSync(join(java, "worldgen/TwoStatesFeature.java")), "unsupported definitions make no class");
const features = read("init/FbModFeatures.java");
for (const id of ["gem_ore", "lantern_spot", "ref_only"]) assert.ok(features.includes(`REGISTRY.register("${id}", () -> new dev.mcedge.fb.worldgen.${id.split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join("")}Feature())`), id);
assert.ok(features.includes("ForgeRegistries.FEATURES"));
assert.ok(mod.includes("dev.mcedge.fb.init.FbModFeatures.REGISTRY.register(modBus);"));
assert.ok(mod.includes("modBus.addListener(dev.mcedge.fb.worldgen.GemOreFeature::register);") && mod.includes("EVENT_BUS.addListener(dev.mcedge.fb.worldgen.GemOreFeature::addToBiome);"));
assert.ok(mod.includes("modBus.addListener(dev.mcedge.fb.worldgen.RefOnlyFeature::register);") && !mod.includes("RefOnlyFeature::addToBiome"));
const jsonFiles = (folder: string): string[] => (existsSync(folder) ? readdirSync(folder, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? jsonFiles(join(folder, e.name)) : [join(folder, e.name)])) : []);
assert.deepEqual(jsonFiles(join(out, "src/main/resources/data/fb/worldgen")), [], "no 1.21 worldgen files");

// Banner patterns.
const patterns = read("init/FbModBannerPatterns.java");
assert.ok(patterns.includes('GEM = net.minecraft.tileentity.BannerPattern.create("FB_GEM", "fb_gem", "fb_gem", true);'), patterns);
assert.ok(patterns.includes('FREE = net.minecraft.tileentity.BannerPattern.create("FB_FREE", "fb_free", "fb_free", true);'));
assert.ok(mod.includes("dev.mcedge.fb.init.FbModBannerPatterns.init();"));
const item = read("item/GemPatternItem.java");
assert.ok(item.includes("extends net.minecraft.item.BannerPatternItem") && item.includes("super(dev.mcedge.fb.init.FbModBannerPatterns.GEM, properties"), item);
const res = join(out, "src/main/resources");
for (const kind of ["banner", "shield"]) assert.ok(existsSync(join(res, `assets/minecraft/textures/entity/${kind}/fb_gem.png`)), `${kind} texture`);
assert.ok(!existsSync(join(res, "assets/fb/textures/other/gem.png")), "no default texture copy");
const lang = JSON.parse(readFileSync(join(res, "assets/fb/lang/en_us.json"), "utf8")) as Record<string, string>;
assert.equal(lang["block.minecraft.banner.fb_gem.light_blue"], "Light Blue Gem");
assert.equal(lang["item.fb.gem_pattern.desc"], "Gem");
assert.ok(!existsSync(join(res, "data/fb/banner_pattern")), "no 1.21 banner_pattern files");

// 1.21.5 keeps its data-driven output.
const modern = listEngines().find((e) => e.id === "neoforge-1.21.5")!;
const mout = join(dir, "out", modern.id);
const mresult = generateTarget(project, dir, modern, mout);
assert.deepEqual(mresult.skipped.filter((s) => s.typeId === "feature" || s.typeId === "banner_pattern"), []);
for (const path of ["data/fb/worldgen/placed_feature/gem_ore.json", "data/fb/banner_pattern/gem.json", "data/fb/tags/banner_pattern/pattern_item/gem_pattern.json", "assets/fb/textures/entity/banner/gem.png"]) {
  assert.ok(existsSync(join(mout, "src/main/resources", path)), `${modern.id}: ${path}`);
}
console.log("ok: feature and banner_pattern on forge-1.16.5");
