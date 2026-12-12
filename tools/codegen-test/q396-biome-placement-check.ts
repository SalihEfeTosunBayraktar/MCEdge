// Q396: Overworld biome placement and custom tree vines/fruits, read from the generated output of the codegen fixture
// (temp project, no Gradle). The fixture's ruby_grove biome places itself on the surface and in caves with every climate range.
//  - spawnBiome, treeVines and treeFruits are declared by all 5 engines, spawnInCaves by the 4 modern ones;
//  - modern engines: BiomePlacementMixin adds the biome's climate points to the Overworld preset (surface at depth 0 and 1,
//    cave at genDepth) and is listed in the mixin config: Fabric's fabric mixins json, NeoForge's own json and [[mixins]] block;
//  - ruby_plains (spawnBiome false) is not placed; a project without a placed biome has no NeoForge mixin config at all;
//  - the custom tree's JSON has two attached_to_leaves decorators with the vine and fruit blocks (modern), 1.16.5 has the
//    Hanging tree decorator in code and lists the biome in Forge's BiomeManager with a registered placeholder.
// usage: node tools/codegen-test/q396-biome-placement-check.ts
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { engineCoverage } from "../../src/engines/coverage.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { generateTarget } from "../../src/generator/generate.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { makeTempDir } from "../test-temp.ts";

/** The fixture project: its elements from spec.ts and the kept textures and models of tools/codegen-test/project. */
function fixture(prefix: string): string {
  const out = makeTempDir(prefix);
  mkdirSync(out, { recursive: true });
  const made = spawnSync(process.execPath, [join(import.meta.dirname, "make.ts"), out], { encoding: "utf8" });
  assert.equal(made.status, 0, `make.ts: ${made.stderr}`);
  for (const kept of ["textures", "models"]) cpSync(join(import.meta.dirname, "project", kept), join(out, kept), { recursive: true });
  return out;
}
const dir = fixture("mcedge-q396-");
const project = loadProject(dir);
const read = (path: string) => readFileSync(path, "utf8");
const engines = listEngines();
assert.equal(engines.length, 5, "five engines");

