import type { Element } from "../elements/model.ts";
import { blockExpr, idExpr, pascal, qualify, str, tooltipMethod, vanillaTab1165, withId, overrideModels } from "./java.ts";
import { buildWarning, procedureCall, procedureReturnType } from "./procedures.ts";
import { registeredValue, registryClass } from "./registries.ts";
import { tooltipProcedureMember } from "./tooltips.ts";
import type { ElementContext, GenEnv, JavaSourceFile, ResourceFile } from "./typeModule.ts";
import { registryGet } from "../procedures/nbt.ts";

/**
 * Dimension portals (Q309): a portal block lit inside a rectangular frame of the element's frame block (inner size 2x3
 * up to 21x21, standing along X or Z) by the igniter item. An entity standing in the portal travels to the dimension,
 * or from it back to the overworld, scaled by the coordinate scale; it arrives in the nearest portal of this dimension
 * within 16 blocks, else in a new 2x3 portal built around it with a platform of the frame block.
 *
 * 1.21.5 and 26.x use the game's Portal interface (portal time, nausea, cooldown) with MCEdge's frame search and exit
 * placement. Forge 1.16.5 has no portal API for mods: the block counts the ticks an entity stands in it (the player
 * portal wait time, 80 ticks in survival) and moves it with an ITeleporter; the game's portal cooldown keeps it from
 * travelling straight back.
 */

const BLOCKS = "PortalBlocks";
const ITEMS = "Igniters";
/** Search radius (blocks) for an existing portal around the arrival point. */
const SEARCH_RADIUS = 16;
/** Largest inner frame size, the vanilla nether portal limit. */
const MAX_SIZE = 21;
/** Defaults of the igniter uses and use sound fields: as flint and steel. */
const IGNITER_USES = 64;
const IGNITER_SOUND = "minecraft:item.flintandsteel.use";
/** Name suffix of a portal block in the base language. */
const PORTAL_NAME_SUFFIX = " Portal";

const portalId = (dim: Element) => `${dim.id}_portal`;
const blockClass = (dim: Element) => `${pascal(String(dim.id))}PortalBlock`;
const igniterClass = (dim: Element) => `${pascal(String(dim.id))}Igniter`;
const constant = (id: string) => id.toUpperCase();

/** Whether the element gets a portal, and an igniter; a portal without a frame block is reported and left out. */
export function portalParts(env: GenEnv, dim: Element): { portal: boolean; igniter: boolean } {
  if (dim.enablePortal !== true) return { portal: false, igniter: false };
  if (!str(dim.portalFrame)) {
    buildWarning(env, `dimension/${dim.id}: the portal has no frame block and is not generated`);
    return { portal: false, igniter: false };
  }
  return { portal: true, igniter: dim.enableIgniter === true };
}

/** The portal block value, registered by the portal registry class. */
export const portalBlockValue = (env: GenEnv, dim: Element) => registeredValue(env, BLOCKS, constant(portalId(dim)));
/** Uses of the igniter: the field, at least 1. */
const igniterUses = (dim: Element) => Math.max(1, Math.floor(Number(dim.igniterUses ?? IGNITER_USES)) || IGNITER_USES);

const igniterValue = (env: GenEnv, dim: Element) => registeredValue(env, ITEMS, constant(String(dim.id)));

/** Element context of the portal and igniter: models, textures, names, creative tabs and client render layer. */
export function portalContext(env: GenEnv, dim: Element): Partial<ElementContext> {
  const { portal, igniter } = portalParts(env, dim);
  if (!portal) return { tabItems: [] };
  const id = portalId(dim);
  const ns = env.modId;
  const json = (v: unknown) => JSON.stringify(v, null, 2);
  const renderType = env.mc.startsWith("1.21") && env.loader === "neoforge" ? { render_type: "minecraft:translucent" } : {};
  const files: ResourceFile[] = [
    { path: `assets/${ns}/blockstates/${id}.json`, json: json({ variants: { "axis=x": { model: `${ns}:block/${id}_ns` }, "axis=z": { model: `${ns}:block/${id}_ew` } } }) },
    ...["ns", "ew"].map((side) => ({ path: `assets/${ns}/models/block/${id}_${side}.json`, json: json({ parent: `minecraft:block/nether_portal_${side}`, ...renderType, textures: { particle: `${ns}:block/${id}`, portal: `${ns}:block/${id}` } }) })),
  ];
  const textures: NonNullable<ElementContext["textures"]> = [];
  if (str(dim.portalTexture)) textures.push({ from: str(dim.portalTexture), to: `block/${id}` });
  const setup: string[] = [];
  const blockRef = portalBlockValue(env, dim);
  if (env.mc === "1.16.5") setup.push(`net.minecraft.client.renderer.RenderTypeLookup.setRenderLayer(${blockRef}, net.minecraft.client.renderer.RenderType.translucent());`);
  else if (env.mc.startsWith("1.21") && env.loader === "fabric") setup.push(`net.fabricmc.fabric.api.blockrenderlayer.v1.BlockRenderLayerMap.INSTANCE.putBlock(${blockRef}, net.minecraft.client.renderer.RenderType.translucent());`);
  const lang: Record<string, string> = { [`block.${ns}.${id}`]: `${dim.title || pascal(String(dim.id))}${PORTAL_NAME_SUFFIX}` };
  if (igniter) {
    const item = String(dim.id);
    files.push({ path: `assets/${ns}/models/item/${item}.json`, json: json({ parent: "minecraft:item/generated", textures: { layer0: `${ns}:item/${item}` } }) });
    if (!overrideModels(env)) files.push({ path: `assets/${ns}/items/${item}.json`, json: json({ model: { type: "minecraft:model", model: `${ns}:item/${item}` } }) });
    if (str(dim.texture)) textures.push({ from: str(dim.texture), to: `item/${item}` });
  }
  return { files, textures, lang, client: { setup }, tabItems: igniter ? [igniterValue(env, dim)] : [] };
}

