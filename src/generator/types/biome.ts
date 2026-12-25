import type { Element } from "../../elements/model.ts";
import { blockExpr, idClass, list, qualify, str } from "../java.ts";
import { modClassName } from "../registries.ts";
import type { ElementContext, GenEnv, JavaSourceFile, ResourceFile, TagEntry, TypeModule } from "../typeModule.ts";

/**
 * Biomes: a worldgen biome file (1.16.5: with its own configured surface builder) with climate, colors, sounds,
 * particles, mob spawns, the chosen vanilla features and structures, and a tree feature (vanilla shapes or the
 * custom stem/leaves blocks, with hanging vines and fruits). Biomes appear in this mod's dimensions, which also read
 * their ground blocks and generation parameters.
 *
 * Overworld placement (Q396, spawnBiome, spawnInCaves, the gen* climate ranges): vanilla's overworld preset is
 * hardcoded Java (MultiNoiseBiomeSourceParameterList.Preset) that no datapack can extend, and a datapack override of
 * the overworld dimension would have to copy the whole vanilla list and replace it for every other mod. So the 4
 * modern engines get a small mixin that appends this mod's climate points to the preset's list (Fabric natively,
 * NeoForge through its mixin support), and 1.16.5 uses Forge's BiomeManager with a registered biome. The biome's
 * ground blocks are only read by this mod's dimensions: vanilla's overworld surface rules still decide the surface.
 * Nether placement (spawnBiomeNether) is not generated.
 */

/** Hanging tree decorations (probability per leaf, blocks that must be free in the hanging direction). */
const VINES = { probability: 0.25, free: 2 };
const FRUITS = { probability: 0.1, free: 1 };

/** A min/max range field as [min, max] in order, with a fallback when it is not stored. */
function range(value: unknown, fallback: [number, number]): [number, number] {
  const r = (value ?? {}) as { min?: unknown; max?: unknown };
  const a = Number(r.min ?? fallback[0]), b = Number(r.max ?? fallback[1]);
  return Number.isFinite(a) && Number.isFinite(b) ? [Math.min(a, b), Math.max(a, b)] : fallback;
}

/**
 * Climate rows of the biome's Overworld placement, each [temperature, humidity, continentalness, erosion, weirdness]
 * as min/max pairs followed by the depth min/max (vanilla's surface biomes sit at depth 0 and 1; a cave biome spans genDepth).
 */
export function overworldRows(biome: Record<string, unknown>): number[][] {
  const climate = [range(biome.genTemperature, [-0.5, 0.5]), range(biome.genHumidity, [-0.5, 0.5]), range(biome.genContinentalness, [0.3, 1]),
    range(biome.genErosion, [-0.5, 0.5]), range(biome.genWeirdness, [-1, 1])].flat();
  const rows: number[][] = [];
  if (biome.spawnBiome !== false) rows.push([...climate, 0, 0], [...climate, 1, 1]);
  if (biome.spawnInCaves === true) rows.push([...climate, ...range(biome.genDepth, [0.2, 0.9])]);
  return rows;
}

type Row = Record<string, unknown>;
type Json = Record<string, unknown>;

/** Decoration steps (1.21+ has fluid springs between underground decoration and vegetal decoration). */
const STEPS_MODERN = ["raw_generation", "lakes", "local_modifications", "underground_structures", "surface_structures", "strongholds",
  "underground_ores", "underground_decoration", "fluid_springs", "vegetal_decoration", "top_layer_modification"];
const STEPS_1165 = STEPS_MODERN.filter((s) => s !== "fluid_springs");

