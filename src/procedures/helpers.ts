import { nbt, registryGet, registryHolder } from "./nbt.ts";
import { codeKeys, type CodeKey, type Loader } from "./blockTypes.ts";
import { GLYPH_CHARS, GLYPH_ROWS } from "./pixelFont.ts";
import type { Gen } from "./javaNames.ts";
import { stackEnergyMethods, type StackEnergyVariant } from "./stackEnergy.ts";

/**
 * Static Java helpers of generated procedures, emitted into <pkg>.procedures.ProcedureHelpers (or the client-only
 * ProcedureClientHelpers) when a block uses them. They keep block code to one expression per block and hold the
 * version differences that would otherwise repeat in many blocks. `j` gives imported class names; the helper
 * source is one static method (or a few overloads).
 */
export interface HelperDef {
  /** Uses client-only classes: goes into ProcedureClientHelpers. */
  client?: boolean;
  /** Other helpers this one calls. */
  uses?: string[];
  code: Partial<Record<CodeKey, HelperFn | null>>;
}

type HelperFn = (j: Record<string, string>, gen: Gen) => string;
/** 1.16.5 and 1.21.5+ variants; a third one overrides 26.3 (null: not available there). */
const legacyModern = (legacy: HelperFn, modern: HelperFn, v26?: HelperFn | null): HelperDef["code"] =>
  ({ "1.16.5": legacy, modern, ...(v26 !== undefined ? { "26.3": v26 } : {}) });
const all = (fn: (j: Record<string, string>) => string): HelperDef["code"] => ({ all: fn });

const modernParticleOptions = (j: Record<string, string>, gen: Gen) => {
  const v26 = gen === "26.3";
  const old = gen === "1.21.1";
  const types = "net.minecraft.core.particles";
  const colored = ["ENTITY_EFFECT", ...(old ? [] : ["TINTED_LEAVES"]), ...(v26 ? ["FLASH"] : [])].map((t) => `type == ${types}.ParticleTypes.${t}`).join(" || ");
  const blocks = ["BLOCK", "BLOCK_MARKER", "FALLING_DUST", "DUST_PILLAR", ...(old ? [] : ["BLOCK_CRUMBLE"])].map((t) => `type == ${types}.ParticleTypes.${t}`).join(" || ");
  const typed = (of: string) => `(${types}.ParticleType<${types}.${of}>) type`;
  // Dust colours are vectors on 1.21.1.
  const dust = (color: string) => (old ? `${j.Vec3}.fromRGB24(${color}).toVector3f()` : color);
  // 26.3 gave these a colour or a strength of their own; before it they are plain particles.
  const powered = !v26 ? "" : `
if (type == ${types}.ParticleTypes.EFFECT || type == ${types}.ParticleTypes.INSTANT_EFFECT) return ${types}.SpellParticleOption.create(${typed("SpellParticleOption")}, particleColor(color, 0xFFFFFF), (float) size);
if (type == ${types}.ParticleTypes.DRAGON_BREATH) return ${types}.PowerParticleOption.create(${typed("PowerParticleOption")}, (float) size);`;
  return `@SuppressWarnings("unchecked")
static ${j.ParticleOptions} particleOptions(String id, String color, double size, String option) {
Object type = ${j.BuiltInRegistries}.PARTICLE_TYPE.${registryGet(gen)}(rl(id));
String extra = option == null ? "" : option.trim();
if (type == ${types}.ParticleTypes.DUST) return new ${types}.DustParticleOptions(${dust("particleColor(color, 0xFF0000)")}, (float) size);
if (type == ${types}.ParticleTypes.DUST_COLOR_TRANSITION) return new ${types}.DustColorTransitionOptions(${dust("particleColor(color, 0xFF0000)")}, ${dust("particleColor(extra, particleColor(color, 0xFF0000))")}, (float) size);
if (${colored}) return ${types}.ColorParticleOption.create(${typed("ColorParticleOption")}, 0xFF000000 | particleColor(color, 0xFFFFFF));${powered}
if (${blocks}) return new ${types}.BlockParticleOption(${typed("BlockParticleOption")}, block(extra.isEmpty() ? "minecraft:stone" : extra).defaultBlockState());
if (type == ${types}.ParticleTypes.ITEM) {
${j.Item} item = item(extra.isEmpty() ? "minecraft:stone" : extra);
if (item == ${j.Items}.AIR) item = ${j.Items}.STONE;
return new ${types}.ItemParticleOption(${types}.ParticleTypes.ITEM, ${v26 ? "item" : `new ${j.ItemStack}(item)`});
}
return particle(id);
}`;
};

/** A Java string literal in plain ASCII. */
const javaText = (text: string) => JSON.stringify(text).replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** One of the item energy helpers (Q434) per engine variant. */
const stackEnergyDef = (method: "amount" | "receive" | "extract"): HelperDef["code"] => {
  const variants: [string, StackEnergyVariant][] = [["1.16.5", "1.16.5"], ["neoforge-1.21.5", "neoforge-1.21.5"], ["neoforge-26.3", "neoforge-26.3"], ["fabric", "fabric"]];
  return Object.fromEntries(variants.map(([key, variant]) => [key, (j: Record<string, string>) => stackEnergyMethods(variant, j.ItemStack)[method]]));
};

/** aimAt (Q487) on 1.21.5+: lookAt also turns a player's client. */
const aimAtModern = (j: Record<string, string>, sync: string) => `static void aimAt(${j.Entity} entity, double x, double y, double z, double speed) {
if (entity == null || entity.level().isClientSide()) return;
boolean projectile = entity instanceof ${j.Projectile};
${j.Vec3} way = new ${j.Vec3}(x, y, z).subtract(entity.getX(), projectile ? entity.getY() : entity.getEyeY(), entity.getZ());
if (way.lengthSqr() < 1.0E-8) return;
way = way.normalize();
double velocity = speed > 0 ? speed : projectile ? entity.getDeltaMovement().length() : 0;
if (velocity > 0) {
entity.setDeltaMovement(way.scale(velocity));
entity.${sync} = true;
}
if (projectile) {
entity.setYRot((float) Math.toDegrees(Math.atan2(way.x, way.z)));
entity.setXRot((float) Math.toDegrees(Math.atan2(way.y, Math.sqrt(way.x * way.x + way.z * way.z))));
entity.yRotO = entity.getYRot();
entity.xRotO = entity.getXRot();
} else {
entity.lookAt(net.minecraft.commands.arguments.EntityAnchorArgument.Anchor.EYES, new ${j.Vec3}(x, y, z));
if (entity instanceof ${j.LivingEntity} living) living.yBodyRot = living.getYRot();
}
}`;

/** Cached gameRuleId (Q215): rule name as a procedure gives it -> registered id. */
const ruleIdCache = (j: Record<string, string>) => `private static final java.util.Map<String, String> RULE_IDS = new java.util.concurrent.ConcurrentHashMap<>();
static String gameRuleId(${j.LevelAccessor} world, String rule) {
String id = RULE_IDS.get(rule);
if (id != null) return id;
id = findGameRuleId(world, rule);
if (id != null) RULE_IDS.put(rule, id);
return id;
}`;

/** Entity store on Fabric: a persistent attachment whose id is built from the generated package; loadEntityStore makes the mod load it at startup. */
const fabricEntityStore = (j: Record<string, string>, id: string) => `private static final net.fabricmc.fabric.api.attachment.v1.AttachmentType<${j.CompoundTag}> ENTITY_STORE = net.fabricmc.fabric.api.attachment.v1.AttachmentRegistry.create(${id}.parse(ProcedureHelpers.class.getName().substring(0, ProcedureHelpers.class.getName().lastIndexOf('.')).toLowerCase(java.util.Locale.ROOT) + ":entity_values"), builder -> builder.persistent(${j.CompoundTag}.CODEC).initializer(${j.CompoundTag}::new));
/** Called when the mod loads: the attachment type must exist before any entity is read from disk. */
static void loadEntityStore() {
}
static ${j.CompoundTag} entityStore(${j.Entity} entity) {
return entity.getAttachedOrCreate(ENTITY_STORE).copy();
}
static void saveEntityStore(${j.Entity} entity, ${j.CompoundTag} tag) {
entity.setAttached(ENTITY_STORE, tag);
}`;

/** Types of block data (values procedures keep at a block position): Java type, NBT accessor name, value without data. */
const BLOCK_DATA = {
  number: { name: "Number", java: "double", api: "Double", missing: "-1.0", empty: "0.0" },
  logic: { name: "Logic", java: "boolean", api: "Boolean", missing: "false", empty: "false" },
  text: { name: "Text", java: "String", api: "String", missing: '""', empty: '""' },
};

export function helperCode(def: HelperDef, gen: Gen, loader: Loader): ((j: Record<string, string>) => string) | undefined {
  for (const key of codeKeys(gen, loader)) if (key in def.code) {
    const code = def.code[key];
    return code ? (j) => code(j, gen) : undefined;
  }
  return undefined;
}

const ID = (gen: "legacy" | "modern" | "26") => (gen === "legacy" ? "new net.minecraft.util.ResourceLocation(id)" : gen === "26" ? "net.minecraft.resources.Identifier.parse(id)" : "net.minecraft.resources.ResourceLocation.parse(id)");

/** placeKeeping from 1.21.5 on: block states list their properties; `load` puts the saved data into the new block entity. */
const placeKeepingModern = (load: string): HelperFn => (j) => `static void placeKeeping(${j.LevelAccessor} world, double x, double y, double z, String id, boolean keepData) {
${j.BlockPos} pos = pos(x, y, z);
${j.BlockState} state = block(id).defaultBlockState();
${j.BlockState} old = world.getBlockState(pos);
for (net.minecraft.world.level.block.state.properties.Property<?> source : old.getProperties()) {
net.minecraft.world.level.block.state.properties.Property property = state.getBlock().getStateDefinition().getProperty(source.getName());
if (property != null && state.getValue(property) != null) {
try {
state = (${j.BlockState}) state.setValue(property, (Comparable) old.getValue(source));
} catch (Exception e) {
}
}
}
${j.BlockEntity} entity = keepData ? world.getBlockEntity(pos) : null;
${j.CompoundTag} data = null;
if (entity != null) {
data = entity.saveWithFullMetadata(world.registryAccess());
entity.setRemoved();
}
world.setBlock(pos, state, 3);
if (data != null) {
${j.BlockEntity} placed = world.getBlockEntity(pos);
if (placed != null) {
try {
${load}
} catch (Exception e) {
}
}
}
}`;

const STRUCTURE_TEMPLATE = "net.minecraft.world.level.levelgen.structure.templatesystem.StructureTemplate";

/** structureTemplate (Q265): `lookup` is the manager call for the resource location `name`; it may throw for a bad id (caught). */
const structureTemplateCode = (j: Record<string, string>, template: string, lookup: string) => `static ${template} structureTemplate(${j.LevelAccessor} world, String ns, String id) {
${j.ServerLevel} level = serverLevel(world);
if (level == null || id == null || id.isEmpty()) return null;
String name = id.indexOf(':') < 0 ? ns + ":" + id : id;
try {
return ${lookup};
} catch (RuntimeException e) {
return null;
}
}`;

const structureSizeCode = (j: Record<string, string>, template: string) => `static double structureSize(${j.LevelAccessor} world, String ns, String id, int axis) {
${template} template = structureTemplate(world, ns, id);
if (template == null) return 0;
return axis == 1 ? template.getSize().getY() : axis == 2 ? template.getSize().getZ() : template.getSize().getX();
}`;

/**
 * structureEntries (Q265): the template's blocks, one filterBlocks call per registered block (the template's palette is private), kept
 * as (position, state) entries. `info` is the block info class, `pos` and `state` read one (variable i).
 */
const structureEntriesCode = (j: Record<string, string>, template: string, settings: string, blocks: string, info: string, pos: string, state: string) => `private static final java.util.Map<Object, java.util.List<java.util.Map.Entry<${j.BlockPos}, ${j.BlockState}>>> STRUCTURE_ENTRIES = java.util.Collections.synchronizedMap(new java.util.WeakHashMap<>());
private static final java.util.Map<Object, java.util.List<java.util.Map.Entry<${j.BlockPos}, ${j.BlockState}>>> STRUCTURE_ENTRIES_AIR = java.util.Collections.synchronizedMap(new java.util.WeakHashMap<>());
static java.util.List<java.util.Map.Entry<${j.BlockPos}, ${j.BlockState}>> structureEntries(${j.LevelAccessor} world, String ns, String id, boolean air) {
${template} template = structureTemplate(world, ns, id);
if (template == null) return java.util.Collections.emptyList();
java.util.Map<Object, java.util.List<java.util.Map.Entry<${j.BlockPos}, ${j.BlockState}>>> cache = air ? STRUCTURE_ENTRIES_AIR : STRUCTURE_ENTRIES;
java.util.List<java.util.Map.Entry<${j.BlockPos}, ${j.BlockState}>> entries = cache.get(template);
if (entries == null) {
entries = new java.util.ArrayList<>();
try {
for (${j.Block} block : ${blocks}) {
if (block == ${j.Blocks}.STRUCTURE_VOID || (!air && block.defaultBlockState().isAir())) continue;
for (${info} i : template.filterBlocks(${j.BlockPos}.ZERO, new ${settings}(), block, false)) entries.add(new java.util.AbstractMap.SimpleImmutableEntry<>(${pos}, ${state}));
}
} catch (RuntimeException e) {
entries.clear();
}
entries.sort(java.util.Comparator.<java.util.Map.Entry<${j.BlockPos}, ${j.BlockState}>>comparingInt((e) -> e.getKey().getY()).thenComparingInt((e) -> e.getKey().getX()).thenComparingInt((e) -> e.getKey().getZ()));
cache.put(template, entries);
}
return entries;
}`;

/** Explosions collected by the firework explosion blocks for the rocket being launched: {shape, colors, fade, trail, twinkle}. */
const FIREWORK_PENDING = `private static final ThreadLocal<java.util.List<Object[]>> FIREWORK = ThreadLocal.withInitial(java.util.ArrayList::new);
static void fireworkBegin() {
FIREWORK.get().clear();
}`;

/** fireworkLaunch on 1.21.5 and later: explosions are item data components. */
const fireworkLaunchModern: HelperFn = (j) => `static void fireworkLaunch(${j.LevelAccessor} world, double x, double y, double z, double flight) {
${j.ServerLevel} level = serverLevel(world);
if (level == null) return;
java.util.List<net.minecraft.world.item.component.FireworkExplosion> explosions = new java.util.ArrayList<>();
for (Object[] e : FIREWORK.get()) explosions.add(new net.minecraft.world.item.component.FireworkExplosion(net.minecraft.world.item.component.FireworkExplosion.Shape.values()[(Integer) e[0]],
new it.unimi.dsi.fastutil.ints.IntArrayList((int[]) e[1]), new it.unimi.dsi.fastutil.ints.IntArrayList((int[]) e[2]), (Boolean) e[3], (Boolean) e[4]));
FIREWORK.get().clear();
${j.ItemStack} stack = new ${j.ItemStack}(${j.Items}.FIREWORK_ROCKET);
stack.set(${j.DataComponents}.FIREWORKS, new net.minecraft.world.item.component.Fireworks((int) Math.max(0, Math.min(127, flight)), explosions));
level.addFreshEntity(new net.minecraft.world.entity.projectile.FireworkRocketEntity(level, x, y, z, stack));
}`;

/** Q514: beginDamage / endDamage enclose the procedure a damage event runs; endDamage returns the amount it set, NaN when it set none. */
const DAMAGE_SCOPE = `private static float damageAmount = Float.NaN;
private static int damageDispatch = -1;
static void setDamageAmount(double amount) {
if (damageDispatch == dispatching) damageAmount = (float) Math.max(0.0, amount);
}
/** Called by a damage event before its procedure; returns what endDamage restores for the enclosing one. */
public static float[] beginDamage() {
float[] outer = {damageAmount, damageDispatch};
damageAmount = Float.NaN;
damageDispatch = dispatching;
return outer;
}
public static float endDamage(float[] outer) {
float result = damageAmount;
damageAmount = outer[0];
damageDispatch = (int) outer[1];
return result;
}`;