/** Registry classes, block and igniter classes of every dimension with a portal. */
export function portalRuntime(env: GenEnv, dims: Element[]): { sources: JavaSourceFile[]; init: string[] } {
  const withPortal = dims.filter((d) => portalParts(env, d).portal);
  if (!withPortal.length) return { sources: [], init: [] };
  const pkg = env.project.mod.package;
  const legacy = env.mc === "1.16.5";
  const mc26 = env.mc === "26.3";
  const key = (registry: string, id: string) => `net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.${registry}, ${idExpr(env, `${env.modId}:${id}`)})`;
  const blocks = registryClass(env, {
    name: BLOCKS,
    valueType: legacy ? "net.minecraft.block.Block" : "net.minecraft.world.level.block.Block",
    forge: "net.minecraftforge.registries.ForgeRegistries.BLOCKS",
    key: "BLOCK",
    entries: withPortal.map((dim) => {
      const light = Math.max(0, Math.min(15, Number(dim.portalLuminance) || 0));
      const ticks = str(dim.onPortalTickUpdate) ? ".randomTicks()" : "";
      const props = legacy
        ? `net.minecraft.block.AbstractBlock.Properties.of(net.minecraft.block.material.Material.PORTAL).noCollission().strength(-1.0F).sound(net.minecraft.block.SoundType.GLASS).lightLevel(state -> ${light}).noDrops()${ticks}`
        : `net.minecraft.world.level.block.state.BlockBehaviour.Properties.of()${withId(env, key("BLOCK", portalId(dim)))}.${mc26 ? "noCollision" : "noCollission"}().strength(-1.0F).sound(net.minecraft.world.level.block.SoundType.GLASS).lightLevel(state -> ${light}).noLootTable().pushReaction(net.minecraft.world.level.material.PushReaction.${mc26 ? "IMMOVEABLE" : "BLOCK"})${ticks}`;
      return { constant: constant(portalId(dim)), id: portalId(dim), factory: `new ${pkg}.dimension.${blockClass(dim)}(${props})` };
    }),
  });
  const withIgniter = withPortal.filter((d) => portalParts(env, d).igniter);
  const items = withIgniter.length ? registryClass(env, {
    name: ITEMS,
    valueType: legacy ? "net.minecraft.item.Item" : "net.minecraft.world.item.Item",
    forge: "net.minecraftforge.registries.ForgeRegistries.ITEMS",
    key: "ITEM",
    entries: withIgniter.map((dim) => {
      const rarity = str(dim.igniterRarity) && dim.igniterRarity !== "COMMON" ? `.rarity(${legacy ? "net.minecraft.item" : "net.minecraft.world.item"}.Rarity.${str(dim.igniterRarity)})` : "";
      const tab = legacy ? vanillaTab1165(env, dim.creativeTabs) : "";
      const props = legacy
        ? `new net.minecraft.item.Item.Properties().durability(${igniterUses(dim)})${rarity}${tab ? `.tab(${tab})` : ""}`
        : `new net.minecraft.world.item.Item.Properties()${withId(env, key("ITEM", String(dim.id)))}.durability(${igniterUses(dim)})${rarity}`;
      return { constant: constant(String(dim.id)), id: String(dim.id), factory: `new ${pkg}.dimension.${igniterClass(dim)}(${props})` };
    }),
  }) : undefined;
  return {
    sources: [blocks.source, ...(items ? [items.source] : []), ...withPortal.map((d) => blockSource(env, d)), ...withIgniter.map((d) => igniterSource(env, d))],
    init: [blocks.init, ...(items ? [items.init] : [])],
  };
}

const at = (pos: string, world: string) => ({ x: `${pos}.getX()`, y: `${pos}.getY()`, z: `${pos}.getZ()`, world });

