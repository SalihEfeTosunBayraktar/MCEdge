import type { Element } from "../elements/model.ts";
import { reach, shapeSettings, ROUGH, RIM, type ShapeSettings } from "../elements/featureShape.ts";
import { registryGet } from "../procedures/nbt.ts";
import { jstr, list, qualify, str } from "./java.ts";
import { modClassName, registeredValue, registryClass } from "./registries.ts";
import type { ElementContext, GenEnv, JavaSourceFile, ResourceFile } from "./typeModule.ts";

/**
 * Terrain shapes of feature elements (Q522): craters, spikes, blobs and scattered blocks.
 *
 * A feature may write one chunk around the one that generates, and a shape may be larger or sit on a border. So the
 * feature runs once in every chunk and paints only that chunk's part: it draws the shapes of all chunks in reach from a
 * random made of the world seed, their chunk and the element's id, and takes each centre's height from the generator's
 * noise column, not from a chunk. Every chunk works out the same shapes in the same order, so the parts meet. For the same
 * reason the biome is asked at the centre here and the feature is added to every biome.
 *
 * Placed anywhere else (/place feature, another feature) it puts one shape at that place.
 *
 * <Mod>Shapes paints, <Mod>ShapeMath has the curves of src/elements/featureShape.ts without a game class. Each element is a
 * registered Feature without settings of its own; 1.16.5 configures it in code, 1.21.1 and later by JSON.
 */
const REGISTRY = "TerrainShapes";
const shapesClass = (env: GenEnv) => `${env.project.mod.package}.worldgen.${modClassName(env)}Shapes`;
const tag = (id: string) => id.startsWith("#");

function salt(id: string): number {
  let h = 17;
  for (const ch of id) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return h;
}

/** The Java expression of an element's settings. */
function shapeJava(env: GenEnv, feature: Element, s: ShapeSettings): string {
  const strings = (all: string[]) => `new String[] {${all.map((v) => jstr(tag(v) ? `#${qualify(env, v.slice(1))}` : qualify(env, v))).join(", ")}}`;
  const block = (id: string) => (id ? jstr(qualify(env, id)) : "null");
  const numbers = [s.chunks, s.count, ...s.radius, ...s.height, ...s.y, s.depth, s.rim, s.flat, s.sink, s.pieces, s.rough, reach(s)];
  const biomes = list<Record<string, unknown>>(feature.restrictionBiomes).map((r) => str(r.biome)).filter(Boolean);
  return `new ${shapesClass(env)}.Shape(${jstr(s.kind)}, ${jstr(s.where)}, ${s.pointed}, ${salt(qualify(env, feature.id))}, new double[] {${numbers.join(", ")}}, ${block(s.block)}, ${block(s.rimBlock)}, ${block(s.floorBlock)}, ${strings(s.ground)}, ${strings(biomes)})`;
}

/** The context of a feature element with a shape, or undefined for one with an imported definition. */
export function shapeContext(feature: Element, env: GenEnv): ElementContext | undefined {
  const s = shapeSettings(feature);
  if (!s) return undefined;
  const id = qualify(env, feature.id);
  const placed = feature.skipPlacement !== true;
  const step = str(feature.generationStep);
  const shape = { shape: shapeJava(env, feature, s), shapeStep: step, shapePlaced: placed };
  if (env.mc === "1.16.5") return shape;
  const json = (value: unknown) => JSON.stringify(value, null, 2);
  const dir = `data/${env.modId}/worldgen`, mc26 = env.mc === "26.3";
  const files: ResourceFile[] = [
    { path: `${dir}/${mc26 ? "feature" : "configured_feature"}/${feature.id}.json`, json: json(mc26 ? { type: id } : { type: id, config: {} }) },
    // No placement: it runs once at the corner of every chunk.
    { path: `${dir}/placed_feature/${feature.id}.json`, json: json({ feature: id, placement: [] }) },
  ];
  const init: string[] = [];
  if (placed && env.loader === "neoforge") files.push({ path: `data/${env.modId}/neoforge/biome_modifier/${feature.id}.json`, json: json({ type: "neoforge:add_features", biomes: { type: "neoforge:any" }, features: id, step: step.toLowerCase() }) });
  else if (placed) {
    const key = mc26 ? "net.minecraft.resources.Identifier.parse" : "net.minecraft.resources.ResourceLocation.parse";
    init.push(`net.fabricmc.fabric.api.biome.v1.BiomeModifications.addFeature(net.fabricmc.fabric.api.biome.v1.BiomeSelectors.all(), net.minecraft.world.level.levelgen.GenerationStep.Decoration.${step}, net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.PLACED_FEATURE, ${key}(${jstr(id)})));`);
  }
  return { ...shape, files, init };
}