/** Vanilla features of each default feature group, "step/feature"; carvers as "carvers/x". */
const DEFAULT_FEATURES: Record<string, string[]> = {
  Caves: ["carvers/cave", "carvers/cave_extra_underground", "carvers/canyon", "lakes/lake_lava_underground"],
  Ores: ["coal_upper", "coal_lower", "iron_upper", "iron_middle", "iron_small", "gold", "gold_lower", "redstone", "redstone_lower", "diamond",
    "diamond_medium", "diamond_large", "diamond_buried", "lapis", "lapis_buried", "copper"].map((o) => `underground_ores/ore_${o}`).concat("underground_ores/underwater_magma"),
  MonsterRooms: ["underground_structures/monster_room", "underground_structures/monster_room_deep"],
  FrozenTopLayer: ["top_layer_modification/freeze_top_layer"],
  ForestGrass: ["vegetal_decoration/patch_grass_forest"],
  ForestFlowers: ["vegetal_decoration/forest_flowers"],
  AmethystGeodes: ["local_modifications/amethyst_geode"],
  Bamboo: ["vegetal_decoration/bamboo_light"],
  DeadBushes: ["vegetal_decoration/patch_dead_bush_2"],
  DesertFeatures: ["surface_structures/desert_well"],
  Dripstone: ["local_modifications/large_dripstone", "underground_decoration/dripstone_cluster", "underground_decoration/pointed_dripstone"],
  ExtraEmeraldOre: ["underground_ores/ore_emerald"],
  ExtraGoldOre: ["underground_ores/ore_gold_extra"],
  Fossils: ["underground_structures/fossil_upper", "underground_structures/fossil_lower"],
  Icebergs: ["local_modifications/iceberg_packed", "local_modifications/iceberg_blue"],
  InfestedStone: ["underground_decoration/ore_infested"],
  JungleGrass: ["vegetal_decoration/patch_grass_jungle"],
  JungleTreeForest: ["vegetal_decoration/trees_jungle"],
  LushCavesDecoration: ["lush_caves_ceiling_vegetation", "cave_vines", "lush_caves_clay", "lush_caves_vegetation", "rooted_azalea_tree", "spore_blossom", "classic_vines_cave_feature"].map((f) => `vegetal_decoration/${f}`),
  MeadowVegetation: ["vegetal_decoration/patch_grass_plain", "vegetal_decoration/flower_meadow", "vegetal_decoration/trees_meadow"],
  PlainsTallGrass: ["vegetal_decoration/patch_tall_grass"],
  ReedsAndPumpkins: ["vegetal_decoration/patch_pumpkin", "vegetal_decoration/patch_sugar_cane"],
  SavannaTrees: ["vegetal_decoration/trees_savanna"],
  SwampVegetation: ["trees_swamp", "flower_swamp", "patch_grass_normal", "patch_dead_bush", "patch_waterlily", "brown_mushroom_swamp", "red_mushroom_swamp"].map((f) => `vegetal_decoration/${f}`),
  TaigaGrassAndMushrooms: ["vegetal_decoration/patch_grass_taiga_2", "vegetal_decoration/brown_mushroom_taiga", "vegetal_decoration/red_mushroom_taiga"],
  TaigaLargeFerns: ["vegetal_decoration/patch_large_fern"],
  TaigaRocks: ["local_modifications/forest_rock"],
  TallSeagrassLush: ["vegetal_decoration/seagrass_deep"],
};

/** The same groups as 1.16.5 configured features (groups missing there are left out). */
const DEFAULT_FEATURES_1165: Record<string, string[]> = {
  Caves: ["carvers/cave", "carvers/canyon", "lakes/lake_lava"],
  Ores: ["dirt", "gravel", "granite", "diorite", "andesite", "coal", "iron", "gold", "redstone", "diamond", "lapis"].map((o) => `underground_ores/ore_${o}`),
  MonsterRooms: ["underground_structures/monster_room"],
  FrozenTopLayer: ["top_layer_modification/freeze_top_layer"],
  ForestGrass: ["vegetal_decoration/patch_grass_forest"],
  ForestFlowers: ["vegetal_decoration/forest_flower_vegetation"],
  Bamboo: ["vegetal_decoration/bamboo_light"],
  DeadBushes: ["vegetal_decoration/patch_dead_bush_2"],
  DesertFeatures: ["surface_structures/desert_well"],
  ExtraEmeraldOre: ["underground_ores/ore_emerald"],
  ExtraGoldOre: ["underground_ores/ore_gold_extra"],
  Fossils: ["underground_structures/fossil"],
  Icebergs: ["local_modifications/iceberg_packed", "local_modifications/iceberg_blue"],
  InfestedStone: ["underground_decoration/ore_infested"],
  JungleGrass: ["vegetal_decoration/patch_grass_jungle"],
  JungleTreeForest: ["vegetal_decoration/trees_jungle"],
  PlainsTallGrass: ["vegetal_decoration/patch_tall_grass"],
  ReedsAndPumpkins: ["vegetal_decoration/patch_pumpkin", "vegetal_decoration/patch_sugar_cane"],
  SavannaTrees: ["vegetal_decoration/trees_savanna"],
  SwampVegetation: ["swamp_tree", "flower_swamp", "patch_grass_normal", "patch_dead_bush", "patch_waterlilly", "brown_mushroom_swamp", "red_mushroom_swamp"].map((f) => `vegetal_decoration/${f}`),
  TaigaGrassAndMushrooms: ["vegetal_decoration/patch_grass_taiga_2", "vegetal_decoration/brown_mushroom_taiga", "vegetal_decoration/red_mushroom_taiga"],
  TaigaLargeFerns: ["vegetal_decoration/patch_large_fern"],
  TaigaRocks: ["local_modifications/forest_rock"],
  TallSeagrassLush: ["vegetal_decoration/seagrass_deep"],
};

/** Features left out of nether biomes (MCreator does the same). */
const NOT_IN_NETHER = new Set(["Caves", "ExtraEmeraldOre", "ExtraGoldOre", "Ores", "MonsterRooms", "Fossils"]);

/** Structure flags -> 1.21+ has_structure tag names (1.16.5 structure feature ids differ where listed). */
const STRUCTURES: [string, string, string?][] = [
  ["spawnMineshaft", "mineshaft"], ["spawnMineshaftMesa", "mineshaft_mesa"], ["spawnStronghold", "stronghold"],
  ["spawnPillagerOutpost", "pillager_outpost"], ["spawnWoodlandMansion", "woodland_mansion", "mansion"],
  ["spawnJungleTemple", "jungle_temple", "jungle_pyramid"], ["spawnDesertPyramid", "desert_pyramid"], ["spawnSwampHut", "swamp_hut"],
  ["spawnIgloo", "igloo"], ["spawnOceanMonument", "ocean_monument", "monument"], ["spawnShipwreck", "shipwreck"],
  ["spawnShipwreckBeached", "shipwreck_beached"], ["spawnBuriedTreasure", "buried_treasure"], ["spawnNetherBridge", "nether_fortress", "fortress"],
  ["spawnNetherFossil", "nether_fossil"], ["spawnBastionRemnant", "bastion_remnant"], ["spawnEndCity", "end_city"],
];

