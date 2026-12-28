import type { Element } from "../../elements/model.ts";
import { chain, readBlocklyXml, type XmlBlock } from "../blocklyXml.ts";
import { derivedConstant, idExpr, list, pascal, qualify, str } from "../java.ts";
import { procedureBuild, procedureCall } from "../procedures.ts";
import { registeredValue, registryClass } from "../registries.ts";
import { shapeContext, shapeRuntime } from "../shapes.ts";
import type { ElementContext, GenEnv, JavaSourceFile, ResourceFile, TypeModule } from "../typeModule.ts";

/**
 * Features with a shape (Q522: crater, spike, blob, scatter) are src/generator/shapes.ts; the others:
 *
 * Features (1.21.5+): the configured feature and its placement read from the feature definition (MCreator feature
 * blocks; MCEdge has no feature block set yet, so only definitions imported from MCreator are read, and only the
 * blocks listed in FEATURES / PLACEMENTS below), the placed feature added to the chosen biomes at the generation
 * step, and the generate condition procedure as a placement filter. 1.16.5 builds the same feature in code (see
 * legacyElement).
 */

type Json = Record<string, unknown>;

class Unsupported extends Error {}

/** MCreator block reference ("Blocks.STONE", "CUSTOM:RubyOre", "minecraft:stone") as a registry id. */
function blockId(env: GenEnv, value: string): string {
  const v = value.replace(/#.*$/, "").trim();
  if (v.startsWith("Blocks.")) return `minecraft:${v.slice(7).toLowerCase()}`;
  if (v.startsWith("CUSTOM:")) return `${env.modId}:${v.slice(7).replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase()}`;
  return qualify(env, v.toLowerCase());
}

const tagId = (tag: string) => (tag.includes(":") ? tag : `minecraft:${tag}`).replace(/^#/, "");

function need(block: XmlBlock | undefined, what: string): XmlBlock {
  if (!block) throw new Unsupported(`missing ${what}`);
  return block;
}

/** Block state: {Name} on 1.21.5, an id string or {id, properties} on 26.x. */
function blockState(env: GenEnv, b: XmlBlock): unknown {
  if (b.type !== "blockstate_selector") throw new Unsupported(b.type);
  const id = blockId(env, b.fields.block ?? "");
  const props: Record<string, string> = {};
  for (let i = 0; `property${i}` in b.fields; i++) props[b.fields[`property${i}`]] = b.fields[`value${i}`];
  const has = Object.keys(props).length > 0;
  if (env.mc === "26.3") return has ? { id, properties: props } : id;
  return has ? { Name: id, Properties: props } : { Name: id };
}

function stateProvider(env: GenEnv, b: XmlBlock): unknown {
  const state = blockState(env, b);
  // 26.x registers state providers: an inline one must be a state object, a bare id would be a reference.
  if (env.mc === "26.3") return typeof state === "string" ? { id: state } : state;
  return { type: "minecraft:simple_state_provider", state };
}

function ruleTest(env: GenEnv, b: XmlBlock): Json {
  switch (b.type) {
    case "rule_test_always_true": return { predicate_type: "minecraft:always_true" };
    case "rule_test_tag_match": return { predicate_type: "minecraft:tag_match", tag: tagId(b.fields.tag ?? "") };
    case "rule_test_block_match": return { predicate_type: "minecraft:block_match", block: blockId(env, b.fields.block ?? "") };
    default: throw new Unsupported(b.type);
  }
}

function intProvider(b: XmlBlock): unknown {
  switch (b.type) {
    case "int_provider_constant": return Number(b.fields.value);
    case "int_provider_uniform": return { type: "minecraft:uniform", min_inclusive: Number(b.fields.min), max_inclusive: Number(b.fields.max) };
    case "int_provider_biased_to_bottom": return { type: "minecraft:biased_to_bottom", min_inclusive: Number(b.fields.min), max_inclusive: Number(b.fields.max) };
    default: throw new Unsupported(b.type);
  }
}

function anchor(b: XmlBlock): Json {
  switch (b.type) {
    case "vertical_anchor_absolute": return { absolute: Number(b.fields.value) };
    case "vertical_anchor_above_bottom": return { above_bottom: Number(b.fields.value) };
    case "vertical_anchor_below_top": return { below_top: Number(b.fields.value) };
    default: throw new Unsupported(b.type);
  }
}

/** Configured feature type and configuration of a feature block. */
const FEATURES: Record<string, (env: GenEnv, b: XmlBlock) => { type: string; config: Json }> = {
  feature_no_op: () => ({ type: "minecraft:no_op", config: {} }),
  feature_simple_block: (env, b) => ({ type: "minecraft:simple_block", config: { to_place: stateProvider(env, need(b.values.block, "block")) } }),
  feature_ore: (env, b) => ({ type: "minecraft:ore", config: oreConfig(env, b) }),
  feature_scattered_ore: (env, b) => ({ type: "minecraft:scattered_ore", config: oreConfig(env, b) }),
};

function oreConfig(env: GenEnv, b: XmlBlock): Json {
  const targets = Object.keys(b.values).filter((k) => /^target\d+$/.test(k)).sort((a, c) => Number(a.slice(6)) - Number(c.slice(6))).map((k) => {
    const t = b.values[k];
    if (t.type !== "ore_target") throw new Unsupported(t.type);
    return { target: ruleTest(env, need(t.values.target, "rule test")), state: blockState(env, need(t.values.state, "block state")) };
  });
  return { size: Number(b.fields.size), discard_chance_on_air_exposure: Number(b.fields.discardOnAirChance ?? 0), targets };
}

const PLACEMENTS: Record<string, (b: XmlBlock) => Json> = {
  placement_count: (b) => ({ type: "minecraft:count", count: intProvider(need(b.values.count, "count")) }),
  placement_in_square: () => ({ type: "minecraft:in_square" }),
  placement_biome_filter: () => ({ type: "minecraft:biome" }),
  placement_rarity: (b) => ({ type: "minecraft:rarity_filter", chance: Number(b.fields.rarity) }),
  placement_heightmap: (b) => ({ type: "minecraft:heightmap", heightmap: b.fields.heightmap }),
  placement_height_uniform: (b) => ({ type: "minecraft:height_range", height: { type: "minecraft:uniform", min_inclusive: anchor(need(b.values.min, "min")), max_inclusive: anchor(need(b.values.max, "max")) } }),
  placement_height_triangular: (b) => ({ type: "minecraft:height_range", height: { type: "minecraft:trapezoid", min_inclusive: anchor(need(b.values.min, "min")), max_inclusive: anchor(need(b.values.max, "max")) } }),
};

interface Definition {
  /** Configured feature JSON, or the id of an existing configured feature. */
  feature: Json | string;
  placement: Json[];
}

function definition(env: GenEnv, xml: string): Definition {
  const container = readBlocklyXml(xml).find((b) => b.type === "feature_container");
  if (!container) throw new Unsupported("no feature container");
  const featureBlock = need(container.values.feature, "feature");
  let feature: Json | string;
  if (featureBlock.type === "configured_feature_reference") {
    feature = tagId((featureBlock.fields.feature ?? "").toLowerCase());
  } else {
    const make = FEATURES[featureBlock.type];
    if (!make) throw new Unsupported(featureBlock.type);
    const { type, config } = make(env, featureBlock);
    feature = env.mc === "26.3" ? { type, ...config } : { type, config };
  }
  const placement = chain(container.next).map((b) => {
    const make = PLACEMENTS[b.type];
    if (!make) throw new Unsupported(b.type);
    return make(b);
  });
  return { feature, placement };
}

const conditionClass = (env: GenEnv, id: string) => `${pascal(id)}FeatureCondition`;

/**
 * 1.16.5 has no placed features: the feature is a Feature of this mod (registered in the FEATURES registry) whose
 * place() checks the generate condition and places the definition, configured with the placements as decorators and
 * registered as a configured feature at common setup, then added to the chosen biomes as they load. 1.16.5 has no
 * biome tags: the dimension tags select biome categories, other tags select nothing.
 */
interface Legacy {
  /** Statements run at common setup before the configured feature is built (blocks are registered then). */
  setup: string[];
  /** Body of place(world, generator, random, pos) after the condition. */
  place: string;
  /** Extra static members. */
  members: string;
  /** Decorator calls on the configured feature, innermost first (".squared()"). */
  decorators: string[];
}

const W = "net.minecraft.world.gen";
const rl = (id: string) => `new net.minecraft.util.ResourceLocation(${JSON.stringify(id)})`;

/** Block state expression; properties go through state() of the generated class. */
function legacyState(env: GenEnv, b: XmlBlock): string {
  if (b.type !== "blockstate_selector") throw new Unsupported(b.type);
  const props: string[] = [];
  for (let i = 0; `property${i}` in b.fields; i++) props.push(JSON.stringify(b.fields[`property${i}`]), JSON.stringify(b.fields[`value${i}`]));
  return `state(${JSON.stringify(blockId(env, b.fields.block ?? ""))}${props.map((p) => `, ${p}`).join("")})`;
}

/** Rule test as a boolean expression of `state`, with the static fields it reads. */
function legacyRule(env: GenEnv, b: XmlBlock, n: number, fields: string[]): string {
  switch (b.type) {
    case "rule_test_always_true": return "true";
    case "rule_test_tag_match":
      fields.push(`    private static final net.minecraft.util.ResourceLocation TAG${n} = ${rl(tagId(b.fields.tag ?? ""))};`);
      return `state.getBlock().getTags().contains(TAG${n})`;
    case "rule_test_block_match":
      fields.push(`    private static net.minecraft.block.Block block${n};`);
      return `state.getBlock() == block${n}`;
    default: throw new Unsupported(b.type);
  }
}

/** 1.16.5 world height: anchors resolve against 0..255. */
function legacyAnchor(b: XmlBlock): number {
  const v = Number(b.fields.value);
  const y = b.type === "vertical_anchor_absolute" || b.type === "vertical_anchor_above_bottom" ? v
    : b.type === "vertical_anchor_below_top" ? 255 - v : NaN;
  if (Number.isNaN(y)) throw new Unsupported(b.type);
  return Math.max(0, Math.min(255, y));
}

function legacyCount(b: XmlBlock): string {
  const clamp = (n: number) => Math.max(0, Math.min(128, n));
  if (b.type === "int_provider_constant") return `${clamp(Number(b.fields.value))}`;
  if (b.type === "int_provider_uniform") {
    const min = clamp(Number(b.fields.min));
    return `${W}.feature.FeatureSpread.of(${min}, ${clamp(Number(b.fields.max) - min)})`;
  }
  throw new Unsupported(b.type);
}

const HEIGHTMAPS: Record<string, string> = {
  MOTION_BLOCKING: "HEIGHTMAP", MOTION_BLOCKING_NO_LEAVES: "HEIGHTMAP",
  WORLD_SURFACE: "HEIGHTMAP_WORLD_SURFACE", WORLD_SURFACE_WG: "HEIGHTMAP_WORLD_SURFACE",
  OCEAN_FLOOR: "TOP_SOLID_HEIGHTMAP", OCEAN_FLOOR_WG: "TOP_SOLID_HEIGHTMAP",
};

/** Decorator call of a placement block, or "" for one 1.16.5 does not need (the biome filter). */
function legacyPlacement(b: XmlBlock): string {
  const P = `${W}.placement`;
  switch (b.type) {
    case "placement_count": return `.decorated(${P}.Placement.COUNT.configured(new ${W}.feature.FeatureSpreadConfig(${legacyCount(need(b.values.count, "count"))})))`;
    case "placement_in_square": return ".squared()";
    case "placement_biome_filter": return "";
    case "placement_rarity": return `.decorated(${P}.Placement.CHANCE.configured(new ${P}.ChanceConfig(${Math.max(1, Number(b.fields.rarity))})))`;
    case "placement_heightmap": {
      const map = HEIGHTMAPS[b.fields.heightmap ?? ""];
      if (!map) throw new Unsupported(`heightmap ${b.fields.heightmap}`);
      return `.decorated(${P}.Placement.${map}.configured(${P}.IPlacementConfig.NONE))`;
    }
    case "placement_height_uniform": {
      const min = legacyAnchor(need(b.values.min, "min")), max = Math.max(min, legacyAnchor(need(b.values.max, "max")));
      return `.decorated(${P}.Placement.RANGE.configured(new ${P}.TopSolidRangeConfig(${min}, ${min}, ${max + 1})))`;
    }
    case "placement_height_triangular": {
      const min = legacyAnchor(need(b.values.min, "min")), max = Math.max(min, legacyAnchor(need(b.values.max, "max")));
      return `.decorated(${P}.Placement.DEPTH_AVERAGE.configured(new ${P}.DepthAverageConfig(${Math.round((min + max) / 2)}, ${Math.max(1, Math.round((max - min) / 2))})))`;
    }
    default: throw new Unsupported(b.type);
  }
}

function legacyDefinition(env: GenEnv, feature: Element, xml: string): Legacy {
  const container = readBlocklyXml(xml).find((b) => b.type === "feature_container");
  if (!container) throw new Unsupported("no feature container");
  const f = need(container.values.feature, "feature");
  const setup: string[] = [];
  const fields: string[] = [];
  let place: string;
  switch (f.type) {
    case "feature_no_op":
      place = "return false;";
      break;
    case "feature_simple_block":
      fields.push("    private static net.minecraft.block.BlockState toPlace;");
      setup.push(`toPlace = ${legacyState(env, need(f.values.block, "block"))};`);
      place = `if (toPlace == null || !toPlace.canSurvive(world, pos)) return false;
        world.setBlock(pos, toPlace, 2);
        return true;`;
      break;
    case "feature_ore": {
      // One 1.16.5 ore feature places one state: targets placing different states are not generated.
      const targets = Object.keys(f.values).filter((k) => /^target\d+$/.test(k)).sort((a, c) => Number(a.slice(6)) - Number(c.slice(6))).map((k) => {
        const t = f.values[k];
        if (t.type !== "ore_target") throw new Unsupported(t.type);
        return { rule: need(t.values.target, "rule test"), state: legacyState(env, need(t.values.state, "block state")) };
      });
      if (!targets.length) throw new Unsupported("ore without targets");
      if (targets.some((t) => t.state !== targets[0].state)) throw new Unsupported("ore targets placing different blocks");
      if (Number(f.fields.discardOnAirChance ?? 0) > 0) procedureBuild(env).warnings.push(`feature/${feature.id}: the air exposure discard chance is not generated on ${env.engine.id}`);
      const tests = targets.map((t, i) => legacyRule(env, t.rule, i, fields));
      targets.forEach((t, i) => {
        if (t.rule.type === "rule_test_block_match") setup.push(`block${i} = net.minecraftforge.registries.ForgeRegistries.BLOCKS.getValue(${rl(blockId(env, t.rule.fields.block ?? ""))});`);
      });
      fields.push(`    private static net.minecraft.world.gen.feature.ConfiguredFeature<?, ?> ore;
    /** The ore's own rule test; it is never encoded, so its type is not registered. */
    private static final net.minecraft.world.gen.feature.template.RuleTest TARGET = new net.minecraft.world.gen.feature.template.RuleTest() {
        @Override
        public boolean test(net.minecraft.block.BlockState state, java.util.Random random) {
            return ${tests.join(" || ")};
        }

        @Override
        protected net.minecraft.world.gen.feature.template.IRuleTestType<?> getType() {
            return TARGET_TYPE;
        }
    };
    private static final net.minecraft.world.gen.feature.template.IRuleTestType<net.minecraft.world.gen.feature.template.RuleTest> TARGET_TYPE = () -> com.mojang.serialization.Codec.unit(TARGET);`);
      setup.push(`ore = ${W}.feature.Feature.ORE.configured(new ${W}.feature.OreFeatureConfig(TARGET, ${targets[0].state}, ${Math.max(0, Math.min(64, Number(f.fields.size)))}));`);
      place = "return ore != null && ore.place(world, generator, random, pos);";
      break;
    }
    case "configured_feature_reference": {
      const ref = tagId((f.fields.feature ?? "").toLowerCase());
      fields.push("    private static net.minecraft.world.gen.feature.ConfiguredFeature<?, ?> referenced;");
      setup.push(`referenced = net.minecraft.util.registry.WorldGenRegistries.CONFIGURED_FEATURE.get(${rl(ref)});`);
      place = "return referenced != null && referenced.place(world, generator, random, pos);";
      break;
    }
    default: throw new Unsupported(f.type);
  }
  const decorators = chain(container.next).map(legacyPlacement).filter(Boolean).reverse();
  return { setup, place, members: fields.join("\n"), decorators };
}

/** 1.16.5 biome test of BiomeLoadingEvent `event` for a biome id or tag. */
function legacyBiomeTest(b: string): string {
  const category = (name: string) => `event.getCategory() == net.minecraft.world.biome.Biome.Category.${name}`;
  return b === "#minecraft:is_nether" ? category("NETHER") : b === "#minecraft:is_end" ? category("THEEND")
    : b === "#minecraft:is_overworld" ? `!(${category("NETHER")} || ${category("THEEND")} || ${category("NONE")})`
      : b.startsWith("#") ? "false" : `${rl(b)}.equals(event.getName())`;
}

/** 1.16.5 generation steps; fluid springs were part of vegetal decoration there. */
const legacyStep = (step: string) => (step === "FLUID_SPRINGS" ? "VEGETAL_DECORATION" : step);

function legacyElement(feature: Element, env: GenEnv): ElementContext {
  let def: Legacy;
  try {
    def = legacyDefinition(env, feature, str(feature.featurexml));
  } catch (e) {
    if (!(e instanceof Unsupported)) throw e;
    procedureBuild(env).warnings.push(`feature/${feature.id}: feature definition not generated (${e.message})`);
    return {};
  }
  const pkg = env.project.mod.package;
  const cls = `${pascal(feature.id)}Feature`;
  const test = procedureCall(env, "feature", feature, "generateCondition", { x: "pos.getX()", y: "pos.getY()", z: "pos.getZ()", world: "world" });
  const biomes = list<Record<string, unknown>>(feature.restrictionBiomes).map((r) => str(r.biome)).filter(Boolean).map((b) => qualify(env, b));
  const tests = biomes.map(legacyBiomeTest);
  const placed = feature.skipPlacement !== true;
  const code = `package ${pkg}.worldgen;

/** Generated by MCEdge. The ${feature.id} feature: places its definition where its generate condition holds. */
public class ${cls} extends ${W}.feature.Feature<${W}.feature.NoFeatureConfig> {
    private static ${W}.feature.ConfiguredFeature<?, ?> configured;
${def.members}

    public ${cls}() {
        super(${W}.feature.NoFeatureConfig.CODEC);
    }

    @Override
    public boolean place(net.minecraft.world.ISeedReader world, ${W}.ChunkGenerator generator, java.util.Random random, net.minecraft.util.math.BlockPos pos, ${W}.feature.NoFeatureConfig config) {
${test ? `        if (!(${test})) return false;\n` : ""}        ${def.place}
    }

    /** A block's default state with the given property values (name, value, ...); unknown ones are left out. */
    @SuppressWarnings({"unchecked", "rawtypes"})
    private static net.minecraft.block.BlockState state(String id, String... properties) {
        net.minecraft.block.Block block = net.minecraftforge.registries.ForgeRegistries.BLOCKS.getValue(new net.minecraft.util.ResourceLocation(id));
        if (block == null) return null;
        net.minecraft.block.BlockState state = block.defaultBlockState();
        for (int i = 0; i + 1 < properties.length; i += 2) {
            net.minecraft.state.Property property = block.getStateDefinition().getProperty(properties[i]);
            if (property == null) continue;
            java.util.Optional value = property.getValue(properties[i + 1]);
            if (value.isPresent()) state = state.setValue(property, (Comparable) value.get());
        }
        return state;
    }

    public static void register(net.minecraftforge.fml.event.lifecycle.FMLCommonSetupEvent event) {
        event.enqueueWork(() -> {
${def.setup.map((s) => `            ${s}\n`).join("")}            configured = ${registeredValue(env, "Features", feature.id.toUpperCase())}.configured(${W}.feature.IFeatureConfig.NONE)${def.decorators.join("")};
            net.minecraft.util.registry.Registry.register(net.minecraft.util.registry.WorldGenRegistries.CONFIGURED_FEATURE, ${rl(qualify(env, feature.id))}, configured);
        });
    }
${placed ? `
    public static void addToBiome(net.minecraftforge.event.world.BiomeLoadingEvent event) {
        if (configured != null${tests.length ? ` && (${tests.join(" || ")})` : ""}) {
            event.getGeneration().addFeature(${W}.GenerationStage.Decoration.${legacyStep(str(feature.generationStep))}, configured);
        }
    }
` : ""}}
`;
  return { legacySource: { path: `${pkg.replaceAll(".", "/")}/worldgen/${cls}.java`, code }, legacyClass: `${pkg}.worldgen.${cls}`, legacyPlaced: placed };
}

function element(feature: Element, env: GenEnv): ElementContext {
  const shape = shapeContext(feature, env);
  if (shape) return shape;
  if (env.mc === "1.16.5") return legacyElement(feature, env);
  let def: Definition;
  try {
    def = definition(env, str(feature.featurexml));
  } catch (e) {
    if (!(e instanceof Unsupported)) throw e;
    procedureBuild(env).warnings.push(`feature/${feature.id}: feature definition not generated (${e.message})`);
    return {};
  }
  const id = qualify(env, feature.id);
  const json = (value: unknown) => JSON.stringify(value, null, 2);
  const files: ResourceFile[] = [];
  const init: string[] = [];
  const dir = `data/${env.modId}/worldgen`;
  if (typeof def.feature !== "string") files.push({ path: `${dir}/${env.mc === "26.3" ? "feature" : "configured_feature"}/${feature.id}.json`, json: json(def.feature) });

  // The generate condition becomes a placement filter of this mod.
  const pkg = env.project.mod.package;
  const cls = conditionClass(env, feature.id);
  const test = procedureCall(env, "feature", feature, "generateCondition", { x: "pos.getX()", y: "pos.getY()", z: "pos.getZ()", world: "context.getLevel()" });
  let source: JavaSourceFile | undefined;
  const placement = [...def.placement];
  if (test) {
    const P = "net.minecraft.world.level.levelgen.placement";
    const sig = "boolean shouldPlace(net.minecraft.world.level.levelgen.placement.PlacementContext context, net.minecraft.util.RandomSource random, net.minecraft.core.BlockPos pos)";
    const code = env.mc === "26.3"
      ? `package ${pkg}.worldgen;

/** Generated by MCEdge. Places the feature only where its generate condition holds. */
public final class ${cls} implements ${P}.PlacementFilter {
    public static final ${cls} INSTANCE = new ${cls}();
    public static final com.mojang.serialization.MapCodec<${cls}> CODEC = com.mojang.serialization.MapCodec.unit(INSTANCE);

    @Override
    public ${sig} {
        return ${test};
    }

    @Override
    public com.mojang.serialization.MapCodec<${cls}> codec() {
        return CODEC;
    }
}
`
      : `package ${pkg}.worldgen;

/** Generated by MCEdge. Places the feature only where its generate condition holds. */
public final class ${cls} extends ${P}.PlacementFilter {
    public static final ${cls} INSTANCE = new ${cls}();
    public static final ${P}.PlacementModifierType<${cls}> TYPE = () -> com.mojang.serialization.MapCodec.unit(INSTANCE);

    @Override
    protected ${sig} {
        return ${test};
    }

    @Override
    public ${P}.PlacementModifierType<?> type() {
        return TYPE;
    }
}
`;
    source = { path: `${pkg.replaceAll(".", "/")}/worldgen/${cls}.java`, code };
    placement.push({ type: `${env.modId}:${feature.id}_condition` });
  }
  files.push({ path: `${dir}/placed_feature/${feature.id}.json`, json: json({ feature: typeof def.feature === "string" ? def.feature : id, placement }) });

  if (feature.skipPlacement !== true) {
    const step = str(feature.generationStep);
    const biomes = list<Record<string, unknown>>(feature.restrictionBiomes).map((r) => str(r.biome)).filter(Boolean).map((b) => qualify(env, b));
    const biomeTag = biomes.find((b) => b.startsWith("#"));
    if (env.loader === "neoforge") {
      const set = biomeTag ?? (biomes.length ? biomes : { type: "neoforge:any" });
      files.push({ path: `data/${env.modId}/neoforge/biome_modifier/${feature.id}.json`, json: json({ type: "neoforge:add_features", biomes: set, features: id, step: step.toLowerCase() }) });
    } else {
      const reg = "net.minecraft.core.registries.Registries";
      const selectors = "net.fabricmc.fabric.api.biome.v1.BiomeSelectors";
      const selector = biomeTag ? `${selectors}.tag(net.minecraft.tags.TagKey.create(${reg}.BIOME, ${idExpr(env, biomeTag.slice(1))}))`
        : biomes.length ? `${selectors}.includeByKey(${biomes.map((b) => `net.minecraft.resources.ResourceKey.create(${reg}.BIOME, ${idExpr(env, b)})`).join(", ")})`
          : `${selectors}.all()`;
      init.push(`net.fabricmc.fabric.api.biome.v1.BiomeModifications.addFeature(${selector}, net.minecraft.world.level.levelgen.GenerationStep.Decoration.${step}, net.minecraft.resources.ResourceKey.create(${reg}.PLACED_FEATURE, ${idExpr(env, id)}));`);
    }
  }
  return { files, init, conditionSource: source, conditionClass: source ? `${pkg}.worldgen.${cls}` : "" };
}

export default {
  element,
  runtime: (contexts: ElementContext[], env: GenEnv) => {
    const defined = definitionRuntime(contexts, env);
    const shapes = shapeRuntime(contexts, env);
    return shapes.sources.length ? { sources: [...(defined.sources ?? []), ...shapes.sources], init: [...(defined.init ?? []), ...shapes.init] } : defined;
  },
} satisfies TypeModule;

function definitionRuntime(contexts: ElementContext[], env: GenEnv): { sources?: JavaSourceFile[]; init?: string[] } {
  if (env.mc === "1.16.5") {
    const features = contexts.filter((c) => c.legacySource);
    if (!features.length) return {};
    const reg = registryClass(env, {
      name: "Features",
      valueType: "net.minecraft.world.gen.feature.Feature<net.minecraft.world.gen.feature.NoFeatureConfig>",
      registryType: "net.minecraft.world.gen.feature.Feature<?>",
      forge: "net.minecraftforge.registries.ForgeRegistries.FEATURES",
      entries: features.map((c) => ({ constant: String(c.constant), id: String(c.id), factory: `new ${c.legacyClass}()` })),
    });
    return {
      sources: [reg.source, ...features.map((c) => c.legacySource as JavaSourceFile)],
      init: [reg.init, ...features.flatMap((c) => [`modBus.addListener(${c.legacyClass}::register);`,
        ...(c.legacyPlaced ? [`net.minecraftforge.common.MinecraftForge.EVENT_BUS.addListener(${c.legacyClass}::addToBiome);`] : [])])],
    };
  }
  const conditions = contexts.filter((c) => c.conditionSource);
  if (!conditions.length) return {};
  const mc26 = env.mc === "26.3";
  const reg = registryClass(env, {
    name: "PlacementModifiers",
    valueType: mc26 ? "com.mojang.serialization.MapCodec<? extends net.minecraft.world.level.levelgen.placement.PlacementModifier>" : "net.minecraft.world.level.levelgen.placement.PlacementModifierType<?>",
    key: "PLACEMENT_MODIFIER_TYPE",
    entries: conditions.map((c) => ({ constant: derivedConstant(String(c.constant), "Condition"), id: `${c.id}_condition`, factory: `${c.conditionClass}.${mc26 ? "CODEC" : "TYPE"}` })),
  });
  return { sources: [reg.source, ...conditions.map((c) => c.conditionSource as JavaSourceFile)], init: [reg.init] };
}
