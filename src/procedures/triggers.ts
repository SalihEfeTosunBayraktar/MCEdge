import { codeKeys, type CodeKey, type Loader } from "./blockTypes.ts";
import type { Gen } from "./javaNames.ts";
import type { Dependency } from "./model.ts";
import { hookListeners } from "./fabricHooks.ts";

/**
 * What runs procedures: global triggers (game events, the procedure element's "Global trigger") and element
 * triggers (an element field such as an item's right-click procedure, generated as an override in the
 * element's class). Each lists the dependencies it provides and its Java per engine; an engine without code
 * for a trigger does not generate procedures using it.
 */

type Deps = Partial<Record<Dependency, string>>;

export interface TriggerCtx {
  /** Statements calling the procedure with the given dependency expressions; `cancel` runs when it cancelled, `setAmount` when it changed a hit's amount (only where the event allows it, DAMAGE_TRIGGERS). */
  run: (deps: Deps, cancel?: string, setAmount?: (amount: string) => string) => string;
  /** A procedure of the project changes the damage of a hit (Q514). */
  changesDamage?: boolean;
}

export interface GlobalTrigger {
  id: string;
  side: "server" | "client";
  deps: Dependency[];
  /** Registration statements in the generated <Mod>Procedures.init. */
  code: Partial<Record<CodeKey, ((t: TriggerCtx) => string) | null>>;
}

export function triggerCode<T>(code: Partial<Record<CodeKey, T | null>>, gen: Gen, loader: Loader): T | undefined {
  for (const key of codeKeys(gen, loader)) if (key in code) return code[key] ?? undefined;
  return undefined;
}

const NF = "net.neoforged.neoforge.event";
const FG = "net.minecraftforge.event";
const FAB = "net.fabricmc.fabric.api";
/** List the Fabric block place trigger adds to; a registration that names it needs the place mixin. */
export const BLOCK_PLACE_LISTENERS = "BlockPlaceEvents.LISTENERS";
/** List the Fabric hoe use trigger adds to; a registration that names it needs the hoe mixin. */
export const HOE_USE_LISTENERS = "HoeUseEvents.LISTENERS";
/** Listeners of the radial menu runtime (Q227); a registration that names it needs that runtime. */
export const RADIAL_LISTENERS = "RadialMenus.LISTENERS";
/** Listeners of the world map runtime (Q518); a registration that names it needs that runtime. */
export const WORLD_MAP_LISTENERS = "WorldMap.LISTENERS";

/** NeoForge game-bus listener. */
const nf = (event: string, body: string) => `net.neoforged.neoforge.common.NeoForge.EVENT_BUS.addListener(${event}.class, event -> {\n${body}\n});`;
/** Forge 1.16.5 game-bus listener. */
const fg = (event: string, body: string) => `net.minecraftforge.common.MinecraftForge.EVENT_BUS.addListener(net.minecraftforge.eventbus.api.EventPriority.NORMAL, false, ${event}.class, event -> {\n${body}\n});`;

/** Forge 1.16.5 game-bus listener at the given priority (Q300: a few own implementations need to run last). */
const fgAt = (priority: string, event: string, body: string) => `net.minecraftforge.common.MinecraftForge.EVENT_BUS.addListener(net.minecraftforge.eventbus.api.EventPriority.${priority}, false, ${event}.class, event -> {\n${body}\n});`;
const FG_DENY = "event.setResult(net.minecraftforge.eventbus.api.Event.Result.DENY);";
/**
 * A listener of one of MCEdge's own Fabric events (fabricHooks.ts, Q300): `args` names the listener's parameters,
 * `guard` returns early (with `return false;`); the procedure's cancel makes the listener return true.
 */
const hook = (id: string, args: string, t: TriggerCtx, deps: Deps, guard = "", setAmount?: (amount: string) => string) =>
  `${hookListeners(id)}.add((${args}) -> {\n${guard}boolean[] cancelled = {false};\n${t.run(deps, "cancelled[0] = true;", setAmount)}\nreturn cancelled[0];\n});`;

/** Dependencies of an entity: its position, world and itself. */
const at = (e: string, level: string): Deps => ({ x: `${e}.getX()`, y: `${e}.getY()`, z: `${e}.getZ()`, world: level, entity: e });
const atPos = (pos: string, level: string): Deps => ({ x: `${pos}.getX()`, y: `${pos}.getY()`, z: `${pos}.getZ()`, world: level });
const MODERN_LEVEL = (e: string) => `${e}.level()`;
const LEGACY_LEVEL = (e: string) => `${e}.level`;

/** Triggers whose event lets a procedure change the hit's amount (Q514); the living entity's hurt procedure is one too. */
export const DAMAGE_TRIGGERS: ReadonlySet<string> = new Set(["entity_attacked", "entity_pre_hurt", "entity_hurt"]);

const PLAYER_DEPS: Dependency[] = ["x", "y", "z", "world", "entity"];

/** Position dependencies of a vector expression (Vec3 / Vector3d) and a world. */
const atVec = (v: string, level: string): Deps => ({ x: `${v}.x`, y: `${v}.y`, z: `${v}.z`, world: level });
/** Dependencies of a living entity taking damage from `source`. */
const damageDeps = (e: string, level: string, source: string, amount: string): Deps => ({ ...at(e, level), sourceentity: `${source}.getEntity()`, immediatesourceentity: `${source}.getDirectEntity()`, damagesource: source, amount });
/** Returns (with `ret`) unless `player` looks at a fluid source within reach in `level`, as an empty bucket's ray cast. */
const fluidSourceInSight = (ret: string) => `net.minecraft.world.phys.Vec3 eye = player.getEyePosition();
net.minecraft.world.phys.BlockHitResult hit = level.clip(new net.minecraft.world.level.ClipContext(eye, eye.add(player.getViewVector(1.0F).scale(player.blockInteractionRange())), net.minecraft.world.level.ClipContext.Block.OUTLINE, net.minecraft.world.level.ClipContext.Fluid.SOURCE_ONLY, player));
if (hit.getType() != net.minecraft.world.phys.HitResult.Type.BLOCK || !level.getFluidState(hit.getBlockPos()).isSource()) ${ret}`;

/** player_useitem_start / _stop / _finish: a player starts, releases early or finishes using an item (food, bow, shield, ...). */
function useItemTriggers(): GlobalTrigger[] {
  const kinds = [["start", "Start", "UseStart"], ["stop", "Stop", "UseStop"], ["finish", "Finish", "UseFinish"]] as const;
  return kinds.map(([kind, event, hookId]) => {
    const cancel = kind === "finish" ? undefined : "event.setCanceled(true);";
    const time = kind === "finish" ? {} : { time: "event.getDuration()" };
    return {
      id: `player_useitem_${kind}`, side: "server", deps: [...PLAYER_DEPS, "itemstack", ...(kind === "finish" ? [] : ["time" as const])],
      code: {
        neoforge: (t) => nf(`${NF}.entity.living.LivingEntityUseItemEvent.${event}`, `if (!(event.getEntity() instanceof net.minecraft.world.entity.player.Player player) || player.level().isClientSide()) return;\n${t.run({ ...at("player", MODERN_LEVEL("player")), itemstack: "event.getItem()", ...time }, cancel)}`),
        forge: (t) => fg(`${FG}.entity.living.LivingEntityUseItemEvent.${event}`, `if (!(event.getEntityLiving() instanceof net.minecraft.entity.player.PlayerEntity) || event.getEntityLiving().level.isClientSide()) return;\nnet.minecraft.entity.player.PlayerEntity player = (net.minecraft.entity.player.PlayerEntity) event.getEntityLiving();\n${t.run({ ...at("player", LEGACY_LEVEL("player")), itemstack: "event.getItem()", ...time }, cancel)}`),
        fabric: (t) => hook(hookId, kind === "finish" ? "player, stack" : "player, stack, time", t, { ...at("player", MODERN_LEVEL("player")), itemstack: "stack", ...(kind === "finish" ? {} : { time: "time" }) }),
      },
    };
  });
}

/*
 * Sides and hands (KUYRUK 46, P2). MCreator 1.16.5 posts every global trigger on both logical sides and, for the click
 * triggers, only when `event.getHand() == player.getUsedItemHand()`: the hand of the item in use, which is the main hand
 * unless the player is using an offhand item. The click triggers here use the same test. Procedures run on the server
 * only; what the MCreator procedure did on the client (it can only change client copies, which the server's next sync
 * overwrites) is done by the segments a procedure sends to the client, so no trigger is dispatched on the client.
 * The exceptions are events only the client sees (side "client": client setup, joining or leaving a world, clicks at
 * nothing): they are registered by the client initialisation and their procedures run on the client (Q300).
 */