/** MCEdge spawn type -> mob category. */
const SPAWN_CATEGORIES: Record<string, string> = {
  monster: "monster", creature: "creature", ambient: "ambient", axolotls: "axolotls", undergroundWaterCreature: "underground_water_creature",
  waterCreature: "water_creature", waterAmbient: "water_ambient", misc: "misc",
};

/** Vanilla tree shapes: minimum size, foliage placer, trunk placer, log and leaves. */
const TREES: Record<string, { size: number[]; foliage: unknown[]; trunk: [string, number, number, number]; log: string; leaves: string; v1165: string }> = {
  "Big trees": { size: [1, 1, 2], foliage: ["minecraft:jungle_foliage_placer", 2, 0, 2], trunk: ["minecraft:mega_jungle_trunk_placer", 10, 2, 19], log: "minecraft:jungle_log", leaves: "minecraft:jungle_leaves", v1165: "minecraft:mega_jungle_tree" },
  "Savanna trees": { size: [1, 0, 2], foliage: ["minecraft:acacia_foliage_placer", 2, 0], trunk: ["minecraft:forking_trunk_placer", 5, 2, 2], log: "minecraft:acacia_log", leaves: "minecraft:acacia_leaves", v1165: "minecraft:acacia" },
  "Mega pine trees": { size: [1, 1, 2], foliage: ["minecraft:mega_pine_foliage_placer", 0, 0, 3, 7], trunk: ["minecraft:giant_trunk_placer", 13, 2, 14], log: "minecraft:spruce_log", leaves: "minecraft:spruce_leaves", v1165: "minecraft:mega_pine" },
  "Mega spruce trees": { size: [1, 1, 2], foliage: ["minecraft:mega_pine_foliage_placer", 0, 0, 13, 17], trunk: ["minecraft:giant_trunk_placer", 13, 2, 14], log: "minecraft:spruce_log", leaves: "minecraft:spruce_leaves", v1165: "minecraft:mega_spruce" },
  "Birch trees": { size: [1, 0, 1], foliage: ["minecraft:blob_foliage_placer", 2, 0, 3], trunk: ["minecraft:straight_trunk_placer", 5, 2, 0], log: "minecraft:birch_log", leaves: "minecraft:birch_leaves", v1165: "minecraft:birch" },
  Default: { size: [1, 0, 1], foliage: ["minecraft:blob_foliage_placer", 2, 0, 3], trunk: ["minecraft:straight_trunk_placer", 4, 2, 0], log: "minecraft:oak_log", leaves: "minecraft:oak_leaves", v1165: "minecraft:oak" },
};

const color = (value: unknown, fallback?: number): number | undefined => {
  const hex = str(value).replace("#", "");
  return hex ? parseInt(hex, 16) : fallback;
};
const hexColor = (value: unknown) => `#${str(value).replace("#", "").toLowerCase()}`;

function spawners(env: GenEnv, biome: Element): Record<string, Json[]> {
  const out: Record<string, Json[]> = Object.fromEntries(Object.values(SPAWN_CATEGORIES).map((c) => [c, []]));
  for (const row of list<Row>(biome.spawnEntries)) {
    if (!str(row.entity)) continue;
    const category = SPAWN_CATEGORIES[str(row.spawnType)] ?? "monster";
    const min = Number(row.minGroup), max = Number(row.maxGroup);
    out[category].push(env.mc === "1.16.5"
      ? { type: qualify(env, str(row.entity)), weight: Number(row.weight), minCount: min, maxCount: max }
      : env.mc === "26.3"
        ? { type: qualify(env, str(row.entity)), weight: Number(row.weight), count: min === max ? min : { type: "minecraft:uniform", min_inclusive: min, max_inclusive: max } }
        : { type: qualify(env, str(row.entity)), weight: Number(row.weight), minCount: min, maxCount: max });
  }
  if (env.mc === "1.16.5") delete out.axolotls;
  if (env.mc === "1.16.5") delete out.underground_water_creature;
  return out;
}

/** Block state JSON: {Name} before 26.x, an id (or {id, properties}) on 26.x. */
const state = (env: GenEnv, id: string, props?: Record<string, string>) => env.mc === "26.3"
  ? (props ? { id, properties: props } : id)
  : (props ? { Name: id, Properties: props } : { Name: id });
/** Block state provider; 26.x registers providers, so a bare id would be a reference: inline states are objects. */
const provider = (env: GenEnv, id: string, props?: Record<string, string>) => env.mc === "26.3"
  ? { id, ...(props ? { properties: props } : {}) } : { type: "minecraft:simple_state_provider", state: state(env, id, props) };

