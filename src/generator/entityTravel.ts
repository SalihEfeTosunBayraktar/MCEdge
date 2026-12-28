import type { ProcEnv } from "../procedures/compile.ts";
import type { JavaSource } from "../procedures/runtime.ts";
import { entityAnimationsClass } from "./mob/animations.ts";

/**
 * Moving entities between dimensions from procedures (Q520). A player stays the same object; anything else is made anew in
 * the other dimension on every engine, so `move` answers the entity that arrived and `current` finds it again.
 * The game's own search (1.21.1 and later) does not see an arrival in a place nobody had loaded for some ticks, so what a
 * move made anew is remembered here and only the rest is found by its UUID.
 * Riders travel one by one after what they ride and are seated again there. The place is loaded first and kept loaded for
 * 15 seconds, as a portal does.
 */
export const travelClass = (env: { pkg: string; modClass: string }) => `${env.pkg}.procedures.${env.modClass}Travel`;
export const usesTravel = (env: { modClass: string }, sources: string[]) => sources.some((s) => s.includes(`${env.modClass}Travel.`));

/** 1.16.5: players who waited for the end of the tick (see `carry`). */
export const travelTick = (env: ProcEnv) => `net.minecraftforge.common.MinecraftForge.EVENT_BUS.addListener(net.minecraftforge.eventbus.api.EventPriority.HIGHEST, false, net.minecraftforge.event.TickEvent.ServerTickEvent.class, event -> {
if (event.phase == net.minecraftforge.event.TickEvent.Phase.END) ${travelClass(env)}.tick();
});`;