/** 1.16.5 generation steps; fluid springs were part of vegetal decoration there. */
const legacyStep = (step: string) => (step === "FLUID_SPRINGS" ? "VEGETAL_DECORATION" : step);

export function shapeRuntime(contexts: ElementContext[], env: GenEnv): { sources: JavaSourceFile[]; init: string[] } {
  const shapes = contexts.filter((c) => c.shape);
  if (!shapes.length) return { sources: [], init: [] };
  const legacy = env.mc === "1.16.5", mc26 = env.mc === "26.3";
  const S = shapesClass(env);
  const reg = registryClass(env, {
    name: REGISTRY,
    ...(legacy
      ? { valueType: "net.minecraft.world.gen.feature.Feature<net.minecraft.world.gen.feature.NoFeatureConfig>", registryType: "net.minecraft.world.gen.feature.Feature<?>", forge: "net.minecraftforge.registries.ForgeRegistries.FEATURES" }
      : mc26
        ? { valueType: "com.mojang.serialization.MapCodec<? extends net.minecraft.world.level.levelgen.feature.Feature>", key: "FEATURE_TYPE" }
        : { valueType: "net.minecraft.world.level.levelgen.feature.Feature<net.minecraft.world.level.levelgen.feature.configurations.NoneFeatureConfiguration>", registryType: "net.minecraft.world.level.levelgen.feature.Feature<?>", key: "FEATURE" }),
    entries: shapes.map((c) => ({ constant: String(c.constant), id: String(c.id), factory: `new ${S}.Shaped(${c.shape})${mc26 ? ".codec()" : ""}` })),
  });
  const init = [reg.init];
  if (legacy) {
    init.push(`modBus.addListener((net.minecraftforge.fml.event.lifecycle.FMLCommonSetupEvent event) -> event.enqueueWork(() -> {
${shapes.map((c) => `            net.minecraft.util.registry.Registry.register(net.minecraft.util.registry.WorldGenRegistries.CONFIGURED_FEATURE, new net.minecraft.util.ResourceLocation(${jstr(qualify(env, String(c.id)))}), ${registeredValue(env, REGISTRY, String(c.constant))}.configured(net.minecraft.world.gen.feature.IFeatureConfig.NONE));`).join("\n")}
        }));`);
    const placed = shapes.filter((c) => c.shapePlaced);
    if (placed.length) init.push(`net.minecraftforge.common.MinecraftForge.EVENT_BUS.addListener((net.minecraftforge.event.world.BiomeLoadingEvent event) -> {
${placed.map((c) => `            event.getGeneration().addFeature(net.minecraft.world.gen.GenerationStage.Decoration.${legacyStep(String(c.shapeStep))}, net.minecraft.util.registry.WorldGenRegistries.CONFIGURED_FEATURE.get(new net.minecraft.util.ResourceLocation(${jstr(qualify(env, String(c.id)))})));`).join("\n")}
        });`);
  }
  return { sources: [reg.source, mathSource(env), paintSource(env)], init };
}

const path = (env: GenEnv, cls: string) => `${env.project.mod.package.replaceAll(".", "/")}/worldgen/${cls}.java`;