export const HELPERS: Record<string, HelperDef> = {
  // ---- real time ----
  realTime: {
    code: all(() => `static double realTime(String part) {
if (part.equals("epoch_seconds")) return java.time.Instant.now().getEpochSecond();
java.time.LocalDateTime now = java.time.LocalDateTime.now();
switch (part) {
case "year": return now.getYear();
case "month": return now.getMonthValue();
case "day": return now.getDayOfMonth();
case "hour": return now.getHour();
case "minute": return now.getMinute();
default: return now.getSecond();
}
}`),
  },
  // Parts out of range roll over (day 32 of December is 1 January); negative once the date has passed.
  secondsUntil: {
    code: all(() => `static double secondsUntil(double year, double month, double day, double hour, double minute, double second) {
try {
java.time.LocalDateTime date = java.time.LocalDateTime.of((int) year, 1, 1, 0, 0).plusMonths((long) month - 1).plusDays((long) day - 1)
.plusHours((long) hour).plusMinutes((long) minute).plusSeconds((long) second);
return date.atZone(java.time.ZoneId.systemDefault()).toEpochSecond() - java.time.Instant.now().getEpochSecond();
} catch (java.time.DateTimeException | ArithmeticException e) {
return 0;
}
}`),
  },
  // ---- fireworks ----
  fireworkBegin: { code: all(() => FIREWORK_PENDING) },
  // Colors are "#RRGGBB" or dye names, separated by commas or spaces; other words are skipped.
  fireworkColors: {
    code: all((j) => `static int[] fireworkColors(String text) {
java.util.List<Integer> colors = new java.util.ArrayList<>();
for (String word : String.valueOf(text).split("[,;\\\\s]+")) {
if (word.matches("#?[0-9a-fA-F]{6}")) {
colors.add(Integer.parseInt(word.substring(word.length() - 6), 16));
continue;
}
${j.DyeColor} dye = ${j.DyeColor}.byName(word.toLowerCase(java.util.Locale.ROOT), null);
if (dye != null) colors.add(dye.getFireworkColor());
}
int[] out = new int[colors.size()];
for (int i = 0; i < out.length; i++) out[i] = colors.get(i);
return out;
}`),
  },
  fireworkExplosion: {
    uses: ["fireworkBegin", "fireworkColors"],
    code: all(() => `static void fireworkExplosion(int shape, String colors, String fade, boolean trail, boolean twinkle) {
int[] main = fireworkColors(colors);
// A star without a colour draws black.
if (main.length == 0) main = new int[]{0xFFFFFF};
FIREWORK.get().add(new Object[]{shape, main, fireworkColors(fade), trail, twinkle});
}`),
  },
  fireworkLaunch: {
    uses: ["serverLevel", "fireworkBegin"],
    code: legacyModern(
      (j) => `static void fireworkLaunch(${j.LevelAccessor} world, double x, double y, double z, double flight) {
${j.ServerLevel} level = serverLevel(world);
if (level == null) return;
net.minecraft.nbt.ListNBT explosions = new net.minecraft.nbt.ListNBT();
for (Object[] e : FIREWORK.get()) {
${j.CompoundTag} explosion = new ${j.CompoundTag}();
explosion.putByte("Type", (byte) (int) (Integer) e[0]);
explosion.putIntArray("Colors", (int[]) e[1]);
explosion.putIntArray("FadeColors", (int[]) e[2]);
explosion.putBoolean("Trail", (Boolean) e[3]);
explosion.putBoolean("Flicker", (Boolean) e[4]);
explosions.add(explosion);
}
FIREWORK.get().clear();
${j.ItemStack} stack = new ${j.ItemStack}(${j.Items}.FIREWORK_ROCKET);
${j.CompoundTag} data = stack.getOrCreateTagElement("Fireworks");
data.putByte("Flight", (byte) Math.max(0, Math.min(127, flight)));
data.put("Explosions", explosions);
level.addFreshEntity(new net.minecraft.entity.projectile.FireworkRocketEntity(level, x, y, z, stack));
}`,
      fireworkLaunchModern),
  },
  // ---- world access ----
  level: {
    code: all((j) => `static ${j.Level} level(${j.LevelAccessor} world) {
return world instanceof ${j.Level} ? (${j.Level}) world : null;
}`),
  },
  serverLevel: {
    code: all((j) => `static ${j.ServerLevel} serverLevel(${j.LevelAccessor} world) {
return world instanceof ${j.ServerLevel} ? (${j.ServerLevel}) world : null;
}`),
  },
  server: {
    code: legacyModern(
      (j) => `static ${j.MinecraftServer} server(${j.LevelAccessor} world) {
return world instanceof ${j.Level} ? ((${j.Level}) world).getServer() : null;
}`,
      (j) => `static ${j.MinecraftServer} server(${j.LevelAccessor} world) {
return world == null ? null : world.getServer();
}`),
  },
  entityLevel: {
    code: legacyModern(
      (j) => `static ${j.Level} entityLevel(${j.Entity} entity) {
return entity == null ? null : entity.level;
}`,
      (j) => `static ${j.Level} entityLevel(${j.Entity} entity) {
return entity == null ? null : entity.level();
}`),
  },
  pos: {
    code: legacyModern(
      (j) => `static ${j.BlockPos} pos(double x, double y, double z) {
return new ${j.BlockPos}(x, y, z);
}`,
      (j) => `static ${j.BlockPos} pos(double x, double y, double z) {
return ${j.BlockPos}.containing(x, y, z);
}`),
  },
  rl: {
    code: { "1.16.5": () => `static net.minecraft.util.ResourceLocation rl(String id) {\nreturn ${ID("legacy")};\n}`, "1.21.5": () => `static net.minecraft.resources.ResourceLocation rl(String id) {\nreturn ${ID("modern")};\n}`, "26.3": () => `static net.minecraft.resources.Identifier rl(String id) {\nreturn ${ID("26")};\n}` },
  },
  component: {
    code: legacyModern(
      (j) => `static ${j.Component} component(String text) {
return new ${j.StringTextComponent}(text);
}`,
      (j) => `static ${j.Component} component(String text) {
return ${j.Component}.literal(text);
}`),
  },
  log: {
    code: legacyModern(
      () => `private static final org.apache.logging.log4j.Logger LOGGER = org.apache.logging.log4j.LogManager.getLogger("procedures");
static void log(String text) {
LOGGER.info(text);
}`,
      () => `private static final org.slf4j.Logger LOGGER = org.slf4j.LoggerFactory.getLogger("procedures");
static void log(String text) {
LOGGER.info(text);
}`),
  },
  numberText: {
    code: all(() => `static String numberText(double value) {
return value == Math.rint(value) && Math.abs(value) < 1e15 ? Long.toString((long) value) : Double.toString(value);
}`),
  },
  textNumber: {
    code: all(() => `static double textNumber(String text) {
try {
return Double.parseDouble(text.trim());
} catch (Exception e) {
return 0;
}
}`),
  },
  randomBetween: {
    code: all(() => `static double randomBetween(double min, double max, boolean whole) {
if (whole) return Math.floor(min + Math.random() * (Math.floor(max) - Math.ceil(min) + 1));
return min + Math.random() * (max - min);
}`),
  },
  // ---- registries ----
  item: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static ${j.Item} item(String id) {
${j.Item} item = net.minecraftforge.registries.ForgeRegistries.ITEMS.getValue(rl(id));
return item == null ? ${j.Items}.AIR : item;
}`,
      (j, gen) => `static ${j.Item} item(String id) {
return ${j.BuiltInRegistries}.ITEM.${registryGet(gen)}(rl(id));
}`),
  },
  block: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static ${j.Block} block(String id) {
${j.Block} block = net.minecraftforge.registries.ForgeRegistries.BLOCKS.getValue(rl(id));
return block == null ? ${j.Blocks}.AIR : block;
}`,
      (j, gen) => `static ${j.Block} block(String id) {
return ${j.BuiltInRegistries}.BLOCK.${registryGet(gen)}(rl(id));
}`),
  },
  entityType: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static ${j.EntityType}<?> entityType(String id) {
return net.minecraftforge.registries.ForgeRegistries.ENTITIES.getValue(rl(id));
}`,
      (j, gen) => `static ${j.EntityType}<?> entityType(String id) {
return ${j.BuiltInRegistries}.ENTITY_TYPE.${registryGet(gen)}(rl(id));
}`),
  },
  sound: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static ${j.SoundEvent} sound(String id) {
return net.minecraftforge.registries.ForgeRegistries.SOUND_EVENTS.getValue(rl(id));
}`,
      (j, gen) => `static ${j.SoundEvent} sound(String id) {
return ${j.BuiltInRegistries}.SOUND_EVENT.${registryGet(gen)}(rl(id));
}`),
  },
  particle: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static ${j.ParticleOptions} particle(String id) {
Object type = net.minecraftforge.registries.ForgeRegistries.PARTICLE_TYPES.getValue(rl(id));
return type instanceof ${j.ParticleOptions} ? (${j.ParticleOptions}) type : net.minecraft.particles.ParticleTypes.POOF;
}`,
      (j, gen) => `static ${j.ParticleOptions} particle(String id) {
Object type = ${j.BuiltInRegistries}.PARTICLE_TYPE.${registryGet(gen)}(rl(id));
return type instanceof ${j.ParticleOptions} options ? options : net.minecraft.core.particles.ParticleTypes.POOF;
}`),
  },
  itemId: {
    code: legacyModern(
      (j) => `static String itemId(${j.ItemStack} stack) {
return String.valueOf(stack.getItem().getRegistryName());
}`,
      (j) => `static String itemId(${j.ItemStack} stack) {
return ${j.BuiltInRegistries}.ITEM.getKey(stack.getItem()).toString();
}`),
  },
  blockId: {
    code: legacyModern(
      (j) => `static String blockId(${j.BlockState} state) {
return String.valueOf(state.getBlock().getRegistryName());
}`,
      (j) => `static String blockId(${j.BlockState} state) {
return ${j.BuiltInRegistries}.BLOCK.getKey(state.getBlock()).toString();
}`),
  },
  // ---- structure templates (Q265) ----
  // The loaded template of a structure id (without a namespace: this mod's); null when there is no server side, the id is invalid or unknown.
  // The template manager keeps loaded templates itself, so this is a map lookup after the first call.
  structureTemplate: {
    uses: ["serverLevel", "rl"],
    code: legacyModern(
      (j) => structureTemplateCode(j, "net.minecraft.world.gen.feature.template.Template", "level.getStructureManager().get(rl(name))"),
      (j) => structureTemplateCode(j, "net.minecraft.world.level.levelgen.structure.templatesystem.StructureTemplate", "level.getServer().getStructureManager().get(rl(name)).orElse(null)"),
      (j) => structureTemplateCode(j, "net.minecraft.world.level.levelgen.structure.templatesystem.StructureTemplate", "level.getServer().getStructureTemplateManager().get(rl(name)).orElse(null)")),
  },
  // The blocks of a template as (position, state) entries sorted by y, x, z (layer by layer from the bottom). structure_void is never listed
  // (it keeps what is there); air only when asked. Built once per template instance (a data reload loads a new one) and cached weakly.
  structureEntries: {
    uses: ["structureTemplate"],
    code: legacyModern(
      (j) => structureEntriesCode(j, "net.minecraft.world.gen.feature.template.Template", "net.minecraft.world.gen.feature.template.PlacementSettings",
        "net.minecraftforge.registries.ForgeRegistries.BLOCKS.getValues()", "net.minecraft.world.gen.feature.template.Template.BlockInfo", "i.pos", "i.state"),
      (j) => structureEntriesCode(j, "net.minecraft.world.level.levelgen.structure.templatesystem.StructureTemplate", "net.minecraft.world.level.levelgen.structure.templatesystem.StructurePlaceSettings",
        `${j.BuiltInRegistries}.BLOCK`, "net.minecraft.world.level.levelgen.structure.templatesystem.StructureTemplate.StructureBlockInfo", "i.pos()", "i.state()")),
  },
  structureBlockCount: {
    uses: ["structureEntries"],
    code: all((j) => `static double structureBlockCount(${j.LevelAccessor} world, String ns, String id, boolean air) {
return structureEntries(world, ns, id, air).size();
}`),
  },
  structureBlockId: {
    uses: ["structureEntries", "blockId"],
    code: all((j) => `static String structureBlockId(${j.LevelAccessor} world, String ns, String id, boolean air, double index) {
java.util.List<java.util.Map.Entry<${j.BlockPos}, ${j.BlockState}>> list = structureEntries(world, ns, id, air);
return index < 0 || index >= list.size() ? "" : blockId(list.get((int) index).getValue());
}`),
  },
  structureBlockState: {
    uses: ["structureEntries"],
    code: all((j) => `static ${j.BlockState} structureBlockState(${j.LevelAccessor} world, String ns, String id, boolean air, double index) {
java.util.List<java.util.Map.Entry<${j.BlockPos}, ${j.BlockState}>> list = structureEntries(world, ns, id, air);
return index < 0 || index >= list.size() ? ${j.Blocks}.AIR.defaultBlockState() : list.get((int) index).getValue();
}`),
  },
  // Relative position of block `index` along an axis (0 x, 1 y, 2 z); 0 when out of range.
  structureBlockPos: {
    uses: ["structureEntries"],
    code: all((j) => `static double structureBlockPos(${j.LevelAccessor} world, String ns, String id, boolean air, double index, int axis) {
java.util.List<java.util.Map.Entry<${j.BlockPos}, ${j.BlockState}>> list = structureEntries(world, ns, id, air);
if (index < 0 || index >= list.size()) return 0;
${j.BlockPos} pos = list.get((int) index).getKey();
return axis == 1 ? pos.getY() : axis == 2 ? pos.getZ() : pos.getX();
}`),
  },
  structureSize: {
    uses: ["structureTemplate"],
    code: legacyModern(
      (j) => structureSizeCode(j, "net.minecraft.world.gen.feature.template.Template"),
      (j) => structureSizeCode(j, STRUCTURE_TEMPLATE)),
  },
  entityId: {
    code: legacyModern(
      (j) => `static String entityId(${j.Entity} entity) {
return entity == null ? "" : String.valueOf(entity.getType().getRegistryName());
}`,
      (j) => `static String entityId(${j.Entity} entity) {
return entity == null ? "" : ${j.EntityType}.getKey(entity.getType()).toString();
}`),
  },
  // ---- tags ----
  blockInTag: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static boolean blockInTag(${j.BlockState} state, String tag) {
return ${j.BlockTags}.getAllTags().getTagOrEmpty(rl(tag)).contains(state.getBlock());
}`,
      (j) => `static boolean blockInTag(${j.BlockState} state, String tag) {
return state.is(${j.TagKey}.create(${j.Registries}.BLOCK, rl(tag)));
}`),
  },
  itemInTag: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static boolean itemInTag(${j.ItemStack} stack, String tag) {
return ${j.ItemTags}.getAllTags().getTagOrEmpty(rl(tag)).contains(stack.getItem());
}`,
      (j) => `static boolean itemInTag(${j.ItemStack} stack, String tag) {
return stack.is(${j.TagKey}.create(${j.Registries}.ITEM, rl(tag)));
}`),
  },
  // Q438: machine recipes (the generated MachineRecipes class, sources/types/machine_recipe.ts) and the vanilla smelting
  // recipe and fuel tables, for machines that cook or burn like a furnace. Server side: recipes are not sent to clients.
  recipeOutput: {
    uses: ["level"],
    code: all((j) => `static ${j.ItemStack} recipeOutput(${j.LevelAccessor} world, String machine, ${j.ItemStack} a, ${j.ItemStack} b, double index, boolean roll) {
return MachineRecipes.output(level(world), machine, a, b, (int) index, roll);
}`),
  },
  recipeNumber: {
    uses: ["level"],
    code: all((j) => `static double recipeNumber(${j.LevelAccessor} world, String machine, ${j.ItemStack} a, ${j.ItemStack} b, String what) {
return MachineRecipes.number(level(world), machine, a, b, what);
}`),
  },
  smeltingResult: {
    uses: ["level", "serverLevel"],
    code: {
      "1.16.5": (j) => `static ${j.ItemStack} smeltingResult(${j.LevelAccessor} world, ${j.ItemStack} stack) {
${j.Level} level = level(world);
if (level == null || stack.isEmpty()) return ${j.ItemStack}.EMPTY;
net.minecraft.inventory.IInventory input = new net.minecraft.inventory.Inventory(stack);
return level.getRecipeManager().getRecipeFor(net.minecraft.item.crafting.IRecipeType.SMELTING, input, level).map(recipe -> recipe.assemble(input)).orElse(${j.ItemStack}.EMPTY);
}`,
      "1.21.5": (j, gen) => `static ${j.ItemStack} smeltingResult(${j.LevelAccessor} world, ${j.ItemStack} stack) {
${j.ServerLevel} level = serverLevel(world);
if (level == null || stack.isEmpty()) return ${j.ItemStack}.EMPTY;
net.minecraft.world.item.crafting.SingleRecipeInput input = new net.minecraft.world.item.crafting.SingleRecipeInput(stack);
return level.${gen === "1.21.1" ? "getRecipeManager" : "recipeAccess"}().getRecipeFor(net.minecraft.world.item.crafting.RecipeType.SMELTING, input, level).map(holder -> holder.value().assemble(input, level.registryAccess())).orElse(${j.ItemStack}.EMPTY);
}`,
      "26.3": (j) => `static ${j.ItemStack} smeltingResult(${j.LevelAccessor} world, ${j.ItemStack} stack) {
${j.ServerLevel} level = serverLevel(world);
if (level == null || stack.isEmpty()) return ${j.ItemStack}.EMPTY;
net.minecraft.world.item.crafting.SingleRecipeInput input = new net.minecraft.world.item.crafting.SingleRecipeInput(stack);
return level.recipeAccess().getRecipeFor(net.minecraft.world.item.crafting.RecipeType.SMELTING, input, level).map(holder -> holder.value().assemble(input)).orElse(${j.ItemStack}.EMPTY);
}`,
    },
  },
  // Ticks the item burns in a furnace: Forge's table (with other mods' fuels) on 1.16.5, the fuel values of the server on 1.21.5
  // (NeoForge asks the item, so its fuel event and data maps count), the item's cooking fuel component on 26.3.
  itemBurnTime: {
    uses: ["level", "serverLevel"],
    code: {
      "1.16.5": (j) => `static double itemBurnTime(${j.LevelAccessor} world, ${j.ItemStack} stack) {
return stack.isEmpty() ? 0 : Math.max(0, net.minecraftforge.common.ForgeHooks.getBurnTime(stack, net.minecraft.item.crafting.IRecipeType.SMELTING));
}`,
      "neoforge-1.21.5": (j, gen) => `static double itemBurnTime(${j.LevelAccessor} world, ${j.ItemStack} stack) {
${j.ServerLevel} level = serverLevel(world);
return level == null || stack.isEmpty() ? 0 : Math.max(0, stack.getBurnTime(net.minecraft.world.item.crafting.RecipeType.SMELTING${gen === "1.21.1" ? "" : ", level.fuelValues()"}));
}`,
      "fabric-1.21.5": (j) => `static double itemBurnTime(${j.LevelAccessor} world, ${j.ItemStack} stack) {
${j.ServerLevel} level = serverLevel(world);
return level == null || stack.isEmpty() ? 0 : Math.max(0, level.fuelValues().burnDuration(stack));
}`,
      "26.3": (j) => `static double itemBurnTime(${j.LevelAccessor} world, ${j.ItemStack} stack) {
${j.ServerLevel} level = serverLevel(world);
if (level == null || stack.isEmpty()) return 0;
net.minecraft.world.item.component.CookingFuel fuel = stack.get(net.minecraft.core.component.DataComponents.COOKING_FUEL);
if (fuel == null) return 0;
net.minecraft.world.level.storage.loot.LootContext context = new net.minecraft.world.level.storage.loot.LootContext.Builder(new net.minecraft.world.level.storage.loot.LootParams.Builder(level).create(net.minecraft.world.level.storage.loot.parameters.LootContextParamSets.EMPTY)).create(java.util.Optional.empty());
return Math.max(0, fuel.burnTime().get(context, 0));
}`,
    },
  },
  entityInTag: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static boolean entityInTag(${j.Entity} entity, String tag) {
return entity != null && net.minecraft.tags.EntityTypeTags.getAllTags().getTagOrEmpty(rl(tag)).contains(entity.getType());
}`,
      (j) => `static boolean entityInTag(${j.Entity} entity, String tag) {
return entity != null && entity.getType().builtInRegistryHolder().is(${j.TagKey}.create(${j.Registries}.ENTITY_TYPE, rl(tag)));
}`),
  },
  // ---- chat and text ----
  chat: {
    uses: ["component", "entityLevel"],
    code: {
      all: (j) => `static void chat(${j.Entity} entity, String text, boolean actionbar) {
if (entity instanceof ${j.Player} && !entityLevel(entity).isClientSide()) ((${j.Player}) entity).displayClientMessage(component(text), actionbar);
}`,
      "26.3": (j) => `static void chat(${j.Entity} entity, String text, boolean actionbar) {
if (!(entity instanceof ${j.Player} player) || entityLevel(entity).isClientSide()) return;
if (actionbar) player.sendOverlayMessage(component(text));
else player.sendSystemMessage(component(text));
}`,
    },
  },
  // A translatable component for the client: key and arguments travel in the message, the player's game looks the key up in its own language files.
  translatable: {
    uses: ["numberText"],
    code: legacyModern(
      (j) => `static ${j.Component} translatable(String key, java.util.List<Object> args) {
Object[] values = new Object[args.size()];
for (int i = 0; i < values.length; i++) {
Object value = args.get(i);
values[i] = value instanceof Double ? numberText((Double) value) : value instanceof String || value instanceof ${j.Component} ? value : String.valueOf(value);
}
return new net.minecraft.util.text.TranslationTextComponent(key, values);
}`,
      (j) => `static ${j.Component} translatable(String key, java.util.List<Object> args) {
Object[] values = new Object[args.size()];
for (int i = 0; i < values.length; i++) {
Object value = args.get(i);
values[i] = value instanceof Double d ? numberText(d) : value instanceof String || value instanceof ${j.Component} ? value : String.valueOf(value);
}
return ${j.Component}.translatable(key, values);
}`),
  },
  chatTranslated: {
    uses: ["translatable", "entityLevel"],
    code: {
      all: (j) => `static void chatTranslated(${j.Entity} entity, String key, java.util.List<Object> args, boolean actionbar) {
if (entity instanceof ${j.Player} && !entityLevel(entity).isClientSide()) ((${j.Player}) entity).displayClientMessage(translatable(key, args), actionbar);
}`,
      "26.3": (j) => `static void chatTranslated(${j.Entity} entity, String key, java.util.List<Object> args, boolean actionbar) {
if (!(entity instanceof ${j.Player} player) || entityLevel(entity).isClientSide()) return;
if (actionbar) player.sendOverlayMessage(translatable(key, args));
else player.sendSystemMessage(translatable(key, args));
}`,
    },
  },
  isOp: {
    code: {
      all: (j) => `static boolean isOp(${j.Entity} entity) {
return entity instanceof ${j.Player} && ((${j.Player}) entity).hasPermissions(2);
}`,
      "26.3": (j) => `static boolean isOp(${j.Entity} entity) {
return entity instanceof ${j.Player} player && player.permissions().hasPermission(net.minecraft.server.permissions.Permissions.COMMANDS_GAMEMASTER);
}`,
    },
  },
  raining: {
    uses: ["level"],
    code: all((j) => `static boolean raining(${j.LevelAccessor} world, boolean thunder) {
${j.Level} level = level(world);
return level != null && (thunder ? level.isThundering() : level.isRaining());
}`),
  },
  broadcast: {
    uses: ["server", "component"],
    code: legacyModern(
      (j) => `static void broadcast(${j.LevelAccessor} world, String text) {
${j.MinecraftServer} server = server(world);
if (server != null) server.getPlayerList().broadcastMessage(component(text), net.minecraft.util.text.ChatType.SYSTEM, net.minecraft.util.Util.NIL_UUID);
}`,
      (j) => `static void broadcast(${j.LevelAccessor} world, String text) {
${j.MinecraftServer} server = server(world);
if (server != null) server.getPlayerList().broadcastSystemMessage(component(text), false);
}`),
  },
  title: {
    uses: ["component"],
    code: legacyModern(
      (j) => `static void title(${j.Entity} entity, String title, String subtitle) {
if (!(entity instanceof ${j.ServerPlayer})) return;
${j.ServerPlayer} player = (${j.ServerPlayer}) entity;
player.connection.send(new ${j.ClientboundSetTitleTextPacket}(${j.ClientboundSetTitleTextPacket}.Type.SUBTITLE, component(subtitle)));
player.connection.send(new ${j.ClientboundSetTitleTextPacket}(${j.ClientboundSetTitleTextPacket}.Type.TITLE, component(title)));
}`,
      (j) => `static void title(${j.Entity} entity, String title, String subtitle) {
if (!(entity instanceof ${j.ServerPlayer} player)) return;
player.connection.send(new ${j.ClientboundSetSubtitleTextPacket}(component(subtitle)));
player.connection.send(new ${j.ClientboundSetTitleTextPacket}(component(title)));
}`),
  },
  // ---- commands ----
  // Q512: a command that runs while another one does (the procedure was started by a command, a function or /execute) is
  // queued by the game until that one has finished; the block after it would not see what it did. It runs in a queue of
  // its own instead, up to NESTED_COMMANDS levels and COMMAND_LIMIT commands deep. Past that commands are
  // queued again, at most COMMAND_LIMIT more, so a command that starts itself ends instead of overflowing the stack.
  performCommand: {
    code: legacyModern(
      // 1.16.5 queues only /function inside a function, and runs any other command at once, without a limit.
      (j) => `private static final int NESTED_COMMANDS = 32;
private static final int COMMAND_LIMIT = 65536;
private static final java.util.ArrayDeque<Runnable> QUEUED_COMMANDS = new java.util.ArrayDeque<>();
private static int commandDepth;
private static int commandsLeft;
private static void performCommand(${j.CommandSourceStack} source, String command) {
if (commandDepth == 0) commandsLeft = COMMAND_LIMIT;
else if (commandDepth >= NESTED_COMMANDS) commandsLeft = Math.min(commandsLeft, 0);
if (commandsLeft <= 0) {
if (commandsLeft-- > -COMMAND_LIMIT) QUEUED_COMMANDS.add(() -> source.getServer().getCommands().performCommand(source, command));
return;
}
commandsLeft--;
commandDepth++;
try {
performNow(source, command);
while (!QUEUED_COMMANDS.isEmpty()) QUEUED_COMMANDS.poll().run();
} finally {
QUEUED_COMMANDS.clear();
commandDepth--;
}
}
/** What the game keeps of a running function: whether one runs, its commands, the functions they started; null: keep the game's order. */
private static final java.lang.reflect.Field[] FUNCTION_STATE = functionState();
private static java.lang.reflect.Field[] functionState() {
try {
java.lang.reflect.Field[] state = new java.lang.reflect.Field[3];
String[] names = {"field_194021_h", "field_194020_g", "field_222855_j"};
for (int i = 0; i < names.length; i++) state[i] = net.minecraftforge.fml.common.ObfuscationReflectionHelper.findField(net.minecraft.advancements.FunctionManager.class, names[i]);
return state;
} catch (RuntimeException e) {
org.apache.logging.log4j.LogManager.getLogger("procedures").warn("A function run by a \\"run command\\" block inside another function runs after the blocks that follow it", e);
return null;
}
}
/** Runs a command; the rest of a running function waits aside, so a function the command starts runs at once. */
@SuppressWarnings("unchecked")
private static void performNow(${j.CommandSourceStack} source, String command) {
net.minecraft.advancements.FunctionManager functions = source.getServer().getFunctions();
try {
if (FUNCTION_STATE == null || !FUNCTION_STATE[0].getBoolean(functions)) {
source.getServer().getCommands().performCommand(source, command);
return;
}
java.util.Collection<Object> queue = (java.util.Collection<Object>) FUNCTION_STATE[1].get(functions);
java.util.Collection<Object> nested = (java.util.Collection<Object>) FUNCTION_STATE[2].get(functions);
java.util.List<Object> queueBefore = new java.util.ArrayList<>(queue);
java.util.List<Object> nestedBefore = new java.util.ArrayList<>(nested);
queue.clear();
nested.clear();
FUNCTION_STATE[0].setBoolean(functions, false);
try {
source.getServer().getCommands().performCommand(source, command);
} finally {
queue.addAll(queueBefore);
nested.addAll(nestedBefore);
FUNCTION_STATE[0].setBoolean(functions, true);
}
} catch (IllegalAccessException e) {
throw new IllegalStateException(e);
}
}`,
      (j) => `private static final int NESTED_COMMANDS = 32;
private static final int COMMAND_LIMIT = 65536;
private static final ThreadLocal<Object> RUNNING_COMMANDS = runningCommands();
private static int commandDepth;
private static int commandsLeft;
/** Where the game keeps the running commands, found by its type (names differ between dev and release); null: keep the game's order. */
@SuppressWarnings("unchecked")
private static ThreadLocal<Object> runningCommands() {
Throwable problem = null;
try {
for (java.lang.reflect.Field field : net.minecraft.commands.Commands.class.getDeclaredFields()) {
if (field.getType() != ThreadLocal.class) continue;
field.setAccessible(true);
return (ThreadLocal<Object>) field.get(null);
}
} catch (ReflectiveOperationException | RuntimeException e) {
problem = e;
}
org.slf4j.LoggerFactory.getLogger("procedures").warn("A \\"run command\\" block in a procedure started by a command runs after the blocks that follow it", problem);
return null;
}
private static void performCommand(${j.CommandSourceStack} source, String command) {
if (commandDepth == 0) commandsLeft = COMMAND_LIMIT;
else if (commandDepth >= NESTED_COMMANDS) commandsLeft = Math.min(commandsLeft, 0);
if (RUNNING_COMMANDS == null || commandsLeft <= 0) {
if (RUNNING_COMMANDS == null || commandsLeft-- > -COMMAND_LIMIT) source.getServer().getCommands().performPrefixedCommand(source, command);
return;
}
commandsLeft--;
commandDepth++;
Object running = RUNNING_COMMANDS.get();
RUNNING_COMMANDS.remove();
try {
source.getServer().getCommands().performPrefixedCommand(source, command);
} finally {
RUNNING_COMMANDS.set(running);
commandDepth--;
}
}`),
  },
  runCommand: {
    uses: ["serverLevel", "component", "performCommand"],
    code: legacyModern(
      (j) => `static void runCommand(${j.LevelAccessor} world, double x, double y, double z, String command) {
${j.ServerLevel} level = serverLevel(world);
if (level == null) return;
${j.CommandSourceStack} source = new ${j.CommandSourceStack}(net.minecraft.command.ICommandSource.NULL, new ${j.Vec3}(x, y, z), ${j.Vec2}.ZERO, level, 4, "", component(""), level.getServer(), null).withSuppressedOutput();
performCommand(source, command);
}`,
      (j) => `static void runCommand(${j.LevelAccessor} world, double x, double y, double z, String command) {
${j.ServerLevel} level = serverLevel(world);
if (level == null) return;
${j.CommandSourceStack} source = level.getServer().createCommandSourceStack().withPosition(new ${j.Vec3}(x, y, z)).withLevel(level).withSuppressedOutput();
performCommand(source, command);
}`),
  },
  runCommandAs: {
    uses: ["entityLevel", "performCommand"],
    code: legacyModern(
      (j) => `static void runCommandAs(${j.Entity} entity, String command) {
if (entity == null || entity.level.isClientSide() || entity.getServer() == null) return;
performCommand(entity.createCommandSourceStack().withSuppressedOutput().withPermission(4), command);
}`,
      (j, gen) => `static void runCommandAs(${j.Entity} entity, String command) {
if (entity == null || !(entity.level() instanceof ${j.ServerLevel} level)) return;
performCommand(entity.${gen === "1.21.1" ? "createCommandSourceStack()" : "createCommandSourceStackForNameResolution(level)"}.withSuppressedOutput().withPermission(4), command);
}`, (j) => `static void runCommandAs(${j.Entity} entity, String command) {
if (entity == null || !(entity.level() instanceof ${j.ServerLevel} level)) return;
performCommand(entity.createCommandSourceStackForNameResolution(level).withSuppressedOutput().withPermission(net.minecraft.server.permissions.LevelBasedPermissionSet.OWNER), command);
}`),
  },
  // ---- world ----
  setTime: {
    uses: ["serverLevel", "runCommand"],
    code: legacyModern(
      (j) => `static void setTime(${j.LevelAccessor} world, double time) {
${j.ServerLevel} level = serverLevel(world);
if (level != null) level.setDayTime((long) time);
}`,
      (j) => `static void setTime(${j.LevelAccessor} world, double time) {
${j.ServerLevel} level = serverLevel(world);
if (level != null) level.setDayTime((long) time);
}`,
      (j) => `static void setTime(${j.LevelAccessor} world, double time) {
runCommand(world, 0, 0, 0, "time set " + (long) time);
}`),
  },
  totalDayTime: {
    uses: ["level"],
    code: legacyModern(
      (j) => `static double totalDayTime(${j.LevelAccessor} world) {
return world.dayTime();
}`,
      (j) => `static double totalDayTime(${j.LevelAccessor} world) {
return world.dayTime();
}`,
      (j) => `static double totalDayTime(${j.LevelAccessor} world) {
${j.Level} level = level(world);
return level == null ? 0 : level.getOverworldClockTime();
}`),
  },
  dayTime: {
    uses: ["level"],
    code: legacyModern(
      (j) => `static double dayTime(${j.LevelAccessor} world) {
return world.dayTime() % 24000L;
}`,
      (j) => `static double dayTime(${j.LevelAccessor} world) {
return world.dayTime() % 24000L;
}`,
      (j) => `static double dayTime(${j.LevelAccessor} world) {
${j.Level} level = level(world);
return level == null ? 0 : level.getOverworldClockTime() % 24000L;
}`),
  },
  isDay: {
    uses: ["level"],
    code: legacyModern(
      (j) => `static boolean isDay(${j.LevelAccessor} world) {
${j.Level} level = level(world);
return level != null && level.isDay();
}`,
      (j, gen) => `static boolean isDay(${j.LevelAccessor} world) {
${j.Level} level = level(world);
return level != null && level.${gen === "1.21.1" ? "isDay" : "isBrightOutside"}();
}`),
  },
  setWeather: {
    uses: ["serverLevel", "runCommand"],
    code: legacyModern(
      (j) => `static void setWeather(${j.LevelAccessor} world, String kind, double seconds) {
${j.ServerLevel} level = serverLevel(world);
if (level == null) return;
int ticks = (int) (seconds * 20);
if (kind.equals("clear")) level.setWeatherParameters(ticks, 0, false, false);
else level.setWeatherParameters(0, ticks, true, kind.equals("thunder"));
}`,
      (j) => `static void setWeather(${j.LevelAccessor} world, String kind, double seconds) {
${j.ServerLevel} level = serverLevel(world);
if (level == null) return;
int ticks = (int) (seconds * 20);
if (kind.equals("clear")) level.setWeatherParameters(ticks, 0, false, false);
else level.setWeatherParameters(0, ticks, true, kind.equals("thunder"));
}`,
      (j) => `static void setWeather(${j.LevelAccessor} world, String kind, double seconds) {
runCommand(world, 0, 0, 0, "weather " + kind + " " + Math.max(1, (int) seconds));
}`),
  },
  explode: {
    uses: ["level"],
    code: legacyModern(
      (j) => `static void explode(${j.LevelAccessor} world, double x, double y, double z, double power, String mode) {
${j.Level} level = level(world);
if (level == null || level.isClientSide()) return;
level.explode(null, x, y, z, (float) power, mode.equals("none") ? ${j.Explosion}.Mode.NONE : mode.equals("destroy") ? ${j.Explosion}.Mode.DESTROY : ${j.Explosion}.Mode.BREAK);
}`,
      (j) => `static void explode(${j.LevelAccessor} world, double x, double y, double z, double power, String mode) {
${j.Level} level = level(world);
if (level == null || level.isClientSide()) return;
level.explode(null, x, y, z, (float) power, mode.equals("none") ? ${j.Level}.ExplosionInteraction.NONE : mode.equals("destroy") ? ${j.Level}.ExplosionInteraction.TNT : ${j.Level}.ExplosionInteraction.BLOCK);
}`),
  },
  lightning: {
    uses: ["serverLevel"],
    code: legacyModern(
      (j) => `static void lightning(${j.LevelAccessor} world, double x, double y, double z, boolean visualOnly) {
${j.ServerLevel} level = serverLevel(world);
if (level == null) return;
${j.LightningBolt} bolt = ${j.EntityType}.LIGHTNING_BOLT.create(level);
if (bolt == null) return;
bolt.moveTo(x, y, z);
bolt.setVisualOnly(visualOnly);
level.addFreshEntity(bolt);
}`,
      (j, gen) => `static void lightning(${j.LevelAccessor} world, double x, double y, double z, boolean visualOnly) {
${j.ServerLevel} level = serverLevel(world);
if (level == null) return;
${j.LightningBolt} bolt = ${j.EntityType}.LIGHTNING_BOLT.create(level${gen === "1.21.1" ? "" : `, ${j.EntitySpawnReason}.TRIGGERED`});
if (bolt == null) return;
bolt.${gen === "1.21.1" ? "moveTo" : "snapTo"}(x, y, z);
bolt.setVisualOnly(visualOnly);
level.addFreshEntity(bolt);
}`,
      (j) => `static void lightning(${j.LevelAccessor} world, double x, double y, double z, boolean visualOnly) {
${j.ServerLevel} level = serverLevel(world);
if (level == null) return;
${j.LightningBolt} bolt = net.minecraft.world.entity.EntityTypes.LIGHTNING_BOLT.create(level, ${j.EntitySpawnReason}.TRIGGERED);
if (bolt == null) return;
bolt.snapTo(x, y, z);
bolt.setVisualOnly(visualOnly);
level.addFreshEntity(bolt);
}`),
  },
  spawnEntity: {
    uses: ["serverLevel", "entityType"],
    code: legacyModern(
      (j) => `static ${j.Entity} spawnEntity(${j.LevelAccessor} world, String type, double x, double y, double z, double yaw) {
${j.ServerLevel} level = serverLevel(world);
${j.EntityType}<?> entityType = entityType(type);
if (level == null || entityType == null) return null;
${j.Entity} entity = entityType.create(level);
if (entity == null) return null;
entity.moveTo(x, y, z, (float) yaw, 0);
entity.setYHeadRot((float) yaw);
if (entity instanceof ${j.Mob}) ((${j.Mob}) entity).finalizeSpawn(level, level.getCurrentDifficultyAt(entity.blockPosition()), ${j.MobSpawnType}.MOB_SUMMONED, null, null);
level.addFreshEntity(entity);
return entity;
}`,
      (j, gen) => `static ${j.Entity} spawnEntity(${j.LevelAccessor} world, String type, double x, double y, double z, double yaw) {
${j.ServerLevel} level = serverLevel(world);
${j.EntityType}<?> entityType = entityType(type);
if (level == null || entityType == null) return null;
${j.Entity} entity = entityType.create(level${gen === "1.21.1" ? "" : `, ${j.EntitySpawnReason}.MOB_SUMMONED`});
if (entity == null) return null;
entity.${gen === "1.21.1" ? "moveTo" : "snapTo"}(x, y, z, (float) yaw, 0);
entity.setYHeadRot((float) yaw);
if (entity instanceof ${j.Mob} mob) mob.finalizeSpawn(level, level.getCurrentDifficultyAt(entity.blockPosition()), ${j.EntitySpawnReason}.MOB_SUMMONED, null);
level.addFreshEntity(entity);
return entity;
}`),
  },
  dropItem: {
    uses: ["level"],
    code: all((j) => `static void dropItem(${j.LevelAccessor} world, double x, double y, double z, ${j.ItemStack} stack) {
${j.Level} level = level(world);
if (level == null || level.isClientSide() || stack.isEmpty()) return;
${j.ItemEntity} entity = new ${j.ItemEntity}(level, x, y, z, stack.copy());
entity.setPickUpDelay(10);
level.addFreshEntity(entity);
}`),
  },
  spawnXp: {
    uses: ["level"],
    code: all((j) => `static void spawnXp(${j.LevelAccessor} world, double x, double y, double z, double amount) {
${j.Level} level = level(world);
if (level == null || level.isClientSide()) return;
level.addFreshEntity(new ${j.ExperienceOrb}(level, x, y, z, (int) amount));
}`),
  },
  dimensionId: {
    uses: ["level"],
    code: legacyModern(
      (j) => `static String dimensionId(${j.LevelAccessor} world) {
${j.Level} level = level(world);
return level == null ? "" : level.dimension().location().toString();
}`,
      (j) => `static String dimensionId(${j.LevelAccessor} world) {
${j.Level} level = level(world);
return level == null ? "" : level.dimension().location().toString();
}`,
      (j) => `static String dimensionId(${j.LevelAccessor} world) {
${j.Level} level = level(world);
return level == null ? "" : level.dimension().identifier().toString();
}`),
  },
  biomeIs: {
    uses: ["pos", "rl"],
    code: legacyModern(
      (j) => `static boolean biomeIs(${j.LevelAccessor} world, double x, double y, double z, String id) {
return rl(id).equals(world.getBiome(pos(x, y, z)).getRegistryName());
}`,
      (j) => `static boolean biomeIs(${j.LevelAccessor} world, double x, double y, double z, String id) {
return world.getBiome(pos(x, y, z)).is(rl(id));
}`),
  },
  // The registered id of a game rule a procedure names in camelCase, snake_case or by the element's ruleName: an exact match wins,
  // else the names are compared without underscores and case (KUYRUK 51). Null when no rule matches. A found id is kept per
  // name (rules are registered once, at startup), so procedures reading a rule every tick do not walk all rules (Q215).
  gameRuleId: {
    uses: ["level"],
    code: legacyModern(
      (j) => `${ruleIdCache(j)}
static String findGameRuleId(${j.LevelAccessor} world, String rule) {
final String[] result = {null};
final String loose = rule.replace("_", "");
${j.GameRules}.visitGameRuleTypes(new ${j.GameRules}.IRuleEntryVisitor() {
@Override
public <T extends ${j.GameRules}.RuleValue<T>> void visit(${j.GameRules}.RuleKey<T> key, ${j.GameRules}.RuleType<T> type) {
String id = key.getId();
if (id.equals(rule) || (result[0] == null && id.replace("_", "").equalsIgnoreCase(loose))) result[0] = id;
}
});
return result[0];
}`,
      (j) => `${ruleIdCache(j)}
static String findGameRuleId(${j.LevelAccessor} world, String rule) {
if (!(level(world) instanceof ${j.ServerLevel} level)) return null;
final String[] result = {null};
final String loose = rule.replace("_", "");
level.getGameRules().visitGameRuleTypes(new ${j.GameRules}.GameRuleTypeVisitor() {
@Override
public void visitBoolean(${j.GameRules}.Key<${j.GameRules}.BooleanValue> key, ${j.GameRules}.Type<${j.GameRules}.BooleanValue> type) {
String id = key.getId();
if (id.equals(rule) || (result[0] == null && id.replace("_", "").equalsIgnoreCase(loose))) result[0] = id;
}
@Override
public void visitInteger(${j.GameRules}.Key<${j.GameRules}.IntegerValue> key, ${j.GameRules}.Type<${j.GameRules}.IntegerValue> type) {
String id = key.getId();
if (id.equals(rule) || (result[0] == null && id.replace("_", "").equalsIgnoreCase(loose))) result[0] = id;
}
});
return result[0];
}`,
      // 26.x keeps rules in a registry: the id path (or the full identifier) matches exactly, else without underscores and case.
      (j) => `${ruleIdCache(j)}
static String findGameRuleId(${j.LevelAccessor} world, String rule) {
if (!(level(world) instanceof ${j.ServerLevel} level)) return null;
final String loose = rule.replace("_", "");
java.util.List<String> paths = level.getGameRules().availableRules().map(r -> r.getIdentifier().getPath()).toList();
for (String path : paths) if (path.equals(rule)) return path;
for (String path : paths) if (path.replace("_", "").equalsIgnoreCase(loose)) return path;
return level.getGameRules().availableRules().filter(r -> r.getIdentifier().toString().equals(rule)).map(r -> r.getIdentifier().getPath()).findFirst().orElse(null);
}`),
  },
  // The key of a registered rule id, kept per id (Q215); null when the id is not a rule. 26.x reads rules from its registry instead.
  gameRuleKey: {
    code: legacyModern(
      (j) => `private static final java.util.Map<String, ${j.GameRules}.RuleKey<?>> RULE_KEYS = new java.util.concurrent.ConcurrentHashMap<>();
static ${j.GameRules}.RuleKey<?> gameRuleKey(String id) {
${j.GameRules}.RuleKey<?> cached = RULE_KEYS.get(id);
if (cached != null) return cached;
final ${j.GameRules}.RuleKey<?>[] result = {null};
${j.GameRules}.visitGameRuleTypes(new ${j.GameRules}.IRuleEntryVisitor() {
@Override
public <T extends ${j.GameRules}.RuleValue<T>> void visit(${j.GameRules}.RuleKey<T> key, ${j.GameRules}.RuleType<T> type) {
if (key.getId().equals(id)) result[0] = key;
}
});
if (result[0] != null) RULE_KEYS.put(id, result[0]);
return result[0];
}`,
      (j) => `private static final java.util.Map<String, ${j.GameRules}.Key<?>> RULE_KEYS = new java.util.concurrent.ConcurrentHashMap<>();
static ${j.GameRules}.Key<?> gameRuleKey(${j.ServerLevel} level, String id) {
${j.GameRules}.Key<?> cached = RULE_KEYS.get(id);
if (cached != null) return cached;
final ${j.GameRules}.Key<?>[] result = {null};
level.getGameRules().visitGameRuleTypes(new ${j.GameRules}.GameRuleTypeVisitor() {
@Override
public void visitBoolean(${j.GameRules}.Key<${j.GameRules}.BooleanValue> key, ${j.GameRules}.Type<${j.GameRules}.BooleanValue> type) {
if (key.getId().equals(id)) result[0] = key;
}
@Override
public void visitInteger(${j.GameRules}.Key<${j.GameRules}.IntegerValue> key, ${j.GameRules}.Type<${j.GameRules}.IntegerValue> type) {
if (key.getId().equals(id)) result[0] = key;
}
});
if (result[0] != null) RULE_KEYS.put(id, result[0]);
return result[0];
}`,
      (j) => `static String gameRuleKey(String id) {
return id;
}`),
  },
  gameRuleLogic: {
    uses: ["level", "runCommand", "gameRuleId", "gameRuleKey"],
    code: legacyModern(
      (j) => `static boolean gameRuleLogic(${j.LevelAccessor} world, String rule) {
${j.Level} level = level(world);
if (level == null) return false;
String id = gameRuleId(world, rule);
if (id == null) return false;
${j.GameRules}.RuleKey key = gameRuleKey(id);
Object value = key == null ? null : level.getGameRules().getRule(key);
return value instanceof ${j.GameRules}.BooleanValue && ((${j.GameRules}.BooleanValue) value).get();
}`,
      (j) => `static boolean gameRuleLogic(${j.LevelAccessor} world, String rule) {
if (!(level(world) instanceof ${j.ServerLevel} level)) return false;
String id = gameRuleId(world, rule);
if (id == null) return false;
${j.GameRules}.Key key = gameRuleKey(level, id);
Object value = key == null ? null : level.getGameRules().getRule(key);
return value instanceof ${j.GameRules}.BooleanValue && ((${j.GameRules}.BooleanValue) value).get();
}`,
      // 26.x keeps rules in a registry under snake_case ids, so doDaylightCycle-style names match without underscores.
      (j) => `static boolean gameRuleLogic(${j.LevelAccessor} world, String rule) {
if (!(level(world) instanceof ${j.ServerLevel} level)) return false;
String id = gameRuleId(world, rule);
if (id == null) return false;
return level.getGameRules().availableRules().filter(r -> r.valueClass() == Boolean.class && r.getIdentifier().getPath().equals(id)).findFirst().map(r -> (Boolean) level.getGameRules().get(r)).orElse(false);
}`),
  },
  gameRuleNumber: {
    uses: ["level", "gameRuleId", "gameRuleKey"],
    code: legacyModern(
      (j) => `static double gameRuleNumber(${j.LevelAccessor} world, String rule) {
${j.Level} level = level(world);
if (level == null) return 0;
String id = gameRuleId(world, rule);
if (id == null) return 0;
${j.GameRules}.RuleKey key = gameRuleKey(id);
Object value = key == null ? null : level.getGameRules().getRule(key);
return value instanceof ${j.GameRules}.IntegerValue ? ((${j.GameRules}.IntegerValue) value).get() : 0;
}`,
      (j) => `static double gameRuleNumber(${j.LevelAccessor} world, String rule) {
if (!(level(world) instanceof ${j.ServerLevel} level)) return 0;
String id = gameRuleId(world, rule);
if (id == null) return 0;
${j.GameRules}.Key key = gameRuleKey(level, id);
Object value = key == null ? null : level.getGameRules().getRule(key);
return value instanceof ${j.GameRules}.IntegerValue ? ((${j.GameRules}.IntegerValue) value).get() : 0;
}`,
      (j) => `static double gameRuleNumber(${j.LevelAccessor} world, String rule) {
if (!(level(world) instanceof ${j.ServerLevel} level)) return 0.0;
String id = gameRuleId(world, rule);
if (id == null) return 0.0;
return level.getGameRules().availableRules().filter(r -> r.valueClass() == Integer.class && r.getIdentifier().getPath().equals(id)).findFirst().map(r -> (double) (Integer) level.getGameRules().get(r)).orElse(0.0);
}`),
  },
  queue: {
    code: all((j) => `private static final java.util.List<Object[]> QUEUE = new java.util.ArrayList<>();
/** Runs work on the server after the given number of ticks (Wait block). */
static void queue(${j.LevelAccessor} world, int ticks, Runnable work) {
if (world == null || world.isClientSide()) return;
synchronized (QUEUE) {
QUEUE.add(new Object[] {Math.max(1, ticks), work});
}
}
/** Called every server tick by the generated procedure registrations. */
public static void tickQueue() {
java.util.List<Runnable> due = new java.util.ArrayList<>();
synchronized (QUEUE) {
java.util.Iterator<Object[]> it = QUEUE.iterator();
while (it.hasNext()) {
Object[] entry = it.next();
int left = (Integer) entry[0] - 1;
if (left <= 0) {
due.add((Runnable) entry[1]);
it.remove();
} else entry[0] = left;
}
}
for (Runnable work : due) work.run();
}`),
  },
  // ---- blocks ----
  blockState: {
    uses: ["block"],
    code: all((j) => `static ${j.BlockState} blockState(String id) {
return block(id).defaultBlockState();
}`),
  },
  bonemeal: {
    uses: ["level", "pos"],
    code: legacyModern(
      (j) => `static boolean bonemeal(${j.LevelAccessor} world, double x, double y, double z) {
if (!(world instanceof ${j.ServerLevel})) return false;
${j.ServerLevel} level = (${j.ServerLevel}) world;
return net.minecraft.item.BoneMealItem.applyBonemeal(new ${j.ItemStack}(${j.Items}.BONE_MEAL), level, pos(x, y, z), net.minecraftforge.common.util.FakePlayerFactory.getMinecraft(level));
}`,
      (j) => `static boolean bonemeal(${j.LevelAccessor} world, double x, double y, double z) {
${j.Level} level = level(world);
if (level == null) return false;
return net.minecraft.world.item.BoneMealItem.growCrop(new ${j.ItemStack}(${j.Items}.BONE_MEAL), level, pos(x, y, z));
}`),
  },
  scheduleTick: {
    uses: ["pos"],
    code: legacyModern(
      (j) => `static void scheduleTick(${j.LevelAccessor} world, double x, double y, double z, double ticks) {
${j.BlockPos} pos = pos(x, y, z);
world.getBlockTicks().scheduleTick(pos, world.getBlockState(pos).getBlock(), (int) ticks);
}`,
      (j) => `static void scheduleTick(${j.LevelAccessor} world, double x, double y, double z, double ticks) {
${j.BlockPos} pos = pos(x, y, z);
world.scheduleTick(pos, world.getBlockState(pos).getBlock(), (int) ticks);
}`),
  },
  stateNumber: {
    code: all((j) => `static double stateNumber(${j.BlockState} state, String name) {
for (${j.Property}<?> property : state.getProperties()) {
if (property.getName().equals(name) && property instanceof ${j.IntegerProperty}) return state.getValue((${j.IntegerProperty}) property);
}
return -1;
}`),
  },
  stateLogic: {
    code: all((j) => `static boolean stateLogic(${j.BlockState} state, String name) {
for (${j.Property}<?> property : state.getProperties()) {
if (property.getName().equals(name) && property instanceof ${j.BooleanProperty}) return state.getValue((${j.BooleanProperty}) property);
}
return false;
}`),
  },
  stateText: {
    code: legacyModern(
      (j) => `static String stateText(${j.BlockState} state, String name) {
for (${j.Property}<?> property : state.getProperties()) {
if (property.getName().equals(name)) return valueName(state, property);
}
return "";
}
private static <T extends Comparable<T>> String valueName(${j.BlockState} state, ${j.Property}<T> property) {
return property.getName(state.getValue(property));
}`,
      (j) => `static String stateText(${j.BlockState} state, String name) {
for (${j.Property}<?> property : state.getProperties()) {
if (property.getName().equals(name)) return valueName(state, property);
}
return "";
}
private static <T extends Comparable<T>> String valueName(${j.BlockState} state, ${j.Property}<T> property) {
return property.getName(state.getValue(property));
}`),
  },
  stateWith: {
    code: all((j) => `static ${j.BlockState} stateWith(${j.BlockState} state, String name, String value) {
for (${j.Property}<?> property : state.getProperties()) {
if (property.getName().equals(name)) return withValue(state, property, value);
}
return state;
}
private static <T extends Comparable<T>> ${j.BlockState} withValue(${j.BlockState} state, ${j.Property}<T> property, String value) {
java.util.Optional<T> parsed = property.getValue(value);
return parsed.isPresent() ? state.setValue(property, parsed.get()) : state;
}`),
  },
  // ---- entities ----
  living: {
    code: all((j) => `static ${j.LivingEntity} living(${j.Entity} entity) {
return entity instanceof ${j.LivingEntity} ? (${j.LivingEntity}) entity : null;
}`),
  },
  health: {
    code: all((j) => `static double health(${j.Entity} entity) {
return entity instanceof ${j.LivingEntity} ? ((${j.LivingEntity}) entity).getHealth() : -1;
}`),
  },
  maxHealth: {
    code: all((j) => `static double maxHealth(${j.Entity} entity) {
return entity instanceof ${j.LivingEntity} ? ((${j.LivingEntity}) entity).getMaxHealth() : -1;
}`),
  },
  setHealth: {
    code: all((j) => `static void setHealth(${j.Entity} entity, double health) {
if (entity instanceof ${j.LivingEntity}) ((${j.LivingEntity}) entity).setHealth((float) health);
}`),
  },
  heal: {
    code: all((j) => `static void heal(${j.Entity} entity, double amount) {
if (entity instanceof ${j.LivingEntity}) ((${j.LivingEntity}) entity).heal((float) amount);
}`),
  },
  onGround: {
    code: legacyModern(
      (j) => `static boolean onGround(${j.Entity} entity) {
return entity != null && entity.isOnGround();
}`,
      (j) => `static boolean onGround(${j.Entity} entity) {
return entity != null && entity.onGround();
}`),
  },
  setFire: {
    code: legacyModern(
      (j) => `static void setFire(${j.Entity} entity, double seconds) {
if (entity != null) entity.setSecondsOnFire((int) seconds);
}`,
      (j) => `static void setFire(${j.Entity} entity, double seconds) {
if (entity != null) entity.igniteForSeconds((float) seconds);
}`),
  },
  kill: {
    code: legacyModern(
      (j) => `static void kill(${j.Entity} entity) {
if (entity != null && !entity.level.isClientSide()) entity.kill();
}`,
      (j, gen) => `static void kill(${j.Entity} entity) {
if (entity != null && entity.level() instanceof ${j.ServerLevel} level) entity.kill(${gen === "1.21.1" ? "" : "level"});
}`),
  },
  despawn: {
    code: legacyModern(
      (j) => `static void despawn(${j.Entity} entity) {
if (entity != null && !entity.level.isClientSide() && !(entity instanceof ${j.Player})) entity.remove();
}`,
      (j) => `static void despawn(${j.Entity} entity) {
if (entity != null && !entity.level().isClientSide() && !(entity instanceof ${j.Player})) entity.discard();
}`),
  },
  // Q435: the stack of a dropped item (a copy; empty for any other entity).
  entityItemStack: {
    code: all((j) => `static ${j.ItemStack} entityItemStack(${j.Entity} entity) {
return entity instanceof ${j.ItemEntity} ? ((${j.ItemEntity}) entity).getItem().copy() : ${j.ItemStack}.EMPTY;
}`),
  },
  // Q443: writes a stack back onto the same dropped item (what a machine left of it); an empty stack discards the entity. Server only,
  // any other entity is ignored.
  entityItemSetStack: {
    uses: ["despawn"],
    code: legacyModern(
      (j) => `static void entityItemSetStack(${j.Entity} entity, ${j.ItemStack} stack) {
if (!(entity instanceof ${j.ItemEntity}) || entity.level.isClientSide()) return;
if (stack == null || stack.isEmpty()) despawn(entity);
else ((${j.ItemEntity}) entity).setItem(stack.copy());
}`,
      (j) => `static void entityItemSetStack(${j.Entity} entity, ${j.ItemStack} stack) {
if (!(entity instanceof ${j.ItemEntity}) || entity.level().isClientSide()) return;
if (stack == null || stack.isEmpty()) despawn(entity);
else ((${j.ItemEntity}) entity).setItem(stack.copy());
}`),
  },
  // Q443: the same stack with another count; 0 or less discards the entity.
  entityItemSetCount: {
    uses: ["entityItemSetStack"],
    code: all((j) => `static void entityItemSetCount(${j.Entity} entity, double count) {
if (!(entity instanceof ${j.ItemEntity})) return;
${j.ItemStack} stack = ((${j.ItemEntity}) entity).getItem().copy();
stack.setCount((int) Math.min(Math.max(count, 0), stack.getMaxStackSize()));
entityItemSetStack(entity, stack);
}`),
  },
  hurt: {
    uses: ["damageSource"],
    code: legacyModern(
      (j) => `static void hurt(${j.Entity} entity, String type, double amount) {
if (entity != null && !entity.level.isClientSide()) entity.hurt(damageSource(entity.level, type), (float) amount);
}`,
      (j, gen) => `static void hurt(${j.Entity} entity, String type, double amount) {
if (entity != null && entity.level() instanceof ${j.ServerLevel} level) entity.${gen === "1.21.1" ? "hurt(" : "hurtServer(level, "}damageSource(level, type), (float) amount);
}`),
  },
  hurtWith: {
    code: legacyModern(
      (j) => `static void hurtWith(${j.Entity} entity, ${j.DamageSource} source, double amount) {
if (entity != null && source != null && !entity.level.isClientSide()) entity.hurt(source, (float) amount);
}`,
      (j, gen) => `static void hurtWith(${j.Entity} entity, ${j.DamageSource} source, double amount) {
if (entity != null && source != null && entity.level() instanceof ${j.ServerLevel} level) entity.${gen === "1.21.1" ? "hurt(" : "hurtServer(level, "}source, (float) amount);
}`),
  },
  damageSource: {
    uses: ["level"],
    code: legacyModern(
      (j) => `static ${j.DamageSource} damageSource(${j.LevelAccessor} world, String type) {
switch (type) {
case "magic": return ${j.DamageSource}.MAGIC;
case "fall": return ${j.DamageSource}.FALL;
case "in_fire": return ${j.DamageSource}.IN_FIRE;
case "on_fire": return ${j.DamageSource}.ON_FIRE;
case "lava": return ${j.DamageSource}.LAVA;
case "drown": return ${j.DamageSource}.DROWN;
case "starve": return ${j.DamageSource}.STARVE;
case "cactus": return ${j.DamageSource}.CACTUS;
case "out_of_world": return ${j.DamageSource}.OUT_OF_WORLD;
case "wither": return ${j.DamageSource}.WITHER;
case "lightning_bolt": return ${j.DamageSource}.LIGHTNING_BOLT;
case "in_wall": return ${j.DamageSource}.IN_WALL;
case "cramming": return ${j.DamageSource}.CRAMMING;
case "hot_floor": return ${j.DamageSource}.HOT_FLOOR;
case "sweet_berry_bush": return ${j.DamageSource}.SWEET_BERRY_BUSH;
case "fly_into_wall": return ${j.DamageSource}.FLY_INTO_WALL;
case "dragon_breath": return ${j.DamageSource}.DRAGON_BREATH;
default: return ${j.DamageSource}.GENERIC;
}
}`,
      (j) => `static ${j.DamageSource} damageSource(${j.LevelAccessor} world, String type) {
${j.Level} level = level(world);
if (level == null) return null;
return level.damageSources().source(${j.ResourceKey}.create(${j.Registries}.DAMAGE_TYPE, ${type26("modern")}.withDefaultNamespace(type)));
}`,
      (j) => `static ${j.DamageSource} damageSource(${j.LevelAccessor} world, String type) {
${j.Level} level = level(world);
if (level == null) return null;
return level.damageSources().source(${j.ResourceKey}.create(${j.Registries}.DAMAGE_TYPE, ${type26("26")}.withDefaultNamespace(type)));
}`),
  },
  // Q513: a hit dealt by an entity, optionally through another one (a projectile): kill credit, loot and anger go to the attacker
  // because the damage source names it; its pets join in and the victim's armor answers (Thorns), as after a melee hit.
  // 1.16.5 has no damage type registry: vanilla ids become the message id and flags that version gives them; this mod's own
  // types bring their scaling and exhaustion along.
  hurtAs: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `private static final class AttackSource extends net.minecraft.util.IndirectEntityDamageSource {
private final String scaling;
private final double exhaustion;
AttackSource(String message, ${j.Entity} direct, ${j.Entity} attacker, String scaling, double exhaustion) {
super(message, direct, attacker);
this.scaling = scaling;
this.exhaustion = exhaustion;
}
@Override
public boolean scalesWithDifficulty() {
if (scaling.equals("always")) return true;
return !scaling.equals("never") && getEntity() instanceof ${j.LivingEntity} && !(getEntity() instanceof ${j.Player});
}
@Override
public float getFoodExhaustion() {
return exhaustion < 0 ? super.getFoodExhaustion() : (float) exhaustion;
}
@Override
public net.minecraft.util.text.ITextComponent getLocalizedDeathMessage(${j.LivingEntity} victim) {
return entity == null ? new ${j.DamageSource}(msgId).getLocalizedDeathMessage(victim) : super.getLocalizedDeathMessage(victim);
}
}
private static ${j.DamageSource} attackSource(String id, ${j.Entity} direct, ${j.Entity} attacker, String scaling, double exhaustion) {
if (!id.startsWith("minecraft:")) return new AttackSource(id.replace(':', '.'), direct, attacker, scaling, exhaustion);
String type = id.substring(10);
switch (type) {
case "mob_attack": case "mob_attack_no_aggro": return new AttackSource("mob", direct, attacker, "", -1);
case "player_attack": return new AttackSource("player", direct, attacker, "", -1);
case "mob_projectile": return new AttackSource("mob", direct, attacker, "", -1).setProjectile();
case "arrow": case "trident": case "thrown": return new AttackSource(type, direct, attacker, "", -1).setProjectile();
case "wither_skull": return new AttackSource("witherSkull", direct, attacker, "", -1).setProjectile();
case "fireball": return new AttackSource(attacker == null ? "onFire" : type, direct, attacker, "", -1).setIsFire().setProjectile();
case "fireworks": return new AttackSource(type, direct, attacker, "", -1).setExplosion();
case "explosion": case "player_explosion": return new AttackSource(attacker == null ? "explosion" : "explosion.player", direct, attacker, "always", -1).setExplosion();
case "magic": return new AttackSource(type, direct, attacker, "", -1).bypassArmor().setMagic();
case "indirect_magic": return new AttackSource("indirectMagic", direct, attacker, "", -1).bypassArmor().setMagic();
case "thorns": return new AttackSource(type, direct, attacker, "", -1).setThorns().setMagic();
case "sting": case "cactus": case "anvil": return new AttackSource(type, direct, attacker, "", -1);
case "sweet_berry_bush": return new AttackSource("sweetBerryBush", direct, attacker, "", -1);
case "falling_block": return new AttackSource("fallingBlock", direct, attacker, "", -1);
case "lightning_bolt": return new AttackSource("lightningBolt", direct, attacker, "", -1);
case "in_fire": case "campfire": return new AttackSource("inFire", direct, attacker, "", -1).bypassArmor().setIsFire();
case "on_fire": return new AttackSource("onFire", direct, attacker, "", -1).bypassArmor().setIsFire();
case "lava": return new AttackSource(type, direct, attacker, "", -1).setIsFire();
case "hot_floor": return new AttackSource("hotFloor", direct, attacker, "", -1).setIsFire();
case "in_wall": return new AttackSource("inWall", direct, attacker, "", -1).bypassArmor();
case "fly_into_wall": return new AttackSource("flyIntoWall", direct, attacker, "", -1).bypassArmor();
case "dragon_breath": return new AttackSource("dragonBreath", direct, attacker, "", -1).bypassArmor();
case "starve": return new AttackSource(type, direct, attacker, "", -1).bypassArmor().bypassMagic();
case "out_of_world": return new AttackSource("outOfWorld", direct, attacker, "", -1).bypassArmor().bypassInvul();
case "fall": case "drown": case "wither": case "cramming": return new AttackSource(type, direct, attacker, "", -1).bypassArmor();
default: return new AttackSource("generic", direct, attacker, "", -1).bypassArmor();
}
}
static void hurtAs(${j.Entity} entity, String type, double amount, ${j.Entity} attacker, ${j.Entity} direct, String scaling, double exhaustion) {
if (entity == null || entity.level.isClientSide()) return;
if (!entity.hurt(attackSource(type, direct == null ? attacker : direct, attacker, scaling, exhaustion), (float) amount)) return;
if (!(attacker instanceof ${j.LivingEntity}) || attacker == entity) return;
((${j.LivingEntity}) attacker).setLastHurtMob(entity);
if (entity instanceof ${j.LivingEntity}) net.minecraft.enchantment.EnchantmentHelper.doPostHurtEffects((${j.LivingEntity}) entity, attacker);
}`,
      (j, gen) => `static void hurtAs(${j.Entity} entity, String type, double amount, ${j.Entity} attacker, ${j.Entity} direct) {
if (entity == null || !(entity.level() instanceof ${j.ServerLevel} level)) return;
var types = level.registryAccess().lookupOrThrow(${j.Registries}.DAMAGE_TYPE);
var known = types.get(${j.ResourceKey}.create(${j.Registries}.DAMAGE_TYPE, rl(type)));
${j.DamageSource} source = new ${j.DamageSource}(known.isPresent() ? known.get() : types.getOrThrow(${j.DamageTypes}.GENERIC), direct == null ? attacker : direct, attacker);
if (!entity.${gen === "1.21.1" ? "hurt(" : "hurtServer(level, "}source, (float) amount)) return;
if (!(attacker instanceof ${j.LivingEntity} living) || attacker == entity) return;
living.setLastHurtMob(entity);
${j.EnchantmentHelper}.doPostAttackEffectsWithItemSource(level, entity, source, null);
}`),
  },
  // Q515: attributes of a living entity. An entity without the attribute reads 0 and ignores changes. Modifiers are permanent
  // (saved with the entity) and found again by the mod's id and their name, so the same name replaces instead of adding up.
  attribute: {
    uses: ["rl"],
    code: legacyModern(
      () => `private static net.minecraft.entity.ai.attributes.ModifiableAttributeInstance attribute(net.minecraft.entity.Entity entity, String id) {
net.minecraft.entity.ai.attributes.Attribute attribute = net.minecraftforge.registries.ForgeRegistries.ATTRIBUTES.getValue(rl(id));
return attribute != null && entity instanceof net.minecraft.entity.LivingEntity ? ((net.minecraft.entity.LivingEntity) entity).getAttribute(attribute) : null;
}
/** The game lowers the health to a smaller maximum later or not at all; do it now. */
private static void attributeChanged(net.minecraft.entity.Entity entity) {
net.minecraft.entity.LivingEntity living = (net.minecraft.entity.LivingEntity) entity;
if (living.getHealth() > living.getMaxHealth()) living.setHealth(living.getMaxHealth());
}`,
      (j, gen) => `private static net.minecraft.world.entity.ai.attributes.AttributeInstance attribute(${j.Entity} entity, String id) {
return entity instanceof ${j.LivingEntity} living ? net.minecraft.core.registries.BuiltInRegistries.ATTRIBUTE.${registryHolder(gen)}(rl(id)).map(living::getAttribute).orElse(null) : null;
}
/** The game lowers the health to a smaller maximum on the entity's next tick; do it now. */
private static void attributeChanged(${j.Entity} entity) {
${j.LivingEntity} living = (${j.LivingEntity}) entity;
if (living.getHealth() > living.getMaxHealth()) living.setHealth(living.getMaxHealth());
}`),
  },
  attributeValue: {
    uses: ["attribute"],
    code: all((j) => `static double attributeValue(${j.Entity} entity, String id, boolean base) {
${j.AttributeInstance} found = attribute(entity, id);
return found == null ? 0.0 : base ? found.getBaseValue() : found.getValue();
}`),
  },
  setAttributeBase: {
    uses: ["attribute"],
    code: all((j) => `static void setAttributeBase(${j.Entity} entity, String id, double value) {
${j.AttributeInstance} found = attribute(entity, id);
if (found == null || found.getBaseValue() == value) return;
found.setBaseValue(value);
attributeChanged(entity);
}`),
  },
  attributeModifierId: {
    uses: ["rl"],
    code: legacyModern(
      () => `private static java.util.UUID attributeModifierId(String mod, String name) {
return java.util.UUID.nameUUIDFromBytes((mod + ":" + name).getBytes(java.nio.charset.StandardCharsets.UTF_8));
}`,
      (_, gen) => `/** Any text as an id: what an id cannot hold is written as its code. */
private static net.minecraft.resources.${gen === "26.3" ? "Identifier" : "ResourceLocation"} attributeModifierId(String mod, String name) {
StringBuilder path = new StringBuilder("modifier.");
name.chars().forEach(c -> {
if (c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '.' || c == '-') path.append((char) c);
else path.append('_').append(Integer.toHexString(c)).append('_');
});
return rl(mod + ":" + path);
}`),
  },
  addAttributeModifier: {
    uses: ["attribute", "attributeModifierId"],
    code: legacyModern(
      () => `static void addAttributeModifier(net.minecraft.entity.Entity entity, String id, String mod, String name, double amount, net.minecraft.entity.ai.attributes.AttributeModifier.Operation operation) {
net.minecraft.entity.ai.attributes.ModifiableAttributeInstance found = attribute(entity, id);
if (found == null) return;
java.util.UUID key = attributeModifierId(mod, name);
net.minecraft.entity.ai.attributes.AttributeModifier old = found.getModifier(key);
if (old != null && old.getAmount() == amount && old.getOperation() == operation) return;
found.removeModifier(key);
found.addPermanentModifier(new net.minecraft.entity.ai.attributes.AttributeModifier(key, mod + ":" + name, amount, operation));
attributeChanged(entity);
}`,
      (j) => `static void addAttributeModifier(${j.Entity} entity, String id, String mod, String name, double amount, net.minecraft.world.entity.ai.attributes.AttributeModifier.Operation operation) {
net.minecraft.world.entity.ai.attributes.AttributeInstance found = attribute(entity, id);
if (found == null) return;
var modifier = new net.minecraft.world.entity.ai.attributes.AttributeModifier(attributeModifierId(mod, name), amount, operation);
if (modifier.equals(found.getModifier(modifier.id()))) return;
found.addOrReplacePermanentModifier(modifier);
attributeChanged(entity);
}`),
  },
  removeAttributeModifier: {
    uses: ["attribute", "attributeModifierId"],
    code: all((j) => `static void removeAttributeModifier(${j.Entity} entity, String id, String mod, String name) {
${j.AttributeInstance} found = attribute(entity, id);
if (found == null) return;
found.removeModifier(attributeModifierId(mod, name));
attributeChanged(entity);
}`),
  },
  // Q513: the next hit counts in full: ends the half second after a hit in which the game ignores weaker ones.
  endHurtCooldown: {
    code: { "26.3": (j) => `static void endHurtCooldown(${j.Entity} entity) {
if (entity instanceof ${j.LivingEntity} living) living.damageCooldownTime = 0;
}`,
      all: (j) => `static void endHurtCooldown(${j.Entity} entity) {
if (entity != null) entity.invulnerableTime = 0;
}` },
  },
  sourceEntity: {
    code: legacyModern(
      (j) => `static ${j.Entity} sourceEntity(${j.DamageSource} source, boolean direct) {
return source == null ? null : direct ? source.getDirectEntity() : source.getEntity();
}`,
      (j) => `static ${j.Entity} sourceEntity(${j.DamageSource} source, boolean direct) {
return source == null ? null : direct ? source.getDirectEntity() : source.getEntity();
}`),
  },
  damageTypeIs: {
    code: legacyModern(
      (j) => `static boolean damageTypeIs(${j.DamageSource} source, String type) {
return source != null && source.getMsgId().equalsIgnoreCase(type.replace("_", ""));
}`,
      (j) => `static boolean damageTypeIs(${j.DamageSource} source, String type) {
return source != null && source.typeHolder().unwrapKey().map(key -> key.location().getPath().equals(type)).orElse(false);
}`,
      (j) => `static boolean damageTypeIs(${j.DamageSource} source, String type) {
return source != null && source.typeHolder().unwrapKey().map(key -> key.identifier().getPath().equals(type)).orElse(false);
}`),
  },
  yaw: {
    code: legacyModern(
      (j) => `static double yaw(${j.Entity} entity) {
return entity == null ? 0 : entity.yRot;
}`,
      (j) => `static double yaw(${j.Entity} entity) {
return entity == null ? 0 : entity.getYRot();
}`),
  },
  pitch: {
    code: legacyModern(
      (j) => `static double pitch(${j.Entity} entity) {
return entity == null ? 0 : entity.xRot;
}`,
      (j) => `static double pitch(${j.Entity} entity) {
return entity == null ? 0 : entity.getXRot();
}`),
  },
  setRotation: {
    code: legacyModern(
      (j) => `static void setRotation(${j.Entity} entity, double yaw, double pitch) {
if (entity == null) return;
entity.yRot = (float) yaw;
entity.xRot = (float) pitch;
entity.setYHeadRot((float) yaw);
}`,
      (j) => `static void setRotation(${j.Entity} entity, double yaw, double pitch) {
if (entity == null) return;
entity.setYRot((float) yaw);
entity.setXRot((float) pitch);
entity.setYHeadRot((float) yaw);
}`),
  },
  aimAt: {
    // Speed 0: a projectile keeps its speed and anything else only turns. Projectiles store their flight angles the
    // other way round from a looking entity (atan2 of x over z, up is positive).
    code: {
      "1.16.5": (j) => `static void aimAt(${j.Entity} entity, double x, double y, double z, double speed) {
if (entity == null || entity.level.isClientSide()) return;
boolean projectile = entity instanceof ${j.Projectile};
${j.Vec3} way = new ${j.Vec3}(x, y, z).subtract(entity.getX(), projectile ? entity.getY() : entity.getEyeY(), entity.getZ());
if (way.lengthSqr() < 1.0E-8) return;
way = way.normalize();
double velocity = speed > 0 ? speed : projectile ? entity.getDeltaMovement().length() : 0;
if (velocity > 0) {
entity.setDeltaMovement(way.scale(velocity));
entity.hurtMarked = true;
}
if (projectile) {
entity.yRot = (float) Math.toDegrees(Math.atan2(way.x, way.z));
entity.xRot = (float) Math.toDegrees(Math.atan2(way.y, Math.sqrt(way.x * way.x + way.z * way.z)));
entity.yRotO = entity.yRot;
entity.xRotO = entity.xRot;
if (entity instanceof net.minecraft.entity.projectile.DamagingProjectileEntity && velocity > 0) {
net.minecraft.entity.projectile.DamagingProjectileEntity fireball = (net.minecraft.entity.projectile.DamagingProjectileEntity) entity;
fireball.xPower = way.x * 0.1;
fireball.yPower = way.y * 0.1;
fireball.zPower = way.z * 0.1;
}
} else {
entity.lookAt(net.minecraft.command.arguments.EntityAnchorArgument.Type.EYES, new ${j.Vec3}(x, y, z));
if (entity instanceof ${j.LivingEntity}) ((${j.LivingEntity}) entity).yBodyRot = entity.yRot;
}
}`,
      modern: (j) => aimAtModern(j, "hurtMarked"),
      "26.3": (j) => aimAtModern(j, "syncVelocity"),
    },
  },
  aimAtEntity: {
    uses: ["aimAt"],
    code: all((j) => `static void aimAtEntity(${j.Entity} entity, ${j.Entity} target, double speed) {
if (entity == null || target == null || entity == target) return;
aimAt(entity, target.getX(), target.getY() + target.getBbHeight() * 0.5, target.getZ(), speed);
}`),
  },
  dismount: {
    code: all((j) => `static void dismount(${j.Entity} entity) {
if (entity == null) return;
entity.setShiftKeyDown(false);
entity.stopRiding();
}`),
  },
  teleport: {
    code: legacyModern(
      (j) => `static void teleport(${j.Entity} entity, double x, double y, double z) {
if (entity == null) return;
if (entity instanceof ${j.ServerPlayer}) ((${j.ServerPlayer}) entity).connection.teleport(x, y, z, entity.yRot, entity.xRot);
else entity.teleportTo(x, y, z);
}`,
      (j) => `static void teleport(${j.Entity} entity, double x, double y, double z) {
if (entity != null) entity.teleportTo(x, y, z);
}`),
  },
  addEffect: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static void addEffect(${j.Entity} entity, String id, double seconds, double level, boolean ambient, boolean particles) {
net.minecraft.potion.Effect effect = net.minecraftforge.registries.ForgeRegistries.POTIONS.getValue(rl(id));
if (effect != null && entity instanceof ${j.LivingEntity} && !entity.level.isClientSide()) ((${j.LivingEntity}) entity).addEffect(new ${j.MobEffectInstance}(effect, (int) (seconds * 20), Math.max(0, (int) level - 1), ambient, particles));
}`,
      (j, gen) => `static void addEffect(${j.Entity} entity, String id, double seconds, double level, boolean ambient, boolean particles) {
if (entity instanceof ${j.LivingEntity} living && !entity.level().isClientSide()) ${j.BuiltInRegistries}.MOB_EFFECT.${registryHolder(gen)}(rl(id)).ifPresent(effect -> living.addEffect(new ${j.MobEffectInstance}(effect, (int) (seconds * 20), Math.max(0, (int) level - 1), ambient, particles)));
}`),
  },
  removeEffect: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static void removeEffect(${j.Entity} entity, String id) {
net.minecraft.potion.Effect effect = net.minecraftforge.registries.ForgeRegistries.POTIONS.getValue(rl(id));
if (effect != null && entity instanceof ${j.LivingEntity}) ((${j.LivingEntity}) entity).removeEffect(effect);
}`,
      (j, gen) => `static void removeEffect(${j.Entity} entity, String id) {
if (entity instanceof ${j.LivingEntity} living) ${j.BuiltInRegistries}.MOB_EFFECT.${registryHolder(gen)}(rl(id)).ifPresent(living::removeEffect);
}`),
  },
  clearEffects: {
    code: all((j) => `static void clearEffects(${j.Entity} entity) {
if (entity instanceof ${j.LivingEntity}) ((${j.LivingEntity}) entity).removeAllEffects();
}`),
  },
  effectInstance: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static ${j.MobEffectInstance} effectInstance(${j.Entity} entity, String id) {
net.minecraft.potion.Effect effect = net.minecraftforge.registries.ForgeRegistries.POTIONS.getValue(rl(id));
return effect != null && entity instanceof ${j.LivingEntity} ? ((${j.LivingEntity}) entity).getEffect(effect) : null;
}`,
      (j, gen) => `static ${j.MobEffectInstance} effectInstance(${j.Entity} entity, String id) {
if (!(entity instanceof ${j.LivingEntity} living)) return null;
return ${j.BuiltInRegistries}.MOB_EFFECT.${registryHolder(gen)}(rl(id)).map(living::getEffect).orElse(null);
}`),
  },
  hasEffect: {
    uses: ["effectInstance"],
    code: all((j) => `static boolean hasEffect(${j.Entity} entity, String id) {
return effectInstance(entity, id) != null;
}`),
  },
  effectLevel: {
    uses: ["effectInstance"],
    code: all((j) => `static double effectLevel(${j.Entity} entity, String id) {
${j.MobEffectInstance} instance = effectInstance(entity, id);
return instance == null ? 0 : instance.getAmplifier() + 1;
}`),
  },
  effectSeconds: {
    uses: ["effectInstance"],
    code: all((j) => `static double effectSeconds(${j.Entity} entity, String id) {
${j.MobEffectInstance} instance = effectInstance(entity, id);
return instance == null ? 0 : instance.getDuration() / 20.0;
}`),
  },
  target: {
    code: all((j) => `static ${j.Entity} target(${j.Entity} entity) {
return entity instanceof ${j.Mob} ? ((${j.Mob}) entity).getTarget() : null;
}`),
  },
  setTarget: {
    code: all((j) => `static void setTarget(${j.Entity} entity, ${j.Entity} target) {
if (entity instanceof ${j.Mob}) ((${j.Mob}) entity).setTarget(target instanceof ${j.LivingEntity} ? (${j.LivingEntity}) target : null);
}`),
  },
  navigateTo: {
    code: all((j) => `static void navigateTo(${j.Entity} entity, double x, double y, double z, double speed) {
if (entity instanceof ${j.Mob}) ((${j.Mob}) entity).getNavigation().moveTo(x, y, z, speed);
}`),
  },
  navigationDone: {
    code: all((j) => `static boolean navigationDone(${j.Entity} entity) {
return !(entity instanceof ${j.Mob}) || ((${j.Mob}) entity).getNavigation().isDone();
}`),
  },
  isBaby: {
    code: all((j) => `static boolean isBaby(${j.Entity} entity) {
return entity instanceof ${j.LivingEntity} && ((${j.LivingEntity}) entity).isBaby();
}`),
  },
  isTamed: {
    code: all((j) => `static boolean isTamed(${j.Entity} entity) {
return entity instanceof ${j.TamableAnimal} && ((${j.TamableAnimal}) entity).isTame();
}`),
  },
  tame: {
    code: all((j) => `static void tame(${j.Entity} entity, ${j.Entity} owner) {
if (entity instanceof ${j.TamableAnimal} && owner instanceof ${j.Player}) ((${j.TamableAnimal}) entity).tame((${j.Player}) owner);
}`),
  },
  // A vehicle's hull box (Q491) is no entity of its own: it answers its vehicle as root vehicle without riding it.
  entitiesInRange: {
    uses: ["level"],
    code: all((j) => `static java.util.List<${j.Entity}> entitiesInRange(${j.LevelAccessor} world, double x, double y, double z, double range) {
${j.Level} level = level(world);
if (level == null) return new java.util.ArrayList<>();
java.util.List<${j.Entity}> list = level.getEntities((${j.Entity}) null, new ${j.AABB}(x - range, y - range, z - range, x + range, y + range, z + range), e -> e.distanceToSqr(x, y, z) <= range * range && !(e.getVehicle() == null && e.getRootVehicle() != e));
list.sort(java.util.Comparator.comparingDouble(e -> e.distanceToSqr(x, y, z)));
return list;
}`),
  },
  players: {
    code: all((j) => `static java.util.List<${j.Entity}> players(${j.LevelAccessor} world) {
return new java.util.ArrayList<${j.Entity}>(world.players());
}`),
  },
  // Every online player in every dimension; none on a client (no server).
  serverPlayers: {
    uses: ["server"],
    code: all((j) => `static java.util.List<${j.Entity}> serverPlayers(${j.LevelAccessor} world) {
${j.MinecraftServer} server = server(world);
return server == null ? new java.util.ArrayList<>() : new java.util.ArrayList<${j.Entity}>(server.getPlayerList().getPlayers());
}`),
  },
  playerByName: {
    uses: ["server"],
    code: all((j) => `static ${j.Entity} playerByName(${j.LevelAccessor} world, String name) {
${j.MinecraftServer} server = server(world);
return server == null ? null : server.getPlayerList().getPlayerByName(name);
}`),
  },
  nearestEntity: {
    uses: ["entitiesInRange"],
    code: all((j) => `static ${j.Entity} nearestEntity(${j.LevelAccessor} world, double x, double y, double z, double range, ${j.Entity} except) {
for (${j.Entity} entity : entitiesInRange(world, x, y, z, range)) if (entity != except) return entity;
return null;
}`),
  },
  shoot: {
    uses: ["entityType", "entityLevel"],
    code: legacyModern(
      (j) => `static void shoot(${j.Entity} shooter, String type, double power, double inaccuracy) {
if (shooter == null || shooter.level.isClientSide()) return;
${j.EntityType}<?> entityType = entityType(type);
${j.Entity} entity = entityType == null ? null : entityType.create(shooter.level);
if (!(entity instanceof ${j.Projectile})) return;
${j.Projectile} projectile = (${j.Projectile}) entity;
projectile.setOwner(shooter);
projectile.setPos(shooter.getX(), shooter.getEyeY() - 0.1, shooter.getZ());
projectile.shootFromRotation(shooter, shooter.xRot, shooter.yRot, 0, (float) power, (float) inaccuracy);
if (projectile instanceof ${j.AbstractArrow}) ((${j.AbstractArrow}) projectile).pickup = ${j.AbstractArrow}.PickupStatus.CREATIVE_ONLY;
shooter.level.addFreshEntity(projectile);
}`,
      (j, gen) => `static void shoot(${j.Entity} shooter, String type, double power, double inaccuracy) {
if (shooter == null || !(shooter.level() instanceof ${j.ServerLevel} level)) return;
${j.EntityType}<?> entityType = entityType(type);
${j.Entity} entity = entityType == null ? null : entityType.create(level${gen === "1.21.1" ? "" : `, ${j.EntitySpawnReason}.TRIGGERED`});
if (!(entity instanceof ${j.Projectile} projectile)) return;
projectile.setOwner(shooter);
projectile.setPos(shooter.getX(), shooter.getEyeY() - 0.1, shooter.getZ());
projectile.shootFromRotation(shooter, shooter.getXRot(), shooter.getYRot(), 0, (float) power, (float) inaccuracy);
if (projectile instanceof ${j.AbstractArrow} arrow) arrow.pickup = ${j.AbstractArrow}.Pickup.CREATIVE_ONLY;
level.addFreshEntity(projectile);
}`),
  },
  // ---- players ----
  player: {
    code: all((j) => `static ${j.Player} player(${j.Entity} entity) {
return entity instanceof ${j.Player} ? (${j.Player}) entity : null;
}`),
  },
  giveItem: {
    code: legacyModern(
      (j) => `static void giveItem(${j.Entity} entity, ${j.ItemStack} stack) {
if (!(entity instanceof ${j.Player}) || stack.isEmpty()) return;
${j.Player} player = (${j.Player}) entity;
${j.ItemStack} copy = stack.copy();
if (!player.inventory.add(copy)) player.drop(copy, false);
}`,
      (j) => `static void giveItem(${j.Entity} entity, ${j.ItemStack} stack) {
if (!(entity instanceof ${j.Player} player) || stack.isEmpty()) return;
${j.ItemStack} copy = stack.copy();
if (!player.getInventory().add(copy)) player.drop(copy, false);
}`,
      (j) => `static void giveItem(${j.Entity} entity, ${j.ItemStack} stack) {
if (!(entity instanceof ${j.Player} player) || stack.isEmpty()) return;
${j.ItemStack} copy = stack.copy();
if (!player.getInventory().add(copy)) player.drop(copy, false, net.minecraft.util.Prediction.SERVER_ONLY);
}`),
  },
  countItem: {
    uses: ["item"],
    code: legacyModern(
      (j) => `static double countItem(${j.Entity} entity, String id) {
if (!(entity instanceof ${j.Player})) return 0;
${j.Item} item = item(id);
int count = 0;
for (int i = 0; i < ((${j.Player}) entity).inventory.getContainerSize(); i++) {
${j.ItemStack} stack = ((${j.Player}) entity).inventory.getItem(i);
if (stack.getItem() == item) count += stack.getCount();
}
return count;
}`,
      (j) => `static double countItem(${j.Entity} entity, String id) {
if (!(entity instanceof ${j.Player} player)) return 0;
${j.Item} item = item(id);
int count = 0;
for (int i = 0; i < player.getInventory().getContainerSize(); i++) {
${j.ItemStack} stack = player.getInventory().getItem(i);
if (stack.getItem() == item) count += stack.getCount();
}
return count;
}`),
  },
  removeItem: {
    uses: ["item"],
    code: legacyModern(
      (j) => `static void removeItem(${j.Entity} entity, String id, double amount) {
if (!(entity instanceof ${j.Player})) return;
${j.Player} player = (${j.Player}) entity;
${j.Item} item = item(id);
int left = (int) amount;
for (int i = 0; i < player.inventory.getContainerSize() && left > 0; i++) {
${j.ItemStack} stack = player.inventory.getItem(i);
if (stack.getItem() != item) continue;
int taken = Math.min(left, stack.getCount());
stack.shrink(taken);
left -= taken;
}
}`,
      (j) => `static void removeItem(${j.Entity} entity, String id, double amount) {
if (!(entity instanceof ${j.Player} player)) return;
${j.Item} item = item(id);
int left = (int) amount;
for (int i = 0; i < player.getInventory().getContainerSize() && left > 0; i++) {
${j.ItemStack} stack = player.getInventory().getItem(i);
if (stack.getItem() != item) continue;
int taken = Math.min(left, stack.getCount());
stack.shrink(taken);
left -= taken;
}
}`),
  },
  clearInventory: {
    code: legacyModern(
      (j) => `static void clearInventory(${j.Entity} entity) {
if (entity instanceof ${j.Player}) ((${j.Player}) entity).inventory.clearContent();
}`,
      (j) => `static void clearInventory(${j.Entity} entity) {
if (entity instanceof ${j.Player} player) player.getInventory().clearContent();
}`),
  },
  handItem: {
    code: all((j) => `static ${j.ItemStack} handItem(${j.Entity} entity, boolean main) {
if (!(entity instanceof ${j.LivingEntity})) return ${j.ItemStack}.EMPTY;
return main ? ((${j.LivingEntity}) entity).getMainHandItem() : ((${j.LivingEntity}) entity).getOffhandItem();
}`),
  },
  setHandItem: {
    code: all((j) => `static void setHandItem(${j.Entity} entity, boolean main, ${j.ItemStack} stack) {
if (entity instanceof ${j.LivingEntity}) ((${j.LivingEntity}) entity).setItemInHand(main ? ${j.InteractionHand}.MAIN_HAND : ${j.InteractionHand}.OFF_HAND, stack.copy());
}`),
  },
  // Plays the swing animation of a living entity's arm for everyone tracking it (and for the entity itself when it is a player).
  swingArm: {
    code: legacyModern(
      (j) => `static void swingArm(${j.Entity} entity, boolean main) {
if (entity instanceof ${j.LivingEntity}) ((${j.LivingEntity}) entity).swing(main ? ${j.InteractionHand}.MAIN_HAND : ${j.InteractionHand}.OFF_HAND, true);
}`,
      (j) => `static void swingArm(${j.Entity} entity, boolean main) {
if (entity instanceof ${j.LivingEntity}) ((${j.LivingEntity}) entity).swing(main ? ${j.InteractionHand}.MAIN_HAND : ${j.InteractionHand}.OFF_HAND, true);
}`,
      // 26.3 takes the swing animation (the default one is the plain arm swing).
      (j) => `static void swingArm(${j.Entity} entity, boolean main) {
if (entity instanceof ${j.LivingEntity}) ((${j.LivingEntity}) entity).swing(main ? ${j.InteractionHand}.MAIN_HAND : ${j.InteractionHand}.OFF_HAND, net.minecraft.world.item.component.SwingAnimation.DEFAULT, true);
}`),
  },
  slotItem: {
    code: all((j) => `static ${j.ItemStack} slotItem(${j.Entity} entity, String slot) {
if (!(entity instanceof ${j.LivingEntity})) return ${j.ItemStack}.EMPTY;
return ((${j.LivingEntity}) entity).getItemBySlot(${j.EquipmentSlot}.byName(slot));
}`),
  },
  setSlotItem: {
    code: all((j) => `static void setSlotItem(${j.Entity} entity, String slot, ${j.ItemStack} stack) {
if (entity instanceof ${j.LivingEntity}) ((${j.LivingEntity}) entity).setItemSlot(${j.EquipmentSlot}.byName(slot), stack.copy());
}`),
  },
  gameMode: {
    code: legacyModern(
      (j) => `static String gameMode(${j.Entity} entity) {
if (entity instanceof ${j.ServerPlayer}) return ((${j.ServerPlayer}) entity).gameMode.getGameModeForPlayer().getName();
return "";
}`,
      (j) => `static String gameMode(${j.Entity} entity) {
if (entity instanceof ${j.ServerPlayer} player) return player.gameMode.getGameModeForPlayer().getName();
return "";
}`),
  },
  setGameMode: {
    code: legacyModern(
      (j) => `static void setGameMode(${j.Entity} entity, String mode) {
if (entity instanceof ${j.ServerPlayer}) ((${j.ServerPlayer}) entity).setGameMode(${j.GameType}.byName(mode, ${j.GameType}.SURVIVAL));
}`,
      (j) => `static void setGameMode(${j.Entity} entity, String mode) {
if (entity instanceof ${j.ServerPlayer} player) player.setGameMode(${j.GameType}.byName(mode, ${j.GameType}.SURVIVAL));
}`),
  },
  xpLevel: {
    code: all((j) => `static double xpLevel(${j.Entity} entity) {
return entity instanceof ${j.Player} ? ((${j.Player}) entity).experienceLevel : 0;
}`),
  },
  addXpLevels: {
    code: all((j) => `static void addXpLevels(${j.Entity} entity, double levels) {
if (entity instanceof ${j.Player}) ((${j.Player}) entity).giveExperienceLevels((int) levels);
}`),
  },
  addXp: {
    code: all((j) => `static void addXp(${j.Entity} entity, double points) {
if (entity instanceof ${j.Player}) ((${j.Player}) entity).giveExperiencePoints((int) points);
}`),
  },
  food: {
    code: all((j) => `static double food(${j.Entity} entity) {
return entity instanceof ${j.Player} ? ((${j.Player}) entity).getFoodData().getFoodLevel() : 0;
}`),
  },
  setFood: {
    code: all((j) => `static void setFood(${j.Entity} entity, double food) {
if (entity instanceof ${j.Player}) ((${j.Player}) entity).getFoodData().setFoodLevel((int) food);
}`),
  },
  setSaturation: {
    code: all((j) => `static void setSaturation(${j.Entity} entity, double saturation) {
if (entity instanceof ${j.Player}) ((${j.Player}) entity).getFoodData().setSaturation((float) saturation);
}`),
  },
  isCreative: {
    code: all((j) => `static boolean isCreative(${j.Entity} entity) {
return entity instanceof ${j.Player} && ((${j.Player}) entity).isCreative();
}`),
  },
  setFlying: {
    code: legacyModern(
      (j) => `static void setFlying(${j.Entity} entity, boolean allowed) {
if (!(entity instanceof ${j.Player})) return;
${j.Player} player = (${j.Player}) entity;
player.abilities.mayfly = allowed;
if (!allowed) player.abilities.flying = false;
player.onUpdateAbilities();
}`,
      (j) => `static void setFlying(${j.Entity} entity, boolean allowed) {
if (!(entity instanceof ${j.Player} player)) return;
player.getAbilities().mayfly = allowed;
if (!allowed) player.getAbilities().flying = false;
player.onUpdateAbilities();
}`),
  },
  commandParam: {
    code: all(() => `static String commandParam(String command, int index) {
String[] words = command.trim().split("\\\\s+");
return index >= 0 && index + 1 < words.length ? words[index + 1] : "";
}`),
  },
  commandParamNumber: {
    uses: ["commandParam"],
    code: all(() => `static double commandParamNumber(String command, int index) {
try {
return Double.parseDouble(commandParam(command, index));
} catch (NumberFormatException e) {
return 0;
}
}`),
  },
  closeScreen: {
    code: all((j) => `static void closeScreen(${j.Entity} entity) {
if (entity instanceof ${j.ServerPlayer}) ((${j.ServerPlayer}) entity).closeContainer();
}`),
  },
  advancement: {
    code: legacyModern(
      (j) => `static void advancement(${j.Entity} entity, String id, boolean grant) {
if (!(entity instanceof ${j.ServerPlayer})) return;
${j.ServerPlayer} player = (${j.ServerPlayer}) entity;
${j.Advancement} advancement = player.server.getAdvancements().getAdvancement(new net.minecraft.util.ResourceLocation(id));
if (advancement == null) return;
${j.AdvancementProgress} progress = player.getAdvancements().getOrStartProgress(advancement);
for (String criterion : grant ? progress.getRemainingCriteria() : progress.getCompletedCriteria()) {
if (grant) player.getAdvancements().award(advancement, criterion);
else player.getAdvancements().revoke(advancement, criterion);
}
}`,
      (j) => `static void advancement(${j.Entity} entity, String id, boolean grant) {
if (!(entity instanceof ${j.ServerPlayer} player) || !(player.level() instanceof ${j.ServerLevel} level)) return;
${j.AdvancementHolder} advancement = level.getServer().getAdvancements().get(${type26("modern")}.parse(id));
if (advancement == null) return;
${j.AdvancementProgress} progress = player.getAdvancements().getOrStartProgress(advancement);
for (String criterion : grant ? progress.getRemainingCriteria() : progress.getCompletedCriteria()) {
if (grant) player.getAdvancements().award(advancement, criterion);
else player.getAdvancements().revoke(advancement, criterion);
}
}`,
      (j) => `static void advancement(${j.Entity} entity, String id, boolean grant) {
if (!(entity instanceof ${j.ServerPlayer} player) || !(player.level() instanceof ${j.ServerLevel} level)) return;
${j.AdvancementHolder} advancement = level.getServer().getAdvancements().get(${type26("26")}.parse(id));
if (advancement == null) return;
${j.AdvancementProgress} progress = player.getAdvancements().getOrStartProgress(advancement);
for (String criterion : grant ? progress.getRemainingCriteria() : progress.getCompletedCriteria()) {
if (grant) player.getAdvancements().award(advancement, criterion);
else player.getAdvancements().revoke(advancement, criterion);
}
}`),
  },
  hasAdvancement: {
    code: legacyModern(
      (j) => `static boolean hasAdvancement(${j.Entity} entity, String id) {
if (!(entity instanceof ${j.ServerPlayer})) return false;
${j.ServerPlayer} player = (${j.ServerPlayer}) entity;
${j.Advancement} advancement = player.server.getAdvancements().getAdvancement(new net.minecraft.util.ResourceLocation(id));
return advancement != null && player.getAdvancements().getOrStartProgress(advancement).isDone();
}`,
      (j) => `static boolean hasAdvancement(${j.Entity} entity, String id) {
if (!(entity instanceof ${j.ServerPlayer} player) || !(player.level() instanceof ${j.ServerLevel} level)) return false;
${j.AdvancementHolder} advancement = level.getServer().getAdvancements().get(${type26("modern")}.parse(id));
return advancement != null && player.getAdvancements().getOrStartProgress(advancement).isDone();
}`,
      (j) => `static boolean hasAdvancement(${j.Entity} entity, String id) {
if (!(entity instanceof ${j.ServerPlayer} player) || !(player.level() instanceof ${j.ServerLevel} level)) return false;
${j.AdvancementHolder} advancement = level.getServer().getAdvancements().get(${type26("26")}.parse(id));
return advancement != null && player.getAdvancements().getOrStartProgress(advancement).isDone();
}`),
  },
  // ---- scoreboard ----
  score: {
    uses: ["entityLevel"],
    code: legacyModern(
      (j) => `static double score(${j.Entity} entity, String objective) {
if (entity == null) return 0;
${j.Scoreboard} board = entity.level.getScoreboard();
${j.Objective} obj = board.getObjective(objective);
return obj == null ? 0 : board.getOrCreatePlayerScore(entity.getScoreboardName(), obj).getScore();
}`,
      (j) => `static double score(${j.Entity} entity, String objective) {
if (entity == null) return 0;
${j.Scoreboard} board = entity.level().getScoreboard();
${j.Objective} obj = board.getObjective(objective);
return obj == null ? 0 : board.getOrCreatePlayerScore(entity, obj).get();
}`),
  },
  setScore: {
    code: legacyModern(
      (j) => `static void setScore(${j.Entity} entity, String objective, double value, boolean add) {
if (entity == null) return;
${j.Scoreboard} board = entity.level.getScoreboard();
${j.Objective} obj = board.getObjective(objective);
if (obj == null) return;
net.minecraft.scoreboard.Score score = board.getOrCreatePlayerScore(entity.getScoreboardName(), obj);
score.setScore(add ? score.getScore() + (int) value : (int) value);
}`,
      (j) => `static void setScore(${j.Entity} entity, String objective, double value, boolean add) {
if (entity == null) return;
${j.Scoreboard} board = entity.level().getScoreboard();
${j.Objective} obj = board.getObjective(objective);
if (obj == null) return;
net.minecraft.world.scores.ScoreAccess score = board.getOrCreatePlayerScore(entity, obj);
score.set(add ? score.get() + (int) value : (int) value);
}`),
  },
  // ---- items ----
  stack: {
    uses: ["item"],
    code: all((j) => `static ${j.ItemStack} stack(String id, double count) {
return new ${j.ItemStack}(item(id), Math.max(1, (int) count));
}`),
  },
  stackName: {
    code: all((j) => `static String stackName(${j.ItemStack} stack) {
return stack.getHoverName().getString();
}`),
  },
  setStackName: {
    uses: ["component"],
    code: legacyModern(
      (j) => `static void setStackName(${j.ItemStack} stack, String name) {
stack.setHoverName(component(name));
}`,
      (j) => `static void setStackName(${j.ItemStack} stack, String name) {
stack.set(${j.DataComponents}.CUSTOM_NAME, component(name));
}`),
  },
  damageStack: {
    code: legacyModern(
      (j) => `static void damageStack(${j.ItemStack} stack, double amount, ${j.LevelAccessor} world) {
if (!stack.isDamageableItem()) return;
if (stack.hurt((int) amount, new java.util.Random(), null)) {
stack.shrink(1);
stack.setDamageValue(0);
}
}`,
      (j) => `static void damageStack(${j.ItemStack} stack, double amount, ${j.LevelAccessor} world) {
if (world instanceof ${j.ServerLevel} level && stack.isDamageableItem()) stack.hurtAndBreak((int) amount, level, null, broken -> {});
}`),
  },
  enchantment: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static ${j.Enchantment} enchantment(${j.LevelAccessor} world, String id) {
return net.minecraftforge.registries.ForgeRegistries.ENCHANTMENTS.getValue(rl(id));
}`,
      (j) => `static ${j.Holder}<${j.Enchantment}> enchantment(${j.LevelAccessor} world, String id) {
if (world == null) return null;
return world.registryAccess().lookupOrThrow(${j.Registries}.ENCHANTMENT).get(${j.ResourceKey}.create(${j.Registries}.ENCHANTMENT, rl(id))).orElse(null);
}`),
  },
  enchant: {
    uses: ["enchantment"],
    code: legacyModern(
      (j) => `static void enchant(${j.LevelAccessor} world, ${j.ItemStack} stack, String id, double level) {
${j.Enchantment} enchantment = enchantment(world, id);
if (enchantment != null) stack.enchant(enchantment, (int) level);
}`,
      (j) => `static void enchant(${j.LevelAccessor} world, ${j.ItemStack} stack, String id, double level) {
${j.Holder}<${j.Enchantment}> enchantment = enchantment(world, id);
if (enchantment != null) stack.enchant(enchantment, (int) level);
}`),
  },
  enchantLevel: {
    uses: ["enchantment"],
    code: legacyModern(
      (j) => `static double enchantLevel(${j.LevelAccessor} world, ${j.ItemStack} stack, String id) {
${j.Enchantment} enchantment = enchantment(world, id);
return enchantment == null ? 0 : ${j.EnchantmentHelper}.getItemEnchantmentLevel(enchantment, stack);
}`,
      (j) => `static double enchantLevel(${j.LevelAccessor} world, ${j.ItemStack} stack, String id) {
${j.Holder}<${j.Enchantment}> enchantment = enchantment(world, id);
return enchantment == null ? 0 : ${j.EnchantmentHelper}.getItemEnchantmentLevel(enchantment, stack);
}`),
  },
  cooldown: {
    code: legacyModern(
      (j) => `static void cooldown(${j.Entity} entity, ${j.ItemStack} stack, double ticks) {
if (entity instanceof ${j.Player}) ((${j.Player}) entity).getCooldowns().addCooldown(stack.getItem(), (int) ticks);
}`,
      (j, gen) => `static void cooldown(${j.Entity} entity, ${j.ItemStack} stack, double ticks) {
if (entity instanceof ${j.Player} player) player.getCooldowns().addCooldown(stack${gen === "1.21.1" ? ".getItem()" : ""}, (int) ticks);
}`),
  },
  onCooldown: {
    code: legacyModern(
      (j) => `static boolean onCooldown(${j.Entity} entity, ${j.ItemStack} stack) {
return entity instanceof ${j.Player} && ((${j.Player}) entity).getCooldowns().isOnCooldown(stack.getItem());
}`,
      (j, gen) => `static boolean onCooldown(${j.Entity} entity, ${j.ItemStack} stack) {
return entity instanceof ${j.Player} player && player.getCooldowns().isOnCooldown(stack${gen === "1.21.1" ? ".getItem()" : ""});
}`),
  },
  stackData: {
    code: legacyModern(
      (j) => `static ${j.CompoundTag} stackData(${j.ItemStack} stack) {
return stack.getOrCreateTag();
}`,
      (j) => `static ${j.CompoundTag} stackData(${j.ItemStack} stack) {
return stack.getOrDefault(${j.DataComponents}.CUSTOM_DATA, ${j.CustomData}.EMPTY).copyTag();
}`),
  },
  stackDataNumber: {
    uses: ["stackData"],
    code: legacyModern(
      (j) => `static double stackDataNumber(${j.ItemStack} stack, String key) {
return stackData(stack).getDouble(key);
}`,
      (j, gen) => `static double stackDataNumber(${j.ItemStack} stack, String key) {
return ${nbt(gen, "stackData(stack)").double("key")};
}`),
  },
  stackDataText: {
    uses: ["stackData"],
    code: legacyModern(
      (j) => `static String stackDataText(${j.ItemStack} stack, String key) {
return stackData(stack).getString(key);
}`,
      (j, gen) => `static String stackDataText(${j.ItemStack} stack, String key) {
return ${nbt(gen, "stackData(stack)").string("key")};
}`),
  },
  stackDataLogic: {
    uses: ["stackData"],
    code: legacyModern(
      (j) => `static boolean stackDataLogic(${j.ItemStack} stack, String key) {
return stackData(stack).getBoolean(key);
}`,
      (j, gen) => `static boolean stackDataLogic(${j.ItemStack} stack, String key) {
return ${nbt(gen, "stackData(stack)").boolean("key")};
}`),
  },
  setStackData: {
    code: legacyModern(
      (j) => `static void setStackData(${j.ItemStack} stack, String key, Object value) {
${j.CompoundTag} tag = stack.getOrCreateTag();
if (value instanceof Double) tag.putDouble(key, (Double) value);
else if (value instanceof Boolean) tag.putBoolean(key, (Boolean) value);
else tag.putString(key, String.valueOf(value));
}`,
      (j) => `static void setStackData(${j.ItemStack} stack, String key, Object value) {
${j.CustomData}.update(${j.DataComponents}.CUSTOM_DATA, stack, tag -> {
if (value instanceof Double d) tag.putDouble(key, d);
else if (value instanceof Boolean b) tag.putBoolean(key, b);
else tag.putString(key, String.valueOf(value));
});
}`),
  },
  // ---- particles and sounds ----
  particleColor: {
    code: all(() => `static int particleColor(String text, int fallback) {
String hex = text == null ? "" : text.trim();
if (hex.startsWith("#")) hex = hex.substring(1);
if (hex.length() != 6) return fallback;
try {
return Integer.parseInt(hex, 16);
} catch (NumberFormatException e) {
return fallback;
}
}`),
  },
  // Q480: a particle with what its type needs (colour, size, second colour, block or item); other types as they are.
  particleOptions: {
    uses: ["particle", "particleColor", "block", "item"],
    code: legacyModern(
      (j) => `static ${j.ParticleOptions} particleOptions(String id, String color, double size, String option) {
Object type = net.minecraftforge.registries.ForgeRegistries.PARTICLE_TYPES.getValue(rl(id));
String extra = option == null ? "" : option.trim();
if (type == net.minecraft.particles.ParticleTypes.DUST) {
int rgb = particleColor(color, 0xFF0000);
return new net.minecraft.particles.RedstoneParticleData((rgb >> 16 & 255) / 255.0F, (rgb >> 8 & 255) / 255.0F, (rgb & 255) / 255.0F, (float) size);
}
if (type == net.minecraft.particles.ParticleTypes.BLOCK || type == net.minecraft.particles.ParticleTypes.FALLING_DUST) {
@SuppressWarnings("unchecked")
net.minecraft.particles.ParticleType<net.minecraft.particles.BlockParticleData> blockType = (net.minecraft.particles.ParticleType<net.minecraft.particles.BlockParticleData>) type;
return new net.minecraft.particles.BlockParticleData(blockType, block(extra.isEmpty() ? "minecraft:stone" : extra).defaultBlockState());
}
if (type == net.minecraft.particles.ParticleTypes.ITEM) {
${j.Item} item = item(extra.isEmpty() ? "minecraft:stone" : extra);
return new net.minecraft.particles.ItemParticleData(net.minecraft.particles.ParticleTypes.ITEM, new ${j.ItemStack}(item == ${j.Items}.AIR ? ${j.Items}.STONE : item));
}
return particle(id);
}`,
      modernParticleOptions),
  },
  serverParticles: {
    uses: ["serverLevel", "particleOptions"],
    code: legacyModern(
      // 1.16.5 sends far particles only player by player. Returns how many players got them.
      (j) => `static int serverParticles(${j.LevelAccessor} world, String id, double x, double y, double z, double count, double dx, double dy, double dz, double speed, String color, double size, String option, boolean far) {
${j.ServerLevel} level = serverLevel(world);
if (level == null) return 0;
${j.ParticleOptions} options = particleOptions(id, color, size, option);
if (!far) return level.sendParticles(options, x, y, z, (int) count, dx, dy, dz, speed);
int sent = 0;
for (net.minecraft.entity.player.ServerPlayerEntity player : level.players()) {
if (level.sendParticles(player, options, true, x, y, z, (int) count, dx, dy, dz, speed)) sent++;
}
return sent;
}`,
      // Without "far" the game reaches players within 32 blocks, with it within 512. Returns how many players got them.
      (j, gen) => `static int serverParticles(${j.LevelAccessor} world, String id, double x, double y, double z, double count, double dx, double dy, double dz, double speed, String color, double size, String option, boolean far) {
${j.ServerLevel} level = serverLevel(world);
if (level == null) return 0;
${gen === "1.21.1" ? `${j.ParticleOptions} options = particleOptions(id, color, size, option);
int sent = 0;
for (${j.ServerPlayer} player : level.players()) {
if (level.sendParticles(player, options, far, x, y, z, (int) count, dx, dy, dz, speed)) sent++;
}
return sent;` : `return level.sendParticles(particleOptions(id, color, size, option), far, false, x, y, z, (int) count, dx, dy, dz, speed);`}
}`),
  },
  // Q482: text or a bitmap drawn as one particle per dot, standing upright and centred at the position.
  patternCells: {
    code: all(() => `private static final String GLYPHS = ${javaText(GLYPH_CHARS)};
private static final String GLYPH_ROWS = ${javaText(GLYPH_ROWS)};
/** The dots as {columns right of the centre, rows below it}. Text lines ("|") are centred each; a bitmap row ("/") lights every character but space, ".", "0" and "_". */
static java.util.List<double[]> patternCells(String content, boolean bitmap) {
java.util.List<double[]> cells = new java.util.ArrayList<>();
String[] lines = String.valueOf(content).split(bitmap ? "[\\\\n/|]" : "[\\\\n|]", -1);
if (bitmap) {
int width = 0;
for (String line : lines) width = Math.max(width, line.length());
for (int r = 0; r < lines.length; r++) {
for (int c = 0; c < lines[r].length(); c++) {
if (" .0_".indexOf(lines[r].charAt(c)) < 0) cells.add(new double[] {c - (width - 1) / 2.0, r - (lines.length - 1) / 2.0});
}
}
return cells;
}
for (int l = 0; l < lines.length; l++) {
double left = (lines[l].length() * 6 - 2) / 2.0;
for (int i = 0; i < lines[l].length(); i++) {
int glyph = GLYPHS.indexOf(Character.toUpperCase(lines[l].charAt(i)));
if (glyph < 0) glyph = GLYPHS.indexOf('?');
for (int r = 0; r < 9; r++) {
int row = Character.digit(GLYPH_ROWS.charAt(glyph * 9 + r), 32);
for (int c = 0; c < 5; c++) {
if ((row & 16 >> c) != 0) cells.add(new double[] {i * 6 + c - left, l * 9 + r - (lines.length * 9 - 1) / 2.0});
}
}
}
}
return cells;
}`),
  },
  particlePattern: {
    uses: ["patternCells", "serverParticles"],
    code: all((j) => `/** Yaw is where the drawing faces (0 south, 90 west): it reads left to right from there. Returns the particles sent, summed over the players. */
static int particlePattern(${j.LevelAccessor} world, String id, double x, double y, double z, String content, boolean bitmap, double yaw, double scale, String color, double size, String option, boolean far) {
double across = Math.cos(Math.toRadians(yaw)) * scale;
double depth = Math.sin(Math.toRadians(yaw)) * scale;
int sent = 0;
for (double[] cell : patternCells(content, bitmap)) {
sent += serverParticles(world, id, x + cell[0] * across, y - cell[1] * scale, z + cell[0] * depth, 1, 0, 0, 0, 0, color, size, option, far);
}
return sent;
}`),
  },
  clientParticle: {
    uses: ["level", "particleOptions"],
    code: all((j) => `static void clientParticle(${j.LevelAccessor} world, String id, double x, double y, double z, double dx, double dy, double dz, String color, double size, String option, boolean far) {
if (world == null) return;
${j.ParticleOptions} options = particleOptions(id, color, size, option);
${j.Level} level = level(world);
if (far && level != null) level.addAlwaysVisibleParticle(options, true, x, y, z, dx, dy, dz);
else world.addParticle(options, x, y, z, dx, dy, dz);
}`),
  },
  playSound: {
    uses: ["level", "sound", "pos"],
    code: legacyModern(
      (j) => `static void playSound(${j.LevelAccessor} world, double x, double y, double z, String id, double volume, double pitch) {
${j.Level} level = level(world);
${j.SoundEvent} sound = sound(id);
if (level == null || level.isClientSide() || sound == null) return;
level.playSound(null, pos(x, y, z), sound, ${j.SoundSource}.NEUTRAL, (float) volume, (float) pitch);
}`,
      (j) => `static void playSound(${j.LevelAccessor} world, double x, double y, double z, String id, double volume, double pitch) {
${j.Level} level = level(world);
${j.SoundEvent} sound = sound(id);
if (level == null || level.isClientSide() || sound == null) return;
level.playSound(null, pos(x, y, z), sound, ${j.SoundSource}.NEUTRAL, (float) volume, (float) pitch);
}`),
  },
  playLocalSound: {
    uses: ["level", "sound"],
    code: all((j) => `static void playLocalSound(${j.LevelAccessor} world, double x, double y, double z, String id, double volume, double pitch) {
${j.Level} level = level(world);
${j.SoundEvent} sound = sound(id);
if (level != null && sound != null) level.playLocalSound(x, y, z, sound, ${j.SoundSource}.NEUTRAL, (float) volume, (float) pitch, false);
}`),
  },
  cancelEvent: {
    // Scoped per event dispatch (Q281): an event fired inside a handler gets its own flag, and a procedure called
    // outside any event (a command, an element field) cancels nothing.
    code: all(() => `private static boolean cancelled;
private static int dispatching;
/** Cancel event block: the trigger that runs the procedure cancels its event afterwards. */
static void cancelEvent() {
if (dispatching > 0) cancelled = true;
}
/** Called by a generated trigger before its procedure; returns the enclosing dispatch's flag for endEvent. */
public static boolean beginEvent() {
dispatching++;
boolean outer = cancelled;
cancelled = false;
return outer;
}
/** Called by a generated trigger after its procedure; returns whether it cancelled and restores the enclosing flag. */
public static boolean endEvent(boolean outer) {
dispatching--;
boolean result = cancelled;
cancelled = outer;
return result;
}
/** Reads and clears the current dispatch's flag; kept for java_code written against the old shared flag. */
public static boolean takeCancel() {
boolean result = cancelled;
cancelled = false;
return result;
}`),
  },
  // Q514: the amount of the hit the running event is about. Like the cancel flag it belongs to one event dispatch: a hit dealt
  // inside a handler has its own amount, and outside a damage event (a wait body, a command) the block does nothing.
  setDamageAmount: {
    uses: ["cancelEvent"],
    code: legacyModern(
      () => `${DAMAGE_SCOPE}
/** Forge 1.16.5's LivingAttackEvent cannot change the amount: what a procedure set is kept here and used when the hit lands. */
private static final class IncomingDamage {
java.lang.ref.WeakReference<net.minecraft.util.DamageSource> source;
float original;
float amount;
float last;
float after;
boolean protectedHit;
}
private static final java.util.Map<net.minecraft.entity.LivingEntity, IncomingDamage> INCOMING = new java.util.WeakHashMap<>();
private static float lastHurt(net.minecraft.entity.LivingEntity entity) {
return net.minecraftforge.fml.common.ObfuscationReflectionHelper.<Float, net.minecraft.entity.LivingEntity>getPrivateValue(net.minecraft.entity.LivingEntity.class, entity, "field_110153_bc");
}
private static void setLastHurt(net.minecraft.entity.LivingEntity entity, float value) {
net.minecraftforge.fml.common.ObfuscationReflectionHelper.setPrivateValue(net.minecraft.entity.LivingEntity.class, entity, value, "field_110153_bc");
}
/** This event comes before the game fits a player's damage to the difficulty; procedures work with the amount after it, as on newer versions. */
private static float forDifficulty(net.minecraft.entity.LivingEntity entity, net.minecraft.util.DamageSource source, float amount) {
if (entity instanceof net.minecraft.entity.player.PlayerEntity && source.scalesWithDifficulty()) {
net.minecraft.world.Difficulty difficulty = entity.level.getDifficulty();
if (difficulty == net.minecraft.world.Difficulty.PEACEFUL) amount = 0.0F;
if (difficulty == net.minecraft.world.Difficulty.EASY) amount = Math.min(amount / 2.0F + 1.0F, amount);
if (difficulty == net.minecraft.world.Difficulty.HARD) amount = amount * 3.0F / 2.0F;
}
return amount;
}
/** A helmet takes a part of what falls on the head. */
private static float withHelmet(net.minecraft.entity.LivingEntity entity, net.minecraft.util.DamageSource source, float amount) {
boolean onHead = source == net.minecraft.util.DamageSource.ANVIL || source == net.minecraft.util.DamageSource.FALLING_BLOCK;
return onHead && !entity.getItemBySlot(net.minecraft.inventory.EquipmentSlotType.HEAD).isEmpty() ? amount * 0.75F : amount;
}
static float incomingDamage(net.minecraftforge.event.entity.living.LivingAttackEvent event) {
IncomingDamage hit = INCOMING.get(event.getEntityLiving());
return hit != null ? hit.amount : forDifficulty(event.getEntityLiving(), event.getSource(), event.getAmount());
}
static void changeIncomingDamage(net.minecraftforge.event.entity.living.LivingAttackEvent event, float amount) {
net.minecraft.entity.LivingEntity entity = event.getEntityLiving();
IncomingDamage hit = INCOMING.get(entity);
if (hit == null) {
hit = new IncomingDamage();
hit.source = new java.lang.ref.WeakReference<>(event.getSource());
hit.original = forDifficulty(entity, event.getSource(), event.getAmount());
hit.last = hit.after = lastHurt(entity);
hit.protectedHit = entity.invulnerableTime > 10;
INCOMING.put(entity, hit);
}
hit.amount = amount;
}
static void incomingDamageEvents() {
net.minecraftforge.eventbus.api.IEventBus bus = net.minecraftforge.common.MinecraftForge.EVENT_BUS;
// The last hit's amount as the game would have kept it, before anything looks at this one.
bus.addListener(net.minecraftforge.eventbus.api.EventPriority.HIGHEST, false, net.minecraftforge.event.entity.living.LivingAttackEvent.class, event -> {
IncomingDamage hit = INCOMING.remove(event.getEntityLiving());
if (hit != null) setLastHurt(event.getEntityLiving(), hit.after);
});
// Shortly after a hit only a stronger one counts: the changed amount decides that, not the original one.
bus.addListener(net.minecraftforge.eventbus.api.EventPriority.LOWEST, false, net.minecraftforge.event.entity.living.LivingAttackEvent.class, event -> {
net.minecraft.entity.LivingEntity entity = event.getEntityLiving();
IncomingDamage hit = INCOMING.get(entity);
if (hit == null || !hit.protectedHit) return;
if (withHelmet(entity, event.getSource(), hit.amount) <= hit.last) event.setCanceled(true);
else setLastHurt(entity, hit.original > 0.0F ? 0.0F : -1.0F);
});
bus.addListener(net.minecraftforge.eventbus.api.EventPriority.HIGHEST, false, net.minecraftforge.event.entity.living.LivingHurtEvent.class, event -> {
net.minecraft.entity.LivingEntity entity = event.getEntityLiving();
IncomingDamage hit = INCOMING.get(entity);
if (hit == null || hit.source.get() != event.getSource()) return;
hit.source.clear();
// A shield stopped it.
if (event.getAmount() <= 0.0F && hit.original > 0.0F) {
hit.after = 0.0F;
return;
}
hit.after = withHelmet(entity, event.getSource(), hit.amount);
event.setAmount(hit.protectedHit ? hit.after - hit.last : hit.after);
});
}`,
      () => DAMAGE_SCOPE),
  },
  substring: {
    code: all(() => `static String substring(String text, double from, double to) {
int start = Math.max(0, Math.min(text.length(), (int) from));
int end = Math.max(start, Math.min(text.length(), (int) to));
return text.substring(start, end);
}`),
  },
  listSet: {
    code: all(() => `static void listSet(java.util.List<Object> list, double index, Object value) {
int i = (int) index;
if (i >= 0 && i < list.size()) list.set(i, value);
}`),
  },
  listRemove: {
    code: all(() => `static void listRemove(java.util.List<Object> list, double index) {
int i = (int) index;
if (i >= 0 && i < list.size()) list.remove(i);
}`),
  },
  listGet: {
    code: all(() => `static Object listGet(java.util.List<Object> list, double index) {
int i = (int) index;
return i >= 0 && i < list.size() ? list.get(i) : null;
}`),
  },
  listNumber: {
    uses: ["listGet"],
    code: all(() => `static double listNumber(java.util.List<Object> list, double index) {
Object value = listGet(list, index);
return value instanceof Number ? ((Number) value).doubleValue() : 0;
}`),
  },
  listText: {
    uses: ["listGet"],
    code: all(() => `static String listText(java.util.List<Object> list, double index) {
Object value = listGet(list, index);
return value == null ? "" : String.valueOf(value);
}`),
  },
  listLogic: {
    uses: ["listGet"],
    code: all(() => `static boolean listLogic(java.util.List<Object> list, double index) {
return Boolean.TRUE.equals(listGet(list, index));
}`),
  },
  listEntity: {
    uses: ["listGet"],
    code: all((j) => `static ${j.Entity} listEntity(java.util.List<Object> list, double index) {
Object value = listGet(list, index);
return value instanceof ${j.Entity} ? (${j.Entity}) value : null;
}`),
  },
  listItemstack: {
    uses: ["listGet"],
    code: all((j) => `static ${j.ItemStack} listItemstack(java.util.List<Object> list, double index) {
Object value = listGet(list, index);
return value instanceof ${j.ItemStack} ? (${j.ItemStack}) value : ${j.ItemStack}.EMPTY;
}`),
  },
  redstone: {
    uses: ["level", "pos"],
    code: all((j) => `static double redstone(${j.LevelAccessor} world, double x, double y, double z) {
${j.Level} level = level(world);
return level == null ? 0 : level.getBestNeighborSignal(pos(x, y, z));
}`),
  },
  hardness: {
    uses: ["pos"],
    code: all((j) => `static double hardness(${j.LevelAccessor} world, double x, double y, double z) {
${j.BlockPos} pos = pos(x, y, z);
return world.getBlockState(pos).getDestroySpeed(world, pos);
}`),
  },
  // Q439: what a comparator reads from the block (container fill level, stored energy, ...). 26.x asks for a side.
  analogOutput: {
    uses: ["level", "pos"],
    code: legacyModern(
      (j) => `static double analogOutput(${j.LevelAccessor} world, double x, double y, double z) {
${j.Level} level = level(world);
${j.BlockPos} pos = pos(x, y, z);
return level == null ? 0 : level.getBlockState(pos).getAnalogOutputSignal(level, pos);
}`,
      (j) => `static double analogOutput(${j.LevelAccessor} world, double x, double y, double z) {
${j.Level} level = level(world);
${j.BlockPos} pos = pos(x, y, z);
return level == null ? 0 : level.getBlockState(pos).getAnalogOutputSignal(level, pos);
}`,
      (j) => `static double analogOutput(${j.LevelAccessor} world, double x, double y, double z) {
${j.Level} level = level(world);
${j.BlockPos} pos = pos(x, y, z);
return level == null ? 0 : level.getBlockState(pos).getAnalogOutputSignal(level, pos, net.minecraft.core.Direction.NORTH);
}`,
    ),
  },
  // ---- client only ----
  clientPlayer: {
    client: true,
    code: all((j) => `static ${j.Entity} clientPlayer() {
return ${j.Minecraft}.getInstance().player;
}`),
  },
  clientLevel: {
    client: true,
    code: all((j) => `static ${j.LevelAccessor} clientLevel() {
return ${j.Minecraft}.getInstance().level;
}`),
  },
  clientMessage: {
    client: true,
    uses: ["component"],
    code: {
      all: (j) => `static void clientMessage(String text, boolean actionbar) {
${j.Minecraft} minecraft = ${j.Minecraft}.getInstance();
if (actionbar) minecraft.gui.setOverlayMessage(ProcedureHelpers.component(text), false);
else minecraft.gui.getChat().addMessage(ProcedureHelpers.component(text));
}`,
      "26.3": (j) => `static void clientMessage(String text, boolean actionbar) {
${j.Minecraft} minecraft = ${j.Minecraft}.getInstance();
if (minecraft.player == null) return;
if (actionbar) minecraft.player.sendOverlayMessage(ProcedureHelpers.component(text));
else minecraft.player.sendSystemMessage(ProcedureHelpers.component(text));
}`,
    },
  },
  // ---- text ----
  translate: {
    code: legacyModern(
      (j) => `static String translate(String key) {
return new net.minecraft.util.text.TranslationTextComponent(key).getString();
}`,
      (j) => `static String translate(String key) {
return ${j.Component}.translatable(key).getString();
}`),
  },
  // ---- block data ----
  // Values a procedure keeps at a block position. 1.16.5 stores them in the block entity's Forge data, as MCreator
  // procedures do; later versions keep them in the block entity generated for blocks with an inventory.
  ...Object.fromEntries(Object.entries(BLOCK_DATA).flatMap(([type, d]) => [
    [`blockData${d.name}`, {
      uses: ["pos"],
      code: legacyModern(
        (j) => `static ${d.java} blockData${d.name}(${j.LevelAccessor} world, double x, double y, double z, String key) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
return entity != null ? entity.getTileData().get${d.api}(key) : ${d.missing};
}`,
        (j, gen) => `static ${d.java} blockData${d.name}(${j.LevelAccessor} world, double x, double y, double z, String key) {
return world.getBlockEntity(pos(x, y, z)) instanceof BlockDataHolder holder ? ${gen === "1.21.1" ? `holder.blockData().get${d.api}(key)` : `holder.blockData().get${d.api}Or(key, ${d.empty})`} : ${d.missing};
}`),
    }],
    [`setBlockData${d.name}`, {
      uses: ["pos"],
      code: legacyModern(
        (j) => `static void setBlockData${d.name}(${j.LevelAccessor} world, double x, double y, double z, String key, ${d.java} value) {
if (world.isClientSide()) return;
${j.BlockPos} pos = pos(x, y, z);
${j.BlockEntity} entity = world.getBlockEntity(pos);
${j.BlockState} state = world.getBlockState(pos);
if (entity != null) entity.getTileData().put${d.api}(key, value);
if (world instanceof ${j.Level}) ((${j.Level}) world).sendBlockUpdated(pos, state, state, 3);
}`,
        (j) => `static void setBlockData${d.name}(${j.LevelAccessor} world, double x, double y, double z, String key, ${d.java} value) {
if (world.isClientSide()) return;
${j.BlockPos} pos = pos(x, y, z);
${j.BlockState} state = world.getBlockState(pos);
if (world.getBlockEntity(pos) instanceof BlockDataHolder holder) {
holder.blockData().put${d.api}(key, value);
((${j.BlockEntity}) holder).setChanged();
}
if (world instanceof ${j.Level} level) level.sendBlockUpdated(pos, state, state, 3);
}`),
    }],
  ])),
  // ---- saved entity values ----
  // Values a procedure keeps on any entity by a key (entity_saved_*), written with the entity so they survive unloading
  // and restarts. Server side only: a client reads the default. The store is one compound under a key named after the
  // generated helper class, so two generated mods never share it. Forge and NeoForge keep it in the entity's persistent
  // data; Fabric has none, so it is a persistent data attachment (registered when the mod loads: see loadEntityStore).
  entityStore: {
    code: {
      forge: (j) => `private static final String ENTITY_STORE = ProcedureHelpers.class.getName();
static ${j.CompoundTag} entityStore(${j.Entity} entity) {
return entity.getPersistentData().getCompound(ENTITY_STORE);
}
static void saveEntityStore(${j.Entity} entity, ${j.CompoundTag} tag) {
entity.getPersistentData().put(ENTITY_STORE, tag);
}`,
      neoforge: (j, gen) => `private static final String ENTITY_STORE = ProcedureHelpers.class.getName();
static ${j.CompoundTag} entityStore(${j.Entity} entity) {
return ${nbt(gen, "entity.getPersistentData()").compound("ENTITY_STORE")};
}
static void saveEntityStore(${j.Entity} entity, ${j.CompoundTag} tag) {
entity.getPersistentData().put(ENTITY_STORE, tag);
}`,
      fabric: (j) => fabricEntityStore(j, "net.minecraft.resources.ResourceLocation"),
      "fabric-26.3": (j) => fabricEntityStore(j, "net.minecraft.resources.Identifier"),
    },
  },
  ...Object.fromEntries(Object.entries(BLOCK_DATA).flatMap(([type, d]) => [
    [`entitySaved${d.name}`, {
      uses: ["entityStore", "entityLevel"],
      code: legacyModern(
        (j) => `static ${d.java} entitySaved${d.name}(${j.Entity} entity, String key) {
if (entity == null || entityLevel(entity).isClientSide()) return ${d.empty};
return entityStore(entity).get${d.api}(key);
}`,
        (j, gen) => `static ${d.java} entitySaved${d.name}(${j.Entity} entity, String key) {
if (entity == null || entityLevel(entity).isClientSide()) return ${d.empty};
return ${gen === "1.21.1" ? `entityStore(entity).get${d.api}(key)` : `entityStore(entity).get${d.api}Or(key, ${d.empty})`};
}`),
    }],
    [`setEntitySaved${d.name}`, {
      uses: ["entityStore", "entityLevel"],
      code: all((j) => `static void setEntitySaved${d.name}(${j.Entity} entity, String key, ${d.java} value) {
if (entity == null || entityLevel(entity).isClientSide()) return;
${j.CompoundTag} tag = entityStore(entity);
tag.put${d.api}(key, value);
saveEntityStore(entity, tag);
}`),
    }],
  ])),
  // ---- open GUI ----
  // The slots of a GUI menu by id: menus generated by MCEdge give them through java.util.function.Supplier.
  guiSlot: {
    code: legacyModern(
      (j) => `static net.minecraft.inventory.container.Slot guiSlot(${j.Entity} entity, double slot) {
if (!(entity instanceof ${j.Player})) return null;
Object menu = ((${j.Player}) entity).containerMenu;
if (!(menu instanceof java.util.function.Supplier)) return null;
Object slots = ((java.util.function.Supplier<?>) menu).get();
Object found = slots instanceof java.util.Map ? ((java.util.Map<?, ?>) slots).get((int) slot) : null;
return found instanceof net.minecraft.inventory.container.Slot ? (net.minecraft.inventory.container.Slot) found : null;
}`,
      (j) => `static net.minecraft.world.inventory.Slot guiSlot(${j.Entity} entity, double slot) {
if (!(entity instanceof ${j.Player} player) || !(player.containerMenu instanceof java.util.function.Supplier<?> menu)) return null;
return menu.get() instanceof java.util.Map<?, ?> slots && slots.get((int) slot) instanceof net.minecraft.world.inventory.Slot found ? found : null;
}`),
  },
  guiSlotItem: {
    uses: ["guiSlot"],
    code: all((j) => `static ${j.ItemStack} guiSlotItem(${j.Entity} entity, double slot) {
return guiSlot(entity, slot) == null ? ${j.ItemStack}.EMPTY : guiSlot(entity, slot).getItem();
}`),
  },
  setGuiSlotItem: {
    uses: ["guiSlot"],
    code: all((j) => `static void setGuiSlotItem(${j.Entity} entity, double slot, ${j.ItemStack} stack) {
if (guiSlot(entity, slot) == null) return;
guiSlot(entity, slot).set(stack);
((${j.Player}) entity).containerMenu.broadcastChanges();
}`),
  },
  // Another block in place of the one at a position, keeping the properties both have and the block entity's data.
  placeKeeping: {
    uses: ["pos", "block"],
    code: {
      "1.16.5": (j) => `static void placeKeeping(${j.LevelAccessor} world, double x, double y, double z, String id, boolean keepData) {
${j.BlockPos} pos = pos(x, y, z);
${j.BlockState} state = block(id).defaultBlockState();
${j.BlockState} old = world.getBlockState(pos);
for (java.util.Map.Entry<net.minecraft.state.Property<?>, Comparable<?>> entry : old.getValues().entrySet()) {
net.minecraft.state.Property property = state.getBlock().getStateDefinition().getProperty(entry.getKey().getName());
if (property != null && state.getValue(property) != null) {
try {
state = (${j.BlockState}) state.setValue(property, (Comparable) entry.getValue());
} catch (Exception e) {
}
}
}
${j.BlockEntity} entity = keepData ? world.getBlockEntity(pos) : null;
net.minecraft.nbt.CompoundNBT data = null;
if (entity != null) {
data = entity.save(new net.minecraft.nbt.CompoundNBT());
entity.setRemoved();
}
world.setBlock(pos, state, 3);
if (data != null) {
${j.BlockEntity} placed = world.getBlockEntity(pos);
if (placed != null) {
try {
placed.load(old, data);
} catch (Exception e) {
}
}
}
}`,
      "1.21.5": placeKeepingModern("placed.loadWithComponents(data, world.registryAccess());"),
      "26.3": placeKeepingModern("placed.loadWithComponents(net.minecraft.world.level.storage.TagValueInput.create(net.minecraft.util.ProblemReporter.DISCARDING, world.registryAccess(), data));"),
    },
  },
  // A random item of an item tag, one of it as a stack (air when the tag is empty).
  randomItemInTag: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static ${j.ItemStack} randomItemInTag(String tag) {
net.minecraft.tags.ITag<${j.Item}> items = ${j.ItemTags}.getAllTags().getTagOrEmpty(rl(tag));
return new ${j.ItemStack}(items.getValues().isEmpty() ? ${j.Items}.AIR : items.getRandomElement(java.util.concurrent.ThreadLocalRandom.current()));
}`,
      (j) => `static ${j.ItemStack} randomItemInTag(String tag) {
java.util.List<${j.Item}> items = new java.util.ArrayList<>();
for (${j.Holder}<${j.Item}> holder : ${j.BuiltInRegistries}.ITEM.getTagOrEmpty(${j.TagKey}.create(${j.Registries}.ITEM, rl(tag)))) items.add(holder.value());
return new ${j.ItemStack}(items.isEmpty() ? ${j.Items}.AIR : items.get(java.util.concurrent.ThreadLocalRandom.current().nextInt(items.size())));
}`),
  },
  // Whether a player has at least a command permission level (1 moderator .. 4 owner).
  hasPermission: {
    code: {
      all: (j) => `static boolean hasPermission(${j.Entity} entity, double level) {
return entity instanceof ${j.Player} && ((${j.Player}) entity).hasPermissions((int) level);
}`,
      "26.3": (j) => `static boolean hasPermission(${j.Entity} entity, double level) {
if (!(entity instanceof ${j.Player} player)) return false;
net.minecraft.server.permissions.Permission needed = level >= 4 ? net.minecraft.server.permissions.Permissions.COMMANDS_OWNER : level >= 3 ? net.minecraft.server.permissions.Permissions.COMMANDS_ADMIN : level >= 2 ? net.minecraft.server.permissions.Permissions.COMMANDS_GAMEMASTER : net.minecraft.server.permissions.Permissions.COMMANDS_MODERATOR;
return level <= 0 || player.permissions().hasPermission(needed);
}`,
    },
  },
  // Breaks a block after dropping what its loot table gives (what MCreator does for "break block, drop items").
  breakDropping: {
    uses: ["pos"],
    code: all((j) => `static void breakDropping(${j.LevelAccessor} world, double x, double y, double z) {
if (!(world instanceof ${j.Level})) return;
${j.BlockPos} pos = pos(x, y, z);
${j.Block}.dropResources(world.getBlockState(pos), (${j.Level}) world, pos);
world.destroyBlock(pos, false);
}`),
  },
  // Q437: what the block at a position would drop when broken with the tool, as its loot table rolls it now (a list of stacks).
  blockDrops: {
    uses: ["pos"],
    code: all((j) => `static java.util.List<Object> blockDrops(${j.LevelAccessor} world, double x, double y, double z, ${j.ItemStack} tool) {
java.util.List<Object> drops = new java.util.ArrayList<>();
if (!(world instanceof ${j.ServerLevel})) return drops;
${j.BlockPos} pos = pos(x, y, z);
for (${j.ItemStack} drop : ${j.Block}.getDrops(world.getBlockState(pos), (${j.ServerLevel}) world, pos, world.getBlockEntity(pos), null, tool == null ? ${j.ItemStack}.EMPTY : tool)) if (!drop.isEmpty()) drops.add(drop.copy());
return drops;
}`),
  },
  // Q437: puts a stack into the inventory of the block at a position through the engine's item capability, as a pipe does: the
  // face rules of `side` (the face of that block the stack enters through) apply, and any mod's inventory works. Returns what did not fit.
  blockInsertStack: {
    uses: ["pos", "level"],
    code: {
      "1.16.5": (j) => `static ${j.ItemStack} blockInsertStack(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side, ${j.ItemStack} stack) {
${j.ItemStack} rest = stack.copy();
if (rest.isEmpty() || world.isClientSide()) return rest;
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
if (entity == null) return rest;
final ${j.ItemStack}[] result = {rest};
entity.getCapability(net.minecraftforge.items.CapabilityItemHandler.ITEM_HANDLER_CAPABILITY, side).ifPresent(handler -> result[0] = net.minecraftforge.items.ItemHandlerHelper.insertItem(handler, result[0], false));
return result[0];
}`,
      "neoforge-1.21.5": (j) => `static ${j.ItemStack} blockInsertStack(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side, ${j.ItemStack} stack) {
${j.Level} level = level(world);
if (level == null || level.isClientSide() || stack.isEmpty()) return stack.copy();
var handler = level.getCapability(net.neoforged.neoforge.capabilities.Capabilities.ItemHandler.BLOCK, pos(x, y, z), side);
return handler == null ? stack.copy() : net.neoforged.neoforge.items.ItemHandlerHelper.insertItem(handler, stack.copy(), false);
}`,
      "neoforge-26.3": (j) => `static ${j.ItemStack} blockInsertStack(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side, ${j.ItemStack} stack) {
${j.Level} level = level(world);
if (level == null || level.isClientSide() || stack.isEmpty()) return stack.copy();
var handler = level.getCapability(net.neoforged.neoforge.capabilities.Capabilities.Item.BLOCK, pos(x, y, z), side);
if (handler == null) return stack.copy();
try (var transaction = net.neoforged.neoforge.transfer.transaction.Transaction.openRoot()) {
int moved = net.neoforged.neoforge.transfer.ResourceHandlerUtil.insertStacking(handler, net.neoforged.neoforge.transfer.item.ItemResource.of(stack), stack.getCount(), transaction);
transaction.commit();
return stack.copyWithCount(stack.getCount() - moved);
}
}`,
      fabric: (j) => `static ${j.ItemStack} blockInsertStack(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side, ${j.ItemStack} stack) {
${j.Level} level = level(world);
if (level == null || level.isClientSide() || stack.isEmpty()) return stack.copy();
net.fabricmc.fabric.api.transfer.v1.storage.Storage<net.fabricmc.fabric.api.transfer.v1.item.ItemVariant> storage = net.fabricmc.fabric.api.transfer.v1.item.ItemStorage.SIDED.find(level, pos(x, y, z), side);
if (storage == null) return stack.copy();
try (net.fabricmc.fabric.api.transfer.v1.transaction.Transaction transaction = net.fabricmc.fabric.api.transfer.v1.transaction.Transaction.openOuter()) {
long moved = net.fabricmc.fabric.api.transfer.v1.storage.StorageUtil.tryInsertStacking(storage, net.fabricmc.fabric.api.transfer.v1.item.ItemVariant.of(stack), stack.getCount(), transaction);
transaction.commit();
return stack.copyWithCount(stack.getCount() - (int) moved);
}
}`,
    },
  },
  // Q437: breaks the block (unbreakable ones and air stay), collects its drops (bare hands) and inserts them into the inventory of
  // the target block through `side`; what does not fit drops where the block stood.
  blockBreakToInventory: {
    uses: ["pos", "blockDrops", "blockInsertStack", "dropItem"],
    code: all((j) => `static void blockBreakToInventory(${j.LevelAccessor} world, double x, double y, double z, double tx, double ty, double tz, ${j.Direction} side) {
if (!(world instanceof ${j.ServerLevel})) return;
${j.BlockPos} pos = pos(x, y, z);
${j.BlockState} state = world.getBlockState(pos);
if (state.isAir() || state.getDestroySpeed(world, pos) < 0) return;
java.util.List<Object> drops = blockDrops(world, x, y, z, ${j.ItemStack}.EMPTY);
world.destroyBlock(pos, false);
for (Object drop : drops) {
${j.ItemStack} rest = blockInsertStack(world, tx, ty, tz, side, (${j.ItemStack}) drop);
if (!rest.isEmpty()) dropItem(world, pos.getX() + 0.5, pos.getY() + 0.5, pos.getZ() + 0.5, rest);
}
}`),
  },
  // ---- crops in front of an entity (G7) ----
  // The block cells of a rectangle in front of an entity, turned by its yaw: `forward` is the distance of its first row (negative:
  // behind), `depth` rows go on from there, `width` cells across are centred on the entity. At the height of its feet; no cell twice.
  frontCells: {
    uses: ["pos", "yaw"],
    code: all((j) => `static java.util.List<${j.BlockPos}> frontCells(${j.Entity} entity, double forward, double width, double depth) {
java.util.List<${j.BlockPos}> cells = new java.util.ArrayList<>();
if (entity == null) return cells;
double angle = Math.toRadians(yaw(entity));
double fx = -Math.sin(angle), fz = Math.cos(angle);
int rows = Math.max(1, (int) Math.round(depth)), cols = Math.max(1, (int) Math.round(width));
int y = (int) Math.floor(entity.getY() + 0.5);
java.util.Set<Long> seen = new java.util.HashSet<>();
for (int d = 0; d < rows; d++) {
for (int s = 0; s < cols; s++) {
double along = forward + d, across = s - (cols - 1) / 2.0;
int x = (int) Math.floor(entity.getX() + fx * along + fz * across + 1.0E-6);
int z = (int) Math.floor(entity.getZ() + fz * along - fx * across + 1.0E-6);
${j.BlockPos} cell = pos(x, y, z);
if (seen.add(cell.asLong())) cells.add(cell);
}
}
return cells;
}`),
  },
  // The first player riding the entity.
  riderPlayer: {
    code: all((j) => `static ${j.Player} riderPlayer(${j.Entity} entity) {
if (entity == null) return null;
for (${j.Entity} passenger : entity.getPassengers()) if (passenger instanceof ${j.Player}) return (${j.Player}) passenger;
return null;
}`),
  },
  // The item list of a living entity's own inventory (its bound GUI's slots); empty when it has none.
  ownItems: {
    code: all((j) => `@SuppressWarnings("unchecked")