/** Java names that differ between 1.16.5 and 1.21.5+. */
function names(env: GenEnv) {
  return env.mc === "1.16.5" ? {
    Block: "net.minecraft.block.Block", Blocks: "net.minecraft.block.Blocks", State: "net.minecraft.block.BlockState",
    Pos: "net.minecraft.util.math.BlockPos", Mutable: "net.minecraft.util.math.BlockPos.Mutable", Dir: "net.minecraft.util.Direction",
    Accessor: "net.minecraft.world.IWorld", Level: "net.minecraft.world.World", Server: "net.minecraft.world.server.ServerWorld",
    Getter: "net.minecraft.world.IBlockReader", DimType: "net.minecraft.world.DimensionType", Heightmap: "net.minecraft.world.gen.Heightmap.Type",
    Key: "net.minecraft.util.RegistryKey<net.minecraft.world.World>", Entity: "net.minecraft.entity.Entity",
    Axis: "net.minecraft.state.EnumProperty<net.minecraft.util.Direction.Axis>", Props: "net.minecraft.state.properties.BlockStateProperties",
    Shape: "net.minecraft.util.math.shapes.VoxelShape", ShapeCtx: "net.minecraft.util.math.shapes.ISelectionContext",
    Builder: "net.minecraft.state.StateContainer.Builder<net.minecraft.block.Block, net.minecraft.block.BlockState>",
    Rotation: "net.minecraft.util.Rotation", Stack: "net.minecraft.item.ItemStack", Random: "java.util.Random",
    Particle: "net.minecraft.particles.IParticleData", Particles: "net.minecraft.particles.ParticleTypes", Sound: "net.minecraft.util.SoundEvent",
    SoundSource: "net.minecraft.util.SoundCategory", Sounds: "net.minecraft.util.SoundEvents",
    particles: "net.minecraftforge.registries.ForgeRegistries.PARTICLE_TYPES", sounds: "net.minecraftforge.registries.ForgeRegistries.SOUND_EVENTS",
    minY: (_world: string) => "0", overworld: "net.minecraft.world.World.OVERWORLD",
  } : {
    Block: "net.minecraft.world.level.block.Block", Blocks: "net.minecraft.world.level.block.Blocks", State: "net.minecraft.world.level.block.state.BlockState",
    Pos: "net.minecraft.core.BlockPos", Mutable: "net.minecraft.core.BlockPos.MutableBlockPos", Dir: "net.minecraft.core.Direction",
    Accessor: "net.minecraft.world.level.LevelAccessor", Level: "net.minecraft.world.level.Level", Server: "net.minecraft.server.level.ServerLevel",
    Getter: "net.minecraft.world.level.BlockGetter", DimType: "net.minecraft.world.level.dimension.DimensionType", Heightmap: "net.minecraft.world.level.levelgen.Heightmap.Types",
    Key: "net.minecraft.resources.ResourceKey<net.minecraft.world.level.Level>", Entity: "net.minecraft.world.entity.Entity",
    Axis: "net.minecraft.world.level.block.state.properties.EnumProperty<net.minecraft.core.Direction.Axis>", Props: "net.minecraft.world.level.block.state.properties.BlockStateProperties",
    Shape: "net.minecraft.world.phys.shapes.VoxelShape", ShapeCtx: "net.minecraft.world.phys.shapes.CollisionContext",
    Builder: "net.minecraft.world.level.block.state.StateDefinition.Builder<net.minecraft.world.level.block.Block, net.minecraft.world.level.block.state.BlockState>",
    Rotation: "net.minecraft.world.level.block.Rotation", Stack: "net.minecraft.world.item.ItemStack", Random: "net.minecraft.util.RandomSource",
    Particle: "net.minecraft.core.particles.ParticleOptions", Particles: "net.minecraft.core.particles.ParticleTypes", Sound: "net.minecraft.sounds.SoundEvent",
    SoundSource: "net.minecraft.sounds.SoundSource", Sounds: "net.minecraft.sounds.SoundEvents",
    particles: "net.minecraft.core.registries.BuiltInRegistries.PARTICLE_TYPE", sounds: "net.minecraft.core.registries.BuiltInRegistries.SOUND_EVENT",
    minY: (w: string) => `${w}.${env.mc === "1.21.1" ? "getMinBuildHeight" : "getMinY"}()`, overworld: "net.minecraft.world.level.Level.OVERWORLD",
  };
}