function mathSource(env: GenEnv): JavaSourceFile {
  const cls = `${modClassName(env)}ShapeMath`;
  return {
    path: path(env, cls),
    code: `package ${env.project.mod.package}.worldgen;

/** Generated by MCEdge: the curves of the terrain shapes (Q522), as the editor draws them (src/elements/featureShape.ts). */
public final class ${cls} {
    private ${cls}() {}

    /** The random of a chunk's shapes: the same whichever chunk asks. */
    public static java.util.Random random(long seed, int chunkX, int chunkZ, int salt) {
        long h = seed ^ salt * 0x9E3779B97F4A7C15L;
        h = (h ^ chunkX * 0xBF58476D1CE4E5B9L) * 0x94D049BB133111EBL;
        h ^= h >>> 31;
        h = (h ^ chunkZ * 0x9E3779B97F4A7C15L) * 0xBF58476D1CE4E5B9L;
        return new java.util.Random(h ^ h >>> 29);
    }

    /** 0 to 1 for a column, the same every time. */
    public static double grain(int x, int z) {
        long h = (x * 0x9E3779B97F4A7C15L ^ z * 0xBF58476D1CE4E5B9L) * 0x94D049BB133111EBL;
        return (h >>> 40) / (double) (1L << 24);
    }

    /** How far the outline goes at an angle, against the radius. */
    public static double outline(double angle, double rough, double p0, double p1, double p2) {
        return 1 + ${ROUGH} * rough * (0.5 * Math.sin(2 * angle + p0) + 0.3 * Math.sin(3 * angle + p1) + 0.2 * Math.sin(5 * angle + p2));
    }

    /** Where a crater of this radius ends. */
    public static double craterEnd(double radius) {
        return radius * ${RIM} + 1;
    }

    /** How many blocks a crater moves the ground at a distance: down inside, up at the rim. */
    public static double crater(double distance, double radius, double depth, double rim) {
        double t = distance / radius;
        if (t <= 1) return -depth + (depth + rim) * t * t;
        double end = craterEnd(radius);
        if (distance >= end) return 0;
        double k = 1 - (distance - radius) / (end - radius);
        return rim * k * k;
    }

    /** A spike's height at a distance; jitter breaks a flat top. */
    public static double spike(double distance, double radius, double height, boolean pointed, double jitter) {
        if (distance > radius) return 0;
        return pointed ? height * Math.pow(1 - distance / radius, 1.3) : height - 2 * jitter;
    }

    /** Half a blob's thickness at a distance. */
    public static double blob(double distance, double radius, double half) {
        return distance > radius ? 0 : half * Math.sqrt(1 - distance / radius * (distance / radius));
    }
}
`,
  };
}