static java.util.List<${j.ItemStack}> ownItems(${j.Entity} entity) {
try {
Object inventory = entity.getClass().getField("inventory").get(entity);
return (java.util.List<${j.ItemStack}>) inventory.getClass().getField("items").get(inventory);
} catch (ReflectiveOperationException | RuntimeException e) {
return java.util.Collections.emptyList();
}
}`),
  },
  // Puts a stack into a list of slots (merging into equal stacks first); returns what did not fit.
  storeStack: {
    code: legacyModern(
      (j) => `static ${j.ItemStack} storeStack(java.util.List<${j.ItemStack}> slots, ${j.ItemStack} stack) {
${j.ItemStack} rest = stack.copy();
for (int i = 0; i < slots.size() && !rest.isEmpty(); i++) {
${j.ItemStack} slot = slots.get(i);
if (slot.isEmpty() || !${j.ItemStack}.isSame(slot, rest) || !${j.ItemStack}.tagMatches(slot, rest)) continue;
int moved = Math.min(rest.getCount(), slot.getMaxStackSize() - slot.getCount());
if (moved > 0) {
slot.grow(moved);
rest.shrink(moved);
}
}
for (int i = 0; i < slots.size() && !rest.isEmpty(); i++) {
if (!slots.get(i).isEmpty()) continue;
slots.set(i, rest.copy());
rest.setCount(0);
}
return rest;
}`,
      (j) => `static ${j.ItemStack} storeStack(java.util.List<${j.ItemStack}> slots, ${j.ItemStack} stack) {
${j.ItemStack} rest = stack.copy();
for (int i = 0; i < slots.size() && !rest.isEmpty(); i++) {
${j.ItemStack} slot = slots.get(i);
if (slot.isEmpty() || !${j.ItemStack}.isSameItemSameComponents(slot, rest)) continue;
int moved = Math.min(rest.getCount(), slot.getMaxStackSize() - slot.getCount());
if (moved > 0) {
slot.grow(moved);
rest.shrink(moved);
}
}
for (int i = 0; i < slots.size() && !rest.isEmpty(); i++) {
if (!slots.get(i).isEmpty()) continue;
slots.set(i, rest.copy());
rest.setCount(0);
}
return rest;
}`),
  },
  // Breaks every ripe crop (a block in `tag` whose integer `property` is at its highest value) in the cells in front of the
  // entity and sends its loot where `collect` says: "ground", "rider" (the riding player's inventory, the rest at their feet)
  // or "inventory" (the entity's own slots, the rest on the ground). A replanted crop goes back to its lowest age and takes one
  // seed (the crop's own item) out of the loot.
  harvestCrops: {
    uses: ["frontCells", "entityLevel", "blockInTag", "dropItem", "giveItem", "riderPlayer", "ownItems", "storeStack"],
    code: all((j) => `static void harvestCrops(${j.Entity} entity, double forward, double width, double depth, boolean replant, String collect, String tag, String property) {
${j.Level} level = entityLevel(entity);
if (level == null || level.isClientSide()) return;
${j.Player} rider = collect.equals("rider") ? riderPlayer(entity) : null;
java.util.List<${j.ItemStack}> own = collect.equals("inventory") ? ownItems(entity) : java.util.Collections.emptyList();
for (${j.BlockPos} cell : frontCells(entity, forward, width, depth)) {
${j.BlockState} state = level.getBlockState(cell);
if (!blockInTag(state, tag)) continue;
${j.IntegerProperty} age = null;
for (${j.Property}<?> candidate : state.getProperties()) {
if (candidate.getName().equals(property) && candidate instanceof ${j.IntegerProperty}) age = (${j.IntegerProperty}) candidate;
}
if (age == null || state.getValue(age) < java.util.Collections.max(age.getPossibleValues())) continue;
java.util.List<${j.ItemStack}> loot = new java.util.ArrayList<>(${j.Block}.getDrops(state, (${j.ServerLevel}) level, cell, level.getBlockEntity(cell)));
if (replant) {
${j.Item} seed = state.getBlock().asItem();
for (${j.ItemStack} stack : loot) {
if (stack.getItem() != seed) continue;
stack.shrink(1);
break;
}
level.setBlock(cell, state.setValue(age, java.util.Collections.min(age.getPossibleValues())), 3);
} else {
level.destroyBlock(cell, false);
}
for (${j.ItemStack} stack : loot) {
if (stack.isEmpty()) continue;
if (rider != null) giveItem(rider, stack);
else dropItem(level, cell.getX() + 0.5, cell.getY() + 0.5, cell.getZ() + 0.5, own.isEmpty() ? stack : storeStack(own, stack));
}
}
}`),
  },
  // Plants one seed per free farmland cell in the cells in front of the entity, taking it from the riding player's inventory
  // ("rider") or the entity's own slots ("inventory"). A seed is an item that places a crop (a block item whose block is in
  // minecraft:crops); `seed` names one item, empty takes any.
  plantSeeds: {
    uses: ["frontCells", "entityLevel", "blockInTag", "riderPlayer", "ownItems", "item"],
    code: legacyModern(
      (j) => `static void plantSeeds(${j.Entity} entity, double forward, double width, double depth, String from, String seed) {
${j.Level} level = entityLevel(entity);
if (level == null || level.isClientSide()) return;
${j.Player} rider = from.equals("rider") ? riderPlayer(entity) : null;
java.util.List<${j.ItemStack}> slots = new java.util.ArrayList<>();
if (rider != null) {
for (int i = 0; i < rider.inventory.getContainerSize(); i++) slots.add(rider.inventory.getItem(i));
} else if (from.equals("inventory")) {
slots.addAll(ownItems(entity));
}
${j.Item} wanted = seed.isEmpty() ? null : item(seed);
for (${j.BlockPos} cell : frontCells(entity, forward, width, depth)) {
if (!level.getBlockState(cell).isAir() || !level.getBlockState(cell.below()).is(${j.Blocks}.FARMLAND)) continue;
for (${j.ItemStack} stack : slots) {
if (stack.isEmpty() || !(stack.getItem() instanceof net.minecraft.item.BlockItem)) continue;
if (wanted != null ? stack.getItem() != wanted : !blockInTag(((net.minecraft.item.BlockItem) stack.getItem()).getBlock().defaultBlockState(), "minecraft:crops")) continue;
${j.BlockState} crop = ((net.minecraft.item.BlockItem) stack.getItem()).getBlock().defaultBlockState();
if (!crop.canSurvive(level, cell)) continue;
level.setBlock(cell, crop, 3);
stack.shrink(1);
break;
}
}
}`,
      (j) => `static void plantSeeds(${j.Entity} entity, double forward, double width, double depth, String from, String seed) {
${j.Level} level = entityLevel(entity);
if (level == null || level.isClientSide()) return;
${j.Player} rider = from.equals("rider") ? riderPlayer(entity) : null;
java.util.List<${j.ItemStack}> slots = new java.util.ArrayList<>();
if (rider != null) {
for (int i = 0; i < rider.getInventory().getContainerSize(); i++) slots.add(rider.getInventory().getItem(i));
} else if (from.equals("inventory")) {
slots.addAll(ownItems(entity));
}
${j.Item} wanted = seed.isEmpty() ? null : item(seed);
for (${j.BlockPos} cell : frontCells(entity, forward, width, depth)) {
if (!level.getBlockState(cell).isAir() || !level.getBlockState(cell.below()).is(${j.Blocks}.FARMLAND)) continue;
for (${j.ItemStack} stack : slots) {
if (stack.isEmpty() || !(stack.getItem() instanceof net.minecraft.world.item.BlockItem)) continue;
if (wanted != null ? stack.getItem() != wanted : !blockInTag(((net.minecraft.world.item.BlockItem) stack.getItem()).getBlock().defaultBlockState(), "minecraft:crops")) continue;
${j.BlockState} crop = ((net.minecraft.world.item.BlockItem) stack.getItem()).getBlock().defaultBlockState();
if (!crop.canSurvive(level, cell)) continue;
level.setBlock(cell, crop, 3);
stack.shrink(1);
break;
}
}
}`),
  },
  // ---- looking, nearby entities ----
  // The block a ray from the entity's eyes along its view, `distance` blocks long, ends in (X, Y or Z of its position).
  lookBlock: {
    code: legacyModern(
      (j) => `static double lookBlock(${j.Entity} entity, double distance, String axis, boolean outline) {
${j.Vec3} eye = entity.getEyePosition(1.0F);
${j.Vec3} view = entity.getViewVector(1.0F);
${j.BlockPos} hit = entity.level.clip(new ${j.ClipContext}(eye, eye.add(view.x * distance, view.y * distance, view.z * distance), outline ? ${j.ClipContext}.BlockMode.OUTLINE : ${j.ClipContext}.BlockMode.COLLIDER, ${j.ClipContext}.FluidMode.NONE, entity)).getBlockPos();
return axis.equals("X") ? hit.getX() : axis.equals("Y") ? hit.getY() : hit.getZ();
}`,
      (j) => `static double lookBlock(${j.Entity} entity, double distance, String axis, boolean outline) {
${j.Vec3} eye = entity.getEyePosition(1.0F);
${j.Vec3} view = entity.getViewVector(1.0F);
${j.BlockPos} hit = entity.level().clip(new ${j.ClipContext}(eye, eye.add(view.x * distance, view.y * distance, view.z * distance), outline ? ${j.ClipContext}.Block.OUTLINE : ${j.ClipContext}.Block.COLLIDER, ${j.ClipContext}.Fluid.NONE, entity)).getBlockPos();
return axis.equals("X") ? hit.getX() : axis.equals("Y") ? hit.getY() : hit.getZ();
}`),
  },
  // The entity of a kind (player, server_player, item) inside a box that is nearest to a point; null when there is none.
  nearestInBox: {
    code: all((j) => `static ${j.Entity} nearestInBox(${j.LevelAccessor} world, String kind, double x1, double y1, double z1, double x2, double y2, double z2, double x, double y, double z) {
Class<? extends ${j.Entity}> type = kind.equals("item") ? ${j.ItemEntity}.class : kind.equals("server_player") ? ${j.ServerPlayer}.class : ${j.Player}.class;
${j.Entity} best = null;
double bestDistance = 0;
for (${j.Entity} found : world.getEntitiesOfClass(type, new ${j.AABB}(x1, y1, z1, x2, y2, z2))) {
double distance = found.distanceToSqr(x, y, z);
if (best == null || distance < bestDistance) {
best = found;
bestDistance = distance;
}
}
return best;
}`),
  },
  // A sound with its category: heard by everyone near from the server, played locally on a client.
  playSoundIn: {
    uses: ["sound", "pos"],
    code: legacyModern(
      (j) => `static void playSoundIn(${j.LevelAccessor} world, double x, double y, double z, String id, String category, double volume, double pitch) {
if (!(world instanceof ${j.Level})) return;
${j.Level} level = (${j.Level}) world;
${j.SoundEvent} sound = sound(id);
${j.SoundSource} source = ${j.SoundSource}.valueOf(category);
if (!level.isClientSide()) level.playSound(null, pos(x, y, z), sound, source, (float) volume, (float) pitch);
else level.playLocalSound(x, y, z, sound, source, (float) volume, (float) pitch, false);
}`,
      (j) => `static void playSoundIn(${j.LevelAccessor} world, double x, double y, double z, String id, String category, double volume, double pitch) {
if (!(world instanceof ${j.Level} level)) return;
${j.SoundEvent} sound = sound(id);
${j.SoundSource} source = ${j.SoundSource}.valueOf(category);
if (!level.isClientSide()) level.playSound(null, pos(x, y, z), sound, source, (float) volume, (float) pitch);
else level.playLocalSound(x, y, z, sound, source, (float) volume, (float) pitch, false);
}`),
  },
  // An effect for a number of ticks, as MCreator adds it: nothing checks the side.
  addEffectTicks: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static void addEffectTicks(${j.Entity} entity, String id, double ticks, double amplifier, boolean ambient, boolean particles) {
net.minecraft.potion.Effect effect = net.minecraftforge.registries.ForgeRegistries.POTIONS.getValue(rl(id));
if (effect != null && entity instanceof ${j.LivingEntity}) ((${j.LivingEntity}) entity).addEffect(new ${j.MobEffectInstance}(effect, (int) ticks, (int) amplifier, ambient, particles));
}`,
      (j, gen) => `static void addEffectTicks(${j.Entity} entity, String id, double ticks, double amplifier, boolean ambient, boolean particles) {
if (entity instanceof ${j.LivingEntity} living) ${j.BuiltInRegistries}.MOB_EFFECT.${registryHolder(gen)}(rl(id)).ifPresent(effect -> living.addEffect(new ${j.MobEffectInstance}(effect, (int) ticks, (int) amplifier, ambient, particles)));
}`),
  },
  // An item entity in the world with a pickup delay.
  spawnItem: {
    uses: ["level"],
    code: all((j) => `static void spawnItem(${j.LevelAccessor} world, double x, double y, double z, ${j.ItemStack} stack, double pickUpDelay, boolean persistent) {
${j.Level} level = level(world);
if (level == null) return;
${j.ItemEntity} entity = new ${j.ItemEntity}(level, x, y, z, stack);
entity.setPickUpDelay((int) pickUpDelay);
if (persistent) entity.setExtendedLifetime();
level.addFreshEntity(entity);
}`),
  },
  // ---- energy (block energy storage is generated for 1.16.5 only) ----
  // Energy of a block: the Forge and NeoForge capabilities reach any mod's block; Fabric API has no energy, so Fabric
  // reaches blocks of this mod. 26.3 moves energy inside transactions. Every engine has an energyHandler, so the blocks
  // using it count as generated there (Q401: 1.16.5 and Fabric reported them as not generated).
  energyHandler: {
    uses: ["pos", "level"],
    code: {
      "1.16.5": (j) => `static net.minecraftforge.energy.IEnergyStorage energyHandler(${j.LevelAccessor} world, double x, double y, double z) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
return entity == null ? null : entity.getCapability(net.minecraftforge.energy.CapabilityEnergy.ENERGY, null).orElse(null);
}`,
      fabric: (j) => `static BlockDataHolder energyHandler(${j.LevelAccessor} world, double x, double y, double z) {
return world.getBlockEntity(pos(x, y, z)) instanceof BlockDataHolder holder ? holder.energyHolder() : null;
}`,
      "neoforge-1.21.5": (j) => `static net.neoforged.neoforge.energy.IEnergyStorage energyHandler(${j.LevelAccessor} world, double x, double y, double z) {
${j.Level} level = level(world);
return level == null ? null : level.getCapability(net.neoforged.neoforge.capabilities.Capabilities.EnergyStorage.BLOCK, pos(x, y, z), null);
}`,
      "neoforge-26.3": (j) => `static net.neoforged.neoforge.transfer.energy.EnergyHandler energyHandler(${j.LevelAccessor} world, double x, double y, double z) {
${j.Level} level = level(world);
return level == null ? null : level.getCapability(net.neoforged.neoforge.capabilities.Capabilities.Energy.BLOCK, pos(x, y, z), null);
}`,
    },
  },
  // ---- multiblock structures (Q441): the controller and member block entities answer through StructurePart ----
  structureFormed: {
    uses: ["pos"],
    code: all((j) => `static boolean structureFormed(${j.LevelAccessor} world, double x, double y, double z) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
return entity instanceof StructurePart && ((StructurePart) entity).structureController() != null;
}`),
  },
  structureMembers: {
    uses: ["pos"],
    code: all((j) => `static double structureMembers(${j.LevelAccessor} world, double x, double y, double z) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
return entity instanceof StructurePart ? ((StructurePart) entity).structureMembers() : 0;
}`),
  },
  // Q472: the stacks a path block of the mod carries.
  transportCount: {
    uses: ["pos"],
    code: all((j) => `static double transportCount(${j.LevelAccessor} world, double x, double y, double z) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
return entity instanceof ItemPath ? ((ItemPath) entity).carriedStacks() : 0;
}`),
  },
  transportStack: {
    uses: ["pos"],
    code: all((j) => `static ${j.ItemStack} transportStack(${j.LevelAccessor} world, double x, double y, double z, double index) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
return entity instanceof ItemPath ? ((ItemPath) entity).carriedStack((int) index) : ${j.ItemStack}.EMPTY;
}`),
  },
  transportPut: {
    uses: ["pos"],
    code: all((j) => `static ${j.ItemStack} transportPut(${j.LevelAccessor} world, double x, double y, double z, ${j.ItemStack} stack) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
return entity instanceof ItemPath ? ((ItemPath) entity).putStack(stack) : stack.copy();
}`),
  },
  transportTake: {
    uses: ["pos"],
    code: all((j) => `static ${j.ItemStack} transportTake(${j.LevelAccessor} world, double x, double y, double z, double index) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
return entity instanceof ItemPath ? ((ItemPath) entity).takeStack((int) index) : ${j.ItemStack}.EMPTY;
}`),
  },
  transportRun: {
    uses: ["pos"],
    code: all((j) => `static void transportRun(${j.LevelAccessor} world, double x, double y, double z, boolean value) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
if (entity instanceof ItemPath) ((ItemPath) entity).setRunning(value);
}`),
  },
  transportRunning: {
    uses: ["pos"],
    code: all((j) => `static boolean transportRunning(${j.LevelAccessor} world, double x, double y, double z) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
return entity instanceof ItemPath ? ((ItemPath) entity).isRunning() : false;
}`),
  },
  // Energy of an item stack (Q434): the engine's item energy API, so items of any mod work (see stackEnergy.ts).
  itemEnergyAmount: { code: stackEnergyDef("amount") },
  itemEnergyReceive: { code: stackEnergyDef("receive") },
  itemEnergyExtract: { code: stackEnergyDef("extract") },
  energyStored: {
    uses: ["pos", "energyHandler"],
    code: {
      "1.16.5": (j) => `static double energyStored(${j.LevelAccessor} world, double x, double y, double z, boolean capacity) {
final int[] result = {0};
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
if (entity != null) entity.getCapability(net.minecraftforge.energy.CapabilityEnergy.ENERGY, null).ifPresent(energy -> result[0] = capacity ? energy.getMaxEnergyStored() : energy.getEnergyStored());
return result[0];
}`,
      "neoforge-1.21.5": (j) => `static double energyStored(${j.LevelAccessor} world, double x, double y, double z, boolean capacity) {
var energy = energyHandler(world, x, y, z);
return energy == null ? 0 : capacity ? energy.getMaxEnergyStored() : energy.getEnergyStored();
}`,
      "neoforge-26.3": (j) => `static double energyStored(${j.LevelAccessor} world, double x, double y, double z, boolean capacity) {
var energy = energyHandler(world, x, y, z);
return energy == null ? 0 : capacity ? energy.getCapacityAsInt() : energy.getAmountAsInt();
}`,
      fabric: (j) => `static double energyStored(${j.LevelAccessor} world, double x, double y, double z, boolean capacity) {
return world.getBlockEntity(pos(x, y, z)) instanceof BlockDataHolder holder ? holder.energyHolder().energy(capacity) : 0;
}`,
    },
  },
  extractEnergy: {
    uses: ["pos", "energyHandler"],
    code: {
      "1.16.5": (j) => `static void extractEnergy(${j.LevelAccessor} world, double x, double y, double z, double amount) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
if (entity != null) entity.getCapability(net.minecraftforge.energy.CapabilityEnergy.ENERGY, null).ifPresent(energy -> energy.extractEnergy((int) amount, false));
}`,
      "neoforge-1.21.5": (j) => `static void extractEnergy(${j.LevelAccessor} world, double x, double y, double z, double amount) {
var energy = energyHandler(world, x, y, z);
if (energy != null) energy.extractEnergy((int) amount, false);
}`,
      "neoforge-26.3": (j) => `static void extractEnergy(${j.LevelAccessor} world, double x, double y, double z, double amount) {
var energy = energyHandler(world, x, y, z);
if (energy == null) return;
try (var transaction = net.neoforged.neoforge.transfer.transaction.Transaction.openRoot()) {
energy.extract((int) amount, transaction);
transaction.commit();
}
}`,
      fabric: (j) => `static void extractEnergy(${j.LevelAccessor} world, double x, double y, double z, double amount) {
if (world.getBlockEntity(pos(x, y, z)) instanceof BlockDataHolder holder) holder.energyHolder().extractEnergy((int) amount);
}`,
    },
  },
  receiveEnergy: {
    uses: ["pos", "energyHandler"],
    code: {
      "1.16.5": (j) => `static void receiveEnergy(${j.LevelAccessor} world, double x, double y, double z, double amount) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
if (entity != null) entity.getCapability(net.minecraftforge.energy.CapabilityEnergy.ENERGY, null).ifPresent(energy -> energy.receiveEnergy((int) amount, false));
}`,
      "neoforge-1.21.5": (j) => `static void receiveEnergy(${j.LevelAccessor} world, double x, double y, double z, double amount) {
var energy = energyHandler(world, x, y, z);
if (energy == null) return;
if (amount < 0) {
// Negatif miktar enerjiyi düşürür (MCreator davranışı); çekme sınırı tur başına uygulanır, tekrar çekilir.
// A negative amount drains (MCreator behaviour); extract is limited per call, so it repeats.
int left = (int) -amount;
while (left > 0) {
int moved = energy.extractEnergy(left, false);
if (moved <= 0) break;
left -= moved;
}
return;
}
energy.receiveEnergy((int) amount, false);
}`,
      "neoforge-26.3": (j) => `static void receiveEnergy(${j.LevelAccessor} world, double x, double y, double z, double amount) {
var energy = energyHandler(world, x, y, z);
if (energy == null) return;
try (var transaction = net.neoforged.neoforge.transfer.transaction.Transaction.openRoot()) {
if (amount < 0) {
// insert negatif miktarda istisna atar; negatif miktar, sınır tur başına olduğundan tekrarlanan çekmedir.
// insert throws on a negative amount; a negative amount drains, repeating because extract is limited per call.
int left = (int) -amount;
while (left > 0) {
int moved = energy.extract(left, transaction);
if (moved <= 0) break;
left -= moved;
}
} else {
energy.insert((int) amount, transaction);
}
transaction.commit();
}
}`,
      fabric: (j) => `static void receiveEnergy(${j.LevelAccessor} world, double x, double y, double z, double amount) {
if (!(world.getBlockEntity(pos(x, y, z)) instanceof BlockDataHolder found)) return;
BlockDataHolder holder = found.energyHolder();
if (amount < 0) {
// Negatif miktar enerjiyi düşürür; çekme sınırı tur başına olduğundan tekrarlanır.
// A negative amount drains; extract is limited per call, so it repeats.
int left = (int) -amount;
while (left > 0) {
int moved = holder.extractEnergy(left);
if (moved <= 0) break;
left -= moved;
}
return;
}
holder.receiveEnergy((int) amount);
}`,
    },
  },
  // Moves up to an amount of energy from one block to another, within both storages' limits; returns what moved (Q401).
  // Both sides are asked first without moving anything, so nothing is lost when the target takes less.
  moveEnergy: {
    uses: ["energyHandler"],
    code: {
      "1.16.5": (j) => `static double moveEnergy(${j.LevelAccessor} world, double x, double y, double z, double x2, double y2, double z2, double amount) {
net.minecraftforge.energy.IEnergyStorage from = energyHandler(world, x, y, z);
net.minecraftforge.energy.IEnergyStorage to = energyHandler(world, x2, y2, z2);
if (from == null || to == null || amount <= 0) return 0;
int moved = to.receiveEnergy(from.extractEnergy((int) amount, true), true);
return moved > 0 ? to.receiveEnergy(from.extractEnergy(moved, false), false) : 0;
}`,
      "neoforge-1.21.5": (j) => `static double moveEnergy(${j.LevelAccessor} world, double x, double y, double z, double x2, double y2, double z2, double amount) {
var from = energyHandler(world, x, y, z);
var to = energyHandler(world, x2, y2, z2);
if (from == null || to == null || amount <= 0) return 0;
int moved = to.receiveEnergy(from.extractEnergy((int) amount, true), true);
return moved > 0 ? to.receiveEnergy(from.extractEnergy(moved, false), false) : 0;
}`,
      "neoforge-26.3": (j) => `static double moveEnergy(${j.LevelAccessor} world, double x, double y, double z, double x2, double y2, double z2, double amount) {
var from = energyHandler(world, x, y, z);
var to = energyHandler(world, x2, y2, z2);
if (from == null || to == null || amount <= 0) return 0;
int moved;
try (var simulation = net.neoforged.neoforge.transfer.transaction.Transaction.openRoot()) {
int out = from.extract((int) amount, simulation);
moved = out > 0 ? to.insert(out, simulation) : 0;
}
if (moved <= 0) return 0;
try (var transaction = net.neoforged.neoforge.transfer.transaction.Transaction.openRoot()) {
int out = from.extract(moved, transaction);
if (out != moved || to.insert(out, transaction) != out) return 0;
transaction.commit();
return out;
}
}`,
      // BlockDataHolder: the simulated receive and extract of this mod's block entities (Team Reborn Energy inside).
      fabric: (j) => `static double moveEnergy(${j.LevelAccessor} world, double x, double y, double z, double x2, double y2, double z2, double amount) {
var from = energyHandler(world, x, y, z);
var to = energyHandler(world, x2, y2, z2);
if (from == null || to == null || amount <= 0) return 0;
int moved = to.receiveEnergy(from.extractEnergy((int) amount, true), true);
return moved > 0 ? to.receiveEnergy(from.extractEnergy(moved, false), false) : 0;
}`,
    },
  },
  // Fluid in a block's first tank, in millibuckets (Fabric counts 81 droplets to one).
  fluidHandler: {
    uses: ["pos", "level"],
    code: {
      "neoforge-1.21.5": (j) => `static net.neoforged.neoforge.fluids.capability.IFluidHandler fluidHandler(${j.LevelAccessor} world, double x, double y, double z) {
${j.Level} level = level(world);
return level == null ? null : level.getCapability(net.neoforged.neoforge.capabilities.Capabilities.FluidHandler.BLOCK, pos(x, y, z), null);
}`,
      "neoforge-26.3": (j) => `static net.neoforged.neoforge.transfer.ResourceHandler<net.neoforged.neoforge.transfer.fluid.FluidResource> fluidHandler(${j.LevelAccessor} world, double x, double y, double z) {
${j.Level} level = level(world);
return level == null ? null : level.getCapability(net.neoforged.neoforge.capabilities.Capabilities.Fluid.BLOCK, pos(x, y, z), null);
}`,
      fabric: (j) => `static net.fabricmc.fabric.api.transfer.v1.storage.Storage<net.fabricmc.fabric.api.transfer.v1.fluid.FluidVariant> fluidHandler(${j.LevelAccessor} world, double x, double y, double z) {
${j.Level} level = level(world);
return level == null ? null : net.fabricmc.fabric.api.transfer.v1.fluid.FluidStorage.SIDED.find(level, pos(x, y, z), null);
}`,
    },
  },
  fluidAmount: {
    uses: ["pos", "fluidHandler"],
    code: {
      "1.16.5": (j) => `static double fluidAmount(${j.LevelAccessor} world, double x, double y, double z, boolean capacity) {
final int[] result = {0};
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
if (entity != null) entity.getCapability(net.minecraftforge.fluids.capability.CapabilityFluidHandler.FLUID_HANDLER_CAPABILITY, null).ifPresent(tank -> result[0] = capacity ? tank.getTankCapacity(0) : tank.getFluidInTank(0).getAmount());
return result[0];
}`,
      "neoforge-1.21.5": (j) => `static double fluidAmount(${j.LevelAccessor} world, double x, double y, double z, boolean capacity) {
var tank = fluidHandler(world, x, y, z);
return tank == null ? 0 : capacity ? tank.getTankCapacity(0) : tank.getFluidInTank(0).getAmount();
}`,
      "neoforge-26.3": (j) => `static double fluidAmount(${j.LevelAccessor} world, double x, double y, double z, boolean capacity) {
var tank = fluidHandler(world, x, y, z);
return tank == null ? 0 : capacity ? tank.getCapacityAsInt(0, tank.getResource(0)) : tank.getAmountAsInt(0);
}`,
      fabric: (j) => `static double fluidAmount(${j.LevelAccessor} world, double x, double y, double z, boolean capacity) {
var tank = fluidHandler(world, x, y, z);
if (tank == null) return 0;
for (var view : tank) return (capacity ? view.getCapacity() : view.getAmount()) / 81.0;
return 0;
}`,
    },
  },
  fluidId: {
    uses: ["pos", "fluidHandler"],
    code: {
      "1.16.5": (j) => `static String fluidId(${j.LevelAccessor} world, double x, double y, double z) {
final String[] result = {""};
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
if (entity != null) entity.getCapability(net.minecraftforge.fluids.capability.CapabilityFluidHandler.FLUID_HANDLER_CAPABILITY, null).ifPresent(tank -> {
if (!tank.getFluidInTank(0).isEmpty()) result[0] = String.valueOf(tank.getFluidInTank(0).getFluid().getRegistryName());
});
return result[0];
}`,
      "neoforge-1.21.5": (j) => `static String fluidId(${j.LevelAccessor} world, double x, double y, double z) {
var tank = fluidHandler(world, x, y, z);
return tank == null || tank.getFluidInTank(0).isEmpty() ? "" : ${j.BuiltInRegistries}.FLUID.getKey(tank.getFluidInTank(0).getFluid()).toString();
}`,
      "neoforge-26.3": (j) => `static String fluidId(${j.LevelAccessor} world, double x, double y, double z) {
var tank = fluidHandler(world, x, y, z);
return tank == null || tank.getResource(0).isEmpty() ? "" : ${j.BuiltInRegistries}.FLUID.getKey(tank.getResource(0).getFluid()).toString();
}`,
      fabric: (j) => `static String fluidId(${j.LevelAccessor} world, double x, double y, double z) {
var tank = fluidHandler(world, x, y, z);
if (tank == null) return "";
for (var view : tank) return view.isResourceBlank() ? "" : ${j.BuiltInRegistries}.FLUID.getKey(view.getResource().getFluid()).toString();
return "";
}`,
    },
  },
  fillFluid: {
    uses: ["pos", "rl", "fluidHandler"],
    code: {
      "1.16.5": (j) => `static void fillFluid(${j.LevelAccessor} world, double x, double y, double z, String id, double amount) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
if (entity != null) entity.getCapability(net.minecraftforge.fluids.capability.CapabilityFluidHandler.FLUID_HANDLER_CAPABILITY, null).ifPresent(tank -> tank.fill(new net.minecraftforge.fluids.FluidStack(net.minecraftforge.registries.ForgeRegistries.FLUIDS.getValue(rl(id)), (int) amount), net.minecraftforge.fluids.capability.IFluidHandler.FluidAction.EXECUTE));
}`,
      "neoforge-1.21.5": (j, gen) => `static void fillFluid(${j.LevelAccessor} world, double x, double y, double z, String id, double amount) {
var tank = fluidHandler(world, x, y, z);
if (tank != null) tank.fill(new net.neoforged.neoforge.fluids.FluidStack(${j.BuiltInRegistries}.FLUID.${registryGet(gen)}(rl(id)), (int) amount), net.neoforged.neoforge.fluids.capability.IFluidHandler.FluidAction.EXECUTE);
}`,
      "neoforge-26.3": (j, gen) => `static void fillFluid(${j.LevelAccessor} world, double x, double y, double z, String id, double amount) {
var tank = fluidHandler(world, x, y, z);
if (tank == null) return;
try (var transaction = net.neoforged.neoforge.transfer.transaction.Transaction.openRoot()) {
tank.insert(net.neoforged.neoforge.transfer.fluid.FluidResource.of(${j.BuiltInRegistries}.FLUID.${registryGet(gen)}(rl(id))), (int) amount, transaction);
transaction.commit();
}
}`,
      fabric: (j, gen) => `static void fillFluid(${j.LevelAccessor} world, double x, double y, double z, String id, double amount) {
var tank = fluidHandler(world, x, y, z);
if (tank == null) return;
try (var transaction = net.fabricmc.fabric.api.transfer.v1.transaction.Transaction.openOuter()) {
tank.insert(net.fabricmc.fabric.api.transfer.v1.fluid.FluidVariant.of(${j.BuiltInRegistries}.FLUID.${registryGet(gen)}(rl(id))), (long) amount * 81L, transaction);
transaction.commit();
}
}`,
    },
  },
  drainFluid: {
    uses: ["pos", "fluidHandler"],
    code: {
      "1.16.5": (j) => `static void drainFluid(${j.LevelAccessor} world, double x, double y, double z, double amount) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
if (entity != null) entity.getCapability(net.minecraftforge.fluids.capability.CapabilityFluidHandler.FLUID_HANDLER_CAPABILITY, null).ifPresent(tank -> tank.drain((int) amount, net.minecraftforge.fluids.capability.IFluidHandler.FluidAction.EXECUTE));
}`,
      "neoforge-1.21.5": (j) => `static void drainFluid(${j.LevelAccessor} world, double x, double y, double z, double amount) {
var tank = fluidHandler(world, x, y, z);
if (tank != null) tank.drain((int) amount, net.neoforged.neoforge.fluids.capability.IFluidHandler.FluidAction.EXECUTE);
}`,
      "neoforge-26.3": (j) => `static void drainFluid(${j.LevelAccessor} world, double x, double y, double z, double amount) {
var tank = fluidHandler(world, x, y, z);
if (tank == null || tank.getResource(0).isEmpty()) return;
try (var transaction = net.neoforged.neoforge.transfer.transaction.Transaction.openRoot()) {
tank.extract(tank.getResource(0), (int) amount, transaction);
transaction.commit();
}
}`,
      fabric: (j) => `static void drainFluid(${j.LevelAccessor} world, double x, double y, double z, double amount) {
var tank = fluidHandler(world, x, y, z);
if (tank == null) return;
try (var transaction = net.fabricmc.fabric.api.transfer.v1.transaction.Transaction.openOuter()) {
for (var view : tank) {
if (!view.isResourceBlank()) view.extract(view.getResource(), (long) amount * 81L, transaction);
break;
}
transaction.commit();
}
}`,
    },
  },
  // Sets an integer property of the block at a position when the block has it and allows the value.
  setBlockProperty: {
    uses: ["pos"],
    code: all((j) => `static void setBlockProperty(${j.LevelAccessor} world, double x, double y, double z, String name, double value) {
${j.BlockPos} pos = pos(x, y, z);
${j.BlockState} state = world.getBlockState(pos);
${j.Property}<?> property = state.getBlock().getStateDefinition().getProperty(name);
if (property instanceof ${j.IntegerProperty} && property.getPossibleValues().contains((int) value)) world.setBlock(pos, state.setValue((${j.IntegerProperty}) property, (int) value), 3);
}`),
  },
  setBlockPropertyLogic: {
    uses: ["pos"],
    code: all((j) => `static void setBlockPropertyLogic(${j.LevelAccessor} world, double x, double y, double z, String name, boolean value) {
${j.BlockPos} pos = pos(x, y, z);
${j.BlockState} state = world.getBlockState(pos);
${j.Property}<?> property = state.getBlock().getStateDefinition().getProperty(name);
if (property instanceof ${j.BooleanProperty}) world.setBlock(pos, state.setValue((${j.BooleanProperty}) property, value), 3);
}`),
  },
  // Q478: a block event whose id and parameter carry the animation's key (16 bits of its name's hash); the server
  // passes it to the block (its block entity) and, when that plays a row, to every client watching the block.
  playBlockAnimation: {
    uses: ["level", "pos"],
    code: all((j) => `static void playBlockAnimation(${j.LevelAccessor} world, double x, double y, double z, String animation) {
${j.Level} level = level(world);
if (level == null || level.isClientSide()) return;
${j.BlockPos} pos = pos(x, y, z);
int key = animation.hashCode() & 0xFFFF;
level.blockEvent(pos, level.getBlockState(pos).getBlock(), key >> 8, key & 0xFF);
}`),
  },
  // Damages a stack as a tool is damaged (unbreaking applies); when that breaks it, one is taken and the next starts undamaged.
  hurtBreak: {
    uses: ["level"],
    code: {
      "1.16.5": (j) => `static void hurtBreak(${j.ItemStack} stack, double amount) {
if (stack.hurt((int) amount, java.util.concurrent.ThreadLocalRandom.current(), null)) {
stack.shrink(1);
stack.setDamageValue(0);
}
}`,
      // 1.21.2 replaced ItemStack.hurt by hurtAndBreak, which takes the level; unbreaking needs it, so this runs on the server.
      modern: (j) => `static void hurtBreak(${j.LevelAccessor} world, ${j.ItemStack} stack, double amount) {
if (level(world) instanceof ${j.ServerLevel} level) stack.hurtAndBreak((int) amount, level, null, broken -> stack.setDamageValue(0));
}`,
    },
  },
  removeGuiSlotItem: {
    uses: ["guiSlot"],
    code: all((j) => `static void removeGuiSlotItem(${j.Entity} entity, double slot, double amount) {
if (guiSlot(entity, slot) == null) return;
guiSlot(entity, slot).remove((int) amount);
((${j.Player}) entity).containerMenu.broadcastChanges();
}`),
  },
  effectTicksLeft: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static double effectTicksLeft(${j.Entity} entity, String id) {
if (!(entity instanceof ${j.LivingEntity})) return 0;
for (net.minecraft.potion.EffectInstance active : ((${j.LivingEntity}) entity).getActiveEffects()) {
if (active.getEffect() == net.minecraftforge.registries.ForgeRegistries.POTIONS.getValue(rl(id))) return active.getDuration();
}
return 0;
}`,
      (j, gen) => `static double effectTicksLeft(${j.Entity} entity, String id) {
if (!(entity instanceof ${j.LivingEntity} living)) return 0;
return ${j.BuiltInRegistries}.MOB_EFFECT.${registryHolder(gen)}(rl(id)).map(effect -> living.getEffect(effect)).map(active -> active.getDuration()).orElse(0);
}`),
  },
  commandEntity: {
    code: legacyModern(
      (j) => `static ${j.Entity} commandEntity(com.mojang.brigadier.context.CommandContext<${j.CommandSourceStack}> context, String name) {
try {
return net.minecraft.command.arguments.EntityArgument.getEntity(context, name);
} catch (com.mojang.brigadier.exceptions.CommandSyntaxException e) {
return null;
}
}`,
      (j) => `static ${j.Entity} commandEntity(com.mojang.brigadier.context.CommandContext<${j.CommandSourceStack}> context, String name) {
try {
return net.minecraft.commands.arguments.EntityArgument.getEntity(context, name);
} catch (com.mojang.brigadier.exceptions.CommandSyntaxException e) {
return null;
}
}`),
  },
  // ---- last imported shapes ----
  // `gamerule <rule> <value>` through the server's command handler, as the MCreator block does (26.x names rules by identifier).
  setGameRule: {
    uses: ["runCommand", "level", "gameRuleId"],
    code: legacyModern(
      (j) => `static void setGameRule(${j.LevelAccessor} world, String rule, double value) {
String id = gameRuleId(world, rule);
if (id != null) runCommand(world, 0, 0, 0, "gamerule " + id + " " + (int) value);
}`,
      // Set directly: a command run from a command waits for the outer one on modern versions, so a read after it sees the old value.
      (j) => `static void setGameRule(${j.LevelAccessor} world, String rule, double value) {
if (!(level(world) instanceof ${j.ServerLevel} level)) return;
String id = gameRuleId(world, rule);
if (id == null) return;
level.getGameRules().visitGameRuleTypes(new ${j.GameRules}.GameRuleTypeVisitor() {
@Override
public void visitInteger(${j.GameRules}.Key<${j.GameRules}.IntegerValue> key, ${j.GameRules}.Type<${j.GameRules}.IntegerValue> type) {
if (key.getId().equals(id)) level.getGameRules().getRule(key).set((int) value, level.getServer());
}
});
}`,
      (j) => `static void setGameRule(${j.LevelAccessor} world, String rule, double value) {
if (!(level(world) instanceof ${j.ServerLevel} level)) return;
String id = gameRuleId(world, rule);
if (id == null) return;
level.getGameRules().availableRules().filter(r -> r.valueClass() == Integer.class && r.getIdentifier().getPath().equals(id)).findFirst()
.ifPresent(r -> level.getGameRules().set((net.minecraft.world.level.gamerules.GameRule<Integer>) r, (int) value, level.getServer()));
}`),
  },
  // The weather flag of the world data: raining now, without the fade the rain level has.
  rainingFlag: {
    uses: ["level"],
    code: legacyModern(
      (j) => `static boolean rainingFlag(${j.LevelAccessor} world) {
return world.getLevelData().isRaining();
}`,
      (j) => `static boolean rainingFlag(${j.LevelAccessor} world) {
return world.getLevelData().isRaining();
}`,
      (j) => `static boolean rainingFlag(${j.LevelAccessor} world) {
if (level(world) instanceof ${j.ServerLevel} server) return server.getWeatherData().isRaining();
return level(world) != null && level(world).isRaining();
}`),
  },
  itemActivation: {
    client: true,
    code: legacyModern(
      (j) => `static void itemActivation(${j.ItemStack} stack) {
${j.Minecraft}.getInstance().gameRenderer.displayItemActivation(stack);
}`,
      (j) => `static void itemActivation(${j.ItemStack} stack) {
${j.Minecraft}.getInstance().gameRenderer.displayItemActivation(stack);
}`,
      (j) => `static void itemActivation(${j.ItemStack} stack) {
${j.Minecraft} minecraft = ${j.Minecraft}.getInstance();
if (minecraft.player != null) minecraft.player.displayItemActivation(stack);
}`),
  },
  // Removes up to `amount` of the items of a stack's kind from a player's inventory, crafting grid and cursor included.
  clearMatching: {
    code: legacyModern(
      (j) => `static void clearMatching(${j.Entity} entity, ${j.ItemStack} stack, double amount) {
if (entity instanceof ${j.Player}) ((${j.Player}) entity).inventory.clearOrCountMatchingItems(p -> stack.getItem() == p.getItem(), (int) amount, ((${j.Player}) entity).inventoryMenu.getCraftSlots());
}`,
      (j) => `static void clearMatching(${j.Entity} entity, ${j.ItemStack} stack, double amount) {
if (entity instanceof ${j.Player} player) player.getInventory().clearOrCountMatchingItems(p -> stack.getItem() == p.getItem(), (int) amount, player.inventoryMenu.getCraftSlots());
}`,
      (j) => `static void clearMatching(${j.Entity} entity, ${j.ItemStack} stack, double amount) {
if (entity instanceof ${j.Player} player) player.getInventory().clearOrCountMatchingItems(p -> stack.getItem() == p.getItem(), false, (int) amount, player.inventoryMenu.getCraftSlots());
}`),
  },
  // Whether any slot of a player's inventory (hotbar, armor, offhand too) holds the stack's kind of item.
  hasStack: {
    code: legacyModern(
      (j) => `static boolean hasStack(${j.Entity} entity, ${j.ItemStack} stack) {
if (!(entity instanceof ${j.Player})) return false;
for (int i = 0; i < ((${j.Player}) entity).inventory.getContainerSize(); i++) {
${j.ItemStack} slot = ((${j.Player}) entity).inventory.getItem(i);
if (!slot.isEmpty() && slot.getItem() == stack.getItem()) return true;
}
return false;
}`,
      (j) => `static boolean hasStack(${j.Entity} entity, ${j.ItemStack} stack) {
if (!(entity instanceof ${j.Player} player)) return false;
for (int i = 0; i < player.getInventory().getContainerSize(); i++) {
${j.ItemStack} slot = player.getInventory().getItem(i);
if (!slot.isEmpty() && slot.getItem() == stack.getItem()) return true;
}
return false;
}`),
  },
  // How many items of the stack's kind an entity's inventory holds. 1.16.5 asks the item handler capability as MCreator does;
  // later versions count a player's inventory (other entities hold none).
  countLike: {
    code: legacyModern(
      (j) => `static double countLike(${j.Entity} entity, ${j.ItemStack} stack) {
final java.util.concurrent.atomic.AtomicReference<net.minecraftforge.items.IItemHandler> handler = new java.util.concurrent.atomic.AtomicReference<>();
entity.getCapability(net.minecraftforge.items.CapabilityItemHandler.ITEM_HANDLER_CAPABILITY, null).ifPresent(found -> handler.set(found));
double total = 0;
if (handler.get() != null) {
for (int i = 0; i < handler.get().getSlots(); i++) {
${j.ItemStack} slot = handler.get().getStackInSlot(i).copy();
if (stack.getItem() == slot.getItem()) total += slot.getCount();
}
}
return total;
}`,
      (j) => `static double countLike(${j.Entity} entity, ${j.ItemStack} stack) {
double total = 0;
if (entity instanceof ${j.Player} player) {
for (int i = 0; i < player.getInventory().getContainerSize(); i++) {
${j.ItemStack} slot = player.getInventory().getItem(i);
if (stack.getItem() == slot.getItem()) total += slot.getCount();
}
}
return total;
}`),
  },
  // Right-clicks a block as the player with an empty hand aimed nowhere, as MCreator's "use block" does.
  useBlock: {
    uses: ["pos"],
    code: legacyModern(
      (j) => `static void useBlock(${j.Entity} entity, double x, double y, double z) {
${j.BlockPos} pos = pos(x, y, z);
((${j.Player}) entity).level.getBlockState(pos).getBlock().use(entity.level.getBlockState(pos), entity.level, pos, (${j.Player}) entity, ${j.InteractionHand}.MAIN_HAND,
${j.BlockHitResult}.miss(new ${j.Vec3}(pos.getX(), pos.getY(), pos.getZ()), ${j.Direction}.UP, pos));
}`,
      (j) => `static void useBlock(${j.Entity} entity, double x, double y, double z) {
${j.BlockPos} pos = pos(x, y, z);
${j.Player} player = (${j.Player}) entity;
player.level().getBlockState(pos).useWithoutItem(player.level(), player, ${j.BlockHitResult}.miss(new ${j.Vec3}(pos.getX(), pos.getY(), pos.getZ()), ${j.Direction}.UP, pos));
}`),
  },
  dimensionLevel: {
    uses: ["rl"],
    code: legacyModern(
      (j) => `static ${j.LevelAccessor} dimensionLevel(${j.LevelAccessor} world, String id) {
if (!(world instanceof ${j.ServerLevel})) return null;
return ((${j.ServerLevel}) world).getServer().getLevel(${j.ResourceKey}.create(${j.Registry}.DIMENSION_REGISTRY, rl(id)));
}`,
      (j) => `static ${j.LevelAccessor} dimensionLevel(${j.LevelAccessor} world, String id) {
if (!(world instanceof ${j.ServerLevel} level)) return null;
return level.getServer().getLevel(${j.ResourceKey}.create(${j.Registries}.DIMENSION, rl(id)));
}`),
  },
  // ---- block inventory ----
  // 1.16.5 asks the item handler capability without a side, as MCreator procedures do; later versions read the
  // block entity's container.
  blockSlotItem: {
    uses: ["pos"],
    code: legacyModern(
      (j) => `static ${j.ItemStack} blockSlotItem(${j.LevelAccessor} world, double x, double y, double z, double slot) {
java.util.concurrent.atomic.AtomicReference<${j.ItemStack}> result = new java.util.concurrent.atomic.AtomicReference<>(${j.ItemStack}.EMPTY);
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
if (entity != null) entity.getCapability(net.minecraftforge.items.CapabilityItemHandler.ITEM_HANDLER_CAPABILITY, null).ifPresent(handler -> result.set(handler.getStackInSlot((int) slot).copy()));
return result.get();
}`,
      (j) => `static ${j.ItemStack} blockSlotItem(${j.LevelAccessor} world, double x, double y, double z, double slot) {
if (!(world.getBlockEntity(pos(x, y, z)) instanceof net.minecraft.world.Container container) || (int) slot < 0 || (int) slot >= container.getContainerSize()) return ${j.ItemStack}.EMPTY;
return container.getItem((int) slot).copy();
}`),
  },
  setBlockSlotItem: {
    uses: ["pos"],
    code: legacyModern(
      (j) => `static void setBlockSlotItem(${j.LevelAccessor} world, double x, double y, double z, double slot, ${j.ItemStack} stack) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