export const GLOBAL_TRIGGERS: GlobalTrigger[] = [
  {
    id: "no_ext_trigger", side: "server", deps: [],
    code: { all: () => "" },
  },
  {
    id: "mod_load", side: "server", deps: [],
    code: { all: (t) => t.run({}) },
  },
  {
    id: "mod_serverload", side: "server", deps: ["world"],
    code: {
      neoforge: (t) => nf(`${NF}.server.ServerStartedEvent`, t.run({ world: "event.getServer().overworld()" })),
      forge: (t) => fg("net.minecraftforge.fml.event.server.FMLServerStartedEvent", t.run({ world: "event.getServer().overworld()" })),
      fabric: (t) => `${FAB}.event.lifecycle.v1.ServerLifecycleEvents.SERVER_STARTED.register(server -> {\n${t.run({ world: "server.overworld()" })}\n});`,
    },
  },
  {
    id: "world_load", side: "server", deps: ["world"],
    code: {
      neoforge: (t) => nf(`${NF}.level.LevelEvent.Load`, `if (event.getLevel().isClientSide()) return;\n${t.run({ world: "event.getLevel()" })}`),
      forge: (t) => fg(`${FG}.world.WorldEvent.Load`, `if (event.getWorld().isClientSide()) return;\n${t.run({ world: "event.getWorld()" })}`),
      fabric: (t) => `${FAB}.event.lifecycle.v1.ServerWorldEvents.LOAD.register((server, world) -> {\n${t.run({ world: "world" })}\n});`,
      "fabric-26.3": (t) => `${FAB}.event.lifecycle.v1.ServerLevelEvents.LOAD.register((server, world) -> {\n${t.run({ world: "world" })}\n});`,
    },
  },
  {
    id: "world_unload", side: "server", deps: ["world"],
    code: {
      neoforge: (t) => nf(`${NF}.level.LevelEvent.Unload`, `if (event.getLevel().isClientSide()) return;\n${t.run({ world: "event.getLevel()" })}`),
      forge: (t) => fg(`${FG}.world.WorldEvent.Unload`, `if (event.getWorld().isClientSide()) return;\n${t.run({ world: "event.getWorld()" })}`),
      fabric: (t) => `${FAB}.event.lifecycle.v1.ServerWorldEvents.UNLOAD.register((server, world) -> {\n${t.run({ world: "world" })}\n});`,
      "fabric-26.3": (t) => `${FAB}.event.lifecycle.v1.ServerLevelEvents.UNLOAD.register((server, world) -> {\n${t.run({ world: "world" })}\n});`,
    },
  },
  {
    id: "player_log_in", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerEvent.PlayerLoggedInEvent`, `net.minecraft.world.entity.player.Player player = event.getEntity();\n${t.run(at("player", MODERN_LEVEL("player")))}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerEvent.PlayerLoggedInEvent`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\n${t.run(at("player", LEGACY_LEVEL("player")))}`),
      fabric: (t) => `${FAB}.networking.v1.ServerPlayConnectionEvents.JOIN.register((handler, sender, server) -> {\nnet.minecraft.server.level.ServerPlayer player = handler.player;\n${t.run(at("player", MODERN_LEVEL("player")))}\n});`,
    },
  },
  {
    id: "player_log_out", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerEvent.PlayerLoggedOutEvent`, `net.minecraft.world.entity.player.Player player = event.getEntity();\n${t.run(at("player", MODERN_LEVEL("player")))}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerEvent.PlayerLoggedOutEvent`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\n${t.run(at("player", LEGACY_LEVEL("player")))}`),
      fabric: (t) => `${FAB}.networking.v1.ServerPlayConnectionEvents.DISCONNECT.register((handler, server) -> {\nnet.minecraft.server.level.ServerPlayer player = handler.player;\n${t.run(at("player", MODERN_LEVEL("player")))}\n});`,
    },
  },
  {
    id: "player_respawn", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerEvent.PlayerRespawnEvent`, `net.minecraft.world.entity.player.Player player = event.getEntity();\n${t.run(at("player", MODERN_LEVEL("player")))}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerEvent.PlayerRespawnEvent`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\n${t.run(at("player", LEGACY_LEVEL("player")))}`),
      fabric: (t) => `${FAB}.entity.event.v1.ServerPlayerEvents.AFTER_RESPAWN.register((oldPlayer, player, alive) -> {\n${t.run(at("player", MODERN_LEVEL("player")))}\n});`,
    },
  },
  {
    id: "player_ticks", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.tick.PlayerTickEvent.Post`, `net.minecraft.world.entity.player.Player player = event.getEntity();\nif (player.level().isClientSide()) return;\n${t.run(at("player", MODERN_LEVEL("player")))}`),
      forge: (t) => fg(`${FG}.TickEvent.PlayerTickEvent`, `if (event.phase != ${FG}.TickEvent.Phase.END || event.player.level.isClientSide()) return;\nnet.minecraft.entity.player.PlayerEntity player = event.player;\n${t.run(at("player", LEGACY_LEVEL("player")))}`),
      fabric: (t) => `${FAB}.event.lifecycle.v1.ServerTickEvents.END_SERVER_TICK.register(server -> {\nfor (net.minecraft.server.level.ServerPlayer player : new java.util.ArrayList<>(server.getPlayerList().getPlayers())) {\n${t.run(at("player", MODERN_LEVEL("player")))}\n}\n});`,
    },
  },
  {
    id: "world_ticks", side: "server", deps: ["world"],
    code: {
      neoforge: (t) => nf(`${NF}.tick.LevelTickEvent.Post`, `if (event.getLevel().isClientSide()) return;\n${t.run({ world: "event.getLevel()" })}`),
      forge: (t) => fg(`${FG}.TickEvent.WorldTickEvent`, `if (event.phase != ${FG}.TickEvent.Phase.END || event.world.isClientSide()) return;\n${t.run({ world: "event.world" })}`),
      fabric: (t) => `${FAB}.event.lifecycle.v1.ServerTickEvents.END_SERVER_TICK.register(server -> {\nfor (net.minecraft.server.level.ServerLevel level : server.getAllLevels()) {\n${t.run({ world: "level" })}\n}\n});`,
    },
  },
  {
    // Once per server tick, after the worlds ticked (world_ticks runs once per dimension); world is the overworld.
    id: "server_ticks", side: "server", deps: ["world"],
    code: {
      neoforge: (t) => nf(`${NF}.tick.ServerTickEvent.Post`, `net.minecraft.server.level.ServerLevel level = event.getServer().overworld();\n${t.run({ world: "level" })}`),
      forge: (t) => fg(`${FG}.TickEvent.ServerTickEvent`, `if (event.phase != ${FG}.TickEvent.Phase.END) return;\nnet.minecraft.server.MinecraftServer server = net.minecraftforge.fml.server.ServerLifecycleHooks.getCurrentServer();\nif (server == null) return;\nnet.minecraft.world.server.ServerWorld level = server.overworld();\n${t.run({ world: "level" })}`),
      fabric: (t) => `${FAB}.event.lifecycle.v1.ServerTickEvents.END_SERVER_TICK.register(server -> {\nnet.minecraft.server.level.ServerLevel level = server.overworld();\n${t.run({ world: "level" })}\n});`,
    },
  },
  {
    id: "block_break", side: "server", deps: ["x", "y", "z", "world", "entity", "blockstate"],
    code: {
      "neoforge-1.21.5": (t) => nf(`${NF}.level.BlockEvent.BreakEvent`, t.run({ ...atPos("event.getPos()", "event.getLevel()"), entity: "event.getPlayer()", blockstate: "event.getState()" }, "event.setCanceled(true);")),
      "neoforge-26.3": (t) => nf(`${NF}.level.block.BreakBlockEvent`, t.run({ ...atPos("event.getPos()", "event.getLevel()"), entity: "event.getPlayer()", blockstate: "event.getState()" }, "event.setCanceled(true);")),
      forge: (t) => fg(`${FG}.world.BlockEvent.BreakEvent`, t.run({ ...atPos("event.getPos()", "event.getWorld()"), entity: "event.getPlayer()", blockstate: "event.getState()" }, "event.setCanceled(true);")),
      fabric: (t) => `${FAB}.event.player.PlayerBlockBreakEvents.BEFORE.register((level, player, pos, state, blockEntity) -> {\n${t.run({ ...atPos("pos", "level"), entity: "player", blockstate: "state" }, "return false;")}\nreturn true;\n});`,
    },
  },
  {
    id: "block_place", side: "server", deps: ["x", "y", "z", "world", "entity", "blockstate"],
    code: {
      neoforge: (t) => nf(`${NF}.level.BlockEvent.EntityPlaceEvent`, t.run({ ...atPos("event.getPos()", "event.getLevel()"), entity: "event.getEntity()", blockstate: "event.getPlacedBlock()" }, "event.setCanceled(true);")),
      forge: (t) => fg(`${FG}.world.BlockEvent.EntityPlaceEvent`, t.run({ ...atPos("event.getPos()", "event.getWorld()"), entity: "event.getEntity()", blockstate: "event.getPlacedBlock()" }, "event.setCanceled(true);")),
      // Fabric API has no place event; a generated mixin on BlockItem calls these listeners (see generator/procedures.ts).
      fabric: (t) => `${BLOCK_PLACE_LISTENERS}.add((world, pos, state, entity) -> {
boolean[] cancelled = {false};
${t.run({ ...atPos("pos", "world"), entity: "entity", blockstate: "state" }, "cancelled[0] = true;")}
return cancelled[0];
});`,
    },
  },
  {
    id: "player_right_click_block", side: "server", deps: ["x", "y", "z", "world", "entity", "direction", "blockstate"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerInteractEvent.RightClickBlock`, `if (event.getLevel().isClientSide() || event.getHand() != event.getEntity().getUsedItemHand()) return;\n${t.run({ ...atPos("event.getPos()", "event.getLevel()"), entity: "event.getEntity()", direction: "event.getFace()", blockstate: "event.getLevel().getBlockState(event.getPos())" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerInteractEvent.RightClickBlock`, `if (event.getWorld().isClientSide() || event.getHand() != event.getPlayer().getUsedItemHand()) return;\n${t.run({ ...atPos("event.getPos()", "event.getWorld()"), entity: "event.getPlayer()", direction: "event.getFace()", blockstate: "event.getWorld().getBlockState(event.getPos())" }, "event.setCanceled(true);")}`),
      fabric: (t) => `${FAB}.event.player.UseBlockCallback.EVENT.register((player, level, hand, hit) -> {\nif (level.isClientSide() || hand != player.getUsedItemHand()) return net.minecraft.world.InteractionResult.PASS;\n${t.run({ ...atPos("hit.getBlockPos()", "level"), entity: "player", direction: "hit.getDirection()", blockstate: "level.getBlockState(hit.getBlockPos())" }, "return net.minecraft.world.InteractionResult.FAIL;")}\nreturn net.minecraft.world.InteractionResult.PASS;\n});`,
    },
  },
  {
    id: "player_right_click_item", side: "server", deps: ["x", "y", "z", "world", "entity", "itemstack"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerInteractEvent.RightClickItem`, `if (event.getLevel().isClientSide()) return;\nnet.minecraft.world.entity.player.Player player = event.getEntity();\n${t.run({ ...at("player", "event.getLevel()"), itemstack: "event.getItemStack()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerInteractEvent.RightClickItem`, `if (event.getWorld().isClientSide()) return;\nnet.minecraft.entity.player.PlayerEntity player = event.getPlayer();\n${t.run({ ...at("player", "event.getWorld()"), itemstack: "event.getItemStack()" }, "event.setCanceled(true);")}`),
      fabric: (t) => `${FAB}.event.player.UseItemCallback.EVENT.register((player, level, hand) -> {\nif (level.isClientSide()) return net.minecraft.world.InteractionResult.PASS;\n${t.run({ ...at("player", "level"), itemstack: "player.getItemInHand(hand)" }, "return net.minecraft.world.InteractionResult.FAIL;")}\nreturn net.minecraft.world.InteractionResult.PASS;\n});`,
    },
  },
  {
    id: "player_left_click_block", side: "server", deps: ["x", "y", "z", "world", "entity", "direction", "blockstate"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerInteractEvent.LeftClickBlock`, `if (event.getLevel().isClientSide()) return;\n${t.run({ ...atPos("event.getPos()", "event.getLevel()"), entity: "event.getEntity()", direction: "event.getFace()", blockstate: "event.getLevel().getBlockState(event.getPos())" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerInteractEvent.LeftClickBlock`, `if (event.getWorld().isClientSide()) return;\n${t.run({ ...atPos("event.getPos()", "event.getWorld()"), entity: "event.getPlayer()", direction: "event.getFace()", blockstate: "event.getWorld().getBlockState(event.getPos())" }, "event.setCanceled(true);")}`),
      fabric: (t) => `${FAB}.event.player.AttackBlockCallback.EVENT.register((player, level, hand, pos, direction) -> {\nif (level.isClientSide()) return net.minecraft.world.InteractionResult.PASS;\n${t.run({ ...atPos("pos", "level"), entity: "player", direction: "direction", blockstate: "level.getBlockState(pos)" }, "return net.minecraft.world.InteractionResult.FAIL;")}\nreturn net.minecraft.world.InteractionResult.PASS;\n});`,
    },
  },
  {
    // MCreator's UseHoeEvent: the hoe's own use on a block (after the block's use did not take the click), main or off hand.
    id: "player_use_hoe", side: "server", deps: ["x", "y", "z", "world", "entity", "blockstate"],
    code: {
      "neoforge-1.21.1": (t) => nf(`${NF}.entity.player.UseItemOnBlockEvent`, `if (event.getUsePhase() != ${NF}.entity.player.UseItemOnBlockEvent.UsePhase.ITEM_AFTER_BLOCK || event.getLevel().isClientSide() || event.getPlayer() == null || !event.getItemStack().is(net.minecraft.tags.ItemTags.HOES)) return;\n${t.run({ ...atPos("event.getPos()", "event.getLevel()"), entity: "event.getPlayer()", blockstate: "event.getLevel().getBlockState(event.getPos())" }, "event.cancelWithResult(net.minecraft.world.ItemInteractionResult.FAIL);")}`),
      neoforge: (t) => nf(`${NF}.entity.player.UseItemOnBlockEvent`, `if (event.getUsePhase() != ${NF}.entity.player.UseItemOnBlockEvent.UsePhase.ITEM_AFTER_BLOCK || event.getLevel().isClientSide() || event.getPlayer() == null || !event.getItemStack().is(net.minecraft.tags.ItemTags.HOES)) return;\n${t.run({ ...atPos("event.getPos()", "event.getLevel()"), entity: "event.getPlayer()", blockstate: "event.getLevel().getBlockState(event.getPos())" }, "event.cancelWithResult(net.minecraft.world.InteractionResult.FAIL);")}`),
      forge: (t) => fg(`${FG}.entity.player.UseHoeEvent`, `if (event.getPlayer() == null || event.getPlayer().level.isClientSide()) return;\n${t.run({ ...atPos("event.getContext().getClickedPos()", "event.getPlayer().level"), entity: "event.getPlayer()", blockstate: "event.getPlayer().level.getBlockState(event.getContext().getClickedPos())" }, "event.setCanceled(true);")}`),
      // Fabric API has no such event; a generated mixin on ItemStack.useOn (reached only when the block's use passed) calls these listeners.
      fabric: (t) => `${HOE_USE_LISTENERS}.add((world, pos, state, player) -> {\nboolean[] cancelled = {false};\n${t.run({ ...atPos("pos", "world"), entity: "player", blockstate: "state" }, "cancelled[0] = true;")}\nreturn cancelled[0];\n});`,
    },
  },
  {
    id: "player_right_click_entity", side: "server", deps: ["x", "y", "z", "world", "entity", "sourceentity", "itemstack"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerInteractEvent.EntityInteract`, `if (event.getLevel().isClientSide() || event.getHand() != event.getEntity().getUsedItemHand()) return;\n${t.run({ ...at("event.getTarget()", "event.getLevel()"), sourceentity: "event.getEntity()", itemstack: "event.getItemStack()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerInteractEvent.EntityInteract`, `if (event.getWorld().isClientSide() || event.getHand() != event.getPlayer().getUsedItemHand()) return;\n${t.run({ ...at("event.getTarget()", "event.getWorld()"), sourceentity: "event.getPlayer()", itemstack: "event.getItemStack()" }, "event.setCanceled(true);")}`),
      fabric: (t) => `${FAB}.event.player.UseEntityCallback.EVENT.register((player, level, hand, target, hit) -> {\nif (level.isClientSide() || hand != player.getUsedItemHand()) return net.minecraft.world.InteractionResult.PASS;\n${t.run({ ...at("target", "level"), sourceentity: "player", itemstack: "player.getItemInHand(hand)" }, "return net.minecraft.world.InteractionResult.FAIL;")}\nreturn net.minecraft.world.InteractionResult.PASS;\n});`,
    },
  },
  {
    id: "entity_dies", side: "server", deps: ["x", "y", "z", "world", "entity", "sourceentity", "immediatesourceentity", "damagesource"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.living.LivingDeathEvent`, `net.minecraft.world.entity.LivingEntity living = event.getEntity();\nif (living.level().isClientSide()) return;\n${t.run({ ...at("living", MODERN_LEVEL("living")), sourceentity: "event.getSource().getEntity()", immediatesourceentity: "event.getSource().getDirectEntity()", damagesource: "event.getSource()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.living.LivingDeathEvent`, `net.minecraft.entity.LivingEntity living = event.getEntityLiving();\nif (living.level.isClientSide()) return;\n${t.run({ ...at("living", LEGACY_LEVEL("living")), sourceentity: "event.getSource().getEntity()", immediatesourceentity: "event.getSource().getDirectEntity()", damagesource: "event.getSource()" }, "event.setCanceled(true);")}`),
      fabric: (t) => `${FAB}.entity.event.v1.ServerLivingEntityEvents.AFTER_DEATH.register((living, source) -> {\n${t.run({ ...at("living", MODERN_LEVEL("living")), sourceentity: "source.getEntity()", immediatesourceentity: "source.getDirectEntity()", damagesource: "source" })}\n});`,
    },
  },
  {
    id: "entity_attacked", side: "server", deps: ["x", "y", "z", "world", "entity", "sourceentity", "immediatesourceentity", "damagesource", "amount"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.living.LivingIncomingDamageEvent`, `net.minecraft.world.entity.LivingEntity living = event.getEntity();\nif (living.level().isClientSide()) return;\n${t.run({ ...at("living", MODERN_LEVEL("living")), sourceentity: "event.getSource().getEntity()", immediatesourceentity: "event.getSource().getDirectEntity()", damagesource: "event.getSource()", amount: "event.getAmount()" }, "event.setCanceled(true);", (v) => `event.setAmount(${v});`)}`),
      forge: (t) => fg(`${FG}.entity.living.LivingAttackEvent`, `net.minecraft.entity.LivingEntity living = event.getEntityLiving();\nif (living.level.isClientSide()) return;\n${t.run({ ...at("living", LEGACY_LEVEL("living")), sourceentity: "event.getSource().getEntity()", immediatesourceentity: "event.getSource().getDirectEntity()", damagesource: "event.getSource()", amount: t.changesDamage ? "ProcedureHelpers.incomingDamage(event)" : "event.getAmount()" }, "event.setCanceled(true);", (v) => `ProcedureHelpers.changeIncomingDamage(event, ${v});`)}`),
      fabric: (t) => hook("IncomingDamage", "living, source, amount", t, damageDeps("living", MODERN_LEVEL("living"), "source", "amount[0]"), "", (v) => `amount[0] = ${v};`),
    },
  },
  {
    id: "entity_joins_world", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.entity.EntityJoinLevelEvent`, `if (event.getLevel().isClientSide()) return;\n${t.run(at("event.getEntity()", "event.getLevel()"), "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.EntityJoinWorldEvent`, `if (event.getWorld().isClientSide()) return;\n${t.run(at("event.getEntity()", "event.getWorld()"), "event.setCanceled(true);")}`),
      fabric: (t) => `${FAB}.event.lifecycle.v1.ServerEntityEvents.ENTITY_LOAD.register((entity, level) -> {\n${t.run(at("entity", "level"))}\n});`,
    },
  },
  {
    id: "chat_sent", side: "server", deps: [...PLAYER_DEPS, "text"],
    code: {
      neoforge: (t) => nf(`${NF}.ServerChatEvent`, `net.minecraft.server.level.ServerPlayer player = event.getPlayer();\n${t.run({ ...at("player", MODERN_LEVEL("player")), text: "event.getRawText()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.ServerChatEvent`, `net.minecraft.entity.player.ServerPlayerEntity player = event.getPlayer();\n${t.run({ ...at("player", LEGACY_LEVEL("player")), text: "event.getMessage()" }, "event.setCanceled(true);")}`),
      fabric: (t) => `${FAB}.message.v1.ServerMessageEvents.ALLOW_CHAT_MESSAGE.register((message, player, params) -> {\n${t.run({ ...at("player", MODERN_LEVEL("player")), text: "message.signedContent()" }, "return false;")}\nreturn true;\n});`,
    },
  },
  {
    id: "player_xp_level_change", side: "server", deps: [...PLAYER_DEPS, "amount"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerXpEvent.LevelChange`, `net.minecraft.world.entity.player.Player player = event.getEntity();\nif (player.level().isClientSide()) return;\n${t.run({ ...at("player", MODERN_LEVEL("player")), amount: "event.getLevels()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerXpEvent.LevelChange`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (player.level.isClientSide()) return;\n${t.run({ ...at("player", LEGACY_LEVEL("player")), amount: "event.getLevels()" }, "event.setCanceled(true);")}`),
      fabric: (t) => hook("XpLevel", "player, amount", t, { ...at("player", MODERN_LEVEL("player")), amount: "amount" }),
    },
  },
  {
    id: "item_crafted", side: "server", deps: [...PLAYER_DEPS, "itemstack"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerEvent.ItemCraftedEvent`, `net.minecraft.world.entity.player.Player player = event.getEntity();\nif (player.level().isClientSide()) return;\n${t.run({ ...at("player", MODERN_LEVEL("player")), itemstack: "event.getCrafting()" })}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerEvent.ItemCraftedEvent`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (player.level.isClientSide()) return;\n${t.run({ ...at("player", LEGACY_LEVEL("player")), itemstack: "event.getCrafting()" })}`),
      fabric: (t) => hook("Crafted", "player, stack", t, { ...at("player", MODERN_LEVEL("player")), itemstack: "stack" }),
    },
  },
  {
    id: "item_smelted", side: "server", deps: [...PLAYER_DEPS, "itemstack"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerEvent.ItemSmeltedEvent`, `net.minecraft.world.entity.player.Player player = event.getEntity();\nif (player.level().isClientSide()) return;\n${t.run({ ...at("player", MODERN_LEVEL("player")), itemstack: "event.getSmelting()" })}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerEvent.ItemSmeltedEvent`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (player.level.isClientSide()) return;\n${t.run({ ...at("player", LEGACY_LEVEL("player")), itemstack: "event.getSmelting()" })}`),
      fabric: (t) => hook("Smelted", "player, stack", t, { ...at("player", MODERN_LEVEL("player")), itemstack: "stack" }),
    },
  },
  {
    id: "entity_falls", side: "server", deps: [...PLAYER_DEPS, "distance"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.living.LivingFallEvent`, `net.minecraft.world.entity.LivingEntity living = event.getEntity();\nif (living.level().isClientSide()) return;\n${t.run({ ...at("living", MODERN_LEVEL("living")), distance: "event.getDistance()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.living.LivingFallEvent`, `net.minecraft.entity.LivingEntity living = event.getEntityLiving();\nif (living.level.isClientSide()) return;\n${t.run({ ...at("living", LEGACY_LEVEL("living")), distance: "event.getDistance()" }, "event.setCanceled(true);")}`),
      fabric: (t) => hook("Fall", "living, distance", t, { ...at("living", MODERN_LEVEL("living")), distance: "distance" }),
    },
  },
  {
    id: "entity_jumps", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.entity.living.LivingEvent.LivingJumpEvent`, `net.minecraft.world.entity.LivingEntity living = event.getEntity();\nif (living.level().isClientSide()) return;\n${t.run(at("living", MODERN_LEVEL("living")))}`),
      forge: (t) => fg(`${FG}.entity.living.LivingEvent.LivingJumpEvent`, `net.minecraft.entity.LivingEntity living = event.getEntityLiving();\nif (living.level.isClientSide()) return;\n${t.run(at("living", LEGACY_LEVEL("living")))}`),
      fabric: (t) => hook("Jump", "living", t, at("living", MODERN_LEVEL("living"))),
    },
  },
  {
    id: "entity_healed", side: "server", deps: [...PLAYER_DEPS, "amount"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.living.LivingHealEvent`, `net.minecraft.world.entity.LivingEntity living = event.getEntity();\nif (living.level().isClientSide()) return;\n${t.run({ ...at("living", MODERN_LEVEL("living")), amount: "event.getAmount()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.living.LivingHealEvent`, `net.minecraft.entity.LivingEntity living = event.getEntityLiving();\nif (living.level.isClientSide()) return;\n${t.run({ ...at("living", LEGACY_LEVEL("living")), amount: "event.getAmount()" }, "event.setCanceled(true);")}`),
      fabric: (t) => hook("Heal", "living, amount", t, { ...at("living", MODERN_LEVEL("living")), amount: "amount" }),
    },
  },
  // ---- Q300: the rest of the editor's global triggers. Fabric uses Fabric API where it has the event, else MCEdge's own
  // events (fabricHooks.ts); Forge 1.16.5 uses its own implementation where Forge 36 has no event (shield block, hand swap,
  // totem use). "Cancel" does what the loader's event allows; where it cannot be cancelled the cancel block does nothing.
  {
    id: "block_multiplace", side: "server", deps: ["x", "y", "z", "world", "entity", "blockstate"],
    code: {
      neoforge: (t) => nf(`${NF}.level.BlockEvent.EntityMultiPlaceEvent`, t.run({ ...atPos("event.getPos()", "event.getLevel()"), entity: "event.getEntity()", blockstate: "event.getPlacedBlock()" }, "event.setCanceled(true);")),
      forge: (t) => fg(`${FG}.world.BlockEvent.EntityMultiPlaceEvent`, t.run({ ...atPos("event.getPos()", "event.getWorld()"), entity: "event.getEntity()", blockstate: "event.getPlacedBlock()" }, "event.setCanceled(true);")),
      fabric: (t) => hook("MultiPlace", "world, pos, state, entity", t, { ...atPos("pos", "world"), entity: "entity", blockstate: "state" }),
    },
  },
  {
    id: "bonemeal_used", side: "server", deps: ["x", "y", "z", "world", "entity", "itemstack", "blockstate"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.BonemealEvent`, `if (event.getLevel().isClientSide()) return;\n${t.run({ ...atPos("event.getPos()", "event.getLevel()"), entity: "event.getPlayer()", itemstack: "event.getStack()", blockstate: "event.getState()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.player.BonemealEvent`, `if (event.getWorld().isClientSide()) return;\n${t.run({ ...atPos("event.getPos()", "event.getWorld()"), entity: "event.getPlayer()", itemstack: "event.getStack()", blockstate: "event.getBlock()" }, "event.setCanceled(true);")}`),
      fabric: (t) => hook("Bonemeal", "player, world, pos, state, stack", t, { ...atPos("pos", "world"), entity: "player", itemstack: "stack", blockstate: "state" }),
    },
  },
  {
    // An empty bucket used on a fluid source. NeoForge and Fabric have no bucket event: the item use is checked with the
    // same ray cast the bucket makes (source fluids only).
    id: "bucket_filled", side: "server", deps: [...PLAYER_DEPS, "itemstack"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerInteractEvent.RightClickItem`, `if (event.getLevel().isClientSide() || !event.getItemStack().is(net.minecraft.world.item.Items.BUCKET)) return;\nnet.minecraft.world.entity.player.Player player = event.getEntity();\nnet.minecraft.world.level.Level level = event.getLevel();\n${fluidSourceInSight("return;")}\n${t.run({ ...at("player", "level"), itemstack: "event.getItemStack()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.player.FillBucketEvent`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (event.getWorld().isClientSide() || event.getEmptyBucket().getItem() != net.minecraft.item.Items.BUCKET || !(event.getTarget() instanceof net.minecraft.util.math.BlockRayTraceResult) || event.getTarget().getType() != net.minecraft.util.math.RayTraceResult.Type.BLOCK) return;\nif (!event.getWorld().getFluidState(((net.minecraft.util.math.BlockRayTraceResult) event.getTarget()).getBlockPos()).isSource()) return;\n${t.run({ ...at("player", "event.getWorld()"), itemstack: "event.getEmptyBucket()" }, "event.setCanceled(true);")}`),
      fabric: (t) => `${FAB}.event.player.UseItemCallback.EVENT.register((player, level, hand) -> {\nif (level.isClientSide() || !player.getItemInHand(hand).is(net.minecraft.world.item.Items.BUCKET)) return net.minecraft.world.InteractionResult.PASS;\n${fluidSourceInSight("return net.minecraft.world.InteractionResult.PASS;")}\n${t.run({ ...at("player", "level"), itemstack: "player.getItemInHand(hand)" }, "return net.minecraft.world.InteractionResult.FAIL;")}\nreturn net.minecraft.world.InteractionResult.PASS;\n});`,
    },
  },
  {
    id: "command_executed", side: "server", deps: [...PLAYER_DEPS, "command"],
    code: {
      neoforge: (t) => nf(`${NF}.CommandEvent`, `net.minecraft.commands.CommandSourceStack source = event.getParseResults().getContext().getSource();\n${t.run({ ...atVec("source.getPosition()", "source.getLevel()"), entity: "source.getEntity()", command: "event.getParseResults().getReader().getString()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.CommandEvent`, `net.minecraft.command.CommandSource source = event.getParseResults().getContext().getSource();\n${t.run({ ...atVec("source.getPosition()", "source.getLevel()"), entity: "source.getEntity()", command: "event.getParseResults().getReader().getString()" }, "event.setCanceled(true);")}`),
      fabric: (t) => hook("Command", "source, command", t, { ...atVec("source.getPosition()", "source.getLevel()"), entity: "source.getEntity()", command: "command" }),
    },
  },
  {
    id: "crop_attempts_growth", side: "server", deps: ["x", "y", "z", "world", "blockstate"],
    code: {
      neoforge: (t) => nf(`${NF}.level.block.CropGrowEvent.Pre`, `if (event.getLevel().isClientSide()) return;\n${t.run({ ...atPos("event.getPos()", "event.getLevel()"), blockstate: "event.getState()" }, `event.setResult(${NF}.level.block.CropGrowEvent.Pre.Result.DO_NOT_GROW);`)}`),
      forge: (t) => fg(`${FG}.world.BlockEvent.CropGrowEvent.Pre`, `if (event.getWorld().isClientSide()) return;\n${t.run({ ...atPos("event.getPos()", "event.getWorld()"), blockstate: "event.getState()" }, FG_DENY)}`),
      fabric: (t) => hook("CropGrow", "world, pos, state", t, { ...atPos("pos", "world"), blockstate: "state" }),
    },
  },
  {
    // Forge 1.16.5 has no shield event: the attack is checked with the shield test of LivingEntity.isDamageSourceBlocked
    // (private there); the event is posted twice for players, so one damage source runs the procedure once.
    id: "entity_blocks", side: "server", deps: ["x", "y", "z", "world", "entity", "sourceentity", "immediatesourceentity", "damagesource", "amount"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.living.LivingShieldBlockEvent`, `net.minecraft.world.entity.LivingEntity living = event.getEntity();\nif (living.level().isClientSide() || !event.getBlocked()) return;\n${t.run(damageDeps("living", MODERN_LEVEL("living"), "event.getDamageSource()", "event.getBlockedDamage()"), "event.setBlocked(false);")}`),
      forge: (t) => `{\nfinal java.util.Map<net.minecraft.entity.LivingEntity, net.minecraft.util.DamageSource> seen = new java.util.WeakHashMap<>();\n${fg(`${FG}.entity.living.LivingAttackEvent`, `net.minecraft.entity.LivingEntity living = event.getEntityLiving();
net.minecraft.util.DamageSource source = event.getSource();
if (living.level.isClientSide() || event.getAmount() <= 0.0F || seen.get(living) == source || source.isBypassArmor() || !living.isBlocking()) return;
if (source.getDirectEntity() instanceof net.minecraft.entity.projectile.AbstractArrowEntity && ((net.minecraft.entity.projectile.AbstractArrowEntity) source.getDirectEntity()).getPierceLevel() > 0) return;
net.minecraft.util.math.vector.Vector3d from = source.getSourcePosition();
if (from == null) return;
net.minecraft.util.math.vector.Vector3d toward = from.vectorTo(living.position()).normalize();
if (new net.minecraft.util.math.vector.Vector3d(toward.x, 0.0D, toward.z).dot(living.getViewVector(1.0F)) >= 0.0D) return;
seen.put(living, source);
${t.run(damageDeps("living", LEGACY_LEVEL("living"), "source", "event.getAmount()"))}`)}\n}`,
      fabric: (t) => hook("ShieldBlock", "living, source, amount", t, damageDeps("living", MODERN_LEVEL("living"), "source", "amount")),
    },
  },
  {
    id: "entity_change_equipment", side: "server", deps: [...PLAYER_DEPS, "itemstack"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.living.LivingEquipmentChangeEvent`, `net.minecraft.world.entity.LivingEntity living = event.getEntity();\nif (living.level().isClientSide()) return;\n${t.run({ ...at("living", MODERN_LEVEL("living")), itemstack: "event.getTo()" })}`),
      forge: (t) => fg(`${FG}.entity.living.LivingEquipmentChangeEvent`, `net.minecraft.entity.LivingEntity living = event.getEntityLiving();\nif (living.level.isClientSide()) return;\n${t.run({ ...at("living", LEGACY_LEVEL("living")), itemstack: "event.getTo()" })}`),
      fabric: (t) => hook("EquipmentChange", "living, stack", t, { ...at("living", MODERN_LEVEL("living")), itemstack: "stack" }),
    },
  },
  {
    id: "entity_dropxp", side: "server", deps: [...PLAYER_DEPS, "sourceentity", "amount"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.living.LivingExperienceDropEvent`, `net.minecraft.world.entity.LivingEntity living = event.getEntity();\nif (living.level().isClientSide()) return;\n${t.run({ ...at("living", MODERN_LEVEL("living")), sourceentity: "event.getAttackingPlayer()", amount: "event.getDroppedExperience()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.living.LivingExperienceDropEvent`, `net.minecraft.entity.LivingEntity living = event.getEntityLiving();\nif (living.level.isClientSide()) return;\n${t.run({ ...at("living", LEGACY_LEVEL("living")), sourceentity: "event.getAttackingPlayer()", amount: "event.getDroppedExperience()" }, "event.setCanceled(true);")}`),
      fabric: (t) => hook("DropXp", "living, amount", t, { ...at("living", MODERN_LEVEL("living")), sourceentity: "living.getLastHurtByPlayer()", amount: "amount" }),
    },
  },
  {
    // Fabric: the mobGriefing rule is read in a few dozen places of the game with no common hook, so this is not generated there.
    id: "entity_grief", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.entity.EntityMobGriefingEvent`, `net.minecraft.world.entity.Entity entity = event.getEntity();\nif (entity == null || entity.level().isClientSide()) return;\n${t.run(at("entity", MODERN_LEVEL("entity")), "event.setCanGrief(false);")}`),
      forge: (t) => fg(`${FG}.entity.EntityMobGriefingEvent`, `net.minecraft.entity.Entity entity = event.getEntity();\nif (entity == null || entity.level.isClientSide()) return;\n${t.run(at("entity", LEGACY_LEVEL("entity")), FG_DENY)}`),
      fabric: null,
    },
  },
  {
    id: "entity_item_pickup", side: "server", deps: [...PLAYER_DEPS, "itemstack"],
    code: {
      "neoforge-1.21.1": (t) => nf(`${NF}.entity.player.ItemEntityPickupEvent.Pre`, `net.minecraft.world.entity.player.Player player = event.getPlayer();\nif (player.level().isClientSide()) return;\n${t.run({ ...at("player", MODERN_LEVEL("player")), itemstack: "event.getItemEntity().getItem()" }, "event.setCanPickup(net.neoforged.neoforge.common.util.TriState.FALSE);")}`),
      neoforge: (t) => nf(`${NF}.entity.player.ItemEntityPickupEvent.Pre`, `net.minecraft.world.entity.player.Player player = event.getPlayer();\nif (player.level().isClientSide()) return;\n${t.run({ ...at("player", MODERN_LEVEL("player")), itemstack: "event.getItemEntity().getItem()" }, "event.setCanPickup(net.minecraft.util.TriState.FALSE);")}`),
      forge: (t) => fg(`${FG}.entity.player.EntityItemPickupEvent`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (player.level.isClientSide()) return;\n${t.run({ ...at("player", LEGACY_LEVEL("player")), itemstack: "event.getItem().getItem()" }, "event.setCanceled(true);")}`),
      fabric: (t) => hook("ItemPickup", "player, item", t, { ...at("player", MODERN_LEVEL("player")), itemstack: "item.getItem()" }),
    },
  },
  {
    id: "entity_pickupxp", side: "server", deps: [...PLAYER_DEPS, "amount"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerXpEvent.PickupXp`, `net.minecraft.world.entity.player.Player player = event.getEntity();\nif (player.level().isClientSide()) return;\n${t.run({ ...at("player", MODERN_LEVEL("player")), amount: "event.getOrb().getValue()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerXpEvent.PickupXp`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (player.level.isClientSide()) return;\n${t.run({ ...at("player", LEGACY_LEVEL("player")), amount: "event.getOrb().getValue()" }, "event.setCanceled(true);")}`),
      fabric: (t) => hook("XpPickup", "player, orb", t, { ...at("player", MODERN_LEVEL("player")), amount: "orb.getValue()" }),
    },
  },
  {
    // Before the health is lost: before armor on Forge and Fabric, after armor and effects on NeoForge
    // (LivingDamageEvent.Pre). entity_attacked runs before the hit protection and shields.
    id: "entity_pre_hurt", side: "server", deps: ["x", "y", "z", "world", "entity", "sourceentity", "immediatesourceentity", "damagesource", "amount"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.living.LivingDamageEvent.Pre`, `net.minecraft.world.entity.LivingEntity living = event.getEntity();\nif (living.level().isClientSide()) return;\n${t.run(damageDeps("living", MODERN_LEVEL("living"), "event.getSource()", "event.getNewDamage()"), "event.setNewDamage(0.0F);", (v) => `event.setNewDamage(${v});`)}`),
      forge: (t) => fg(`${FG}.entity.living.LivingHurtEvent`, `net.minecraft.entity.LivingEntity living = event.getEntityLiving();\nif (living.level.isClientSide()) return;\n${t.run(damageDeps("living", LEGACY_LEVEL("living"), "event.getSource()", "event.getAmount()"), "event.setCanceled(true);", (v) => `event.setAmount(${v});`)}`),
      fabric: (t) => hook("PreHurt", "living, source, amount", t, damageDeps("living", MODERN_LEVEL("living"), "source", "amount[0]"), "", (v) => `amount[0] = ${v};`),
    },
  },
  {
    // entity: the mob, sourceentity: its new target. Forge 1.16.5 cannot cancel the event; a cancel clears the target.
    id: "entity_sets_attack_target", side: "server", deps: [...PLAYER_DEPS, "sourceentity"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.living.LivingChangeTargetEvent`, `net.minecraft.world.entity.LivingEntity living = event.getEntity();\nnet.minecraft.world.entity.LivingEntity target = event.getNewAboutToBeSetTarget();\nif (target == null || living.level().isClientSide()) return;\n${t.run({ ...at("living", MODERN_LEVEL("living")), sourceentity: "target" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.living.LivingSetAttackTargetEvent`, `net.minecraft.entity.LivingEntity living = event.getEntityLiving();\nnet.minecraft.entity.LivingEntity target = event.getTarget();\nif (target == null || living.level.isClientSide()) return;\n${t.run({ ...at("living", LEGACY_LEVEL("living")), sourceentity: "target" }, "if (living instanceof net.minecraft.entity.MobEntity) ((net.minecraft.entity.MobEntity) living).setTarget(null);")}`),
      fabric: (t) => hook("SetTarget", "mob, target", t, { ...at("mob", MODERN_LEVEL("mob")), sourceentity: "target" }),
    },
  },
  {
    // A mob spawns (NeoForge and Fabric: natural, spawner, egg, command; Forge 1.16.5: natural and spawner, its CheckSpawn).
    id: "entity_spawns", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.entity.living.FinalizeSpawnEvent`, t.run({ x: "event.getX()", y: "event.getY()", z: "event.getZ()", world: "event.getLevel()", entity: "event.getEntity()" }, "event.setSpawnCancelled(true);")),
      forge: (t) => fg(`${FG}.entity.living.LivingSpawnEvent.CheckSpawn`, t.run({ x: "event.getX()", y: "event.getY()", z: "event.getZ()", world: "event.getWorld()", entity: "event.getEntityLiving()" }, FG_DENY)),
      fabric: (t) => hook("Spawn", "mob", t, at("mob", MODERN_LEVEL("mob"))),
    },
  },
  {
    id: "entity_struck_by_lightning", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.entity.EntityStruckByLightningEvent`, `net.minecraft.world.entity.Entity entity = event.getEntity();\nif (entity.level().isClientSide()) return;\n${t.run(at("entity", MODERN_LEVEL("entity")), "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.EntityStruckByLightningEvent`, `net.minecraft.entity.Entity entity = event.getEntity();\nif (entity.level.isClientSide()) return;\n${t.run(at("entity", LEGACY_LEVEL("entity")), "event.setCanceled(true);")}`),
      fabric: (t) => hook("Lightning", "entity", t, at("entity", MODERN_LEVEL("entity"))),
    },
  },
  {
    // Forge 1.16.5 has no swap event: each player's hand items are compared every tick, a swap is main and off hand
    // trading places. It runs after the swap, so it cannot be cancelled there.
    id: "entity_switch_hand", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.entity.living.LivingSwapItemsEvent.Hands`, `net.minecraft.world.entity.LivingEntity living = event.getEntity();\nif (living.level().isClientSide()) return;\n${t.run(at("living", MODERN_LEVEL("living")), "event.setCanceled(true);")}`),
      forge: (t) => `{\nfinal java.util.Map<net.minecraft.entity.player.PlayerEntity, net.minecraft.item.ItemStack[]> hands = new java.util.WeakHashMap<>();\n${fg(`${FG}.TickEvent.PlayerTickEvent`, `if (event.phase != ${FG}.TickEvent.Phase.END || event.player.level.isClientSide()) return;
net.minecraft.entity.player.PlayerEntity player = event.player;
net.minecraft.item.ItemStack main = player.getMainHandItem();
net.minecraft.item.ItemStack off = player.getOffhandItem();
net.minecraft.item.ItemStack[] last = hands.put(player, new net.minecraft.item.ItemStack[] { main.copy(), off.copy() });
if (last == null || (last[0].isEmpty() && last[1].isEmpty()) || net.minecraft.item.ItemStack.matches(last[0], main) || !net.minecraft.item.ItemStack.matches(last[0], off) || !net.minecraft.item.ItemStack.matches(last[1], main)) return;
${t.run(at("player", LEGACY_LEVEL("player")))}`)}\n}`,
      fabric: (t) => hook("SwapHands", "player", t, at("player", MODERN_LEVEL("player"))),
    },
  },
  {
    // entity: the animal, sourceentity: the player taming it.
    id: "entity_tamed", side: "server", deps: [...PLAYER_DEPS, "sourceentity"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.living.AnimalTameEvent`, `net.minecraft.world.entity.animal.Animal animal = event.getAnimal();\nif (animal.level().isClientSide()) return;\n${t.run({ ...at("animal", MODERN_LEVEL("animal")), sourceentity: "event.getTamer()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.living.AnimalTameEvent`, `net.minecraft.entity.passive.AnimalEntity animal = event.getAnimal();\nif (animal.level.isClientSide()) return;\n${t.run({ ...at("animal", LEGACY_LEVEL("animal")), sourceentity: "event.getTamer()" }, "event.setCanceled(true);")}`),
      fabric: (t) => hook("Tame", "animal, player", t, { ...at("animal", MODERN_LEVEL("animal")), sourceentity: "player" }),
    },
  },
  {
    // Every living entity, every server tick.
    id: "entity_ticks", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.tick.EntityTickEvent.Post`, `if (!(event.getEntity() instanceof net.minecraft.world.entity.LivingEntity living) || living.level().isClientSide()) return;\n${t.run(at("living", MODERN_LEVEL("living")))}`),
      forge: (t) => fg(`${FG}.entity.living.LivingEvent.LivingUpdateEvent`, `net.minecraft.entity.LivingEntity living = event.getEntityLiving();\nif (living.level.isClientSide()) return;\n${t.run(at("living", LEGACY_LEVEL("living")))}`),
      fabric: (t) => hook("LivingTick", "living", t, at("living", MODERN_LEVEL("living"))),
    },
  },
  {
    // Forge and NeoForge: before the entity leaves (world: the one it leaves, cancellable). Fabric API tells after it
    // arrived (world: the new one), so there it cannot be cancelled.
    id: "entity_travels_to_dimension", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.entity.EntityTravelToDimensionEvent`, `net.minecraft.world.entity.Entity entity = event.getEntity();\nif (entity.level().isClientSide()) return;\n${t.run(at("entity", MODERN_LEVEL("entity")), "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.EntityTravelToDimensionEvent`, `net.minecraft.entity.Entity entity = event.getEntity();\nif (entity.level.isClientSide()) return;\n${t.run(at("entity", LEGACY_LEVEL("entity")), "event.setCanceled(true);")}`),
      "fabric-1.21.5": (t) => `${FAB}.entity.event.v1.ServerEntityWorldChangeEvents.AFTER_ENTITY_CHANGE_WORLD.register((original, entity, origin, destination) -> {\n${t.run(at("entity", "destination"))}\n});\n${FAB}.entity.event.v1.ServerEntityWorldChangeEvents.AFTER_PLAYER_CHANGE_WORLD.register((player, origin, destination) -> {\n${t.run(at("player", "destination"))}\n});`,
      "fabric-26.3": (t) => `${FAB}.entity.event.v1.ServerEntityLevelChangeEvents.AFTER_ENTITY_CHANGE_LEVEL.register((original, entity, origin, destination) -> {\n${t.run(at("entity", "destination"))}\n});\n${FAB}.entity.event.v1.ServerEntityLevelChangeEvents.AFTER_PLAYER_CHANGE_LEVEL.register((player, origin, destination) -> {\n${t.run(at("player", "destination"))}\n});`,
    },
  },
  {
    // Forge 1.16.5 has no totem event: the last damage listener checks that the damage kills and a totem is in hand (the
    // test of LivingEntity.checkTotemDeathProtection, which runs right after); the totem is used anyway there.
    id: "entity_uses_totem", side: "server", deps: [...PLAYER_DEPS, "itemstack", "damagesource"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.living.LivingUseTotemEvent`, `net.minecraft.world.entity.LivingEntity living = event.getEntity();\nif (living.level().isClientSide()) return;\n${t.run({ ...at("living", MODERN_LEVEL("living")), itemstack: "event.getTotem()", damagesource: "event.getSource()" }, "event.setCanceled(true);")}`),
      forge: (t) => fgAt("LOWEST", `${FG}.entity.living.LivingDamageEvent`, `net.minecraft.entity.LivingEntity living = event.getEntityLiving();
if (living.level.isClientSide() || event.getSource().isBypassInvul() || event.getAmount() < living.getHealth()) return;
net.minecraft.item.ItemStack totem = living.getMainHandItem().getItem() == net.minecraft.item.Items.TOTEM_OF_UNDYING ? living.getMainHandItem() : living.getOffhandItem().getItem() == net.minecraft.item.Items.TOTEM_OF_UNDYING ? living.getOffhandItem() : null;
if (totem == null) return;
${t.run({ ...at("living", LEGACY_LEVEL("living")), itemstack: "totem.copy()", damagesource: "event.getSource()" })}`),
      fabric: (t) => hook("Totem", "living, stack, source", t, { ...at("living", MODERN_LEVEL("living")), itemstack: "stack", damagesource: "source" }),
    },
  },
  {
    // entity: what caused the explosion (a creeper, primed TNT, ...), may be empty.
    id: "explosion_occurs", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.level.ExplosionEvent.Start`, `if (event.getLevel().isClientSide()) return;\n${t.run({ ...atVec("event.getExplosion().center()", "event.getLevel()"), entity: "event.getExplosion().getDirectSourceEntity()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.world.ExplosionEvent.Start`, `if (event.getWorld().isClientSide()) return;\n${t.run({ ...atVec("event.getExplosion().getPosition()", "event.getWorld()"), entity: "event.getExplosion().getExploder()" }, "event.setCanceled(true);")}`),
      fabric: (t) => hook("Explosion", "world, center, source", t, { ...atVec("center", "world"), entity: "source" }),
    },
  },
  {
    id: "farmland_trampled", side: "server", deps: ["x", "y", "z", "world", "entity", "blockstate", "distance"],
    code: {
      neoforge: (t) => nf(`${NF}.level.BlockEvent.FarmlandTrampleEvent`, `if (event.getLevel().isClientSide()) return;\n${t.run({ ...atPos("event.getPos()", "event.getLevel()"), entity: "event.getEntity()", blockstate: "event.getState()", distance: "event.getFallDistance()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.world.BlockEvent.FarmlandTrampleEvent`, `if (event.getWorld().isClientSide()) return;\n${t.run({ ...atPos("event.getPos()", "event.getWorld()"), entity: "event.getEntity()", blockstate: "event.getState()", distance: "event.getFallDistance()" }, "event.setCanceled(true);")}`),
      fabric: (t) => hook("Farmland", "world, pos, state, entity", t, { ...atPos("pos", "world"), entity: "entity", blockstate: "state", distance: "entity.fallDistance" }),
    },
  },
  {
    // MCreator's name for a player dropping (tossing) an item; Fabric: the drop key.
    id: "gem_dropped", side: "server", deps: [...PLAYER_DEPS, "itemstack"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.item.ItemTossEvent`, `net.minecraft.world.entity.player.Player player = event.getPlayer();\nif (player.level().isClientSide()) return;\n${t.run({ ...at("player", MODERN_LEVEL("player")), itemstack: "event.getEntity().getItem()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.item.ItemTossEvent`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (player.level.isClientSide()) return;\n${t.run({ ...at("player", LEGACY_LEVEL("player")), itemstack: "event.getEntityItem().getItem()" }, "event.setCanceled(true);")}`),
      fabric: (t) => hook("Toss", "player, stack", t, { ...at("player", MODERN_LEVEL("player")), itemstack: "stack" }),
    },
  },
  {
    // MCreator's name for an item entity despawning of age; entity: the item entity. Cancel gives it another life.
    id: "gem_expired", side: "server", deps: [...PLAYER_DEPS, "itemstack"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.item.ItemExpireEvent`, `net.minecraft.world.entity.item.ItemEntity item = event.getEntity();\n${t.run({ ...at("item", MODERN_LEVEL("item")), itemstack: "item.getItem()" }, "event.addExtraLife(6000);")}`),
      forge: (t) => fg(`${FG}.entity.item.ItemExpireEvent`, `net.minecraft.entity.item.ItemEntity item = event.getEntityItem();\n${t.run({ ...at("item", LEGACY_LEVEL("item")), itemstack: "item.getItem()" }, "event.setCanceled(true);")}`),
      fabric: (t) => hook("Expire", "item", t, { ...at("item", MODERN_LEVEL("item")), itemstack: "item.getItem()" }),
    },
  },
  {
    // A player's tool or armor broke.
    id: "item_destroyed", side: "server", deps: [...PLAYER_DEPS, "itemstack"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerDestroyItemEvent`, `net.minecraft.world.entity.player.Player player = event.getEntity();\nif (player.level().isClientSide()) return;\n${t.run({ ...at("player", MODERN_LEVEL("player")), itemstack: "event.getOriginal()" })}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerDestroyItemEvent`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (player.level.isClientSide()) return;\n${t.run({ ...at("player", LEGACY_LEVEL("player")), itemstack: "event.getOriginal()" })}`),
      fabric: (t) => hook("ItemBroken", "player, stack", t, { ...at("player", MODERN_LEVEL("player")), itemstack: "stack" }),
    },
  },
  {
    // Client: the player joined a world (single player or a server). Runs on the client; server blocks reach the server.
    id: "minecraft_world_loaded", side: "client", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf("net.neoforged.neoforge.client.event.ClientPlayerNetworkEvent.LoggingIn", `net.minecraft.world.entity.player.Player player = event.getPlayer();\n${t.run(at("player", MODERN_LEVEL("player")))}`),
      forge: (t) => fg("net.minecraftforge.client.event.ClientPlayerNetworkEvent.LoggedInEvent", `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (player == null) return;\n${t.run(at("player", LEGACY_LEVEL("player")))}`),
      fabric: (t) => `${FAB}.client.networking.v1.ClientPlayConnectionEvents.JOIN.register((handler, sender, client) -> {\nnet.minecraft.world.entity.player.Player player = client.player;\nif (player == null) return;\n${t.run(at("player", MODERN_LEVEL("player")))}\n});`,
    },
  },
  {
    // Client: the player is leaving the world.
    id: "minecraft_world_unloaded", side: "client", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf("net.neoforged.neoforge.client.event.ClientPlayerNetworkEvent.LoggingOut", `net.minecraft.world.entity.player.Player player = event.getPlayer();\nif (player == null) return;\n${t.run(at("player", MODERN_LEVEL("player")))}`),
      forge: (t) => fg("net.minecraftforge.client.event.ClientPlayerNetworkEvent.LoggedOutEvent", `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (player == null) return;\n${t.run(at("player", LEGACY_LEVEL("player")))}`),
      fabric: (t) => `${FAB}.client.networking.v1.ClientPlayConnectionEvents.DISCONNECT.register((handler, client) -> {\nnet.minecraft.world.entity.player.Player player = client.player;\nif (player == null) return;\n${t.run(at("player", MODERN_LEVEL("player")))}\n});`,
    },
  },
  {
    // Client: once, when the mod's client setup runs.
    id: "mod_clientload", side: "client", deps: [],
    code: {
      neoforge: (t) => `modBus.addListener(net.neoforged.fml.event.lifecycle.FMLClientSetupEvent.class, event -> {\n${t.run({})}\n});`,
      forge: (t) => `modBus.addListener(net.minecraftforge.eventbus.api.EventPriority.NORMAL, false, net.minecraftforge.fml.event.lifecycle.FMLClientSetupEvent.class, event -> {\n${t.run({})}\n});`,
      fabric: (t) => t.run({}),
    },
  },
  {
    // Advancements with a display only (not the hidden recipe unlocks).
    id: "player_completes_advancement", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.AdvancementEvent.AdvancementEarnEvent`, `net.minecraft.world.entity.player.Player player = event.getEntity();\nif (player.level().isClientSide() || event.getAdvancement().value().display().isEmpty()) return;\n${t.run(at("player", MODERN_LEVEL("player")))}`),
      forge: (t) => fg(`${FG}.entity.player.AdvancementEvent`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (player.level.isClientSide() || event.getAdvancement().getDisplay() == null) return;\n${t.run(at("player", LEGACY_LEVEL("player")))}`),
      fabric: (t) => hook("Advancement", "player", t, at("player", MODERN_LEVEL("player"))),
    },
  },
  {
    // entity: the target, sourceentity: the player. Fabric tells after the hit landed, so there it cannot be cancelled.
    id: "player_critical_hit", side: "server", deps: [...PLAYER_DEPS, "sourceentity"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.CriticalHitEvent`, `net.minecraft.world.entity.player.Player player = event.getEntity();\nif (player.level().isClientSide() || !event.isCriticalHit()) return;\n${t.run({ ...at("event.getTarget()", MODERN_LEVEL("player")), sourceentity: "player" }, "event.setCriticalHit(false);")}`),
      forge: (t) => fg(`${FG}.entity.player.CriticalHitEvent`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (player.level.isClientSide() || !(event.getResult() == net.minecraftforge.eventbus.api.Event.Result.ALLOW || (event.getResult() == net.minecraftforge.eventbus.api.Event.Result.DEFAULT && event.isVanillaCritical()))) return;\n${t.run({ ...at("event.getTarget()", LEGACY_LEVEL("player")), sourceentity: "player" }, FG_DENY)}`),
      fabric: (t) => hook("Crit", "player, target", t, { ...at("target", MODERN_LEVEL("player")), sourceentity: "player" }),
    },
  },
  {
    // itemstack: the first item caught.
    id: "player_fishes_item", side: "server", deps: [...PLAYER_DEPS, "itemstack"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.ItemFishedEvent`, `net.minecraft.world.entity.player.Player player = event.getEntity();\nif (player.level().isClientSide()) return;\n${t.run({ ...at("player", MODERN_LEVEL("player")), itemstack: "event.getDrops().isEmpty() ? net.minecraft.world.item.ItemStack.EMPTY : event.getDrops().get(0)" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.player.ItemFishedEvent`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (player.level.isClientSide()) return;\n${t.run({ ...at("player", LEGACY_LEVEL("player")), itemstack: "event.getDrops().isEmpty() ? net.minecraft.item.ItemStack.EMPTY : event.getDrops().get(0)" }, "event.setCanceled(true);")}`),
      fabric: (t) => hook("Fish", "player, stack", t, { ...at("player", MODERN_LEVEL("player")), itemstack: "stack" }),
    },
  },
  {
    // A player tries to sleep; x, y, z: the bed. Cancel keeps the player awake.
    id: "player_in_bed", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.CanPlayerSleepEvent`, `net.minecraft.world.entity.player.Player player = event.getEntity();\n${t.run({ ...atPos("event.getPos()", "event.getLevel()"), entity: "player" }, "event.setProblem(net.minecraft.world.entity.player.Player.BedSleepingProblem.OTHER_PROBLEM);")}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerSleepInBedEvent`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (player.level.isClientSide()) return;\n${t.run({ ...atPos("event.getPos()", LEGACY_LEVEL("player")), entity: "player" }, "event.setResult(net.minecraft.entity.player.PlayerEntity.SleepResult.OTHER_PROBLEM);")}`),
      fabric: (t) => `${FAB}.entity.event.v1.EntitySleepEvents.ALLOW_SLEEPING.register((player, pos) -> {\nif (player.level().isClientSide()) return null;\n${t.run({ ...atPos("pos", MODERN_LEVEL("player")), entity: "player" }, "return net.minecraft.world.entity.player.Player.BedSleepingProblem.OTHER_PROBLEM;")}\nreturn null;\n});`,
    },
  },
  {
    // Client: attack clicked at nothing (no block or entity in reach).
    id: "player_left_click_air", side: "client", deps: [...PLAYER_DEPS, "itemstack"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerInteractEvent.LeftClickEmpty`, `net.minecraft.world.entity.player.Player player = event.getEntity();\n${t.run({ ...at("player", "event.getLevel()"), itemstack: "event.getItemStack()" })}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerInteractEvent.LeftClickEmpty`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\n${t.run({ ...at("player", "event.getWorld()"), itemstack: "event.getItemStack()" })}`),
      fabric: (t) => hook("LeftClickAir", "player", t, { ...at("player", MODERN_LEVEL("player")), itemstack: "player.getMainHandItem()" }),
    },
  },
  {
    // Client: use clicked at nothing with an empty main hand.
    id: "player_right_click_empty_hand", side: "client", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerInteractEvent.RightClickEmpty`, `if (event.getHand() != net.minecraft.world.InteractionHand.MAIN_HAND) return;\nnet.minecraft.world.entity.player.Player player = event.getEntity();\n${t.run(at("player", "event.getLevel()"))}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerInteractEvent.RightClickEmpty`, `if (event.getHand() != net.minecraft.util.Hand.MAIN_HAND) return;\nnet.minecraft.entity.player.PlayerEntity player = event.getPlayer();\n${t.run(at("player", "event.getWorld()"))}`),
      fabric: (t) => hook("RightClickEmpty", "player", t, at("player", MODERN_LEVEL("player"))),
    },
  },
  ...useItemTriggers(),
  {
    id: "player_wakes_up", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerWakeUpEvent`, `net.minecraft.world.entity.player.Player player = event.getEntity();\nif (player.level().isClientSide()) return;\n${t.run(at("player", MODERN_LEVEL("player")))}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerWakeUpEvent`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (player.level.isClientSide()) return;\n${t.run(at("player", LEGACY_LEVEL("player")))}`),
      fabric: (t) => `${FAB}.entity.event.v1.EntitySleepEvents.STOP_SLEEPING.register((entity, pos) -> {\nif (!(entity instanceof net.minecraft.world.entity.player.Player player) || player.level().isClientSide()) return;\n${t.run(at("player", MODERN_LEVEL("player")))}\n});`,
    },
  },
  {
    // amount: the experience points added (negative when taken).
    id: "player_xp_change", side: "server", deps: [...PLAYER_DEPS, "amount"],
    code: {
      neoforge: (t) => nf(`${NF}.entity.player.PlayerXpEvent.XpChange`, `net.minecraft.world.entity.player.Player player = event.getEntity();\nif (player.level().isClientSide()) return;\n${t.run({ ...at("player", MODERN_LEVEL("player")), amount: "event.getAmount()" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.entity.player.PlayerXpEvent.XpChange`, `net.minecraft.entity.player.PlayerEntity player = event.getPlayer();\nif (player.level.isClientSide()) return;\n${t.run({ ...at("player", LEGACY_LEVEL("player")), amount: "event.getAmount()" }, "event.setCanceled(true);")}`),
      fabric: (t) => hook("XpPoints", "player, amount", t, { ...at("player", MODERN_LEVEL("player")), amount: "amount" }),
    },
  },
  {
    // MCreator's name for a sapling growing into a tree (saplings only; NeoForge's event also covers mushrooms and fungi).
    id: "sapling_glow", side: "server", deps: ["x", "y", "z", "world", "blockstate"],
    code: {
      neoforge: (t) => nf(`${NF}.level.BlockGrowFeatureEvent`, `if (event.getLevel().isClientSide() || !(event.getLevel().getBlockState(event.getPos()).getBlock() instanceof net.minecraft.world.level.block.SaplingBlock)) return;\n${t.run({ ...atPos("event.getPos()", "event.getLevel()"), blockstate: "event.getLevel().getBlockState(event.getPos())" }, "event.setCanceled(true);")}`),
      forge: (t) => fg(`${FG}.world.SaplingGrowTreeEvent`, `if (event.getWorld().isClientSide()) return;\n${t.run({ ...atPos("event.getPos()", "event.getWorld()"), blockstate: "event.getWorld().getBlockState(event.getPos())" }, FG_DENY)}`),
      fabric: (t) => hook("TreeGrow", "world, pos, state", t, { ...atPos("pos", "world"), blockstate: "state" }),
    },
  },
  {
    // x, y, z: where the zombies would spawn; entity: the player the siege is for (Fabric: the nearest player).
    id: "village_siege", side: "server", deps: PLAYER_DEPS,
    code: {
      neoforge: (t) => nf(`${NF}.village.VillageSiegeEvent`, t.run({ ...atVec("event.getAttemptedSpawnPos()", "event.getLevel()"), entity: "event.getPlayer()" }, "event.setCanceled(true);")),
      forge: (t) => fg("net.minecraftforge.event.village.VillageSiegeEvent", t.run({ ...atVec("event.getAttemptedSpawnPos()", "event.getWorld()"), entity: "event.getPlayer()" }, "event.setCanceled(true);")),
      fabric: (t) => hook("Siege", "world, player, pos", t, { ...atPos("pos", "world"), entity: "player" }),
    },
  },
  {
    // Radial menus (Q227): the shared runtime (src/generator/radial.ts) calls its listeners after a slice's action ran.
    id: "radial_slice_chosen", side: "server", deps: [...PLAYER_DEPS, "menu", "tab", "slice"],
    code: {
      "1.16.5": (t) => `${RADIAL_LISTENERS}.add((player, menu, tab, slice) -> {\n${t.run({ ...at("player", LEGACY_LEVEL("player")), menu: "menu", tab: "tab", slice: "slice" })}\n});`,
      modern: (t) => `${RADIAL_LISTENERS}.add((player, menu, tab, slice) -> {\n${t.run({ ...at("player", MODERN_LEVEL("player")), menu: "menu", tab: "tab", slice: "slice" })}\n});`,
    },
  },
  {
    // The world map (Q518): x, y, z are the waypoint's; the shared runtime (src/generator/worldMap.ts) calls its listeners.
    id: "map_waypoint_clicked", side: "server", deps: [...PLAYER_DEPS, "waypoint"],
    code: {
      "1.16.5": (t) => `${WORLD_MAP_LISTENERS}.add((player, waypoint, x, y, z) -> {\n${t.run({ x: "x", y: "y", z: "z", world: LEGACY_LEVEL("player"), entity: "player", waypoint: "waypoint" })}\n});`,
      modern: (t) => `${WORLD_MAP_LISTENERS}.add((player, waypoint, x, y, z) -> {\n${t.run({ x: "x", y: "y", z: "z", world: MODERN_LEVEL("player"), entity: "player", waypoint: "waypoint" })}\n});`,
    },
  },
];

export const GLOBAL_TRIGGERS_BY_ID: ReadonlyMap<string, GlobalTrigger> = new Map(GLOBAL_TRIGGERS.map((t) => [t.id, t]));

/**
 * Element triggers: a procedure field of a generated element type becomes an override in the element's class.
 * `call(deps)` is the call expression of the field's procedure; `returns` is set when the procedure returns a
 * value the override uses.
 */
export interface ElementTriggerCtx {
  call: (deps: Deps) => string;
  /** Java type returned by the procedure, when it returns one. */
  returns?: string;
  /** Extra statements of the element's own behaviour that this override must keep (start using, ...). */
  extra?: string;
}

export interface ElementTrigger {
  id: string;
  side: "server" | "client";
  /** One overriding method (Java class member). */
  member: Partial<Record<CodeKey, ((t: ElementTriggerCtx) => string) | null>>;
  /**
   * Triggers overriding the same method name it (`shares`): when an element sets several, the first in field order
   * writes the override and the others' `statement` runs inside it, with the same parameter names, through `extra`.
   */
  shares?: string;
  statement?: Partial<Record<CodeKey, ((t: ElementTriggerCtx) => string) | null>>;
  /** MCEdge's own Fabric event (fabricHooks.ts) the Fabric member listens to; generated when an element uses it. */
  fabricHook?: string;
}

const ov =(signature: string, body: string) => `\n    @Override\n    ${signature} {\n${body.split("\n").map((l) => `        ${l}`).join("\n")}\n    }\n`;
const ML = "net.minecraft.world.level.Level";
const MI = "net.minecraft.world.item";
const LI = "net.minecraft.item";
const ACTIONS = { legacy: "net.minecraft.util.ActionResultType", modern: "net.minecraft.world.InteractionResult" };
const clientEntity = (gen: "legacy" | "modern") => void gen;
void clientEntity;
const CLIENT_HELPERS = (pkg: string) => `${pkg}.procedures.client.ProcedureClientHelpers`;

/** Modern finishUsingItem override of an item with a finish procedure; `back` is the extra argument 26.x gives placeItemBackInInventory. */
function finishUsing(t: ElementTriggerCtx, back: string): string {
  const stack = `${MI}.ItemStack`;
  return ov(`public ${stack} finishUsingItem(${stack} itemstack, ${ML} world, net.minecraft.world.entity.LivingEntity entity)`,
    `${t.extra ? `${stack} remainder = ${t.extra};\n` : ""}${stack} retval = super.finishUsingItem(itemstack, world, entity);\nif (!world.isClientSide()) ${t.call({ ...at("entity", "world"), itemstack: "itemstack" })};${t.extra ? `\nif (retval.isEmpty()) return remainder;\nif (entity instanceof net.minecraft.world.entity.player.Player player && !player.getAbilities().instabuild) {\n    player.getInventory().placeItemBackInInventory(remainder${back});\n}` : ""}\nreturn retval;`);
}

/** Signatures of methods several triggers override together (see `shares`); the bodies use these parameter names. */
const INVENTORY_TICK = {
  legacy: `public void inventoryTick(${LI}.ItemStack itemstack, net.minecraft.world.World world, net.minecraft.entity.Entity entity, int slot, boolean selected)`,
  v1211: `public void inventoryTick(${MI}.ItemStack itemstack, ${ML} world, net.minecraft.world.entity.Entity entity, int slot, boolean selected)`,
  modern: `public void inventoryTick(${MI}.ItemStack itemstack, net.minecraft.server.level.ServerLevel world, net.minecraft.world.entity.Entity entity, net.minecraft.world.entity.EquipmentSlot slot)`,
};
const NEIGHBOR_CHANGED = {
  legacy: "public void neighborChanged(net.minecraft.block.BlockState blockstate, net.minecraft.world.World world, net.minecraft.util.math.BlockPos pos, net.minecraft.block.Block neighbor, net.minecraft.util.math.BlockPos fromPos, boolean moving)",
  v1211: `protected void neighborChanged(net.minecraft.world.level.block.state.BlockState blockstate, ${ML} world, net.minecraft.core.BlockPos pos, net.minecraft.world.level.block.Block neighbor, net.minecraft.core.BlockPos fromPos, boolean moving)`,
  modern: `protected void neighborChanged(net.minecraft.world.level.block.state.BlockState blockstate, ${ML} world, net.minecraft.core.BlockPos pos, net.minecraft.world.level.block.Block neighbor, net.minecraft.world.level.redstone.Orientation orientation, boolean moving)`,
};
const more = (t: ElementTriggerCtx) => (t.extra ? `\n${t.extra}` : "");

/** An instance initializer adding a listener to one of MCEdge's Fabric events; `this` in `body` is the element. */
const elementHook = (pkg: string, id: string, args: string, body: string) =>
  `\n    {\n        ${pkg}.procedures.${hookListeners(id)}.add((${args}) -> {\n${body.split("\n").map((l) => `            ${l}`).join("\n")}\n        });\n    }\n`;

/** The redstone procedures run on each neighbour update while the block is powered (on) or not (off), like MCreator's. */
function redstoneTriggers(): ElementTrigger[] {
  return (["on", "off"] as const).map((state): ElementTrigger => {
    const statement = (t: ElementTriggerCtx) => `if (!world.isClientSide() && world.getBestNeighborSignal(pos) ${state === "on" ? "> 0" : "== 0"}) ${t.call({ ...atPos("pos", "world"), blockstate: "blockstate" })};`;
    return {
      id: `block_redstone_${state}`, side: "server", shares: "neighborChanged",
      statement: { all: statement },
      member: {
        "1.16.5": (t) => ov(NEIGHBOR_CHANGED.legacy, `super.neighborChanged(blockstate, world, pos, neighbor, fromPos, moving);\n${statement(t)}${more(t)}`),
        "1.21.1": (t) => ov(NEIGHBOR_CHANGED.v1211, `super.neighborChanged(blockstate, world, pos, neighbor, fromPos, moving);\n${statement(t)}${more(t)}`),
        modern: (t) => ov(NEIGHBOR_CHANGED.modern, `super.neighborChanged(blockstate, world, pos, neighbor, orientation, moving);\n${statement(t)}${more(t)}`),
      },
    };
  });
}

/** Fabric's block breaking asks no block whether it drops: without the condition the block awards the stat and exhaustion only. */
function keptDrops(t: ElementTriggerCtx, level: string, player: string): string {
  return ov(`public void playerDestroy(${level} world, ${player} entity, net.minecraft.core.BlockPos pos, net.minecraft.world.level.block.state.BlockState blockstate, net.minecraft.world.level.block.entity.BlockEntity blockEntity, ${MI}.ItemStack tool)`,
    `if (world.isClientSide() || ${t.call({ ...atPos("pos", "world"), entity: "entity", blockstate: "blockstate" })}) {\n    super.playerDestroy(world, entity, pos, blockstate, blockEntity, tool);\n    return;\n}\nentity.awardStat(net.minecraft.stats.Stats.BLOCK_MINED.get(this));\nentity.causeFoodExhaustion(0.005F);`);
}

/** 1.16.5 effect listening to a Forge living event of an entity that has it (`this` is the effect). */
const legacyEffectListener = (event: string, call: string) => `
    {
        net.minecraftforge.common.MinecraftForge.EVENT_BUS.addListener(net.minecraftforge.eventbus.api.EventPriority.NORMAL, false, ${event}.class, event -> {
            net.minecraft.entity.LivingEntity entity = event.getEntityLiving();
            if (!entity.level.isClientSide() && entity.getEffect(this) != null) ${call};
        });
    }
`;

/** The held-item tick: the item is in a hand (1.16.5 and 1.21.1 report the selected hotbar slot as `selected`). */
const handTick = {
  legacy: (t: ElementTriggerCtx) => `if (!world.isClientSide() && (selected || entity instanceof net.minecraft.entity.LivingEntity && ((net.minecraft.entity.LivingEntity) entity).getOffhandItem() == itemstack)) ${t.call({ ...at("entity", "world"), itemstack: "itemstack", slot: "slot" })};`,
  v1211: (t: ElementTriggerCtx) => `if (!world.isClientSide() && (selected || entity instanceof net.minecraft.world.entity.LivingEntity living && living.getOffhandItem() == itemstack)) ${t.call({ ...at("entity", "world"), itemstack: "itemstack", slot: "slot" })};`,
  modern: (t: ElementTriggerCtx) => `if (slot == net.minecraft.world.entity.EquipmentSlot.MAINHAND || slot == net.minecraft.world.entity.EquipmentSlot.OFFHAND) ${t.call({ ...at("entity", "world"), itemstack: "itemstack", slot: "slot.getIndex()" })};`,
};

/**
 * Item, tool, armor and block hook fields (Q301). Armor ticks and piglin conditions are written per piece by the armor
 * module; these entries give their side and Fabric event.
 */
function hookFieldTriggers(pkg: string): ElementTrigger[] {
  const swingCall = (t: ElementTriggerCtx, level: string) => t.call({ ...at("entity", level), itemstack: "itemstack" });
  return [
    {
      id: "item_hand_tick", side: "server", shares: "inventoryTick",
      statement: { "1.16.5": handTick.legacy, "1.21.1": handTick.v1211, modern: handTick.modern },
      member: {
        "1.16.5": (t) => ov(INVENTORY_TICK.legacy, `super.inventoryTick(itemstack, world, entity, slot, selected);\n${handTick.legacy(t)}${more(t)}`),
        "1.21.1": (t) => ov(INVENTORY_TICK.v1211, `super.inventoryTick(itemstack, world, entity, slot, selected);\n${handTick.v1211(t)}${more(t)}`),
        modern: (t) => ov(INVENTORY_TICK.modern, `super.inventoryTick(itemstack, world, entity, slot);\n${handTick.modern(t)}${more(t)}`),
      },
    },
    {
      // time = the use ticks left. `extra` is the item's own use tick (a ranged item shooting while held).
      id: "item_using_tick", side: "server",
      member: {
        "1.16.5": (t) => ov(`public void onUseTick(net.minecraft.world.World world, net.minecraft.entity.LivingEntity entity, ${LI}.ItemStack itemstack, int time)`,
          `super.onUseTick(world, entity, itemstack, time);${more(t)}\nif (!world.isClientSide()) ${t.call({ ...at("entity", "world"), itemstack: "itemstack", time: "time" })};`),
        modern: (t) => ov(`public void onUseTick(${ML} world, net.minecraft.world.entity.LivingEntity entity, ${MI}.ItemStack itemstack, int time)`,
          `super.onUseTick(world, entity, itemstack, time);${more(t)}\nif (!world.isClientSide()) ${t.call({ ...at("entity", "world"), itemstack: "itemstack", time: "time" })};`),
      },
    },
    {
      // entity = the item entity, destroyed by damage (fire, lava, cactus, an explosion).
      id: "item_entity_destroyed", side: "server", fabricHook: "ItemDestroyed",
      member: {
        // Forge 1.16.5 items have no such method: the item spawns its own item entity, which reports its destruction.
        "1.16.5": (t) => ov(`public boolean hasCustomEntity(${LI}.ItemStack itemstack)`, "return true;")
          + ov(`public net.minecraft.entity.Entity createEntity(net.minecraft.world.World world, net.minecraft.entity.Entity location, ${LI}.ItemStack itemstack)`,
            `net.minecraft.entity.item.ItemEntity item = new net.minecraft.entity.item.ItemEntity(world, location.getX(), location.getY(), location.getZ(), itemstack) {
    @Override
    public boolean hurt(net.minecraft.util.DamageSource damagesource, float amount) {
        boolean result = super.hurt(damagesource, amount);
        if (!this.level.isClientSide() && !this.isAlive()) ${t.call({ ...at("this", "this.level"), itemstack: "this.getItem()", damagesource: "damagesource" })};
        return result;
    }
};
item.setDeltaMovement(location.getDeltaMovement());
item.setPickUpDelay(location.saveWithoutId(new net.minecraft.nbt.CompoundNBT()).getShort("PickupDelay"));
if (location instanceof net.minecraft.entity.item.ItemEntity) item.setThrower(((net.minecraft.entity.item.ItemEntity) location).getThrower());
return item;`),
        neoforge: (t) => ov("public void onDestroyed(net.minecraft.world.entity.item.ItemEntity entity, net.minecraft.world.damagesource.DamageSource damagesource)",
          `super.onDestroyed(entity, damagesource);\nif (!entity.level().isClientSide()) ${t.call({ ...at("entity", "entity.level()"), itemstack: "entity.getItem()", damagesource: "damagesource" })};`),
        // Vanilla tells the item without the damage source: MCEdge's hook in ItemEntity.hurtServer tells both.
        fabric: (t) => elementHook(pkg, "ItemDestroyed", "entity, damagesource", `if (entity.getItem().getItem() != this) return false;\n${t.call({ ...at("entity", "entity.level()"), itemstack: "entity.getItem()", damagesource: "damagesource" })};\nreturn false;`),
      },
    },
    {
      id: "item_swing", side: "server", fabricHook: "Swing",
      member: {
        "1.16.5": (t) => ov(`public boolean onEntitySwing(${LI}.ItemStack itemstack, net.minecraft.entity.LivingEntity entity)`,
          `if (!entity.level.isClientSide()) ${swingCall(t, "entity.level")};\nreturn super.onEntitySwing(itemstack, entity);`),
        neoforge: (t) => ov(`public boolean onEntitySwing(${MI}.ItemStack itemstack, net.minecraft.world.entity.LivingEntity entity, net.minecraft.world.InteractionHand hand)`,
          `if (!entity.level().isClientSide()) ${swingCall(t, "entity.level()")};\nreturn super.onEntitySwing(itemstack, entity, hand);`),
        fabric: (t) => elementHook(pkg, "Swing", "entity, hand", `${MI}.ItemStack itemstack = entity.getItemInHand(hand);\nif (itemstack.getItem() != this) return false;\n${swingCall(t, "entity.level()")};\nreturn false;`),
      },
    },
    {
      // The drop key; Fabric: the drop key's packet (TossEvents).
      id: "item_dropped", side: "server", fabricHook: "Toss",
      member: {
        "1.16.5": (t) => ov(`public boolean onDroppedByPlayer(${LI}.ItemStack itemstack, net.minecraft.entity.player.PlayerEntity entity)`,
          `if (!entity.level.isClientSide()) ${swingCall(t, "entity.level")};\nreturn super.onDroppedByPlayer(itemstack, entity);`),
        neoforge: (t) => ov(`public boolean onDroppedByPlayer(${MI}.ItemStack itemstack, net.minecraft.world.entity.player.Player entity)`,
          `if (!entity.level().isClientSide()) ${swingCall(t, "entity.level()")};\nreturn super.onDroppedByPlayer(itemstack, entity);`),
        fabric: (t) => elementHook(pkg, "Toss", "entity, itemstack", `if (itemstack.getItem() != this) return false;\n${swingCall(t, "entity.level()")};\nreturn false;`),
      },
    },
    {
      // `extra` (1.16.5) is the tool's own drop test, which this override replaces.
      id: "tool_drop_condition", side: "server",
      member: {
        // Forge 1.16.5 asks the harvest level for blocks naming a tool, and isCorrectToolForDrops for the rest.
        "1.16.5": (t) => ov(`public int getHarvestLevel(${LI}.ItemStack itemstack, net.minecraftforge.common.ToolType tool, net.minecraft.entity.player.PlayerEntity player, net.minecraft.block.BlockState blockstate)`,
          `int level = super.getHarvestLevel(itemstack, tool, player, blockstate);\nreturn blockstate == null || level < 0 || ${t.call({ itemstack: "itemstack", blockstate: "blockstate" })} ? level : -1;`)
          + ov("public boolean isCorrectToolForDrops(net.minecraft.block.BlockState blockstate)",
            `return (${t.extra ?? "super.isCorrectToolForDrops(blockstate)"}) && ${t.call({ itemstack: `new ${LI}.ItemStack(this)`, blockstate: "blockstate" })};`),
        modern: (t) => ov(`public boolean isCorrectToolForDrops(${MI}.ItemStack itemstack, net.minecraft.world.level.block.state.BlockState blockstate)`,
          `return super.isCorrectToolForDrops(itemstack, blockstate) && ${t.call({ itemstack: "itemstack", blockstate: "blockstate" })};`),
      },
    },
    { id: "armor_tick", side: "server", member: {} },
    { id: "armor_piglin_neutral", side: "server", member: {}, fabricHook: "PiglinNeutral" },
    { id: "effect_expired", side: "server", member: {}, fabricHook: "EffectRemoved" },
  ];
}

/** Element triggers need the mod package for the client helpers; filled in by elementTriggers(). */
export function elementTriggers(pkg: string): ElementTrigger[] {
  const ch = CLIENT_HELPERS(pkg);
  return [
    ...hookFieldTriggers(pkg),
    {
      id: "item_right_clicked", side: "server",
      member: {
        "1.16.5": (t) => ov(`public net.minecraft.util.ActionResult<${LI}.ItemStack> use(net.minecraft.world.World world, net.minecraft.entity.player.PlayerEntity entity, net.minecraft.util.Hand hand)`,
          `net.minecraft.util.ActionResult<${LI}.ItemStack> result = super.use(world, entity, hand);${t.extra ? `\n${t.extra}\nresult = net.minecraft.util.ActionResult.consume(entity.getItemInHand(hand));` : ""}\nif (!world.isClientSide()) ${t.call({ ...at("entity", "world"), itemstack: "entity.getItemInHand(hand)" })};\nreturn result;`),
        "1.21.1": (t) => ov(`public net.minecraft.world.InteractionResultHolder<${MI}.ItemStack> use(${ML} world, net.minecraft.world.entity.player.Player entity, net.minecraft.world.InteractionHand hand)`,
          `net.minecraft.world.InteractionResultHolder<${MI}.ItemStack> result = super.use(world, entity, hand);${t.extra ? `\n${t.extra}\nresult = net.minecraft.world.InteractionResultHolder.consume(entity.getItemInHand(hand));` : ""}\nif (!world.isClientSide()) ${t.call({ ...at("entity", "world"), itemstack: "entity.getItemInHand(hand)" })};\nreturn result;`),
        modern: (t) => ov(`public net.minecraft.world.InteractionResult use(${ML} world, net.minecraft.world.entity.player.Player entity, net.minecraft.world.InteractionHand hand)`,
          `net.minecraft.world.InteractionResult result = super.use(world, entity, hand);${t.extra ? `\n${t.extra}\nresult = net.minecraft.world.InteractionResult.CONSUME;` : ""}\nif (!world.isClientSide()) ${t.call({ ...at("entity", "world"), itemstack: "entity.getItemInHand(hand)" })};\nreturn result;`),
      },
    },
    {
      id: "item_right_clicked_block", side: "server",
      // MCreator's onItemUseFirst: runs before the clicked block's own use, so a machine that consumes the click still sees the item.
      member: {
        "1.16.5": (t) => ov(`public ${ACTIONS.legacy} onItemUseFirst(${LI}.ItemStack stack, net.minecraft.item.ItemUseContext context)`,
          `${ACTIONS.legacy} result = super.onItemUseFirst(stack, context);\nnet.minecraft.world.World world = context.getLevel();\nnet.minecraft.util.math.BlockPos pos = context.getClickedPos();\nif (world.isClientSide()) return result;\n${t.returns ? "return " : ""}${t.call({ ...atPos("pos", "world"), entity: "context.getPlayer()", itemstack: "context.getItemInHand()", direction: "context.getClickedFace()", blockstate: "world.getBlockState(pos)" })};${t.returns ? "" : "\nreturn result;"}`),
        modern: (t) => ov(`public ${ACTIONS.modern} onItemUseFirst(${MI}.ItemStack stack, ${MI}.context.UseOnContext context)`,
          `${ACTIONS.modern} result = super.onItemUseFirst(stack, context);\n${ML} world = context.getLevel();\nnet.minecraft.core.BlockPos pos = context.getClickedPos();\nif (world.isClientSide()) return result;\n${t.returns ? "return " : ""}${t.call({ ...atPos("pos", "world"), entity: "context.getPlayer()", itemstack: "context.getItemInHand()", direction: "context.getClickedFace()", blockstate: "world.getBlockState(pos)" })};${t.returns ? "" : "\nreturn result;"}`),
        // Fabric has no item hook before the block's use: a callback registered by the item instance does the same (UseBlockCallback runs first).
        fabric: (t) => `\n    {\n        ${FAB}.event.player.UseBlockCallback.EVENT.register((player, world, hand, hit) -> {\n            ${MI}.ItemStack itemstack = player.getItemInHand(hand);\n            if (itemstack.getItem() != this || world.isClientSide()) return ${ACTIONS.modern}.PASS;\n            net.minecraft.core.BlockPos pos = hit.getBlockPos();\n            ${t.returns ? "return " : ""}${t.call({ ...atPos("pos", "world"), entity: "player", itemstack: "itemstack", direction: "hit.getDirection()", blockstate: "world.getBlockState(pos)" })};${t.returns ? "" : `\n            return ${ACTIONS.modern}.PASS;`}\n        });\n    }\n`,
      },
    },
    {
      id: "item_crafted", side: "server",
      member: {
        "1.16.5": (t) => ov(`public void onCraftedBy(${LI}.ItemStack itemstack, net.minecraft.world.World world, net.minecraft.entity.player.PlayerEntity entity)`,
          `super.onCraftedBy(itemstack, world, entity);\nif (!world.isClientSide()) ${t.call({ ...at("entity", "world"), itemstack: "itemstack" })};`),
        "1.21.1": (t) => ov(`public void onCraftedBy(${MI}.ItemStack itemstack, ${ML} world, net.minecraft.world.entity.player.Player entity)`,
          `super.onCraftedBy(itemstack, world, entity);\nif (!world.isClientSide()) ${t.call({ ...at("entity", "world"), itemstack: "itemstack" })};`),
        modern: (t) => ov(`public void onCraftedBy(${MI}.ItemStack itemstack, net.minecraft.world.entity.player.Player entity)`,
          `super.onCraftedBy(itemstack, entity);\nif (!entity.level().isClientSide()) ${t.call({ ...at("entity", "entity.level()"), itemstack: "itemstack" })};`),
      },
    },
    {
      id: "item_entity_hit", side: "server",
      member: {
        "1.16.5": (t) => ov(`public boolean hurtEnemy(${LI}.ItemStack itemstack, net.minecraft.entity.LivingEntity entity, net.minecraft.entity.LivingEntity sourceentity)`,
          `boolean result = super.hurtEnemy(itemstack, entity, sourceentity);\nif (!entity.level.isClientSide()) ${t.call({ ...at("entity", "entity.level"), sourceentity: "sourceentity", itemstack: "itemstack" })};\nreturn result;`),
        "1.21.1": (t) => ov(`public boolean hurtEnemy(${MI}.ItemStack itemstack, net.minecraft.world.entity.LivingEntity entity, net.minecraft.world.entity.LivingEntity sourceentity)`,
          `boolean result = super.hurtEnemy(itemstack, entity, sourceentity);\nif (!entity.level().isClientSide()) ${t.call({ ...at("entity", "entity.level()"), sourceentity: "sourceentity", itemstack: "itemstack" })};\nreturn result;`),
        modern: (t) => ov(`public void hurtEnemy(${MI}.ItemStack itemstack, net.minecraft.world.entity.LivingEntity entity, net.minecraft.world.entity.LivingEntity sourceentity)`,
          `super.hurtEnemy(itemstack, entity, sourceentity);\nif (!entity.level().isClientSide()) ${t.call({ ...at("entity", "entity.level()"), sourceentity: "sourceentity", itemstack: "itemstack" })};`),
      },
    },
    {
      id: "item_inventory_tick", side: "server", shares: "inventoryTick",
      member: {
        "1.16.5": (t) => ov(INVENTORY_TICK.legacy,
          `super.inventoryTick(itemstack, world, entity, slot, selected);\nif (!world.isClientSide()) ${t.call({ ...at("entity", "world"), itemstack: "itemstack", slot: "slot" })};${more(t)}`),
        "1.21.1": (t) => ov(INVENTORY_TICK.v1211,
          `super.inventoryTick(itemstack, world, entity, slot, selected);\nif (!world.isClientSide()) ${t.call({ ...at("entity", "world"), itemstack: "itemstack", slot: "slot" })};${more(t)}`),
        modern: (t) => ov(INVENTORY_TICK.modern,
          `super.inventoryTick(itemstack, world, entity, slot);\n${t.call({ ...at("entity", "world"), itemstack: "itemstack", slot: "slot == null ? -1 : slot.getIndex()" })};${more(t)}`),
      },
    },
    {
      // The item finished being eaten or drunk. `extra` is the stack expression of the item left behind (eatResultItem):
      // it replaces the used-up stack, or goes back to the player, after the procedure ran (as MCreator did).
      id: "item_finish_using", side: "server",
      member: {
        "1.16.5": (t) => ov(`public ${LI}.ItemStack finishUsingItem(${LI}.ItemStack itemstack, net.minecraft.world.World world, net.minecraft.entity.LivingEntity entity)`,
          `${t.extra ? `${LI}.ItemStack remainder = ${t.extra};\n` : ""}${LI}.ItemStack retval = super.finishUsingItem(itemstack, world, entity);\nif (!world.isClientSide()) ${t.call({ ...at("entity", "world"), itemstack: "itemstack" })};${t.extra ? `\nif (retval.isEmpty()) return remainder;\nif (entity instanceof net.minecraft.entity.player.PlayerEntity && !((net.minecraft.entity.player.PlayerEntity) entity).abilities.instabuild) {\n    net.minecraft.entity.player.PlayerEntity player = (net.minecraft.entity.player.PlayerEntity) entity;\n    if (!player.inventory.add(remainder)) player.drop(remainder, false);\n}` : ""}\nreturn retval;`),
        modern: (t) => finishUsing(t, ""),
        "26.3": (t) => finishUsing(t, ", net.minecraft.util.Prediction.SERVER_ONLY"),
      },
    },
    {
      id: "item_stopped_using", side: "server",
      member: {
        "1.16.5": (t) => ov(`public void releaseUsing(${LI}.ItemStack itemstack, net.minecraft.world.World world, net.minecraft.entity.LivingEntity entity, int time)`,
          `super.releaseUsing(itemstack, world, entity, time);${more(t)}\nif (!world.isClientSide()) ${t.call({ ...at("entity", "world"), itemstack: "itemstack", time: "time" })};`),
        "1.21.1": (t) => ov(`public void releaseUsing(${MI}.ItemStack itemstack, ${ML} world, net.minecraft.world.entity.LivingEntity entity, int time)`,
          `super.releaseUsing(itemstack, world, entity, time);${more(t)}\nif (!world.isClientSide()) ${t.call({ ...at("entity", "world"), itemstack: "itemstack", time: "time" })};`),
        modern: (t) => ov(`public boolean releaseUsing(${MI}.ItemStack itemstack, ${ML} world, net.minecraft.world.entity.LivingEntity entity, int time)`,
          `boolean result = super.releaseUsing(itemstack, world, entity, time);${more(t)}\nif (!world.isClientSide()) ${t.call({ ...at("entity", "world"), itemstack: "itemstack", time: "time" })};\nreturn result;`),
      },
    },
    {
      id: "tool_block_destroyed", side: "server",
      member: {
        "1.16.5": (t) => ov(`public boolean mineBlock(${LI}.ItemStack itemstack, net.minecraft.world.World world, net.minecraft.block.BlockState blockstate, net.minecraft.util.math.BlockPos pos, net.minecraft.entity.LivingEntity entity)`,
          `boolean result = super.mineBlock(itemstack, world, blockstate, pos, entity);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", itemstack: "itemstack", blockstate: "blockstate" })};\nreturn result;`),
        modern: (t) => ov(`public boolean mineBlock(${MI}.ItemStack itemstack, ${ML} world, net.minecraft.world.level.block.state.BlockState blockstate, net.minecraft.core.BlockPos pos, net.minecraft.world.entity.LivingEntity entity)`,
          `boolean result = super.mineBlock(itemstack, world, blockstate, pos, entity);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", itemstack: "itemstack", blockstate: "blockstate" })};\nreturn result;`),
      },
    },
    {
      // The procedure returns the tooltip text; each line becomes a tooltip line.
      id: "item_tooltip", side: "client",
      member: {
        "1.16.5": (t) => ov(`public void appendHoverText(${LI}.ItemStack itemstack, net.minecraft.world.World world, java.util.List<net.minecraft.util.text.ITextComponent> tooltip, net.minecraft.client.util.ITooltipFlag flag)`,
          `super.appendHoverText(itemstack, world, tooltip, flag);${more(t)}\nnet.minecraft.entity.Entity entity = ${ch}.clientPlayer();\nif (entity == null) return;\nfor (String line : String.valueOf(${t.call({ ...at("entity", `${ch}.clientLevel()`), itemstack: "itemstack" })}).split("\\n")) tooltip.add(new net.minecraft.util.text.StringTextComponent(line));`),
        "1.21.1": (t) => ov(`public void appendHoverText(${MI}.ItemStack itemstack, ${MI}.Item.TooltipContext context, java.util.List<net.minecraft.network.chat.Component> tooltip, ${MI}.TooltipFlag flag)`,
          `super.appendHoverText(itemstack, context, tooltip, flag);${more(t)}\nnet.minecraft.world.entity.Entity entity = ${ch}.clientPlayer();\nif (entity == null) return;\nfor (String line : String.valueOf(${t.call({ ...at("entity", `${ch}.clientLevel()`), itemstack: "itemstack" })}).split("\\n")) tooltip.add(net.minecraft.network.chat.Component.literal(line));`),
        modern: (t) => ov(`public void appendHoverText(${MI}.ItemStack itemstack, ${MI}.Item.TooltipContext context, ${MI}.component.TooltipDisplay display, java.util.function.Consumer<net.minecraft.network.chat.Component> tooltip, ${MI}.TooltipFlag flag)`,
          `super.appendHoverText(itemstack, context, display, tooltip, flag);${more(t)}\nnet.minecraft.world.entity.Entity entity = ${ch}.clientPlayer();\nif (entity == null) return;\nfor (String line : String.valueOf(${t.call({ ...at("entity", `${ch}.clientLevel()`), itemstack: "itemstack" })}).split("\\n")) tooltip.accept(net.minecraft.network.chat.Component.literal(line));`),
      },
    },
    {
      id: "item_glow", side: "client",
      member: {
        "1.16.5": (t) => ov(`public boolean isFoil(${LI}.ItemStack itemstack)`,
          `net.minecraft.entity.Entity entity = ${ch}.clientPlayer();\nif (entity == null) return super.isFoil(itemstack);\nreturn ${t.call({ ...at("entity", `${ch}.clientLevel()`), itemstack: "itemstack" })};`),
        modern: (t) => ov(`public boolean isFoil(${MI}.ItemStack itemstack)`,
          `net.minecraft.world.entity.Entity entity = ${ch}.clientPlayer();\nif (entity == null) return super.isFoil(itemstack);\nreturn ${t.call({ ...at("entity", `${ch}.clientLevel()`), itemstack: "itemstack" })};`),
      },
    },
    {
      id: "block_right_clicked", side: "server",
      member: {
        "1.16.5": (t) => ov(`public ${ACTIONS.legacy} use(net.minecraft.block.BlockState blockstate, net.minecraft.world.World world, net.minecraft.util.math.BlockPos pos, net.minecraft.entity.player.PlayerEntity entity, net.minecraft.util.Hand hand, net.minecraft.util.math.BlockRayTraceResult hit)`,
          `if (world.isClientSide() || hand != net.minecraft.util.Hand.MAIN_HAND) return ${ACTIONS.legacy}.SUCCESS;${t.extra ? `\n${t.extra}` : ""}\n${t.returns ? "return " : ""}${t.call({ ...atPos("pos", "world"), entity: "entity", direction: "hit.getDirection()", blockstate: "blockstate", hitX: "hit.getLocation().x", hitY: "hit.getLocation().y", hitZ: "hit.getLocation().z" })};${t.returns ? "" : `\nreturn ${ACTIONS.legacy}.SUCCESS;`}`),
        modern: (t) => ov(`protected ${ACTIONS.modern} useWithoutItem(net.minecraft.world.level.block.state.BlockState blockstate, ${ML} world, net.minecraft.core.BlockPos pos, net.minecraft.world.entity.player.Player entity, net.minecraft.world.phys.BlockHitResult hit)`,
          `if (world.isClientSide()) return ${ACTIONS.modern}.SUCCESS;${t.extra ? `\n${t.extra}` : ""}\n${t.returns ? "return " : ""}${t.call({ ...atPos("pos", "world"), entity: "entity", direction: "hit.getDirection()", blockstate: "blockstate", hitX: "hit.getLocation().x", hitY: "hit.getLocation().y", hitZ: "hit.getLocation().z" })};${t.returns ? "" : `\nreturn ${ACTIONS.modern}.SUCCESS;`}`),
      },
    },
    {
      id: "block_added", side: "server",
      member: {
        "1.16.5": (t) => ov(`public void onPlace(net.minecraft.block.BlockState blockstate, net.minecraft.world.World world, net.minecraft.util.math.BlockPos pos, net.minecraft.block.BlockState oldState, boolean moving)`,
          `super.onPlace(blockstate, world, pos, oldState, moving);${t.extra ? `\n${t.extra}` : ""}\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), blockstate: "blockstate", oldState: "oldState", moving: "moving" })};`),
        modern: (t) => ov(`protected void onPlace(net.minecraft.world.level.block.state.BlockState blockstate, ${ML} world, net.minecraft.core.BlockPos pos, net.minecraft.world.level.block.state.BlockState oldState, boolean moving)`,
          `super.onPlace(blockstate, world, pos, oldState, moving);${t.extra ? `\n${t.extra}` : ""}\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), blockstate: "blockstate", oldState: "oldState", moving: "moving" })};`),
      },
    },
    {
      id: "block_neighbour_changed", side: "server", shares: "neighborChanged",
      member: {
        "1.16.5": (t) => ov(NEIGHBOR_CHANGED.legacy,
          `super.neighborChanged(blockstate, world, pos, neighbor, fromPos, moving);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), blockstate: "blockstate" })};${more(t)}`),
        "1.21.1": (t) => ov(NEIGHBOR_CHANGED.v1211,
          `super.neighborChanged(blockstate, world, pos, neighbor, fromPos, moving);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), blockstate: "blockstate" })};${more(t)}`),
        modern: (t) => ov(NEIGHBOR_CHANGED.modern,
          `super.neighborChanged(blockstate, world, pos, neighbor, orientation, moving);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), blockstate: "blockstate" })};${more(t)}`),
      },
    },
    ...redstoneTriggers(),
    {
      id: "block_harvest", side: "server",
      // Forge and NeoForge ask the block; Fabric has no such hook, so the block keeps its drops back itself.
      member: {
        "1.16.5": (t) => ov("public boolean canHarvestBlock(net.minecraft.block.BlockState blockstate, net.minecraft.world.IBlockReader world, net.minecraft.util.math.BlockPos pos, net.minecraft.entity.player.PlayerEntity entity)",
          `return super.canHarvestBlock(blockstate, world, pos, entity) && (!(world instanceof net.minecraft.world.IWorld) || ${t.call({ ...atPos("pos", "(net.minecraft.world.IWorld) world"), entity: "entity", blockstate: "blockstate" })});`),
        neoforge: (t) => ov("public boolean canHarvestBlock(net.minecraft.world.level.block.state.BlockState blockstate, net.minecraft.world.level.BlockGetter world, net.minecraft.core.BlockPos pos, net.minecraft.world.entity.player.Player entity)",
          `return super.canHarvestBlock(blockstate, world, pos, entity) && (!(world instanceof net.minecraft.world.level.LevelAccessor) || ${t.call({ ...atPos("pos", "(net.minecraft.world.level.LevelAccessor) world"), entity: "entity", blockstate: "blockstate" })});`),
        "fabric-1.21.5": (t) => keptDrops(t, ML, "net.minecraft.world.entity.player.Player"),
        "fabric-26.3": (t) => keptDrops(t, "net.minecraft.server.level.ServerLevel", "net.minecraft.server.level.ServerPlayer"),
      },
    },
    {
      id: "block_tick", side: "server",
      member: {
        "1.16.5": (t) => ov(`public void ${t.extra === "random" ? "randomTick" : "tick"}(net.minecraft.block.BlockState blockstate, net.minecraft.world.server.ServerWorld world, net.minecraft.util.math.BlockPos pos, java.util.Random random)`,
          `super.${t.extra === "random" ? "randomTick" : "tick"}(blockstate, world, pos, random);\n${t.call({ ...atPos("pos", "world"), blockstate: "blockstate" })};${t.extra && t.extra !== "random" ? `\nworld.getBlockTicks().scheduleTick(pos, this, ${t.extra});` : ""}`),
        modern: (t) => ov(`protected void ${t.extra === "random" ? "randomTick" : "tick"}(net.minecraft.world.level.block.state.BlockState blockstate, net.minecraft.server.level.ServerLevel world, net.minecraft.core.BlockPos pos, net.minecraft.util.RandomSource random)`,
          `super.${t.extra === "random" ? "randomTick" : "tick"}(blockstate, world, pos, random);\n${t.call({ ...atPos("pos", "world"), blockstate: "blockstate" })};${t.extra && t.extra !== "random" ? `\nworld.scheduleTick(pos, this, ${t.extra});` : ""}`),
      },
    },
    {
      id: "block_display_tick", side: "client",
      member: {
        "1.16.5": (t) => ov(`public void animateTick(net.minecraft.block.BlockState blockstate, net.minecraft.world.World world, net.minecraft.util.math.BlockPos pos, java.util.Random random)`,
          `super.animateTick(blockstate, world, pos, random);\n${t.call({ ...atPos("pos", "world"), entity: `${ch}.clientPlayer()`, blockstate: "blockstate" })};`),
        modern: (t) => ov(`public void animateTick(net.minecraft.world.level.block.state.BlockState blockstate, ${ML} world, net.minecraft.core.BlockPos pos, net.minecraft.util.RandomSource random)`,
          `super.animateTick(blockstate, world, pos, random);\n${t.call({ ...atPos("pos", "world"), entity: `${ch}.clientPlayer()`, blockstate: "blockstate" })};`),
      },
    },
    {
      id: "block_destroyed_by_player", side: "server",
      member: {
        "1.16.5": (t) => ov(`public void playerWillDestroy(net.minecraft.world.World world, net.minecraft.util.math.BlockPos pos, net.minecraft.block.BlockState blockstate, net.minecraft.entity.player.PlayerEntity entity)`,
          `super.playerWillDestroy(world, pos, blockstate, entity);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", blockstate: "blockstate" })};`),
        modern: (t) => ov(`public net.minecraft.world.level.block.state.BlockState playerWillDestroy(${ML} world, net.minecraft.core.BlockPos pos, net.minecraft.world.level.block.state.BlockState blockstate, net.minecraft.world.entity.player.Player entity)`,
          `net.minecraft.world.level.block.state.BlockState result = super.playerWillDestroy(world, pos, blockstate, entity);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", blockstate: "blockstate" })};\nreturn result;`),
      },
    },
    {
      // A player starts breaking the block (left click).
      id: "block_start_destroy", side: "server",
      member: {
        "1.16.5": (t) => ov(`public void attack(net.minecraft.block.BlockState blockstate, net.minecraft.world.World world, net.minecraft.util.math.BlockPos pos, net.minecraft.entity.player.PlayerEntity entity)`,
          `super.attack(blockstate, world, pos, entity);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", blockstate: "blockstate" })};`),
        modern: (t) => ov(`protected void attack(net.minecraft.world.level.block.state.BlockState blockstate, ${ML} world, net.minecraft.core.BlockPos pos, net.minecraft.world.entity.player.Player entity)`,
          `super.attack(blockstate, world, pos, entity);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", blockstate: "blockstate" })};`),
      },
    },
    {
      // entity = the projectile; hitX/Y/Z = where it hit.
      id: "block_hit_by_projectile", side: "server",
      member: {
        "1.16.5": (t) => ov(`public void onProjectileHit(net.minecraft.world.World world, net.minecraft.block.BlockState blockstate, net.minecraft.util.math.BlockRayTraceResult hit, net.minecraft.entity.projectile.ProjectileEntity entity)`,
          `super.onProjectileHit(world, blockstate, hit, entity);\nif (!world.isClientSide()) ${t.call({ ...atPos("hit.getBlockPos()", "world"), entity: "entity", blockstate: "blockstate", direction: "hit.getDirection()", hitX: "hit.getLocation().x", hitY: "hit.getLocation().y", hitZ: "hit.getLocation().z" })};`),
        modern: (t) => ov(`protected void onProjectileHit(${ML} world, net.minecraft.world.level.block.state.BlockState blockstate, net.minecraft.world.phys.BlockHitResult hit, net.minecraft.world.entity.projectile.Projectile entity)`,
          `super.onProjectileHit(world, blockstate, hit, entity);\nif (!world.isClientSide()) ${t.call({ ...atPos("hit.getBlockPos()", "world"), entity: "entity", blockstate: "blockstate", direction: "hit.getDirection()", hitX: "hit.getLocation().x", hitY: "hit.getLocation().y", hitZ: "hit.getLocation().z" })};`),
      },
    },
    {
      id: "block_entity_falls_on", side: "server",
      member: {
        "1.16.5": (t) => ov(`public void fallOn(net.minecraft.world.World world, net.minecraft.util.math.BlockPos pos, net.minecraft.entity.Entity entity, float distance)`,
          `super.fallOn(world, pos, entity, distance);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", blockstate: "world.getBlockState(pos)", distance: "distance" })};`),
        "1.21.1": (t) => ov(`public void fallOn(${ML} world, net.minecraft.world.level.block.state.BlockState blockstate, net.minecraft.core.BlockPos pos, net.minecraft.world.entity.Entity entity, float distance)`,
          `super.fallOn(world, blockstate, pos, entity, distance);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", blockstate: "blockstate", distance: "distance" })};`),
        modern: (t) => ov(`public void fallOn(${ML} world, net.minecraft.world.level.block.state.BlockState blockstate, net.minecraft.core.BlockPos pos, net.minecraft.world.entity.Entity entity, double distance)`,
          `super.fallOn(world, blockstate, pos, entity, distance);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", blockstate: "blockstate", distance: "distance" })};`),
      },
    },
    {
      id: "block_entity_collides", side: "server",
      member: {
        "1.16.5": (t) => ov(`public void entityInside(net.minecraft.block.BlockState blockstate, net.minecraft.world.World world, net.minecraft.util.math.BlockPos pos, net.minecraft.entity.Entity entity)`,
          `super.entityInside(blockstate, world, pos, entity);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", blockstate: "blockstate" })};${more(t)}`),
        "1.21.1": (t) => ov(`protected void entityInside(net.minecraft.world.level.block.state.BlockState blockstate, ${ML} world, net.minecraft.core.BlockPos pos, net.minecraft.world.entity.Entity entity)`,
          `super.entityInside(blockstate, world, pos, entity);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", blockstate: "blockstate" })};${more(t)}`),
        "1.21.5": (t) => ov(`protected void entityInside(net.minecraft.world.level.block.state.BlockState blockstate, ${ML} world, net.minecraft.core.BlockPos pos, net.minecraft.world.entity.Entity entity, net.minecraft.world.entity.InsideBlockEffectApplier effects)`,
          `super.entityInside(blockstate, world, pos, entity, effects);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", blockstate: "blockstate" })};${more(t)}`),
        "26.3": (t) => ov(`protected void entityInside(net.minecraft.world.level.block.state.BlockState blockstate, ${ML} world, net.minecraft.core.BlockPos pos, net.minecraft.world.entity.Entity entity, net.minecraft.world.entity.InsideBlockEffectApplier effects, boolean intersects)`,
          `super.entityInside(blockstate, world, pos, entity, effects, intersects);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", blockstate: "blockstate" })};${more(t)}`),
      },
    },
    {
      id: "block_entity_walks_on", side: "server",
      member: {
        "1.16.5": (t) => ov(`public void stepOn(net.minecraft.world.World world, net.minecraft.util.math.BlockPos pos, net.minecraft.entity.Entity entity)`,
          `super.stepOn(world, pos, entity);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", blockstate: "world.getBlockState(pos)" })};`),
        modern: (t) => ov(`public void stepOn(${ML} world, net.minecraft.core.BlockPos pos, net.minecraft.world.level.block.state.BlockState blockstate, net.minecraft.world.entity.Entity entity)`,
          `super.stepOn(world, pos, blockstate, entity);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", blockstate: "blockstate" })};`),
      },
    },
    {
      id: "block_placed_by", side: "server",
      member: {
        "1.16.5": (t) => ov(`public void setPlacedBy(net.minecraft.world.World world, net.minecraft.util.math.BlockPos pos, net.minecraft.block.BlockState blockstate, net.minecraft.entity.LivingEntity entity, ${LI}.ItemStack itemstack)`,
          `super.setPlacedBy(world, pos, blockstate, entity, itemstack);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", itemstack: "itemstack", blockstate: "blockstate" })};`),
        modern: (t) => ov(`public void setPlacedBy(${ML} world, net.minecraft.core.BlockPos pos, net.minecraft.world.level.block.state.BlockState blockstate, net.minecraft.world.entity.LivingEntity entity, ${MI}.ItemStack itemstack)`,
          `super.setPlacedBy(world, pos, blockstate, entity, itemstack);\nif (!world.isClientSide()) ${t.call({ ...atPos("pos", "world"), entity: "entity", itemstack: "itemstack", blockstate: "blockstate" })};`),
      },
    },
    {
      id: "block_destroyed_by_explosion", side: "server",
      member: {
        "1.16.5": (t) => ov(`public void wasExploded(net.minecraft.world.World world, net.minecraft.util.math.BlockPos pos, net.minecraft.world.Explosion explosion)`,
          `super.wasExploded(world, pos, explosion);\nif (!world.isClientSide()) ${t.call(atPos("pos", "world"))};`),
        "1.21.1": (t) => ov(`public void wasExploded(${ML} world, net.minecraft.core.BlockPos pos, net.minecraft.world.level.Explosion explosion)`,
          `super.wasExploded(world, pos, explosion);\nif (!world.isClientSide()) ${t.call(atPos("pos", "world"))};`),
        modern: (t) => ov(`public void wasExploded(net.minecraft.server.level.ServerLevel world, net.minecraft.core.BlockPos pos, net.minecraft.world.level.Explosion explosion)`,
          `super.wasExploded(world, pos, explosion);\n${t.call(atPos("pos", "world"))};`),
      },
    },
    // Mob effects (potion_effect elements); `extra` is "instant" for instant effects.
    {
      id: "effect_started", side: "server",
      member: {
        // 1.16.5 has no start hook of its own; lines after the mode in `extra` (the added sound) run there too.
        "1.16.5": (t) => {
          const [mode, ...pre] = (t.extra ?? "").split("\n");
          const body = `if (!entity.level.isClientSide()) {\n${[...pre, `${t.call(at("entity", "entity.level"))};`].join("\n")}\n}`;
          return mode === "instant"
            ? ov(`public void applyInstantenousEffect(net.minecraft.entity.Entity source, net.minecraft.entity.Entity indirectSource, net.minecraft.entity.LivingEntity entity, int amplifier, double health)`,
              `super.applyInstantenousEffect(source, indirectSource, entity, amplifier, health);\n${body}`)
            : ov(`public void addAttributeModifiers(net.minecraft.entity.LivingEntity entity, net.minecraft.entity.ai.attributes.AttributeModifierManager attributes, int amplifier)`,
              `super.addAttributeModifiers(entity, attributes, amplifier);\n${body}`);
        },
        "1.21.1": (t) => t.extra?.startsWith("instant")
          ? ov(`public void applyInstantenousEffect(net.minecraft.world.entity.Entity source, net.minecraft.world.entity.Entity indirectSource, net.minecraft.world.entity.LivingEntity entity, int amplifier, double health)`,
            `super.applyInstantenousEffect(source, indirectSource, entity, amplifier, health);\nif (!entity.level().isClientSide()) ${t.call(at("entity", "entity.level()"))};`)
          : ov(`public void onEffectStarted(net.minecraft.world.entity.LivingEntity entity, int amplifier)`,
            `super.onEffectStarted(entity, amplifier);\nif (!entity.level().isClientSide()) ${t.call(at("entity", "entity.level()"))};`),
        "1.21.5": (t) => t.extra?.startsWith("instant")
          ? ov(`public void applyInstantenousEffect(net.minecraft.server.level.ServerLevel level, net.minecraft.world.entity.Entity source, net.minecraft.world.entity.Entity indirectSource, net.minecraft.world.entity.LivingEntity entity, int amplifier, double health)`,
            `super.applyInstantenousEffect(level, source, indirectSource, entity, amplifier, health);\n${t.call(at("entity", "level"))};`)
          : ov(`public void onEffectStarted(net.minecraft.world.entity.LivingEntity entity, int amplifier)`,
            `super.onEffectStarted(entity, amplifier);\nif (!entity.level().isClientSide()) ${t.call(at("entity", "entity.level()"))};`),
        "26.3": (t) => t.extra?.startsWith("instant")
          ? ov(`public void applyInstantaneousEffect(net.minecraft.server.level.ServerLevel level, net.minecraft.world.entity.Entity source, net.minecraft.world.entity.Entity indirectSource, net.minecraft.world.entity.LivingEntity entity, int amplifier, double health)`,
            `super.applyInstantaneousEffect(level, source, indirectSource, entity, amplifier, health);\n${t.call(at("entity", "level"))};`)
          : ov(`public void onEffectStarted(net.minecraft.world.entity.LivingEntity entity, int amplifier)`,
            `super.onEffectStarted(entity, amplifier);\nif (!entity.level().isClientSide()) ${t.call(at("entity", "entity.level()"))};`),
      },
    },
    {
      id: "effect_tick", side: "server",
      member: {
        "1.16.5": (t) => ov(`public void applyEffectTick(net.minecraft.entity.LivingEntity entity, int amplifier)`,
          `super.applyEffectTick(entity, amplifier);\nif (!entity.level.isClientSide()) ${t.call(at("entity", "entity.level"))};`),
        "1.21.1": (t) => ov(`public boolean applyEffectTick(net.minecraft.world.entity.LivingEntity entity, int amplifier)`,
          `if (!entity.level().isClientSide()) ${t.call(at("entity", "entity.level()"))};\nreturn super.applyEffectTick(entity, amplifier);`),
        modern: (t) => ov(`public boolean applyEffectTick(net.minecraft.server.level.ServerLevel level, net.minecraft.world.entity.LivingEntity entity, int amplifier)`,
          `${t.call(at("entity", "level"))};\nreturn super.applyEffectTick(level, entity, amplifier);`),
      },
    },
    {
      id: "effect_tick_condition", side: "server",
      member: {
        "1.16.5": (t) => ov("public boolean isDurationEffectTick(int duration, int amplifier)", `return ${t.returns ? t.call({}) : "true"};`),
        modern: (t) => ov("public boolean shouldApplyEffectTickThisTick(int duration, int amplifier)", `return ${t.returns ? t.call({}) : "true"};`),
      },
    },
    {
      id: "effect_mob_hurt", side: "server",
      member: {
        // 1.16.5 effects have no such method: the effect listens to the entity being hurt while it has the effect.
        "1.16.5": (t) => legacyEffectListener("net.minecraftforge.event.entity.living.LivingHurtEvent", t.call({ ...at("entity", "entity.level"), damagesource: "event.getSource()", amount: "event.getAmount()" })),
        "1.21.1": (t) => ov(`public void onMobHurt(net.minecraft.world.entity.LivingEntity entity, int amplifier, net.minecraft.world.damagesource.DamageSource damagesource, float amount)`,
          `super.onMobHurt(entity, amplifier, damagesource, amount);\nif (!entity.level().isClientSide()) ${t.call({ ...at("entity", "entity.level()"), damagesource: "damagesource", amount: "amount" })};`),
        modern: (t) => ov(`public void onMobHurt(net.minecraft.server.level.ServerLevel level, net.minecraft.world.entity.LivingEntity entity, int amplifier, net.minecraft.world.damagesource.DamageSource damagesource, float amount)`,
          `super.onMobHurt(level, entity, amplifier, damagesource, amount);\n${t.call({ ...at("entity", "level"), damagesource: "damagesource", amount: "amount" })};`),
      },
    },
    {
      id: "effect_mob_removed", side: "server",
      member: {
        // Modern effects run it when the entity is removed as killed; 1.16.5 listens to the death of an entity that has it.
        "1.16.5": (t) => legacyEffectListener("net.minecraftforge.event.entity.living.LivingDeathEvent", t.call(at("entity", "entity.level"))),
        "1.21.1": (t) => ov(`public void onMobRemoved(net.minecraft.world.entity.LivingEntity entity, int amplifier, net.minecraft.world.entity.Entity.RemovalReason reason)`,
          `super.onMobRemoved(entity, amplifier, reason);\nif (!entity.level().isClientSide() && reason == net.minecraft.world.entity.Entity.RemovalReason.KILLED) ${t.call(at("entity", "entity.level()"))};`),
        modern: (t) => ov(`public void onMobRemoved(net.minecraft.server.level.ServerLevel level, net.minecraft.world.entity.LivingEntity entity, int amplifier, net.minecraft.world.entity.Entity.RemovalReason reason)`,
          `super.onMobRemoved(level, entity, amplifier, reason);\nif (reason == net.minecraft.world.entity.Entity.RemovalReason.KILLED) ${t.call(at("entity", "level"))};`),
      },
    },
  ];
}

/** Element trigger ids generated by this module (the procedure fields listed in layer.json "generates"). */
export const ELEMENT_TRIGGER_IDS = new Set(elementTriggers("x").map((t) => t.id));