function treeFeature(env: GenEnv, biome: Element): Json {
  const custom = Number(biome.treeType) === 1;
  const shape = TREES[str(biome.vanillaTreeType)] ?? TREES.Default;
  const [trunkType, base, a, b] = shape.trunk;
  const [foliageType, radius, offset, ...rest] = shape.foliage as [string, number, number, ...number[]];
  const log = custom ? qualify(env, str(biome.treeStem)) : shape.log;
  const leaves = custom ? qualify(env, str(biome.treeBranch)) : shape.leaves;
  const hanging = (block: unknown, hang: typeof VINES): Json[] => (str(block) ? [{
    type: "minecraft:attached_to_leaves", probability: hang.probability, exclusion_radius_xz: 1, exclusion_radius_y: 0,
    block_provider: provider(env, qualify(env, str(block))), required_empty_blocks: hang.free, directions: ["down"],
  }] : []);
  const logProps = custom ? undefined : { axis: "y" };
  const leafProps = custom ? undefined : { distance: "7", persistent: "false", waterlogged: "false" };
  const foliage: Json = { type: foliageType, radius, offset };
  if (rest.length === 1) foliage.height = rest[0];
  if (rest.length === 2) foliage.crown_height = { type: "minecraft:uniform", min_inclusive: rest[0], max_inclusive: rest[1] };
  const config: Json = {
    ignore_vines: true,
    minimum_size: { type: "minecraft:two_layers_feature_size", limit: shape.size[0], lower_size: shape.size[1], upper_size: shape.size[2] },
    trunk_provider: provider(env, log, logProps),
    foliage_provider: provider(env, leaves, leafProps),
    trunk_placer: { type: trunkType, base_height: custom ? Math.min(Number(biome.minHeight), 32) : base, height_rand_a: a, height_rand_b: b },
    foliage_placer: foliage,
    // Custom vines and fruits hang below the leaves (vanilla's mangrove propagule decorator); no vanilla vine placer takes another block.
    decorators: custom ? [...hanging(biome.treeVines, VINES), ...hanging(biome.treeFruits, FRUITS)] : [],
  };
  const dirt = qualify(env, str(biome.undergroundBlock) || "minecraft:dirt");
  if (env.mc === "26.3") {
    config.below_trunk_provider = { type: "minecraft:rule_based", rules: [{ if_true: { type: "minecraft:not", predicate: { type: "minecraft:matching_block_tag", tag: "minecraft:cannot_replace_below_tree_trunk" } }, then: provider(env, dirt) }] };
    return { type: "minecraft:tree", ...config };
  }
  return { type: "minecraft:tree", config: { force_dirt: false, dirt_provider: provider(env, dirt), ...config } };
}