if (entity != null) entity.getCapability(net.minecraftforge.items.CapabilityItemHandler.ITEM_HANDLER_CAPABILITY, null).ifPresent(handler -> {
if (handler instanceof net.minecraftforge.items.IItemHandlerModifiable) ((net.minecraftforge.items.IItemHandlerModifiable) handler).setStackInSlot((int) slot, stack);
});
}`,
      (j) => `static void setBlockSlotItem(${j.LevelAccessor} world, double x, double y, double z, double slot, ${j.ItemStack} stack) {
if (world.getBlockEntity(pos(x, y, z)) instanceof net.minecraft.world.Container container && (int) slot >= 0 && (int) slot < container.getContainerSize()) container.setItem((int) slot, stack);
}`),
  },
  // Q436: insert into / extract from a block's inventory as seen from one side (the item capability on Forge and NeoForge,
  // ItemStorage.SIDED on Fabric), so the side's rules hold and any mod's inventory answers. A null side is the whole inventory.
  itemHandler: {
    uses: ["pos", "level"],
    code: {
      "1.16.5": (j) => `static net.minecraftforge.items.IItemHandler itemHandler(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side) {
${j.BlockEntity} entity = world.getBlockEntity(pos(x, y, z));
return entity == null ? null : entity.getCapability(net.minecraftforge.items.CapabilityItemHandler.ITEM_HANDLER_CAPABILITY, side).orElse(null);
}`,
      "neoforge-1.21.5": (j) => `static net.neoforged.neoforge.items.IItemHandler itemHandler(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side) {
${j.Level} level = level(world);
return level == null ? null : level.getCapability(net.neoforged.neoforge.capabilities.Capabilities.ItemHandler.BLOCK, pos(x, y, z), side);
}`,
      "neoforge-26.3": (j) => `static net.neoforged.neoforge.transfer.ResourceHandler<net.neoforged.neoforge.transfer.item.ItemResource> itemHandler(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side) {
${j.Level} level = level(world);
return level == null ? null : level.getCapability(net.neoforged.neoforge.capabilities.Capabilities.Item.BLOCK, pos(x, y, z), side);
}`,
      fabric: (j) => `static net.fabricmc.fabric.api.transfer.v1.storage.Storage<net.fabricmc.fabric.api.transfer.v1.item.ItemVariant> itemHandler(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side) {
${j.Level} level = level(world);
return level == null ? null : net.fabricmc.fabric.api.transfer.v1.item.ItemStorage.SIDED.find(level, pos(x, y, z), side);
}`,
    },
  },
  // An extract filter: empty is any item, "#tag" an item tag, else an item id (a bare id is a minecraft one).
  itemMatchesFilter: {
    uses: ["itemId", "itemInTag"],
    code: all((j) => `static boolean itemMatchesFilter(${j.ItemStack} stack, String filter) {
String wanted = filter == null ? "" : filter.trim();
if (wanted.isEmpty()) return true;
if (wanted.startsWith("#")) return itemInTag(stack, wanted.substring(1).contains(":") ? wanted.substring(1) : "minecraft:" + wanted.substring(1));
return itemId(stack).equals(wanted.contains(":") ? wanted : "minecraft:" + wanted);
}`),
  },
  // Gives back what did not fit (empty when it all did).
  insertItem: {
    uses: ["itemHandler"],
    code: {
      "1.16.5": (j) => `static ${j.ItemStack} insertItem(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side, ${j.ItemStack} stack) {
net.minecraftforge.items.IItemHandler handler = itemHandler(world, x, y, z, side);
if (handler == null || stack.isEmpty()) return stack.copy();
return net.minecraftforge.items.ItemHandlerHelper.insertItemStacked(handler, stack.copy(), false);
}`,
      "neoforge-1.21.5": (j) => `static ${j.ItemStack} insertItem(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side, ${j.ItemStack} stack) {
var handler = itemHandler(world, x, y, z, side);
if (handler == null || stack.isEmpty()) return stack.copy();
return net.neoforged.neoforge.items.ItemHandlerHelper.insertItemStacked(handler, stack.copy(), false);
}`,
      "neoforge-26.3": (j) => `static ${j.ItemStack} insertItem(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side, ${j.ItemStack} stack) {
var handler = itemHandler(world, x, y, z, side);
if (handler == null || stack.isEmpty()) return stack.copy();
return net.neoforged.neoforge.transfer.item.ItemUtil.insertItemReturnRemaining(handler, stack, false, null);
}`,
      fabric: (j) => `static ${j.ItemStack} insertItem(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side, ${j.ItemStack} stack) {
var storage = itemHandler(world, x, y, z, side);
if (storage == null || stack.isEmpty()) return stack.copy();
try (var transaction = net.fabricmc.fabric.api.transfer.v1.transaction.Transaction.openOuter()) {
long inserted = storage.insert(net.fabricmc.fabric.api.transfer.v1.item.ItemVariant.of(stack), stack.getCount(), transaction);
transaction.commit();
return stack.copyWithCount(stack.getCount() - (int) inserted);
}
}`,
    },
  },
  // Takes up to count of one item type (at most one stack) from one slot, or from the slots in order when slot is below 0.
  extractItem: {
    uses: ["itemHandler", "itemMatchesFilter"],
    code: {
      "1.16.5": (j) => `static ${j.ItemStack} extractItem(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side, double slot, String filter, double count) {
net.minecraftforge.items.IItemHandler handler = itemHandler(world, x, y, z, side);
${j.ItemStack} result = ${j.ItemStack}.EMPTY;
int left = (int) count;
if (handler == null || left <= 0) return result;
int to = slot >= 0 ? Math.min((int) slot + 1, handler.getSlots()) : handler.getSlots();
for (int i = slot >= 0 ? (int) slot : 0; i < to && left > 0; i++) {
${j.ItemStack} inSlot = handler.getStackInSlot(i);
if (inSlot.isEmpty() || !itemMatchesFilter(inSlot, filter)) continue;
if (!result.isEmpty() && !net.minecraftforge.items.ItemHandlerHelper.canItemStacksStack(result, inSlot)) continue;
if (result.isEmpty()) left = Math.min(left, inSlot.getMaxStackSize());
${j.ItemStack} taken = handler.extractItem(i, left, false);
if (taken.isEmpty()) continue;
if (result.isEmpty()) result = taken; else result.grow(taken.getCount());
left -= taken.getCount();
}
return result;
}`,
      "neoforge-1.21.5": (j) => `static ${j.ItemStack} extractItem(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side, double slot, String filter, double count) {
var handler = itemHandler(world, x, y, z, side);
${j.ItemStack} result = ${j.ItemStack}.EMPTY;
int left = (int) count;
if (handler == null || left <= 0) return result;
int to = slot >= 0 ? Math.min((int) slot + 1, handler.getSlots()) : handler.getSlots();
for (int i = slot >= 0 ? (int) slot : 0; i < to && left > 0; i++) {
${j.ItemStack} inSlot = handler.getStackInSlot(i);
if (inSlot.isEmpty() || !itemMatchesFilter(inSlot, filter)) continue;
if (!result.isEmpty() && !${j.ItemStack}.isSameItemSameComponents(result, inSlot)) continue;
if (result.isEmpty()) left = Math.min(left, inSlot.getMaxStackSize());
${j.ItemStack} taken = handler.extractItem(i, left, false);
if (taken.isEmpty()) continue;
if (result.isEmpty()) result = taken; else result.grow(taken.getCount());
left -= taken.getCount();
}
return result;
}`,
      "neoforge-26.3": (j) => `static ${j.ItemStack} extractItem(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side, double slot, String filter, double count) {
var handler = itemHandler(world, x, y, z, side);
${j.ItemStack} result = ${j.ItemStack}.EMPTY;
int left = (int) count;
if (handler == null || left <= 0) return result;
int to = slot >= 0 ? Math.min((int) slot + 1, handler.size()) : handler.size();
try (var transaction = net.neoforged.neoforge.transfer.transaction.Transaction.openRoot()) {
for (int i = slot >= 0 ? (int) slot : 0; i < to && left > 0; i++) {
var resource = handler.getResource(i);
if (resource.isEmpty() || handler.getAmountAsInt(i) <= 0 || !itemMatchesFilter(resource.toStack(1), filter)) continue;
if (!result.isEmpty() && !resource.matches(result)) continue;
if (result.isEmpty()) left = Math.min(left, resource.getMaxStackSize());
int taken = handler.extract(i, resource, left, transaction);
if (taken <= 0) continue;
result = result.isEmpty() ? resource.toStack(taken) : result.copyWithCount(result.getCount() + taken);
left -= taken;
}
transaction.commit();
}
return result;
}`,
      fabric: (j) => `static ${j.ItemStack} extractItem(${j.LevelAccessor} world, double x, double y, double z, ${j.Direction} side, double slot, String filter, double count) {
var storage = itemHandler(world, x, y, z, side);
${j.ItemStack} result = ${j.ItemStack}.EMPTY;
int left = (int) count;
if (storage == null || left <= 0) return result;
try (var transaction = net.fabricmc.fabric.api.transfer.v1.transaction.Transaction.openOuter()) {
int index = 0;
for (var view : storage) {
int at = index++;
if (slot >= 0 && at != (int) slot) continue;
if (left <= 0) break;
if (view.isResourceBlank() || view.getAmount() <= 0) continue;
var variant = view.getResource();
if (!itemMatchesFilter(variant.toStack(), filter)) continue;
if (!result.isEmpty() && !variant.matches(result)) continue;
if (result.isEmpty()) left = Math.min(left, variant.toStack(1).getMaxStackSize());
int taken = (int) view.extract(variant, left, transaction);
if (taken <= 0) continue;
result = result.isEmpty() ? variant.toStack(taken) : result.copyWithCount(result.getCount() + taken);
left -= taken;
}
transaction.commit();
}
return result;
}`,
    },
  },
};

/** Fully qualified resource id class per generation. */
function type26(gen: "modern" | "26"): string {
  return gen === "26" ? "net.minecraft.resources.Identifier" : "net.minecraft.resources.ResourceLocation";
}