for (const engine of engines) {
  const legacy = engine.minecraft === "1.16.5";
  const coverage = engineCoverage(engine);
  for (const field of ["spawnBiome", "treeVines", "treeFruits"]) assert.ok(coverage.biome?.[field], `${engine.id}: biome.${field} is declared`);
  assert.equal(!!coverage.biome?.spawnInCaves, !legacy, `${engine.id}: biome.spawnInCaves is ${legacy ? "not " : ""}declared (1.16.5 has no cave biomes)`);

  const out = join(dir, "out", engine.id);
  const result = generateTarget(project, dir, engine, out);
  assert.deepEqual(result.skipped.filter((s) => s.typeId === "biome"), [], `${engine.id}: no biome skipped`);
  const java = join(out, "src/main/java/dev/mcedge/wavethree");
  const biomeFile = join(out, "src/main/resources/data/wavethree/worldgen/biome/ruby_grove.json");
  assert.ok(existsSync(biomeFile), `${engine.id}: biome file`);

  if (legacy) {
    const code = read(join(java, "init/WavethreeModBiomes.java"));
    assert.ok(code.includes("BiomeManager.addBiome(net.minecraftforge.common.BiomeManager.BiomeType.WARM, new net.minecraftforge.common.BiomeManager.BiomeEntry(net.minecraft.util.RegistryKey.create(net.minecraft.util.registry.Registry.BIOME_REGISTRY, new net.minecraft.util.ResourceLocation(\"wavethree:ruby_grove\")), 10));"),
      `${engine.id}: ruby_grove listed in BiomeManager, warm (temperature 0.1..0.4)`);
    assert.ok(!code.includes("\"wavethree:ruby_plains\")), 10)"), `${engine.id}: spawnBiome false is not listed`);
    assert.ok(code.includes("registerBiomes(net.minecraftforge.event.RegistryEvent.Register<net.minecraft.world.biome.Biome> event)") && code.includes(".setRegistryName(new net.minecraft.util.ResourceLocation(\"wavethree:ruby_grove\"))"), `${engine.id}: placeholder biome registered`);
    assert.ok(code.includes("public static final class Hanging extends net.minecraft.world.gen.treedecorator.TreeDecorator"), `${engine.id}: hanging tree decorator`);
    assert.ok(code.includes(".decorators(com.google.common.collect.ImmutableList.of(new Hanging(") && code.includes("0.25F, 2)") && code.includes("0.1F, 1)"), `${engine.id}: vines and fruits on the custom tree`);
    assert.ok(read(join(java, "WavethreeMod.java")).includes("addGenericListener(net.minecraft.world.biome.Biome.class,"), `${engine.id}: placeholder registration listener`);
    // The tree's codec encodes the decorator by its registered type ("Unknown registry element" otherwise).
    assert.ok(code.includes("event.getRegistry().register(Hanging.TYPE.setRegistryName(new net.minecraft.util.ResourceLocation(\"wavethree:hanging\")));")
      && read(join(java, "WavethreeMod.java")).includes("addGenericListener(net.minecraft.world.gen.treedecorator.TreeDecoratorType.class,"), `${engine.id}: decorator type registered`);
    assert.ok(!existsSync(join(java, "mixin")), `${engine.id}: no mixins on 1.16.5`);
    continue;
  }

  // Tree decorators: the vine hangs below leaves with two free blocks, the fruit with one.
  const tree = JSON.parse(read(join(out, `src/main/resources/data/wavethree/worldgen/${engine.minecraft === "26.3" ? "feature" : "configured_feature"}/ruby_grove_tree.json`))) as Record<string, any>;
  const decorators = (tree.config ?? tree).decorators as Record<string, any>[];
  assert.equal(decorators.length, 2, `${engine.id}: two decorators`);
  assert.deepEqual(decorators.map((d) => [d.type, d.required_empty_blocks, d.directions, d.probability]), [["minecraft:attached_to_leaves", 2, ["down"], 0.25], ["minecraft:attached_to_leaves", 1, ["down"], 0.1]], `${engine.id}: decorator shapes`);
  assert.ok(JSON.stringify(decorators[0].block_provider).includes("wavethree:ruby_vine") && JSON.stringify(decorators[1].block_provider).includes("wavethree:ruby_fruit"), `${engine.id}: vine and fruit blocks`);

  // The placement mixin: surface at depth 0 and 1, the cave row at genDepth, biomes without placement left out.
  const mixin = read(join(java, "mixin/BiomePlacementMixin.java"));
  assert.ok(mixin.includes("@org.spongepowered.asm.mixin.Mixin(net.minecraft.world.level.biome.MultiNoiseBiomeSourceParameterList.Preset.class)"), `${engine.id}: targets the preset`);
  assert.ok(mixin.includes("method = \"generateOverworldBiomes\"") && mixin.includes("At(\"RETURN\")"), `${engine.id}: injects at the return of the overworld list`);
  assert.ok(mixin.includes("String[] ids = { \"wavethree:ruby_grove\" };") && !mixin.includes("ruby_plains"), `${engine.id}: only the placed biome`);
  const row = (depth: string) => `{ 0.1F, 0.4F, 0F, 0.6F, 0.1F, 0.9F, -0.4F, 0.4F, -0.5F, 0.5F, ${depth} }`;
  assert.ok(mixin.includes(`{ ${row("0F, 0F")}, ${row("1F, 1F")}, ${row("0.3F, 0.8F")} }`), `${engine.id}: surface rows at depth 0 and 1, cave row at 0.3..0.8`);
  assert.ok(mixin.includes(`${engine.minecraft === "26.3" ? "net.minecraft.resources.Identifier" : "net.minecraft.resources.ResourceLocation"}.parse(ids[i])`) && mixin.includes("catch (RuntimeException e)"), `${engine.id}: id class, missing biome skipped`);
  // Vanilla's built-in registries (VanillaRegistries, built at startup) cannot hold the mod biome: the preset is left alone there.
  const bootstrap = read(join(java, "mixin/BiomePlacementBootstrapMixin.java"));
  assert.ok(bootstrap.includes("Mixin(net.minecraft.world.level.biome.MultiNoiseBiomeSourceParameterLists.class)") && bootstrap.includes("method = \"bootstrap\"")
    && bootstrap.includes("VANILLA_BOOTSTRAP.set(true)") && bootstrap.includes("VANILLA_BOOTSTRAP.remove()"), `${engine.id}: bootstrap marked`);
  assert.ok(mixin.includes("if (dev.mcedge.wavethree.init.WavethreeModBiomePlacement.VANILLA_BOOTSTRAP.get()) return;"), `${engine.id}: built-in lists skipped`);
  assert.ok(read(join(java, "init/WavethreeModBiomePlacement.java")).includes("ThreadLocal<Boolean> VANILLA_BOOTSTRAP"), `${engine.id}: guard class`);
  const config = "src/main/resources/wavethree.mixins.json";
  const listed = JSON.parse(read(join(out, config))).mixins as string[];
  assert.ok(listed.includes("BiomePlacementMixin") && listed.includes("BiomePlacementBootstrapMixin"), `${engine.id}: listed in the mixin config`);
  if (engine.loader === "neoforge") {
    assert.ok(/\[\[mixins\]\]\s+config="wavethree\.mixins\.json"/.test(read(join(out, "src/main/resources/META-INF/neoforge.mods.toml"))), `${engine.id}: [[mixins]] block`);
    // NeoForge had no mixins before: only the biome one may be there (a Fabric-only mixin would break the dev run).
    assert.deepEqual(readdirSync(join(java, "mixin")), ["BiomePlacementBootstrapMixin.java", "BiomePlacementMixin.java"], `${engine.id}: no other mixin class`);
  }
}

// A project without a placed biome: NeoForge has no mixin config and no [[mixins]] block.
const bare = fixture("mcedge-q396-bare-");
for (const file of readdirSync(join(bare, "elements/biomes"))) {
  const path = join(bare, "elements/biomes", file);
  const element = JSON.parse(read(path)) as Record<string, unknown>;
  element.spawnBiome = false;
  element.spawnInCaves = false;
  writeFileSync(path, JSON.stringify(element, null, 2));
}
const neo = engines.find((e) => e.id === "neoforge-1.21.5")!;
const bareOut = join(bare, "out");
generateTarget(loadProject(bare), bare, neo, bareOut);
assert.ok(!existsSync(join(bareOut, "src/main/resources/wavethree.mixins.json")), "no biome placed: no NeoForge mixin config");
assert.ok(!read(join(bareOut, "src/main/resources/META-INF/neoforge.mods.toml")).includes("[[mixins]]"), "no biome placed: no [[mixins]] block");
console.log("ok: Overworld biome placement and tree vines/fruits on the 5 engines");