function element(biome: Element, env: GenEnv): ElementContext {
  const legacy = env.mc === "1.16.5";
  const nether = biome.spawnBiomeNether === true;
  const files: ResourceFile[] = [];
  const tags: TagEntry[] = [];
  const id = qualify(env, biome.id);
  const json = (v: unknown) => JSON.stringify(v, null, 2);
  const dir = `data/${env.modId}/worldgen`;

  const steps = legacy ? STEPS_1165 : STEPS_MODERN;
  const features: string[][] = steps.map(() => []);
  const carvers: string[] = [];
  for (const group of list<string>(biome.defaultFeatures)) {
    if (nether && NOT_IN_NETHER.has(group)) continue;
    for (const entry of (legacy ? DEFAULT_FEATURES_1165 : DEFAULT_FEATURES)[group] ?? []) {
      const [step, feature] = entry.split("/");
      if (step === "carvers") carvers.push(`minecraft:${feature}`);
      else features[steps.indexOf(step)].push(`minecraft:${feature}`);
    }
  }
  const trees = Number(biome.treesPerChunk);
  if (trees > 0) {
    const vegetal = features[steps.indexOf("vegetal_decoration")];
    const treeId = `${env.modId}:${biome.id}_tree`;
    if (legacy && Number(biome.treeType) === 1) {
      // 1.16.5 JSON block states need every property: custom trees are built in code (see runtime).
    } else if (legacy) {
      const inner = (TREES[str(biome.vanillaTreeType)] ?? TREES.Default).v1165;
      const decorated = (feature: unknown, type: string, config: Json = {}) => ({ type: "minecraft:decorated", config: { feature, decorator: { type, config } } });
      files.push({ path: `${dir}/configured_feature/${biome.id}_tree.json`, json: json(decorated(decorated(decorated(inner, "minecraft:heightmap", { heightmap: "MOTION_BLOCKING" }), "minecraft:square"), "minecraft:count", { count: trees })) });
    } else {
      files.push({ path: `${dir}/${env.mc === "26.3" ? "feature" : "configured_feature"}/${biome.id}_tree.json`, json: json(treeFeature(env, biome)) });
      files.push({ path: `${dir}/placed_feature/${biome.id}_tree.json`, json: json({
        feature: treeId,
        placement: [
          { type: "minecraft:count", count: trees }, { type: "minecraft:in_square" },
          { type: "minecraft:surface_water_depth_filter", max_water_depth: 0 }, { type: "minecraft:heightmap", heightmap: "OCEAN_FLOOR" },
          { type: "minecraft:biome" }, { type: "minecraft:block_predicate_filter", predicate: { type: "minecraft:would_survive", state: state(env, "minecraft:oak_sapling") } },
        ],
      }) });
    }
    if (!(legacy && Number(biome.treeType) === 1)) vegetal.unshift(treeId);
  }

  // Structures: 1.21+ biome tags, 1.16.5 the biome's structure starts.
  const starts: string[] = [];
  const structure = (tag: string, start: string) => {
    if (legacy) starts.push(`minecraft:${start}`);
    else tags.push({ registry: "worldgen/biome", tag: `minecraft:has_structure/${tag}`, value: id });
  };
  for (const [flag, tag, start] of STRUCTURES) if (biome[flag] === true) structure(tag, start ?? tag);
  const village = str(biome.villageType);
  if (village && village !== "none") structure(`village_${village}`, `village_${village}`);
  const ruin = str(biome.oceanRuinType);
  if (ruin && ruin !== "NONE") structure(`ocean_ruin_${ruin.toLowerCase()}`, `ocean_ruin_${ruin.toLowerCase()}`);
  const portal = str(biome.spawnRuinedPortal);
  if (portal && portal !== "NONE") structure(`ruined_portal_${portal.toLowerCase()}`, portal === "STANDARD" ? "ruined_portal" : `ruined_portal_${portal.toLowerCase()}`);

  const sound = (key: string) => (str(biome[key]) ? qualify(env, str(biome[key])) : "");
  const music = sound("music"), ambient = sound("ambientSound"), mood = sound("moodSound"), additions = sound("additionsSound");
  const particle = biome.spawnParticles === true && str(biome.particleToSpawn) ? { type: qualify(env, str(biome.particleToSpawn)) } : undefined;
  const probability = Number(biome.particlesProbability) / 100;
  const rain = Number(biome.rainingPossibility);
  const base = { temperature: Number(biome.temperature), downfall: rain };
  let out: Json;
  if (env.mc === "26.3") {
    const attributes: Json = {};
    if (ambient || mood || additions) {
      attributes["minecraft:audio/ambient_sounds"] = {
        ...(ambient ? { loop: ambient } : {}),
        ...(mood ? { mood: { sound: mood, tick_delay: Number(biome.moodSoundDelay), block_search_extent: 8, offset: 2 } } : {}),
        ...(additions ? { additions: { sound: additions, tick_chance: 0.0111 } } : {}),
      };
    }
    if (music) attributes["minecraft:audio/background_music"] = { default: { sound: music, min_delay: 12000, max_delay: 24000, replace_current_music: true } };
    if (particle) attributes["minecraft:visual/ambient_particles"] = { modifier: "append", argument: [{ particle, probability }] };
    if (str(biome.airColor)) attributes["minecraft:visual/sky_color"] = hexColor(biome.airColor);
    if (str(biome.fogColor)) attributes["minecraft:visual/fog_color"] = hexColor(biome.fogColor);
    attributes["minecraft:visual/water_fog_color"] = str(biome.waterFogColor) ? hexColor(biome.waterFogColor) : "#050533";
    attributes["minecraft:gameplay/natural_mob_spawns"] = { modifier: "overlay", argument: { spawns_by_category: spawners(env, biome), spawn_costs: {} } };
    out = {
      has_precipitation: rain > 0, ...base,
      effects: {
        foliage_color: color(biome.foliageColor, 10387789), grass_color: color(biome.grassColor, 9470285), water_color: color(biome.waterColor, 4159204),
        ...(str(biome.dryFoliageColor) ? { dry_foliage_color: color(biome.dryFoliageColor) } : {}),
      },
      attributes,
      carvers,
      features,
    };
  } else {
    const effects: Json = {
      sky_color: color(biome.airColor, 7972607), fog_color: color(biome.fogColor, 12638463),
      water_color: color(biome.waterColor, 4159204), water_fog_color: color(biome.waterFogColor, 329011),
      ...(str(biome.grassColor) ? { grass_color: color(biome.grassColor) } : {}),
      ...(str(biome.foliageColor) ? { foliage_color: color(biome.foliageColor) } : {}),
      ...(!legacy && env.mc !== "1.21.1" && str(biome.dryFoliageColor) ? { dry_foliage_color: color(biome.dryFoliageColor) } : {}),
      ...(ambient ? { ambient_sound: ambient } : {}),
      ...(mood ? { mood_sound: { sound: mood, tick_delay: Number(biome.moodSoundDelay), block_search_extent: 8, offset: 2 } } : {}),
      ...(additions ? { additions_sound: { sound: additions, tick_chance: 0.0111 } } : {}),
      ...(particle ? { particle: { options: particle, probability } } : {}),
    };
    if (music) {
      const track = { sound: music, min_delay: 12000, max_delay: 24000, replace_current_music: true };
      effects.music = legacy || env.mc === "1.21.1" ? track : [{ weight: 1, data: track }];
    }
    if (legacy) {
      // 1.16.5 JSON block states need every property: the surface builder with the biome's blocks is built in code
      // and set when the biome loads (see runtime); the file names a vanilla one until then.
      out = {
        precipitation: rain <= 0 ? "none" : Number(biome.temperature) < 0.15 ? "snow" : "rain",
        category: nether ? "nether" : "none", depth: 0.1, scale: 0.2, ...base, effects,
        surface_builder: nether ? "minecraft:nether" : "minecraft:grass", carvers: { air: carvers }, features, starts, spawners: spawners(env, biome), spawn_costs: {}, player_spawn_friendly: false,
      };
    } else {
      out = { has_precipitation: rain > 0, ...base, effects, spawners: spawners(env, biome), spawn_costs: {}, carvers: env.mc === "1.21.1" ? { air: carvers } : carvers, features };
    }
  }
  files.push({ path: `${dir}/biome/${biome.id}.json`, json: json(out) });
  return { files, tags };
}