function blockSource(env: GenEnv, dim: Element): JavaSourceFile {
  const n = names(env);
  const legacy = env.mc === "1.16.5";
  const mc26 = env.mc === "26.3";
  const pkg = env.project.mod.package;
  const cls = blockClass(dim);
  const dimKey = legacy
    ? `net.minecraft.util.RegistryKey.create(net.minecraft.util.registry.Registry.DIMENSION_REGISTRY, ${idExpr(env, qualify(env, String(dim.id)))})`
    : `net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.DIMENSION, ${idExpr(env, qualify(env, String(dim.id)))})`;
  const lookup = (registry: string, ref: string) => `${registry}.${registryGet(env.mc)}(${idExpr(env, qualify(env, ref))})`;
  const particle = str(dim.portalParticles) || "minecraft:portal";
  const sound = str(dim.portalSound);
  const cast = legacy ? `type instanceof ${n.Particle} ? (${n.Particle}) type : ${n.Particles}.PORTAL` : `type instanceof ${n.Particle} options ? options : ${n.Particles}.PORTAL`;

  const useCall = procedureCall(env, "dimension", dim, "portalUseCondition", { ...at("pos", "world"), entity: "entity" });
  const useOk = useCall && procedureReturnType(env, dim.portalUseCondition) === "logic" ? useCall : undefined;
  if (useCall && !useOk) buildWarning(env, `dimension/${dim.id}: Can travel needs procedure "${str(dim.portalUseCondition)}" to return logic`);
  const tick = procedureCall(env, "dimension", dim, "onPortalTickUpdate", { ...at("pos", "world"), blockstate: "state" });

  const members: string[] = [];
  members.push(`    @Override
    protected void createBlockStateDefinition(${n.Builder} builder) {
        builder.add(AXIS);
    }

    @Override
    ${legacy ? "public" : "protected"} ${n.Shape} getShape(${n.State} state, ${n.Getter} world, ${n.Pos} pos, ${n.ShapeCtx} context) {
        return state.getValue(AXIS) == ${n.Dir}.Axis.Z ? Z_SHAPE : X_SHAPE;
    }

    @Override
    ${legacy ? "public" : "protected"} ${n.State} rotate(${n.State} state, ${n.Rotation} rotation) {
        if (rotation != ${n.Rotation}.CLOCKWISE_90 && rotation != ${n.Rotation}.COUNTERCLOCKWISE_90) return state;
        return state.setValue(AXIS, state.getValue(AXIS) == ${n.Dir}.Axis.X ? ${n.Dir}.Axis.Z : ${n.Dir}.Axis.X);
    }

    @Override
    ${legacy ? `public ${n.Stack} getCloneItemStack(${n.Getter} world, ${n.Pos} pos, ${n.State} state)` : env.mc === "1.21.1" ? `public ${n.Stack} getCloneItemStack(net.minecraft.world.level.LevelReader world, ${n.Pos} pos, ${n.State} state)` : `protected ${n.Stack} getCloneItemStack(net.minecraft.world.level.LevelReader world, ${n.Pos} pos, ${n.State} state, boolean includeData)`} {
        return ${n.Stack}.EMPTY;
    }`);
  // A cell of the portal plane whose neighbour in the plane is neither portal nor frame goes out; the rest follow.
  members.push(legacy || env.mc === "1.21.1" ? `    @Override
    public ${n.State} updateShape(${n.State} state, ${n.Dir} direction, ${n.State} neighbor, ${n.Accessor} world, ${n.Pos} pos, ${n.Pos} neighborPos) {
        ${n.Dir}.Axis axis = direction.getAxis();
        if ((axis == ${n.Dir}.Axis.Y || axis == state.getValue(AXIS)) && neighbor.getBlock() != this && !isFrame(neighbor)) return ${n.Blocks}.AIR.defaultBlockState();
        return super.updateShape(state, direction, neighbor, world, pos, neighborPos);
    }` : `    @Override
    protected ${n.State} updateShape(${n.State} state, net.minecraft.world.level.LevelReader world, net.minecraft.world.level.ScheduledTickAccess ticks, ${n.Pos} pos, ${n.Dir} direction, ${n.Pos} neighborPos, ${n.State} neighbor, ${n.Random} random) {
        ${n.Dir}.Axis axis = direction.getAxis();
        if ((axis == ${n.Dir}.Axis.Y || axis == state.getValue(AXIS)) && neighbor.getBlock() != this && !isFrame(neighbor)) return ${n.Blocks}.AIR.defaultBlockState();
        return super.updateShape(state, world, ticks, pos, direction, neighborPos, neighbor, random);
    }`);
  members.push(`    @Override
    public void animateTick(${n.State} state, ${n.Level} world, ${n.Pos} pos, ${n.Random} random) {
${sound ? `        ${n.Sound} sound = ${lookup(n.sounds, sound)};
        if (sound != null && random.nextInt(100) == 0) world.playLocalSound(pos.getX() + 0.5D, pos.getY() + 0.5D, pos.getZ() + 0.5D, sound, ${n.SoundSource}.BLOCKS, 0.5F, random.nextFloat() * 0.4F + 0.8F, false);
` : ""}        Object type = ${lookup(n.particles, particle)};
        ${n.Particle} particle = ${cast};
        boolean alongX = state.getValue(AXIS) == ${n.Dir}.Axis.X;
        for (int i = 0; i < 4; i++) {
            int side = random.nextInt(2) * 2 - 1;
            double x = pos.getX() + (alongX ? random.nextDouble() : 0.5D + 0.25D * side);
            double y = pos.getY() + random.nextDouble();
            double z = pos.getZ() + (alongX ? 0.5D + 0.25D * side : random.nextDouble());
            double sx = alongX ? (random.nextFloat() - 0.5D) * 0.5D : random.nextFloat() * 2.0F * side;
            double sz = alongX ? random.nextFloat() * 2.0F * side : (random.nextFloat() - 0.5D) * 0.5D;
            world.addParticle(particle, x, y, z, sx, (random.nextFloat() - 0.5D) * 0.5D, sz);
        }
    }`);
  if (tick) {
    members.push(`    @Override
    ${legacy ? "public" : "protected"} void randomTick(${n.State} state, ${n.Server} world, ${n.Pos} pos, ${n.Random} random) {
        ${tick};
    }`);
  }
  if (legacy) {
    members.push(`    @Override
    public void entityInside(${n.State} state, ${n.Level} world, ${n.Pos} pos, ${n.Entity} entity) {
        if (world.isClientSide() || entity.isPassenger() || entity.isVehicle() || !entity.canChangeDimensions()) return;
        if (entity.isOnPortalCooldown()) {
            entity.setPortalCooldown();
            return;
        }
${useOk ? `        if (!${useOk}) return;\n` : ""}        long now = world.getGameTime();
        long[] time = INSIDE.get(entity);
        if (time == null || time[1] < now - 1) {
            time = new long[] {0, now - 1};
            INSIDE.put(entity, time);
        }
        if (time[1] == now) return;
        time[1] = now;
        if (++time[0] < Math.max(1, entity.getPortalWaitTime())) return;
        INSIDE.remove(entity);
        ${n.Server} target = target((${n.Server}) world);
        if (target == null) return;
        ${n.Pos} exit = exit(target, entity.getX() * scale((${n.Server}) world, target), entity.getY(), entity.getZ() * scale((${n.Server}) world, target), state.getValue(AXIS));
        entity.setPortalCooldown();
        entity.changeDimension(target, new Teleporter(exit));
    }

    private static double scale(${n.Server} from, ${n.Server} to) {
        return ${n.DimType}.getTeleportationScale(from.dimensionType(), to.dimensionType());
    }

    /** Places the travelling entity at the exit portal; the game's vanilla portal search and platforms are not used. */
    private static final class Teleporter implements net.minecraftforge.common.util.ITeleporter {
        private final ${n.Pos} exit;

        Teleporter(${n.Pos} exit) {
            this.exit = exit;
        }

        @Override
        public net.minecraft.block.PortalInfo getPortalInfo(${n.Entity} entity, ${n.Server} world, java.util.function.Function<${n.Server}, net.minecraft.block.PortalInfo> vanilla) {
            return new net.minecraft.block.PortalInfo(new net.minecraft.util.math.vector.Vector3d(exit.getX() + 0.5D, exit.getY(), exit.getZ() + 0.5D), net.minecraft.util.math.vector.Vector3d.ZERO, entity.yRot, entity.xRot);
        }

        @Override
        public ${n.Entity} placeEntity(${n.Entity} entity, ${n.Server} from, ${n.Server} to, float yaw, java.util.function.Function<Boolean, ${n.Entity}> reposition) {
            return reposition.apply(false);
        }
    }`);
  } else {
    const Transition = `net.minecraft.world.level.portal.${env.mc === "1.21.1" ? "DimensionTransition" : "TeleportTransition"}`;
    members.push(`    @Override
    protected void entityInside(${n.State} state, ${n.Level} world, ${n.Pos} pos, ${n.Entity} entity${env.mc === "1.21.1" ? "" : `, net.minecraft.world.entity.InsideBlockEffectApplier effects${mc26 ? ", boolean precise" : ""}`}) {
        if (!entity.canUsePortal(false)) return;
${useOk ? `        if (!world.isClientSide() && !${useOk}) return;\n` : ""}        entity.setAsInsidePortal(this, pos);
    }

    @Override
    public int getPortalTransitionTime(${n.Server} world, ${n.Entity} entity) {
        if (!(entity instanceof net.minecraft.world.entity.player.Player player)) return 0;
        return player.getAbilities().invulnerable ? 1 : 80;
    }

    @Override
    public net.minecraft.world.level.block.Portal.Transition getLocalTransition() {
        return net.minecraft.world.level.block.Portal.Transition.CONFUSION;
    }

    @Override
    public ${Transition} getPortalDestination(${n.Server} world, ${n.Entity} entity, ${n.Pos} pos) {
        ${n.Server} target = target(world);
        if (target == null) return null;
        double scale = ${n.DimType}.getTeleportationScale(world.dimensionType(), target.dimensionType());
        ${n.Dir}.Axis axis = world.getBlockState(pos).getOptionalValue(AXIS).orElse(${n.Dir}.Axis.X);
        ${n.Pos} exit = exit(target, entity.getX() * scale, entity.getY(), entity.getZ() * scale, axis);
        return new ${Transition}(target, net.minecraft.world.phys.Vec3.atBottomCenterOf(exit), net.minecraft.world.phys.Vec3.ZERO, entity.getYRot(), entity.getXRot(),
                ${Transition}.PLAY_PORTAL_SOUND.then(${Transition}.PLACE_PORTAL_TICKET));
    }`);
  }
  const mutableSet = (x: string, y: string, z: string) => `p.set(${x}, ${y}, ${z})`;
  members.push(`    /** The other side: the dimension from anywhere else, the overworld from the dimension. */
    private static ${n.Server} target(${n.Server} world) {
        return world.getServer().getLevel(DIMENSION.equals(world.dimension()) ? ${n.overworld} : DIMENSION);
    }

    private static ${n.Block} frame() {
        return ${blockExpr(env, str(dim.portalFrame))};
    }

    private static boolean isFrame(${n.State} state) {
        return state.getBlock() == frame();
    }

    /** Lights a portal in the empty frame around \`start\`, standing along X or else Z; false when there is no complete frame. */
    public static boolean tryLight(${n.Accessor} world, ${n.Pos} start) {
        return tryLight(world, start, ${n.Dir}.Axis.X) || tryLight(world, start, ${n.Dir}.Axis.Z);
    }

    private static boolean tryLight(${n.Accessor} world, ${n.Pos} start, ${n.Dir}.Axis axis) {
        ${n.Dir} right = axis == ${n.Dir}.Axis.X ? ${n.Dir}.EAST : ${n.Dir}.SOUTH;
        ${n.Dir} left = right.getOpposite();
        if (!world.getBlockState(start).isAir()) return false;
        ${n.Pos} corner = start;
        for (int i = 0; i < MAX_SIZE && world.getBlockState(corner.below()).isAir(); i++) corner = corner.below();
        if (!isFrame(world.getBlockState(corner.below()))) return false;
        for (int i = 0; i < MAX_SIZE && world.getBlockState(corner.relative(left)).isAir(); i++) corner = corner.relative(left);
        if (!isFrame(world.getBlockState(corner.relative(left)))) return false;
        int width = 0;
        while (width <= MAX_SIZE && world.getBlockState(corner.relative(right, width)).isAir()) width++;
        if (width < 2 || width > MAX_SIZE || !isFrame(world.getBlockState(corner.relative(right, width)))) return false;
        int height = 0;
        rows:
        while (height <= MAX_SIZE) {
            for (int i = 0; i < width; i++) if (!world.getBlockState(corner.relative(right, i).above(height)).isAir()) break rows;
            height++;
        }
        if (height < 3 || height > MAX_SIZE) return false;
        for (int i = 0; i < width; i++) {
            if (!isFrame(world.getBlockState(corner.relative(right, i).below())) || !isFrame(world.getBlockState(corner.relative(right, i).above(height)))) return false;
        }
        for (int j = 0; j < height; j++) {
            if (!isFrame(world.getBlockState(corner.relative(left).above(j))) || !isFrame(world.getBlockState(corner.relative(right, width).above(j)))) return false;
        }
        ${n.State} portal = ${portalBlockValue(env, dim)}.defaultBlockState().setValue(AXIS, axis);
        for (int i = 0; i < width; i++) for (int j = 0; j < height; j++) world.setBlock(corner.relative(right, i).above(j), portal, PLACE_FLAGS);
        return true;
    }

    /** The bottom portal cell to arrive in: the nearest existing one around the point, else a new portal built there. */
    private static ${n.Pos} exit(${n.Server} world, double x, double y, double z, ${n.Dir}.Axis axis) {
        int minY = ${n.minY("world")};
        int maxY = minY + world.dimensionType().logicalHeight() - 5;
        ${n.Pos} center = new ${n.Pos}(clamp(x), Math.max(minY + 2, Math.min(maxY, (int) Math.floor(y))), clamp(z));
        ${n.Block} block = ${portalBlockValue(env, dim)};
        ${n.Mutable} p = new ${n.Mutable}();
        ${n.Pos} best = null;
        double bestDistance = Double.MAX_VALUE;
        for (int dx = -SEARCH_RADIUS; dx <= SEARCH_RADIUS; dx++) {
            for (int dz = -SEARCH_RADIUS; dz <= SEARCH_RADIUS; dz++) {
                for (int py = minY; py < minY + world.dimensionType().logicalHeight(); py++) {
                    if (world.getBlockState(${mutableSet("center.getX() + dx", "py", "center.getZ() + dz")}).getBlock() != block || world.getBlockState(p.below()).getBlock() == block) continue;
                    double distance = p.distSqr(center);
                    if (distance < bestDistance) {
                        bestDistance = distance;
                        best = p.immutable();
                    }
                }
            }
        }
        return best != null ? best : build(world, center, axis, minY, maxY);
    }

    private static int clamp(double coordinate) {
        return (int) Math.floor(Math.max(-29999872.0D, Math.min(29999872.0D, coordinate)));
    }

    /** Builds a 2x3 portal in a frame with a platform on both sides, standing on the ground near \`center\`. */
    private static ${n.Pos} build(${n.Server} world, ${n.Pos} center, ${n.Dir}.Axis axis, int minY, int maxY) {
        int y = world.dimensionType().hasCeiling() ? minY : world.getHeight(${n.Heightmap}.MOTION_BLOCKING_NO_LEAVES, center.getX(), center.getZ());
        if (y <= minY + 1 || y > maxY) y = floor(world, center, minY, maxY);
        ${n.Pos} base = new ${n.Pos}(center.getX(), y, center.getZ());
        ${n.Dir} right = axis == ${n.Dir}.Axis.X ? ${n.Dir}.EAST : ${n.Dir}.SOUTH;
        ${n.Dir} side = right.getClockWise();
        ${n.State} frame = frame().defaultBlockState();
        ${n.State} air = ${n.Blocks}.AIR.defaultBlockState();
        for (int i = -1; i <= 2; i++) {
            for (int j = -1; j <= 3; j++) {
                ${n.Pos} cell = base.relative(right, i).above(j);
                world.setBlockAndUpdate(cell, i == -1 || i == 2 || j == -1 || j == 3 ? frame : air);
                for (int s = -1; s <= 1; s += 2) {
                    ${n.Pos} beside = cell.relative(side, s);
                    if (j == -1 && world.getBlockState(beside).isAir()) world.setBlockAndUpdate(beside, frame);
                    else if (j >= 0 && j <= 2) world.setBlockAndUpdate(beside, air);
                }
            }
        }
        ${n.State} portal = ${portalBlockValue(env, dim)}.defaultBlockState().setValue(AXIS, axis);
        for (int i = 0; i <= 1; i++) for (int j = 0; j <= 2; j++) world.setBlock(base.relative(right, i).above(j), portal, PLACE_FLAGS);
        return base;
    }

    /** The highest spot under the build limit with ground below and four free blocks above, else the point itself. */
    private static int floor(${n.Server} world, ${n.Pos} center, int minY, int maxY) {
        ${n.Mutable} p = new ${n.Mutable}();
        for (int y = maxY; y > minY + 1; y--) {
            if (world.getBlockState(${mutableSet("center.getX()", "y - 1", "center.getZ()")}).isAir()) continue;
            boolean free = true;
            for (int j = 0; j < 4 && free; j++) free = world.getBlockState(${mutableSet("center.getX()", "y + j", "center.getZ()")}).isAir();
            if (free) return y;
        }
        return center.getY();
    }`);

  const code = `package ${pkg}.dimension;

/** Generated by MCEdge. The portal of dimension ${dim.id}: lit in a frame of ${str(dim.portalFrame)}, it leads there and back to the overworld. */
public class ${cls} extends ${n.Block}${legacy ? "" : " implements net.minecraft.world.level.block.Portal"} {
    public static final ${n.Axis} AXIS = ${n.Props}.HORIZONTAL_AXIS;
    public static final ${n.Key} DIMENSION = ${dimKey};
    private static final ${n.Shape} X_SHAPE = ${n.Block}.box(0.0D, 0.0D, 6.0D, 16.0D, 16.0D, 10.0D);
    private static final ${n.Shape} Z_SHAPE = ${n.Block}.box(6.0D, 0.0D, 0.0D, 10.0D, 16.0D, 16.0D);
    private static final int MAX_SIZE = ${MAX_SIZE};
    private static final int SEARCH_RADIUS = ${SEARCH_RADIUS};
    /** Update clients, no shape updates: a portal cell placed before its neighbours must not break. */
    private static final int PLACE_FLAGS = 18;
${legacy ? `    /** Ticks each entity has stood in a portal of this dimension, and the game time it last did. */
    private static final java.util.Map<${n.Entity}, long[]> INSIDE = new java.util.WeakHashMap<>();
` : ""}
    public ${cls}(${legacy ? "net.minecraft.block.AbstractBlock.Properties" : "net.minecraft.world.level.block.state.BlockBehaviour.Properties"} properties) {
        super(properties);
        this.registerDefaultState(this.stateDefinition.any().setValue(AXIS, ${n.Dir}.Axis.X));
    }

${members.join("\n\n")}
}
`;
  return { path: `${pkg.replaceAll(".", "/")}/dimension/${cls}.java`, code };
}