/** `seats`: the mod has mobs with seats (<Mod>Vehicles). `animations`: procedures play entity animations (<Mod>EntityAnimations). */
export function travelSource(env: ProcEnv, uses: { seats: boolean; animations: boolean }): JavaSource {
  const legacy = env.gen === "1.16.5";
  const v26 = env.gen === "26.3";
  const name = `${env.modClass}Travel`;
  const n = legacy
    ? { entity: "net.minecraft.entity.Entity", living: "net.minecraft.entity.LivingEntity", level: "net.minecraft.world.server.ServerWorld", player: "net.minecraft.entity.player.ServerPlayerEntity", vec: "net.minecraft.util.math.vector.Vector3d", pos: "net.minecraft.util.math.BlockPos", id: "net.minecraft.util.ResourceLocation", chunk: "net.minecraft.util.math.ChunkPos" }
    : { entity: "net.minecraft.world.entity.Entity", living: "net.minecraft.world.entity.LivingEntity", level: "net.minecraft.server.level.ServerLevel", player: "net.minecraft.server.level.ServerPlayer", vec: "net.minecraft.world.phys.Vec3", pos: "net.minecraft.core.BlockPos", id: `net.minecraft.resources.${v26 ? "Identifier" : "ResourceLocation"}`, chunk: "net.minecraft.world.level.ChunkPos" };
  const levelOf = (e: string) => (legacy ? `${e}.level` : `${e}.level()`);
  const removed = (e: string) => (legacy ? `${e}.removed` : `${e}.isRemoved()`);
  const key = legacy ? "net.minecraft.util.RegistryKey.create(net.minecraft.util.registry.Registry.DIMENSION_REGISTRY, key)" : "net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.DIMENSION, key)";
  const seated = `${env.pkg}.entity.${env.modClass}Vehicles.Seated`;
  const ride = v26 ? "rider.startRiding(vehicle, true, false)" : "rider.startRiding(vehicle, true)";
  const ticket = legacy
    ? "level.getChunkSource().addRegionTicket(net.minecraft.world.server.TicketType.PORTAL, new net.minecraft.util.math.ChunkPos(pos), 3, pos);"
    : env.gen === "1.21.1"
      ? "level.getChunkSource().addRegionTicket(net.minecraft.server.level.TicketType.PORTAL, new net.minecraft.world.level.ChunkPos(pos), 3, pos);"
      : `level.getChunkSource().addTicketWithRadius(net.minecraft.server.level.TicketType.PORTAL, ${v26 ? "net.minecraft.world.level.ChunkPos.containing(pos)" : "new net.minecraft.world.level.ChunkPos(pos)"}, 3);`;
  const place = legacy
    ? `if (!net.minecraftforge.common.ForgeHooks.onTravelToDimension(entity, level.dimension())) return null;
        // An entity that left that dimension in this very tick is still known there, and the game would refuse the new one.
        ${n.entity} left = level.getEntity(entity.getUUID());
        if (left != null && (!left.removed || ticking(level))) return null;
        if (left != null) level.removeEntity(left, false);
        return entity.changeDimension(level, new net.minecraftforge.common.util.ITeleporter() {
            @Override
            public net.minecraft.block.PortalInfo getPortalInfo(${n.entity} moved, ${n.level} to, java.util.function.Function<${n.level}, net.minecraft.block.PortalInfo> vanilla) {
                return new net.minecraft.block.PortalInfo(at, speed, moved.yRot, moved.xRot);
            }

            @Override
            public ${n.entity} placeEntity(${n.entity} moved, ${n.level} from, ${n.level} to, float yaw, java.util.function.Function<Boolean, ${n.entity}> reposition) {
                return reposition.apply(false);
            }
        });`
    : env.gen === "1.21.1"
      ? `return entity.changeDimension(new net.minecraft.world.level.portal.DimensionTransition(level, at, speed, entity.getYRot(), entity.getXRot(), net.minecraft.world.level.portal.DimensionTransition.DO_NOTHING));`
      : `return entity.teleport(new net.minecraft.world.level.portal.TeleportTransition(level, at, speed, entity.getYRot(), entity.getXRot(), net.minecraft.world.level.portal.TeleportTransition.DO_NOTHING));`;
  // 1.16.5: the command teleport tells the client its new place; it leaves out the abilities and effects.
  const placePlayer = !legacy ? "" : `
        if (entity instanceof ${n.player}) {
            ${n.player} player = (${n.player}) entity;
            player.teleportTo(level, at.x, at.y, at.z, player.yRot, player.xRot);
            if (player.level != level) return null;
            player.connection.send(new net.minecraft.network.play.server.SPlayerAbilitiesPacket(player.abilities));
            for (net.minecraft.potion.EffectInstance effect : player.getActiveEffects()) player.connection.send(new net.minecraft.network.play.server.SPlayEntityEffectPacket(player.getId(), effect));
            return player;
        }`;
  const same = legacy || env.gen === "1.21.1"
    ? `if (top instanceof ${n.player}) ((${n.player}) top).connection.teleport(at.x, at.y, at.z, ${legacy ? "top.yRot, top.xRot" : "top.getYRot(), top.getXRot()"});
            else top.teleportTo(at.x, at.y, at.z);`
    : `top.teleport(new net.minecraft.world.level.portal.TeleportTransition(level, at, top instanceof ${n.player} ? ${n.vec}.ZERO : top.getDeltaMovement(), top.getYRot(), top.getXRot(), net.minecraft.world.level.portal.TeleportTransition.DO_NOTHING));`;
  const later = !legacy ? "" : `
        // While this dimension ticks its entities the game cannot take a player out of it: the player follows at the end of
        // the tick and is seated then.
        if (entity instanceof ${n.player} && ticking(entity.level)) {
            entity.stopRiding();
            LATER.add(() -> {
                if (!entity.removed && entity.isAlive()) carry(entity, level, at, vehicle, seat);
            });
            return entity;
        }`;
  return {
    path: `${env.pkg.replaceAll(".", "/")}/procedures/${name}.java`,
    code: `package ${env.pkg}.procedures;

/** Generated by MCEdge: moves entities to another dimension, with or without their riders (Q520). */
public final class ${name} {
    private ${name}() {}
${legacy ? `
    private static final java.util.List<Runnable> LATER = new java.util.ArrayList<>();

    /** End of a server tick: the players who could not leave their dimension while it ticked. */
    public static void tick() {
        if (LATER.isEmpty()) return;
        java.util.List<Runnable> now = new java.util.ArrayList<>(LATER);
        LATER.clear();
        for (Runnable move : now) move.run();
    }

    private static boolean ticking(net.minecraft.world.World level) {
        try {
            return net.minecraftforge.fml.common.ObfuscationReflectionHelper.<Boolean, ${n.level}>getPrivateValue(${n.level}.class, (${n.level}) level, "field_217492_a");
        } catch (RuntimeException e) {
            return true;
        }
    }
` : ""}
    /**
     * Moves an entity to a place in a dimension (an empty id: the one it is in) and answers the entity that is there now.
     * \`who\`: "riders" with everything that rides it, "alone" without, "all" with its vehicle and everyone on it.
     */
    public static ${n.entity} move(${n.entity} entity, String dimension, double x, double y, double z, String who) {
        if (entity == null || ${removed("entity")} || !(${levelOf("entity")} instanceof ${n.level})) return entity;
        if (entity instanceof ${n.player} && !entity.isAlive()) return entity;
        if (!(Math.abs(x) <= 3.0E7D && Math.abs(z) <= 3.0E7D && Math.abs(y) <= 2.0E7D)) return entity;
        ${n.level} level = level((${n.level}) ${levelOf("entity")}, dimension);
        if (level == null) return entity;
        ${n.entity} top = "all".equals(who) ? entity.getRootVehicle() : entity;
        ${n.pos} pos = new ${n.pos}((int) Math.floor(x), (int) Math.floor(y), (int) Math.floor(z));
        ${ticket}
        level.getChunk(pos.getX() >> 4, pos.getZ() >> 4);
        ${n.vec} at = new ${n.vec}(x, y, z);
        getOff(top);
        if ("alone".equals(who)) for (${n.entity} rider : new java.util.ArrayList<>(top.getPassengers())) getOff(rider);
        if (${levelOf("top")} == level) {
            ${same}
            return entity;
        }
        ${n.entity} here = carry(top, level, at, null, -1);
        if (top == entity) return here;
        return current(entity);
    }

    /** What became of an entity that was made anew; keys are compared by identity. */
    private static final java.util.Map<${n.entity}, ${n.entity}> ANEW = new com.google.common.collect.MapMaker().weakKeys().weakValues().makeMap();

    private static final java.util.Set<String> UNKNOWN = new java.util.HashSet<>();

    /** The level of a dimension id; a name without a namespace is one of this mod's, else the game's. */
    private static ${n.level} level(${n.level} from, String id) {
        String text = id == null ? "" : id.trim();
        if (text.isEmpty()) return from;
        for (String full : text.contains(":") ? new String[] {text} : new String[] {${JSON.stringify(`${env.modId}:`)} + text, "minecraft:" + text}) {
            ${n.id} key = ${n.id}.tryParse(full);
            ${n.level} level = key == null ? null : from.getServer().getLevel(${key});
            if (level != null) return level;
        }
        if (UNKNOWN.add(text)) ${legacy ? "org.apache.logging.log4j.LogManager" : "org.slf4j.LoggerFactory"}.getLogger("procedures").warn("There is no dimension \\"{}\\"; the entity stays where it is", text);
        return null;
    }

    private static ${n.entity} carry(${n.entity} entity, ${n.level} level, ${n.vec} at, ${n.entity} vehicle, int seat) {${later}
        java.util.List<${n.entity}> riders = new java.util.ArrayList<>(entity.getPassengers());
        int[] seats = new int[riders.size()];
        for (int i = 0; i < seats.length; i++) seats[i] = ${uses.seats ? `entity instanceof ${seated} ? ((${seated}) entity).mcedgeSeatOf(riders.get(i)) : -1` : "-1"};
        getOff(entity);
        for (${n.entity} rider : riders) getOff(rider);
        ${n.entity} here = place(entity, level, at, entity instanceof ${n.player} ? ${n.vec}.ZERO : entity.getDeltaMovement());
        if (here == null) {
            // Another mod said no: everyone who rode it stays with it.
            for (int i = 0; i < seats.length; i++) seat(riders.get(i), entity, seats[i]);
            return entity;
        }
        if (here != entity) ANEW.put(entity, here);
${uses.animations ? `        ${entityAnimationsClass(env)}.moved(entity, here);\n` : ""}        if (vehicle != null) seat(here, vehicle, seat);
        for (int i = 0; i < seats.length; i++) carry(riders.get(i), level, at, here, seats[i]);
        return here;
    }

    private static ${n.entity} place(${n.entity} entity, ${n.level} level, ${n.vec} at, ${n.vec} speed) {${placePlayer}
        ${place}
    }

    private static void getOff(${n.entity} rider) {
        if (rider.getVehicle() == null) return;
        // A vehicle that keeps its sneaking rider (a mount event refuses) does not hold it here.
        rider.setShiftKeyDown(false);
        rider.stopRiding();
    }

    private static void seat(${n.entity} rider, ${n.entity} vehicle, int seat) {
        if (${removed("vehicle")} || ${levelOf("vehicle")} != ${levelOf("rider")}) return;
        ${ride};
${uses.seats ? `        // Riding by force takes the first free seat; from there it goes to its own.
        if (seat >= 0 && vehicle instanceof ${seated} && ((${seated}) vehicle).mcedgeSeatOf(rider) != seat) ((${seated}) vehicle).mcedgeBoard(rider, seat);
` : ""}    }

    /** The entity as it is in the world now: one that was made anew (another dimension, its chunk loaded again) is found by its UUID. */
    public static ${n.entity} current(${n.entity} entity) {
        if (entity == null || !(${levelOf("entity")} instanceof ${n.level})) return entity;
        net.minecraft.server.MinecraftServer server = ((${n.level}) ${levelOf("entity")}).getServer();
        if (entity instanceof ${n.player}) {
            ${n.player} player = server.getPlayerList().getPlayer(entity.getUUID());
            return player == null ? entity : player;
        }
        ${n.entity} last = entity;
        while (last != null && ${removed("last")}) last = ANEW.get(last);
        if (last != null) return last;
        for (${n.level} level : server.getAllLevels()) {
            ${n.entity} found = level.getEntity(entity.getUUID());
            if (found != null && !${removed("found")}) return found;
        }
        return entity;
    }
}
`,
  };
}