/** 1.16.5: the biome's surface builder and custom tree, registered at common setup and added as biomes load. */
function runtime1165(env: GenEnv, biomes: ElementContext[]): { sources: JavaSourceFile[]; init: string[] } {
  if (!biomes.length) return { sources: [], init: [] };
  const pkg = env.project.mod.package;
  const cls = `${modClassName(env)}Biomes`;
  const rl = (id: string) => `new net.minecraft.util.ResourceLocation(${JSON.stringify(id)})`;
  const state = (ref: unknown, fallback: string) => `${blockExpr(env, str(ref) || fallback)}.defaultBlockState()`;
  const fields: string[] = [];
  const setup: string[] = [];
  const load: string[] = [];
  const registered: string[] = [];
  let decorators = false;
  for (const b of biomes) {
    const c = String(b.constant);
    if (b.spawnBiome !== false) {
      // Overworld placement: a code biome of the same id gives the biome layers an id (the layers read WorldGenRegistries.BIOME,
      // the datapack file replaces its content), then Forge's BiomeManager lists it for its climate category.
      const [t0, t1] = range(b.genTemperature, [-0.5, 0.5]);
      const category = (t0 + t1) / 2 <= -0.45 ? "ICY" : (t0 + t1) / 2 < 0.2 ? "COOL" : (t0 + t1) / 2 < 0.55 ? "WARM" : "DESERT";
      const key = `net.minecraft.util.RegistryKey.create(net.minecraft.util.registry.Registry.BIOME_REGISTRY, ${rl(`${env.modId}:${b.id}`)})`;
      registered.push(`event.getRegistry().register(new net.minecraft.world.biome.Biome.Builder().precipitation(net.minecraft.world.biome.Biome.RainType.NONE).biomeCategory(net.minecraft.world.biome.Biome.Category.NONE)
                .depth(0.1F).scale(0.2F).temperature(0.8F).downfall(0.4F)
                .specialEffects(new net.minecraft.world.biome.BiomeAmbience.Builder().waterColor(4159204).waterFogColor(329011).fogColor(12638463).skyColor(7972607).build())
                .mobSpawnSettings(net.minecraft.world.biome.MobSpawnInfo.EMPTY).generationSettings(net.minecraft.world.biome.BiomeGenerationSettings.EMPTY).build()
                .setRegistryName(${rl(`${env.modId}:${b.id}`)}));`);
      setup.push(`net.minecraftforge.common.BiomeManager.addBiome(net.minecraftforge.common.BiomeManager.BiomeType.${category}, new net.minecraftforge.common.BiomeManager.BiomeEntry(${key}, 10));
            net.minecraftforge.common.BiomeDictionary.addTypes(${key}, net.minecraftforge.common.BiomeDictionary.Type.OVERWORLD);`);
    }
    const nether = b.spawnBiomeNether === true;
    fields.push(`    private static net.minecraft.world.gen.surfacebuilders.ConfiguredSurfaceBuilder<?> ${c}_SURFACE;`);
    setup.push(`${c}_SURFACE = net.minecraft.util.registry.Registry.register(net.minecraft.util.registry.WorldGenRegistries.CONFIGURED_SURFACE_BUILDER, ${rl(`${env.modId}:${b.id}`)},
                    net.minecraft.world.gen.surfacebuilders.SurfaceBuilder.${nether ? "NETHER" : "DEFAULT"}.configured(new net.minecraft.world.gen.surfacebuilders.SurfaceBuilderConfig(${state(b.groundBlock, "minecraft:grass_block")}, ${state(b.undergroundBlock, "minecraft:dirt")}, ${state(b.underwaterBlock || b.undergroundBlock, "minecraft:gravel")})));`);
    const body = [`event.getGeneration().surfaceBuilder(${c}_SURFACE);`];
    const trees = Number(b.treesPerChunk);
    if (trees > 0 && Number(b.treeType) === 1) {
      fields.push(`    private static net.minecraft.world.gen.feature.ConfiguredFeature<?, ?> ${c}_TREE;`);
      const g = "net.minecraft.world.gen";
      const hanging = [[b.treeVines, VINES], [b.treeFruits, FRUITS]].filter(([block]) => str(block))
        .map(([block, hang]) => `new Hanging(${state(block, "minecraft:vine")}, ${(hang as typeof VINES).probability}F, ${(hang as typeof VINES).free})`);
      decorators ||= hanging.length > 0;
      setup.push(`${c}_TREE = net.minecraft.util.registry.Registry.register(net.minecraft.util.registry.WorldGenRegistries.CONFIGURED_FEATURE, ${rl(`${env.modId}:${b.id}_tree`)},
                    ${g}.feature.Feature.TREE.configured(new ${g}.feature.BaseTreeFeatureConfig.Builder(new ${g}.blockstateprovider.SimpleBlockStateProvider(${state(b.treeStem, "minecraft:oak_log")}), new ${g}.blockstateprovider.SimpleBlockStateProvider(${state(b.treeBranch, "minecraft:oak_leaves")}),
                            new ${g}.foliageplacer.BlobFoliagePlacer(${g}.feature.FeatureSpread.fixed(2), ${g}.feature.FeatureSpread.fixed(0), 3), new ${g}.trunkplacer.StraightTrunkPlacer(${Math.min(Number(b.minHeight), 32)}, 2, 0), new ${g}.feature.TwoLayerFeature(1, 0, 1)).ignoreVines()${hanging.length ? `.decorators(com.google.common.collect.ImmutableList.of(${hanging.join(", ")}))` : ""}.build())
                            .decorated(${g}.feature.Features.Placements.HEIGHTMAP_SQUARE).count(${trees}));`);
      body.push(`event.getGeneration().addFeature(${g}.GenerationStage.Decoration.VEGETAL_DECORATION, ${c}_TREE);`);
    }
    load.push(`if (${rl(`${env.modId}:${b.id}`)}.equals(event.getName()) && ${c}_SURFACE != null) {
            ${body.join("\n            ")}
        }`);
  }
  const code = `package ${pkg}.init;

/** Generated by MCEdge. Biome parts that 1.16.5 JSON cannot describe without every block state property. */
public final class ${cls} {
    private ${cls}() {}

${fields.join("\n")}

    public static void setup(net.minecraftforge.fml.event.lifecycle.FMLCommonSetupEvent event) {
        event.enqueueWork(() -> {
            ${setup.join("\n            ")}
        });
    }

    public static void load(net.minecraftforge.event.world.BiomeLoadingEvent event) {
        ${load.join("\n        ")}
    }
${registered.length ? `
    /** Placeholders of the Overworld biomes: the biome layers read their ids from the registry, the datapack files replace the content. */
    public static void registerBiomes(net.minecraftforge.event.RegistryEvent.Register<net.minecraft.world.biome.Biome> event) {
        ${registered.join("\n        ")}
    }
` : ""}${decorators ? `
    /** A custom block hanging below tree leaves (tree vines and fruits): vanilla's vine decorators only place vines. */
    public static final class Hanging extends net.minecraft.world.gen.treedecorator.TreeDecorator {
        public static final com.mojang.serialization.Codec<Hanging> CODEC = com.mojang.serialization.codecs.RecordCodecBuilder.create((instance) -> instance.group(
                net.minecraft.block.BlockState.CODEC.fieldOf("state").forGetter((d) -> d.state),
                com.mojang.serialization.Codec.FLOAT.fieldOf("probability").forGetter((d) -> d.probability),
                com.mojang.serialization.Codec.INT.fieldOf("free").forGetter((d) -> d.free)).apply(instance, Hanging::new));
        public static final net.minecraft.world.gen.treedecorator.TreeDecoratorType<Hanging> TYPE = new net.minecraft.world.gen.treedecorator.TreeDecoratorType<>(CODEC);
        private final net.minecraft.block.BlockState state;
        private final float probability;
        private final int free;

        public Hanging(net.minecraft.block.BlockState state, float probability, int free) {
            this.state = state;
            this.probability = probability;
            this.free = free;
        }

        @Override
        protected net.minecraft.world.gen.treedecorator.TreeDecoratorType<?> type() {
            return TYPE;
        }

        @Override
        public void place(net.minecraft.world.ISeedReader world, java.util.Random random, java.util.List<net.minecraft.util.math.BlockPos> logs, java.util.List<net.minecraft.util.math.BlockPos> leaves,
                          java.util.Set<net.minecraft.util.math.BlockPos> changed, net.minecraft.util.math.MutableBoundingBox box) {
            for (net.minecraft.util.math.BlockPos leaf : leaves) {
                if (random.nextFloat() >= this.probability) continue;
                boolean open = true;
                for (int i = 1; i <= this.free && open; i++) open = net.minecraft.world.gen.feature.Feature.isAir(world, leaf.below(i));
                if (open) this.setBlock(world, leaf.below(), this.state, changed, box);
            }
        }
    }

    /** The decorator's type must be in the registry: the tree's codec looks it up when the feature is encoded. */
    public static void registerDecorators(net.minecraftforge.event.RegistryEvent.Register<net.minecraft.world.gen.treedecorator.TreeDecoratorType<?>> event) {
        event.getRegistry().register(Hanging.TYPE.setRegistryName(${rl(`${env.modId}:hanging`)}));
    }
` : ""}}
`;
  return {
    sources: [{ path: `${pkg.replaceAll(".", "/")}/init/${cls}.java`, code }],
    init: [`modBus.addListener(${pkg}.init.${cls}::setup);`, `net.minecraftforge.common.MinecraftForge.EVENT_BUS.addListener(${pkg}.init.${cls}::load);`,
      ...(registered.length ? [`modBus.addGenericListener(net.minecraft.world.biome.Biome.class, ${pkg}.init.${cls}::registerBiomes);`] : []),
      ...(decorators ? [`modBus.addGenericListener(net.minecraft.world.gen.treedecorator.TreeDecoratorType.class, ${pkg}.init.${cls}::registerDecorators);`] : [])],
  };
}