function paintSource(env: GenEnv): JavaSourceFile {
  const cls = `${modClassName(env)}Shapes`, M = `${modClassName(env)}ShapeMath`;
  const legacy = env.mc === "1.16.5", mc26 = env.mc === "26.3", old = env.mc === "1.21.1";
  const n = legacy
    ? { Level: "net.minecraft.world.ISeedReader", Gen: "net.minecraft.world.gen.ChunkGenerator", State: "net.minecraft.block.BlockState", Block: "net.minecraft.block.Block", Blocks: "net.minecraft.block.Blocks", Pos: "net.minecraft.util.math.BlockPos", Mutable: "net.minecraft.util.math.BlockPos.Mutable", Id: "net.minecraft.util.ResourceLocation", Tags: "net.minecraft.tags.BlockTags", Region: "net.minecraft.world.gen.WorldGenRegion", Biome: "net.minecraft.world.biome.Biome" }
    : { Level: "net.minecraft.world.level.WorldGenLevel", Gen: "net.minecraft.world.level.chunk.ChunkGenerator", State: "net.minecraft.world.level.block.state.BlockState", Block: "net.minecraft.world.level.block.Block", Blocks: "net.minecraft.world.level.block.Blocks", Pos: "net.minecraft.core.BlockPos", Mutable: "net.minecraft.core.BlockPos.MutableBlockPos", Id: `net.minecraft.resources.${mc26 ? "Identifier" : "ResourceLocation"}`, Tags: "net.minecraft.tags.BlockTags", Region: "net.minecraft.server.level.WorldGenRegion", Biome: "net.minecraft.core.Holder<net.minecraft.world.level.biome.Biome>" };
  const min = legacy ? "0" : old ? "level.getMinBuildHeight()" : "level.getMinY()";
  const max = legacy ? "level.getMaxBuildHeight() - 1" : old ? "level.getMaxBuildHeight() - 1" : "level.getMaxY()";
  const heightmap = legacy ? "net.minecraft.world.gen.Heightmap.Type.WORLD_SURFACE" : "net.minecraft.world.level.levelgen.Heightmap.Types.WORLD_SURFACE";
  const key = (reg: string, id: string) => `net.minecraft.${reg === "tag" ? "tags.TagKey" : "resources.ResourceKey"}.create(net.minecraft.core.registries.Registries.${id}, `;
  const shaped = legacy
    ? `    /** The feature of one element. */
    public static final class Shaped extends net.minecraft.world.gen.feature.Feature<net.minecraft.world.gen.feature.NoFeatureConfig> {
        private final Shape shape;

        public Shaped(Shape shape) {
            super(net.minecraft.world.gen.feature.NoFeatureConfig.CODEC);
            this.shape = shape;
        }

        @Override
        public boolean place(${n.Level} level, ${n.Gen} generator, java.util.Random random, ${n.Pos} origin, net.minecraft.world.gen.feature.NoFeatureConfig config) {
            return ${cls}.place(shape, level, generator, origin);
        }
    }`
    : mc26
      ? `    /** The feature of one element. */
    public static final class Shaped implements net.minecraft.world.level.levelgen.feature.Feature {
        private final Shape shape;
        private final com.mojang.serialization.MapCodec<Shaped> codec = com.mojang.serialization.MapCodec.unit(this);

        public Shaped(Shape shape) {
            this.shape = shape;
        }

        @Override
        public com.mojang.serialization.MapCodec<Shaped> codec() {
            return codec;
        }

        @Override
        public boolean place(${n.Level} level, ${n.Gen} generator, net.minecraft.util.RandomSource random, ${n.Pos} origin) {
            return ${cls}.place(shape, level, generator, origin);
        }
    }`
      : `    /** The feature of one element. */
    public static final class Shaped extends net.minecraft.world.level.levelgen.feature.Feature<net.minecraft.world.level.levelgen.feature.configurations.NoneFeatureConfiguration> {
        private final Shape shape;

        public Shaped(Shape shape) {
            super(net.minecraft.world.level.levelgen.feature.configurations.NoneFeatureConfiguration.CODEC);
            this.shape = shape;
        }

        @Override
        public boolean place(net.minecraft.world.level.levelgen.feature.FeaturePlaceContext<net.minecraft.world.level.levelgen.feature.configurations.NoneFeatureConfiguration> context) {
            return ${cls}.place(shape, context.level(), context.chunkGenerator(), context.origin());
        }
    }`;
  const code = `package ${env.project.mod.package}.worldgen;

/**
 * Generated by MCEdge: paints the terrain shapes of feature elements (Q522). In world generation each chunk paints its own
 * part of every shape in reach; ${M} has the curves.
 */
public final class ${cls} {
    private ${cls}() {}

    /** The settings of one element. */
    public static final class Shape {
        final boolean crater, spike, blob, seaFloor, underground, pointed;
        final int salt, chunks, count, pieces;
        final double radiusMin, radiusMax, heightMin, heightMax, yMin, yMax, depth, rim, flat, sink, rough, reach;
        final String block, rimBlock, floorBlock;
        final String[] ground, biomes;

        public Shape(String kind, String where, boolean pointed, int salt, double[] n, String block, String rimBlock, String floorBlock, String[] ground, String[] biomes) {
            crater = kind.equals("crater");
            spike = kind.equals("spike");
            blob = kind.equals("blob");
            seaFloor = where.equals("sea_floor");
            underground = where.equals("underground");
            this.pointed = pointed;
            this.salt = salt;
            chunks = (int) n[0];
            count = (int) n[1];
            radiusMin = n[2];
            radiusMax = n[3];
            heightMin = n[4];
            heightMax = n[5];
            yMin = n[6];
            yMax = n[7];
            depth = n[8];
            rim = n[9];
            flat = n[10];
            sink = n[11];
            pieces = (int) n[12];
            rough = n[13];
            reach = n[14];
            this.block = block;
            this.rimBlock = rimBlock;
            this.floorBlock = floorBlock;
            this.ground = ground;
            this.biomes = biomes;
        }
    }

    /** One shape: where it is and how large. Always drawn with the same number of steps. */
    private static final class Spot {
        final int x, z;
        final double radius, height, p0, p1, p2, share;
        final long seed;
        /** The block its centre stands on. */
        int y;

        Spot(Shape s, java.util.Random random, int x, int z) {
            this.x = x;
            this.z = z;
            radius = s.radiusMin + random.nextDouble() * (s.radiusMax - s.radiusMin);
            height = s.heightMin + random.nextInt((int) (s.heightMax - s.heightMin) + 1);
            p0 = random.nextDouble() * Math.PI * 2;
            p1 = random.nextDouble() * Math.PI * 2;
            p2 = random.nextDouble() * Math.PI * 2;
            share = random.nextDouble();
            seed = random.nextLong();
        }
    }

${shaped}

    private static final int NONE = Integer.MIN_VALUE;

    static boolean place(Shape s, ${n.Level} level, ${n.Gen} generator, ${n.Pos} origin) {
        int chunkX = origin.getX() >> 4, chunkZ = origin.getZ() >> 4;
        if ((origin.getX() & 15) != 0 || (origin.getZ() & 15) != 0 || origin.getY() > ${min}) {
            // Asked for at a place: one shape there, on the block below; in world generation one chunk around is writable.
            Spot spot = new Spot(s, ${M}.random(level.getSeed(), origin.getX(), origin.getZ(), s.salt), origin.getX(), origin.getZ());
            spot.y = origin.getY() - (s.underground ? 0 : 1);
            int room = level instanceof ${n.Region} ? 16 : 256;
            return paint(s, spot, level, (chunkX << 4) - room, (chunkZ << 4) - room, (chunkX << 4) + 15 + room, (chunkZ << 4) + 15 + room, null);
        }
        if (s.biomes.length > 0) {
            boolean here = false;
            for (${n.Biome} biome : generator.getBiomeSource().possibleBiomes()) here |= inBiomes(s, level, biome);
            if (!here) return false;
        }
        int x0 = chunkX << 4, z0 = chunkZ << 4;
        int reach = (int) Math.ceil(s.reach / 16);
        boolean painted = false;
        boolean[] own = new boolean[256];
        for (int cx = chunkX - reach; cx <= chunkX + reach; cx++) for (int cz = chunkZ - reach; cz <= chunkZ + reach; cz++) {
            java.util.Random random = ${M}.random(level.getSeed(), cx, cz, s.salt);
            if (random.nextInt(s.chunks) != 0) continue;
            for (int i = 0; i < s.count; i++) {
                Spot spot = new Spot(s, random, (cx << 4) + random.nextInt(16), (cz << 4) + random.nextInt(16));
                if (spot.x + s.reach < x0 || spot.x - s.reach > x0 + 15 || spot.z + s.reach < z0 || spot.z - s.reach > z0 + 15) continue;
                if (s.underground) {
                    int low = (int) Math.max(s.yMin, ${min}), high = (int) Math.min(s.yMax, ${max});
                    if (high < low) continue;
                    spot.y = low + (int) (spot.share * (high - low + 1));
                } else {
                    int[] centre = column(level, generator, spot.x, spot.z);
                    spot.y = centre[0];
                    if (spot.y == NONE || spot.y < s.yMin || spot.y > s.yMax || centre[1] != 0 && !s.seaFloor) continue;
                }
                if (s.biomes.length > 0 && !inBiomes(s, level, level.getUncachedNoiseBiome(spot.x >> 2, spot.y >> 2, spot.z >> 2))) continue;
                painted |= paint(s, spot, level, x0, z0, x0 + 15, z0 + 15, own);
            }
        }
        return painted;
    }

    /** Paints what falls between two corners; true when it set a block. own: the chunk's columns this feature has changed, where the next shape may go on. */
    private static boolean paint(Shape s, Spot spot, ${n.Level} level, int x0, int z0, int x1, int z1, boolean[] own) {
        ${n.Mutable} pos = new ${n.Mutable}();
        ${n.State} block = state(s.block);
        // What a spike or blob stands on is asked once, in the middle; a crater asks each column.
        if (!s.crater && !s.underground && (s.spike || s.blob) && s.ground.length > 0) {
            int y = ground(level, pos, spot.x, spot.z, spot.y);
            if (y == NONE) return false;
            ${n.State} centre = level.getBlockState(pos.set(spot.x, y, spot.z));
            // A neighbour chunk may have painted the middle already: its own blocks above the ground, or in it when it is sunk whole.
            boolean sunk = s.blob && 2 * Math.max(0.5, spot.radius * s.flat) * (1 - s.sink) < 0.5;
            boolean started = block != null && centre.getBlock() == block.getBlock() && (y > spot.y || sunk);
            if (!started && !allowed(s, centre)) return false;
        }
        if (!s.crater && block == null) return false;
        boolean painted = false;
        if (!s.crater && !s.spike && !s.blob) {
            java.util.Random random = new java.util.Random(spot.seed);
            for (int i = 0; i < s.pieces; i++) {
                double angle = random.nextDouble() * Math.PI * 2, away = Math.sqrt(random.nextDouble()) * spot.radius;
                int height = (int) s.heightMin + random.nextInt((int) (s.heightMax - s.heightMin) + 1);
                int x = spot.x + (int) Math.round(Math.cos(angle) * away), z = spot.z + (int) Math.round(Math.sin(angle) * away);
                if (x < x0 || x > x1 || z < z0 || z > z1) continue;
                int y = ground(level, pos, x, z, spot.y);
                if (y == NONE || !owned(own, x, z) && !allowed(s, level.getBlockState(pos.set(x, y, z))) || !s.seaFloor && !level.getFluidState(pos.set(x, y + 1, z)).isEmpty()) continue;
                for (int up = 1; up <= height; up++) painted |= set(level, pos.set(x, y + up, z), block);
                if (own != null) own[(x & 15) << 4 | z & 15] = true;
            }
            return painted;
        }
        int reach = (int) Math.ceil(s.reach);
        for (int x = Math.max(x0, spot.x - reach); x <= Math.min(x1, spot.x + reach); x++) for (int z = Math.max(z0, spot.z - reach); z <= Math.min(z1, spot.z + reach); z++) {
            double dx = x - spot.x, dz = z - spot.z;
            double distance = Math.sqrt(dx * dx + dz * dz) / ${M}.outline(Math.atan2(dz, dx), s.rough, spot.p0, spot.p1, spot.p2);
            if (s.crater) {
                if (distance < ${M}.craterEnd(spot.radius)) {
                    boolean changed = crater(s, spot, level, pos, x, z, distance, owned(own, x, z));
                    if (changed && own != null) own[(x & 15) << 4 | z & 15] = true;
                    painted |= changed;
                }
                continue;
            }
            if (distance > spot.radius) continue;
            if (s.spike) {
                int top = spot.y + (int) Math.round(${M}.spike(distance, spot.radius, spot.height, s.pointed, ${M}.grain(x, z)));
                int y = top > spot.y ? ground(level, pos, x, z, spot.y) : NONE;
                if (y == NONE) continue;
                // Down a slope it goes on for a while, not to the bottom of a cliff.
                for (y = Math.max(y + 1, spot.y - 24); y <= top; y++) painted |= set(level, pos.set(x, y, z), block);
                continue;
            }
            double half = Math.max(0.5, spot.radius * s.flat);
            double middle = s.underground ? spot.y : spot.y + 0.5 + half * (1 - 2 * s.sink);
            double thick = ${M}.blob(distance, spot.radius, half);
            for (int y = (int) Math.ceil(middle - thick); y <= middle + thick; y++) {
                if (s.underground) {
                    ${n.State} old = level.getBlockState(pos.set(x, y, z));
                    if (!solid(level, pos, old) || !allowed(s, old)) continue;
                }
                painted |= set(level, pos.set(x, y, z), block);
            }
        }
        return painted;
    }

    /** One column of a crater: its ground goes down or up, with its own blocks on top unless others are given. */
    private static boolean crater(Shape s, Spot spot, ${n.Level} level, ${n.Mutable} pos, int x, int z, double distance, boolean owned) {
        int ground = ground(level, pos, x, z, spot.y);
        if (ground == NONE) return false;
        ${n.State} top = level.getBlockState(pos.set(x, ground, z));
        if (!owned && !allowed(s, top)) return false;
        double size = spot.radius / s.radiusMax;
        int move = (int) Math.round(${M}.crater(distance, spot.radius, Math.max(1, s.depth * size), s.rim * size));
        ${n.State} floor = state(s.floorBlock), rim = state(s.rimBlock);
        if (move == 0) return floor != null && distance <= spot.radius && set(level, pos.set(x, ground, z), floor);
        ${n.State} under = level.getBlockState(pos.set(x, ground - 1, z));
        if (!solid(level, pos, under) || hard(level, pos, under)) under = top;
        ${n.State} above = level.getBlockState(pos.set(x, ground + 1, z));
        ${n.State} fill = above.getFluidState().isEmpty() ? ${n.Blocks}.AIR.defaultBlockState() : above.getFluidState().createLegacyBlock();
        // Plants, trunks and leaves that stood here.
        for (int y = ground + 1; y <= ground + 40; y++) {
            ${n.State} plant = level.getBlockState(pos.set(x, y, z));
            if (plant.isAir()) break;
            if (plant.getFluidState().isEmpty()) set(level, pos, fill);
        }
        if (move > 0) {
            for (int y = ground; y < ground + move; y++) set(level, pos.set(x, y, z), rim != null ? rim : under);
            return set(level, pos.set(x, ground + move, z), rim != null ? rim : top);
        }
        int bottom = Math.max(ground + move, ${min} + 1);
        for (int y = ground; y >= bottom; y--) if (hard(level, pos.set(x, y, z), level.getBlockState(pos))) bottom = y + 1;
        if (bottom > ground) return false;
        for (int y = ground; y > bottom; y--) dig(level, pos, x, y, z, fill);
        if (floor == null) for (int y = bottom - 1; y > bottom - 3 && y > ${min}; y--) {
            ${n.State} old = level.getBlockState(pos.set(x, y, z));
            if (solid(level, pos, old) && !hard(level, pos, old)) set(level, pos, under);
        }
        return set(level, pos.set(x, bottom, z), floor != null ? floor : top);
    }

    /** Opens a block; a fluid beside it starts to flow when the chunk is done. */
    private static void dig(${n.Level} level, ${n.Mutable} pos, int x, int y, int z, ${n.State} fill) {
        set(level, pos.set(x, y, z), fill);
        if (!fill.isAir()) return;
        for (int side = 0; side < 4; side++) {
            int nx = x + (side == 0 ? 1 : side == 1 ? -1 : 0), nz = z + (side == 2 ? 1 : side == 3 ? -1 : 0);
            if (nx >> 4 == x >> 4 && nz >> 4 == z >> 4 && !level.getFluidState(pos.set(nx, y, nz)).isEmpty()) level.getChunk(nx >> 4, nz >> 4).${mc26 ? "markPosForPostProcessing" : "markPosForPostprocessing"}(pos${mc26 ? ".immutable()" : ""});
        }
    }

    private static boolean set(${n.Level} level, ${n.Pos} pos, ${n.State} state) {
        if (pos.getY() < ${min} || pos.getY() > ${max} || hard(level, pos, level.getBlockState(pos))) return false;
        return level.setBlock(pos, state, 2);
    }

    /** Bedrock and the like. */
    private static boolean hard(${n.Level} level, ${n.Pos} pos, ${n.State} state) {
        return !state.isAir() && state.getFluidState().isEmpty() && state.getDestroySpeed(level, pos) < 0;
    }

    /** Ground: not air, a fluid, a plant or a tree. */
    private static boolean solid(${n.Level} level, ${n.Pos} pos, ${n.State} state) {
        return !state.isAir() && state.getFluidState().isEmpty() && !state.getCollisionShape(level, pos).isEmpty() && !state.is(${n.Tags}.LEAVES) && !state.is(${n.Tags}.LOGS);
    }

    /** The ground of a column in the world; under a ceiling the one near a height. */
    private static int ground(${n.Level} level, ${n.Mutable} pos, int x, int z, int near) {
        int y = level.getHeight(${heightmap}, x, z) - 1;
        if (level.dimensionType().hasCeiling()) {
            y = Math.min(y, near + 24);
            while (y > near - 24 && solid(level, pos.set(x, y, z), level.getBlockState(pos))) y--;
        }
        for (int end = Math.max(${min}, y - 160); y >= end; y--) if (solid(level, pos.set(x, y, z), level.getBlockState(pos))) return y;
        return NONE;
    }

    private static final java.util.Map<${n.Gen}, java.util.Map<Long, int[]>> COLUMNS = new java.util.WeakHashMap<>();

    /** The ground at a place as the generator makes it, whether its chunk exists or not: its height, and 1 under water. */
    private static int[] column(${n.Level} level, ${n.Gen} generator, int x, int z) {
        long key = (long) x << 32 | z & 0xFFFFFFFFL;
        java.util.Map<Long, int[]> known;
        synchronized (COLUMNS) {
            known = COLUMNS.computeIfAbsent(generator, g -> java.util.Collections.synchronizedMap(new java.util.LinkedHashMap<Long, int[]>(256, 0.75F, true) {
                @Override
                protected boolean removeEldestEntry(java.util.Map.Entry<Long, int[]> eldest) {
                    return size() > 2048;
                }
            }));
        }
        int[] found = known.get(key);
        if (found == null) known.put(key, found = measure(level, generator, x, z));
        return found;
    }

    private static int[] measure(${n.Level} level, ${n.Gen} generator, int x, int z) {
        ${legacy ? `net.minecraft.world.IBlockReader column = generator.getBaseColumn(x, z);
        ${n.Mutable} pos = new ${n.Mutable}();` : `net.minecraft.world.level.NoiseColumn column = generator.getBaseColumn(x, z, level, level.getLevel().getChunkSource().randomState());`}
        // Under a ceiling: past the roof first.
        int step = level.dimensionType().hasCeiling() ? 0 : 2;
        boolean wet = false;
        for (int y = ${max}; y >= ${min}; y--) {
            ${n.State} state = ${legacy ? "column.getBlockState(pos.set(x, y, z))" : "column.getBlock(y)"};
            boolean rock = !state.isAir() && state.getFluidState().isEmpty();
            if (step == 2 && rock) return new int[] {y, wet ? 1 : 0};
            if (step == 0 && rock || step == 1 && !rock) step++;
            wet = !state.isAir() && !rock;
        }
        return new int[] {NONE, 0};
    }

    private static boolean owned(boolean[] own, int x, int z) {
        return own != null && own[(x & 15) << 4 | z & 15];
    }

    /** The blocks it may stand on. */
    private static boolean allowed(Shape s, ${n.State} state) {
        if (s.ground.length == 0) return true;
        String id = String.valueOf(${legacy ? "net.minecraftforge.registries.ForgeRegistries.BLOCKS.getKey(state.getBlock())" : "net.minecraft.core.registries.BuiltInRegistries.BLOCK.getKey(state.getBlock())"});
        for (String ground : s.ground) {
            if (ground.startsWith("#") ? ${legacy ? `state.getBlock().getTags().contains(new ${n.Id}(ground.substring(1)))` : `state.is(${key("tag", "BLOCK")}${n.Id}.parse(ground.substring(1))))`} : id.equals(ground)) return true;
        }
        return false;
    }

    private static boolean inBiomes(Shape s, ${n.Level} level, ${n.Biome} biome) {
${legacy ? `        String id = String.valueOf(level.registryAccess().registryOrThrow(net.minecraft.util.registry.Registry.BIOME_REGISTRY).getKey(biome));
        // 1.16.5 has no biome tags: those of the three vanilla dimensions are told by category, others hold nothing.
        ${n.Biome}.Category category = biome.getBiomeCategory();
        boolean nether = category == ${n.Biome}.Category.NETHER, end = category == ${n.Biome}.Category.THEEND;
        for (String wanted : s.biomes) {
            if (wanted.equals(id) || wanted.equals("#minecraft:is_nether") && nether || wanted.equals("#minecraft:is_end") && end
                    || wanted.equals("#minecraft:is_overworld") && !nether && !end && category != ${n.Biome}.Category.NONE) return true;
        }` : `        for (String wanted : s.biomes) {
            if (wanted.startsWith("#") ? biome.is(${key("tag", "BIOME")}${n.Id}.parse(wanted.substring(1)))) : biome.is(${key("key", "BIOME")}${n.Id}.parse(wanted)))) return true;
        }`}
        return false;
    }

    private static final java.util.Map<String, java.util.Optional<${n.State}>> STATES = new java.util.concurrent.ConcurrentHashMap<>();

    /** The default state of a block id; null for none or one the game does not have. */
    private static ${n.State} state(String id) {
        if (id == null) return null;
        return STATES.computeIfAbsent(id, name -> {
            ${n.Block} block = ${legacy ? `net.minecraftforge.registries.ForgeRegistries.BLOCKS.getValue(new ${n.Id}(name))` : `net.minecraft.core.registries.BuiltInRegistries.BLOCK.${registryGet(env.mc)}(${n.Id}.parse(name))`};
            return block == null || block == ${n.Blocks}.AIR ? java.util.Optional.empty() : java.util.Optional.of(block.defaultBlockState());
        }).orElse(null);
    }
}
`;
  return { path: path(env, cls), code };
}