function igniterSource(env: GenEnv, dim: Element): JavaSourceFile {
  const legacy = env.mc === "1.16.5";
  const pkg = env.project.mod.package;
  const cls = igniterClass(dim);
  const deps = { ...at("pos", "world"), entity: "entity", itemstack: "itemstack" };
  const make = procedureCall(env, "dimension", dim, "portalMakeCondition", deps);
  const makeOk = make && procedureReturnType(env, dim.portalMakeCondition) === "logic" ? make : undefined;
  if (make && !makeOk) buildWarning(env, `dimension/${dim.id}: Can light portal needs procedure "${str(dim.portalMakeCondition)}" to return logic`);
  const used = procedureCall(env, "dimension", dim, "whenPortaTriggerlUsed", deps);
  const usedResult = used && procedureReturnType(env, dim.whenPortaTriggerlUsed) === "actionresult";
  const R = legacy ? "net.minecraft.util.ActionResultType" : "net.minecraft.world.InteractionResult";
  const tooltip = str(dim.specialInformationProcedure)
    ? tooltipProcedureMember(env, "dimension", dim, "specialInformationProcedure") ?? ""
    : tooltipMethod(env, str(dim.specialInformation), "item");
  const P = legacy ? "net.minecraft.entity.player.PlayerEntity" : "net.minecraft.world.entity.player.Player";
  const W = legacy ? "net.minecraft.world.World" : "net.minecraft.world.level.Level";
  const Pos = legacy ? "net.minecraft.util.math.BlockPos" : "net.minecraft.core.BlockPos";
  const Stack = legacy ? "net.minecraft.item.ItemStack" : "net.minecraft.world.item.ItemStack";
  // The sound comes from the registry by id, so a custom mod sound is the registered one (1.16.5 included).
  const soundId = str(dim.igniterSound) || IGNITER_SOUND;
  const n = names(env);
  const soundLookup = `${n.sounds}.${registryGet(env.mc)}(${idExpr(env, qualify(env, soundId))})`;
  const sound = legacy
    ? `${n.Sound} sound = ${soundLookup};
            if (sound != null) world.playSound((net.minecraft.entity.player.PlayerEntity) null, pos, sound, net.minecraft.util.SoundCategory.BLOCKS, 1.0F, world.random.nextFloat() * 0.4F + 0.8F);`
    : `${n.Sound} sound = ${soundLookup};
            if (sound != null) world.playSound((net.minecraft.world.entity.Entity) null, pos, sound, net.minecraft.sounds.SoundSource.BLOCKS, 1.0F, world.getRandom().nextFloat() * 0.4F + 0.8F);`;
  const wear = legacy
    ? "itemstack.hurtAndBreak(1, entity, player -> player.broadcastBreakEvent(context.getHand()));"
    : env.mc === "26.3" ? "itemstack.hurtAndBreak(1, entity, context.getHand());"
      : "itemstack.hurtAndBreak(1, entity, net.minecraft.world.entity.LivingEntity.getSlotForHand(context.getHand()));";
  const code = `package ${pkg}.dimension;

/** Generated by MCEdge. Lights the portal of dimension ${dim.id} in an empty frame of ${str(dim.portalFrame)}. */
public class ${cls} extends ${legacy ? "net.minecraft.item.Item" : "net.minecraft.world.item.Item"} {
    public ${cls}(${legacy ? "net.minecraft.item.Item.Properties" : "net.minecraft.world.item.Item.Properties"} properties) {
        super(properties);
    }

    @Override
    public ${R} useOn(${legacy ? "net.minecraft.item.ItemUseContext" : "net.minecraft.world.item.context.UseOnContext"} context) {
        ${P} entity = context.getPlayer();
        ${W} world = context.getLevel();
        ${Pos} pos = context.getClickedPos().relative(context.getClickedFace());
        ${Stack} itemstack = context.getItemInHand();
        if (entity != null && !entity.mayUseItemAt(pos, context.getClickedFace(), itemstack)) return ${R}.FAIL;
        if (world.isClientSide()) return world.isEmptyBlock(pos) ? ${R}.SUCCESS : ${R}.PASS;
        boolean lit = world.isEmptyBlock(pos)${makeOk ? ` && ${makeOk}` : ""} && ${blockClass(dim)}.tryLight(world, pos);
        if (lit) {
            ${sound}
            if (entity != null) ${wear}
        }
${used ? usedResult ? `        ${R} result = ${used};
        if (result != ${R}.PASS) return result;
` : `        ${used};
` : ""}        return lit ? ${R}.SUCCESS : ${R}.PASS;
    }
${tooltip}}
`;
  return { path: `${pkg.replaceAll(".", "/")}/dimension/${cls}.java`, code };
}