/** Modern engines: the mixin that appends the mod's biomes to the Overworld preset's climate list (see the header comment). */
function placementMixin(env: GenEnv, biomes: ElementContext[]): { sources: JavaSourceFile[]; mixins: { id: string; code: string }[] } {
  const placed = biomes.map((b) => ({ id: `${env.modId}:${b.id}`, rows: overworldRows(b) })).filter((b) => b.rows.length);
  if (!placed.length) return { sources: [], mixins: [] };
  const guard = `${env.project.mod.package}.init.${modClassName(env)}BiomePlacement`;
  const M = "org.spongepowered.asm.mixin";
  const float = (n: number) => `${n}F`;
  const biome = "net.minecraft.world.level.biome";
  const code = `package ${env.project.mod.package}.mixin;

/** Generated by MCEdge: adds this mod's biomes to the Overworld's multi-noise preset, so they generate in a new world. */
@${M}.Mixin(${biome}.MultiNoiseBiomeSourceParameterList.Preset.class)
public abstract class BiomePlacementMixin {
    @${M}.injection.Inject(method = "generateOverworldBiomes", at = @${M}.injection.At("RETURN"), cancellable = true)
    private static <T> void mcedge$biomes(java.util.function.Function<net.minecraft.resources.ResourceKey<${biome}.Biome>, T> mapper, ${M}.injection.callback.CallbackInfoReturnable<${biome}.Climate.ParameterList<T>> info) {
        String[] ids = { ${placed.map((b) => JSON.stringify(b.id)).join(", ")} };
        // Per biome: temperature, humidity, continentalness, erosion, weirdness and depth, each as min and max.
        float[][][] placements = {
${placed.map((b) => `            { ${b.rows.map((row) => `{ ${row.map(float).join(", ")} }`).join(", ")} }`).join(",\n")}
        };
        // Vanilla's built-in registries (VanillaRegistries, checked at startup) never hold a mod biome: asking for it there fails the build.
        if (${guard}.VANILLA_BOOTSTRAP.get()) return;
        java.util.List<com.mojang.datafixers.util.Pair<${biome}.Climate.ParameterPoint, T>> values = new java.util.ArrayList<>(info.getReturnValue().values());
        for (int i = 0; i < ids.length; i++) {
            T value;
            try {
                value = mapper.apply(net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.BIOME, ${idClass(env)}.parse(ids[i])));
            } catch (RuntimeException e) {
                continue; // The biome is not in the registry (datapack removed): the preset keeps working without it.
            }
            for (float[] r : placements[i]) {
                values.add(com.mojang.datafixers.util.Pair.of(${biome}.Climate.parameters(${biome}.Climate.Parameter.span(r[0], r[1]), ${biome}.Climate.Parameter.span(r[2], r[3]), ${biome}.Climate.Parameter.span(r[4], r[5]),
                    ${biome}.Climate.Parameter.span(r[6], r[7]), ${biome}.Climate.Parameter.span(r[10], r[11]), ${biome}.Climate.Parameter.span(r[8], r[9]), 0.0F), value));
            }
        }
        info.setReturnValue(new ${biome}.Climate.ParameterList<>(values));
    }
}
`;
  const bootstrap = `package ${env.project.mod.package}.mixin;

/** Generated by MCEdge: marks vanilla's built-in parameter lists, which BiomePlacementMixin leaves alone. */
@${M}.Mixin(${biome}.MultiNoiseBiomeSourceParameterLists.class)
public abstract class BiomePlacementBootstrapMixin {
    @${M}.injection.Inject(method = "bootstrap", at = @${M}.injection.At("HEAD"))
    private static void mcedge$enter(net.minecraft.data.worldgen.BootstrapContext<${biome}.MultiNoiseBiomeSourceParameterList> context, ${M}.injection.callback.CallbackInfo info) {
        ${guard}.VANILLA_BOOTSTRAP.set(true);
    }

    @${M}.injection.Inject(method = "bootstrap", at = @${M}.injection.At("RETURN"))
    private static void mcedge$leave(net.minecraft.data.worldgen.BootstrapContext<${biome}.MultiNoiseBiomeSourceParameterList> context, ${M}.injection.callback.CallbackInfo info) {
        ${guard}.VANILLA_BOOTSTRAP.remove();
    }
}
`;
  const holder = `package ${env.project.mod.package}.init;

/** Generated by MCEdge. Set while vanilla builds its built-in parameter lists (BiomePlacementBootstrapMixin). */
public final class ${modClassName(env)}BiomePlacement {
    private ${modClassName(env)}BiomePlacement() {}

    public static final ThreadLocal<Boolean> VANILLA_BOOTSTRAP = ThreadLocal.withInitial(() -> false);
}
`;
  return {
    sources: [{ path: `${guard.replaceAll(".", "/")}.java`, code: holder }],
    mixins: [{ id: "BiomePlacementMixin", code }, { id: "BiomePlacementBootstrapMixin", code: bootstrap }],
  };
}

export default {
  element,
  runtime: (contexts: ElementContext[], env: GenEnv) => (env.mc === "1.16.5" ? runtime1165(env, contexts) : placementMixin(env, contexts)),
} satisfies TypeModule;
