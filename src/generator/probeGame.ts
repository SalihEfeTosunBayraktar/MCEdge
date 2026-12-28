import { pascal } from "./java.ts";
import type { GenEnv } from "./typeModule.ts";
import { registryGet } from "../procedures/nbt.ts";

/** Class names and registry calls of one Minecraft generation (1.16.5 keeps MCP class names and Mojang method names). */
interface Names {
  Level: string;
  Player: string;
  Entity: string;
  BlockPos: string;
  BlockState: string;
  ItemStack: string;
  Item: string;
  Hand: string;
  Direction: string;
  Vec: string;
  Hit: string;
  Box: string;
  Component: string;
  Source: string;
  /** Java for an id string `id` -> the registry object. */
  item: (id: string) => string;
  itemKey: (item: string) => string;
  blockKey: (block: string) => string;
  entityKey: (type: string) => string;
  literal: (text: string) => string;
  inventory: (player: string) => string;
  levelOf: (player: string) => string;
  setName: (stack: string, name: string) => string;
  describeMessage: (component: string) => string;
  result: (value: string) => string;
}

const LEGACY: Names = {
  Level: "net.minecraft.world.server.ServerWorld",
  Player: "net.minecraft.entity.player.ServerPlayerEntity",
  Entity: "net.minecraft.entity.Entity",
  BlockPos: "net.minecraft.util.math.BlockPos",
  BlockState: "net.minecraft.block.BlockState",
  ItemStack: "net.minecraft.item.ItemStack",
  Item: "net.minecraft.item.Item",
  Hand: "net.minecraft.util.Hand",
  Direction: "net.minecraft.util.Direction",
  Vec: "net.minecraft.util.math.vector.Vector3d",
  Hit: "net.minecraft.util.math.BlockRayTraceResult",
  Box: "net.minecraft.util.math.AxisAlignedBB",
  Component: "net.minecraft.util.text.ITextComponent",
  Source: "net.minecraft.command.CommandSource",
  item: (id) => `net.minecraftforge.registries.ForgeRegistries.ITEMS.getValue(new net.minecraft.util.ResourceLocation(${id}))`,
  itemKey: (item) => `${item}.getRegistryName().toString()`,
  blockKey: (block) => `${block}.getRegistryName().toString()`,
  entityKey: (type) => `net.minecraft.entity.EntityType.getKey(${type}).toString()`,
  literal: (text) => `new net.minecraft.util.text.StringTextComponent(${text})`,
  inventory: (player) => `${player}.inventory`,
  levelOf: (player) => `((net.minecraft.world.server.ServerWorld) ${player}.level)`,
  setName: (stack, name) => `${stack}.setHoverName(${LEGACY.literal(name)})`,
  describeMessage: (c) => `${c} instanceof net.minecraft.util.text.TranslationTextComponent ? ((net.minecraft.util.text.TranslationTextComponent) ${c}).getKey() + " " + java.util.Arrays.toString(((net.minecraft.util.text.TranslationTextComponent) ${c}).getArgs()) : ${c}.getString()`,
  result: (value) => `${value}.toString()`,
};

const MODERN = (identifier: string, gen: GenEnv["mc"]): Names => ({
  Level: "net.minecraft.server.level.ServerLevel",
  Player: "net.minecraft.server.level.ServerPlayer",
  Entity: "net.minecraft.world.entity.Entity",
  BlockPos: "net.minecraft.core.BlockPos",
  BlockState: "net.minecraft.world.level.block.state.BlockState",
  ItemStack: "net.minecraft.world.item.ItemStack",
  Item: "net.minecraft.world.item.Item",
  Hand: "net.minecraft.world.InteractionHand",
  Direction: "net.minecraft.core.Direction",
  Vec: "net.minecraft.world.phys.Vec3",
  Hit: "net.minecraft.world.phys.BlockHitResult",
  Box: "net.minecraft.world.phys.AABB",
  Component: "net.minecraft.network.chat.Component",
  Source: "net.minecraft.commands.CommandSourceStack",
  item: (id) => `net.minecraft.core.registries.BuiltInRegistries.ITEM.${registryGet(gen)}(${identifier}.parse(${id}))`,
  itemKey: (item) => `net.minecraft.core.registries.BuiltInRegistries.ITEM.getKey(${item}).toString()`,
  blockKey: (block) => `net.minecraft.core.registries.BuiltInRegistries.BLOCK.getKey(${block}).toString()`,
  entityKey: (type) => `net.minecraft.core.registries.BuiltInRegistries.ENTITY_TYPE.getKey(${type}).toString()`,
  literal: (text) => `net.minecraft.network.chat.Component.literal(${text})`,
  inventory: (player) => `${player}.getInventory()`,
  levelOf: (player) => `((net.minecraft.server.level.ServerLevel) ${player}.level())`,
  setName: (stack, name) => `${stack}.set(net.minecraft.core.component.DataComponents.CUSTOM_NAME, net.minecraft.network.chat.Component.literal(${name}))`,
  describeMessage: (c) => `${c}.getContents() instanceof net.minecraft.network.chat.contents.TranslatableContents ? ((net.minecraft.network.chat.contents.TranslatableContents) ${c}.getContents()).getKey() + " " + java.util.Arrays.toString(((net.minecraft.network.chat.contents.TranslatableContents) ${c}.getContents()).getArgs()) : ${c}.getString()`,
  // Modern results are a sealed interface: Success, Fail, Pass.
  // An enum until 1.21.2, then a class per result.
  result: (value) => (gen === "1.21.1" ? `${value}.toString()` : `${value}.getClass().getSimpleName().toUpperCase(java.util.Locale.ROOT)`),
});

/**
 * The thin adapter of the test probe (Q218): the vanilla and loader calls a scenario step needs, behind static methods
 * with plain types so the neutral core (probeCore.ts) compiles the same on every engine. Fake players differ by engine:
 * Forge 1.16.5 a FakePlayer (or a real server player to tick), NeoForge a real server player on an unconnected
 * connection (menus open, as in the codegen tests), Fabric the Fabric API fake player. Every fake player records the
 * chat and action-bar messages it receives (Q423).
 */
export function probeGame(env: GenEnv): string {
  const pkg = env.project.mod.package;
  const mod = `${pascal(env.modId)}Mod`;
  const legacy = env.mc === "1.16.5";
  // Before 1.21.2 the server takes the keys through setPlayerInput and forgets them, and has no "client has loaded" message.
  const resend = legacy || env.mc === "1.21.1";
  const N = legacy ? LEGACY : MODERN(env.mc === "26.3" ? "net.minecraft.resources.Identifier" : "net.minecraft.resources.ResourceLocation", env.mc);
  // 26.x passes the hit position of the click too.
  // A click point ("at", a world point) reaches the entity relative to it, as a client sends it: 26.3 passes it with the
  // interaction, older versions send an interact-at before the interact.
  const interact = env.mc === "26.3" ? `player.interactOn((${N.Entity}) target, hand(hand), at != null ? new ${N.Vec}(at[0], at[1], at[2]).subtract(((${N.Entity}) target).position()) : new ${N.Vec}(((${N.Entity}) target).getX(), ((${N.Entity}) target).getY(), ((${N.Entity}) target).getZ()))` : `player.interactOn((${N.Entity}) target, hand(hand))`;
  const playerList = legacy ? "net.minecraft.server.management.PlayerList" : "net.minecraft.server.players.PlayerList";
  return String.raw`package ${pkg}.probe;

/** Generated by MCEdge for dev builds only (run_scenario, tick_profile): the vanilla and loader calls of ${mod}Probe. */
final class ${mod}ProbeGame {
    private ${mod}ProbeGame() {}

    static int tick(net.minecraft.server.MinecraftServer server) {
        return server.getTickCount();
    }

    static java.util.UUID uuid(Object entity) {
        return ((${N.Entity}) entity).getUUID();
    }

    /** A dimension by id ("overworld", "nether", "end" or "namespace:path"), null when there is none. */
    static Object level(net.minecraft.server.MinecraftServer server, String dimension) {
        String name = dimension.equals("nether") ? "the_nether" : dimension.equals("end") ? "the_end" : dimension;
        String wanted = name.indexOf(':') < 0 ? "minecraft:" + name : name;
        for (${N.Level} level : server.getAllLevels()) {
            if (level.dimension().toString().endsWith(" / " + wanted + "]")) return level;
        }
        return null;
    }

    static ${N.Level} levelOf(Object player) {
        return ${N.levelOf("((" + N.Player + ") player)")};
    }

    /** Loads the chunk of a position and keeps it loaded, so blocks placed there stay and tick. */
    static void load(net.minecraft.server.MinecraftServer server, Object level, int x, int z) throws Exception {
        ((${N.Level}) level).getChunk(x >> 4, z >> 4);
        try {
            command(server, level, null, "forceload add " + x + " " + z);
        } catch (com.mojang.brigadier.exceptions.CommandSyntaxException alreadyForced) {
            // The chunk is forced already.
        }
    }

    /** Whether entities at a position are found and tick; on newer versions that starts some ticks after its chunk is loaded. */
    static boolean entitiesReady(Object level, int x, int z) {
        return ${legacy ? "true" : `((${N.Level}) level).isPositionEntityTicking(new net.minecraft.core.BlockPos(x, 0, z))`};
    }

    /** Runs a command as the server, or as a player, and returns its result. */
    static int command(net.minecraft.server.MinecraftServer server, Object level, Object player, String command) throws Exception {
        ${N.Source} source = server.createCommandSourceStack();
        if (player != null) source = source.withLevel(levelOf(player)).withEntity((${N.Entity}) player).withPosition(((${N.Entity}) player).position());
        else if (level != null) source = source.withLevel((${N.Level}) level);
        String text = command.startsWith("/") ? command.substring(1) : command;
${legacy ? `        return server.getCommands().getDispatcher().execute(text, source);` : `        // Q512: through the game's execution context, as a command typed by a player, so commands it starts are queued as in the
        // game and /function and /return work. Its result, or for a forked command (execute as @e ...) how many succeeded.
        int[] result = {0, 0};
        java.util.List<String> errors = new java.util.ArrayList<>();
        ${N.Source} caller = source.withCallback((success, value) -> {
            if (!success) return;
            result[0] = value;
            result[1]++;
        });
        com.mojang.brigadier.ParseResults<${N.Source}> parsed = server.getCommands().getDispatcher().parse(text, caller);
        net.minecraft.commands.Commands.validateParseResults(parsed);
        com.mojang.brigadier.context.ContextChain<${N.Source}> chain = com.mojang.brigadier.context.ContextChain.tryFlatten(parsed.getContext().build(text))
            .orElseThrow(() -> com.mojang.brigadier.exceptions.CommandSyntaxException.BUILT_IN_EXCEPTIONS.dispatcherUnknownCommand().createWithContext(parsed.getReader()));
        // Not the last stage: "execute if entity @e" ends in a node marked as forking, but its result is the count (Q525).
        boolean forked = false;
        for (com.mojang.brigadier.context.ContextChain<${N.Source}> stage = chain; stage.nextStage() != null; stage = stage.nextStage()) forked |= stage.getTopContext().isForked();
        net.minecraft.commands.Commands.executeCommandInContext(caller, context -> {
            context.tracer(new net.minecraft.commands.execution.TraceCallbacks() {
                @Override public void onCommand(int depth, String line) {}
                @Override public void onReturn(int depth, String line, int value) {}
                @Override public void onError(String message) { errors.add(message); }
                @Override public void onCall(int depth, ${env.mc === "26.3" ? "net.minecraft.resources.Identifier" : "net.minecraft.resources.ResourceLocation"} function, int size) {}
                @Override public void close() {}
            });
            net.minecraft.commands.execution.ExecutionContext.queueInitialCommandExecution(context, text, chain, caller, net.minecraft.commands.CommandResultCallback.EMPTY);
        });
        if (forked) return result[1];
        if (result[1] == 0 && !errors.isEmpty()) throw new com.mojang.brigadier.exceptions.SimpleCommandExceptionType(${N.literal("errors.get(0)")}).create();
        return result[0];`}
    }

    /** A player the server does not know as a client: it can click, hold items, open menus and receive messages. */
    @SuppressWarnings("unchecked")
    static Object fakePlayer(net.minecraft.server.MinecraftServer server, Object levelObject, String name, double x, double y, double z, boolean ticking, boolean rider, boolean damageable, java.util.List<String> messages) throws Exception {
        ${N.Level} level = (${N.Level}) levelObject;
        com.mojang.authlib.GameProfile profile = new com.mojang.authlib.GameProfile(java.util.UUID.nameUUIDFromBytes(name.getBytes(java.nio.charset.StandardCharsets.UTF_8)), name);
${legacy ? legacyPlayer(N) : env.loader === "neoforge" ? neoforgePlayer(N) : fabricPlayer(N, env.mc === "26.3" ? "FakePlayerPacketListener" : "FakePlayerNetworkHandler")}
        player.setPos(x, y, z);
        java.lang.reflect.Field byUuid = ${playerList}.class.getDeclaredField("playersByUUID");
        byUuid.setAccessible(true);
        ((java.util.Map<java.util.UUID, ${N.Player}>) byUuid.get(server.getPlayerList())).put(player.getUUID(), player);
        playerList(server).add(player);
        if (damageable) {
            // Q489: in the level itself, so projectiles, areas and mobs find it, and it can be hurt like a survival player.
            player.setGameMode(net.minecraft.world.${legacy ? "" : "level."}GameType.SURVIVAL);
            level.addNewPlayer(player);${resend ? "" : `
            // Until its client has loaded, the server keeps a new player invulnerable.
            player.connection.handleAcceptPlayerLoad(new net.minecraft.network.protocol.game.ServerboundPlayerLoadedPacket());`}
        } else {
            playersOf(level).add(player);
        }
        return player;
    }

    @SuppressWarnings("unchecked")
    private static java.util.List<${N.Player}> listOf(Class<?> owner, Object target) throws Exception {
        java.lang.reflect.Field field = owner.getDeclaredField("players");
        field.setAccessible(true);
        return (java.util.List<${N.Player}>) field.get(target);
    }

    private static java.util.List<${N.Player}> playerList(net.minecraft.server.MinecraftServer server) throws Exception {
        return listOf(${playerList}.class, server.getPlayerList());
    }

    private static java.util.List<${N.Player}> playersOf(${N.Level} level) throws Exception {
        return listOf(${N.Level}.class, level);
    }

    /** Takes a fake player out of the server and its level. */
    static void remove(Object object) throws Exception {
        if (object == null) return;
        ${N.Player} player = (${N.Player}) object;
        ${N.Level} level = levelOf(player);${resend ? `
        HELD.remove(object);` : ""}
        java.lang.reflect.Field byUuid = ${playerList}.class.getDeclaredField("playersByUUID");
        byUuid.setAccessible(true);
        ((java.util.Map<?, ?>) byUuid.get(level.getServer().getPlayerList())).remove(player.getUUID());
        playerList(level.getServer()).remove(player);
        if (level.getEntity(player.getUUID()) == player) level.removePlayerImmediately(player${legacy ? "" : ", net.minecraft.world.entity.Entity.RemovalReason.DISCARDED"});
        playersOf(level).remove(player);
    }

    /**
     * Q376: what the server holds now, summed over its dimensions, for the resource audit: entities, ticking block
     * entities (and their count per block entity type, Q378), loaded chunks, fake and real players, and the mean tick time (ms) of the last 100 ticks.
     */
    static java.util.Map<String, Object> world(net.minecraft.server.MinecraftServer server) throws Exception {
        int entities = 0, tickers = 0, chunks = 0;
        java.util.Map<String, Object> tickerTypes = new java.util.TreeMap<>();
${legacy ? `        int blockEntities = 0;
        for (${N.Level} level : server.getAllLevels()) {
            for (Object ignored : level.getAllEntities()) entities++;
            tickers += level.tickableBlockEntities.size();
            for (net.minecraft.tileentity.TileEntity ticker : level.tickableBlockEntities)
                tickerTypes.merge(String.valueOf(net.minecraft.util.registry.Registry.BLOCK_ENTITY_TYPE.getKey(ticker.getType())), 1, (a, b) -> (Integer) a + (Integer) b);
            blockEntities += level.blockEntityList.size();
            chunks += level.getChunkSource().getLoadedChunksCount();
        }` : `        java.lang.reflect.Field tickerList = net.minecraft.world.level.Level.class.getDeclaredField("blockEntityTickers");
        tickerList.setAccessible(true);
        for (${N.Level} level : server.getAllLevels()) {
            for (Object ignored : level.getAllEntities()) entities++;
            tickers += ((java.util.List<?>) tickerList.get(level)).size();
            for (Object ticker : (java.util.List<?>) tickerList.get(level))
                tickerTypes.merge(((net.minecraft.world.level.block.entity.TickingBlockEntity) ticker).getType(), 1, (a, b) -> (Integer) a + (Integer) b);
            chunks += level.getChunkSource().getLoadedChunksCount();
        }`}
        java.util.Map<String, Object> out = new java.util.LinkedHashMap<>();
        out.put("entities", entities);
        out.put("blockEntityTickers", tickers);
        out.put("tickerTypes", tickerTypes);
${legacy ? `        out.put("blockEntities", blockEntities);
` : ""}        out.put("chunks", chunks);
        out.put("players", server.getPlayerList().getPlayers().size());
        out.put("mspt", Math.round(${legacy ? "server.getAverageTickTime()" : "server.getAverageTickTimeNanos() / 1.0e6"} * 100.0) / 100.0);
        out.put("tick", server.getTickCount());
        return out;
    }

    /** The block at a position as "namespace:id" and, when it has any, "[property=value,...]". */
    static String block(Object level, int x, int y, int z) {
        ${N.BlockState} state = ((${N.Level}) level).getBlockState(new ${N.BlockPos}(x, y, z));
        String shown = state.toString();
        int properties = shown.indexOf('[');
        return ${N.blockKey("state.getBlock()")} + (properties >= 0 ? shown.substring(properties) : "");
    }

    private static ${N.Item} item(String id) {
        ${N.Item} item = ${N.item("id")};
        if (item == null || ${N.itemKey("item")}.equals("minecraft:air") && !id.equals("minecraft:air")) throw new IllegalArgumentException("unknown item " + id);
        return item;
    }

    private static ${N.ItemStack} stack(String id, int count, String name) {
        ${N.ItemStack} stack = new ${N.ItemStack}(item(id), count);
        if (!name.isEmpty()) ${N.setName("stack", "name")};
        return stack;
    }

    private static String describe(${N.ItemStack} stack) {
        return stack.isEmpty() ? "" : stack.getCount() + " x " + ${N.itemKey("stack.getItem()")};
    }

    private static ${N.Hand} hand(String name) {
        return name.equals("off") ? ${N.Hand}.OFF_HAND : ${N.Hand}.MAIN_HAND;
    }

    /** Puts items in the inventory, or in a hand with hold; returns how many of that item the player has then. */
    static int give(Object object, String id, int count, String name, boolean hold) {
        ${N.Player} player = (${N.Player}) object;
        ${N.ItemStack} stack = stack(id, count, name);
        if (hold) player.setItemInHand(${N.Hand}.MAIN_HAND, stack);
        else ${N.inventory("player")}.add(stack);
        return count(object, id);
    }

    /** How many of an item the player carries (any item for an empty id). */
    static int count(Object object, String id) {
        ${N.Player} player = (${N.Player}) object;
        int total = 0;
        for (int i = 0; i < ${N.inventory("player")}.getContainerSize(); i++) {
            ${N.ItemStack} stack = ${N.inventory("player")}.getItem(i);
            if (!stack.isEmpty() && (id.isEmpty() || ${N.itemKey("stack.getItem()")}.equals(id))) total += stack.getCount();
        }
        return total;
    }

    static java.util.Map<String, Integer> inventory(Object object) {
        ${N.Player} player = (${N.Player}) object;
        java.util.Map<String, Integer> out = new java.util.TreeMap<>();
        for (int i = 0; i < ${N.inventory("player")}.getContainerSize(); i++) {
            ${N.ItemStack} stack = ${N.inventory("player")}.getItem(i);
            if (!stack.isEmpty()) out.merge(${N.itemKey("stack.getItem()")}, stack.getCount(), Integer::sum);
        }
        return out;
    }

    static double health(Object entity) {
        return ((net.minecraft.${legacy ? "entity.LivingEntity" : "world.entity.LivingEntity"}) entity).getHealth();
    }

    static double[] position(Object entity) {
        ${N.Entity} e = (${N.Entity}) entity;
        return new double[] {e.getX(), e.getY(), e.getZ()};
    }

    /** Right-click a block the way a client does (the loader's interaction events fire). */
    static String useBlock(Object object, int x, int y, int z, double[] at, String face, String hand, boolean sneak) {
        ${N.Player} player = (${N.Player}) object;
        ${N.Direction} side = ${N.Direction}.byName(face);
        ${N.BlockPos} pos = new ${N.BlockPos}(x, y, z);
        ${N.Hit} hit = new ${N.Hit}(new ${N.Vec}(x + at[0], y + at[1], z + at[2]), side == null ? ${N.Direction}.UP : side, pos, false);
        player.setShiftKeyDown(sneak);
        try {
            return ${N.result(`player.gameMode.useItemOn(player, levelOf(player), player.getItemInHand(hand(hand)), hand(hand), hit)`)};
        } finally {
            player.setShiftKeyDown(false);
        }
    }

    static String useItem(Object object, String hand) {
        ${N.Player} player = (${N.Player}) object;
        return ${N.result(`player.gameMode.useItem(player, levelOf(player), player.getItemInHand(hand(hand)), hand(hand))`)};
    }

${resend ? `    private static final java.util.Map<Object, Runnable> HELD = new java.util.HashMap<>();
` : ""}
    /** What a client does every tick while it rides: ${env.mc === "1.21.1" ? "1.21.1" : "1.16.5"} sends the held keys again (the server forgets sneak after a dismount it refused). */
    static void resendInput(Object player) {${resend ? `
        Runnable keys = HELD.get(player);
        if (keys != null) keys.run();
    ` : ""}}

    /** The movement keys a player holds and where it looks, as its client would send them. */
    static void input(Object object, boolean forward, boolean backward, boolean left, boolean right, boolean jump, boolean sneak, Double yaw, Double pitch) {
        ${N.Player} player = (${N.Player}) object;
${resend ? `        Runnable keys = () -> {
            player.setPlayerInput((left ? 1.0F : 0.0F) - (right ? 1.0F : 0.0F), (forward ? 1.0F : 0.0F) - (backward ? 1.0F : 0.0F), jump, sneak);
            player.setJumping(jump);
            player.setShiftKeyDown(sneak);
        };
        keys.run();
        HELD.put(player, keys);
        if (yaw != null) player.${legacy ? "yRot = yaw.floatValue()" : "setYRot(yaw.floatValue())"};
        if (pitch != null) player.${legacy ? "xRot = pitch.floatValue()" : "setXRot(pitch.floatValue())"};` : `        player.setLastClientInput(new net.minecraft.world.entity.player.Input(forward, backward, left, right, jump, sneak, false));
        player.setShiftKeyDown(sneak);
        if (yaw != null) player.setYRot(yaw.floatValue());
        if (pitch != null) player.setXRot(pitch.floatValue());`}
    }

    static String useEntity(Object object, Object target, String hand, boolean sneak, double[] at) {
        ${N.Player} player = (${N.Player}) object;
        player.setShiftKeyDown(sneak);
        try {${env.mc === "26.3" ? "" : `
            if (at != null) {
                ${N.Entity} entity = (${N.Entity}) target;
                ${legacy ? "net.minecraft.util.ActionResultType" : "net.minecraft.world.InteractionResult"} first = entity.interactAt(player, new ${N.Vec}(at[0], at[1], at[2]).subtract(entity.position()), hand(hand));
                if (first.consumesAction()) return ${N.result("first")};
            }`}
            return ${N.result(interact)};
        } finally {
            player.setShiftKeyDown(false);
        }
    }

    /** The nearest entity of a type (id, "minecraft:" assumed) within a radius of a position. */
    static Object nearestEntity(Object level, String type, double x, double y, double z, double radius) {
        String wanted = type.indexOf(':') < 0 ? "minecraft:" + type : type;
        ${N.Entity} best = null;
        double bestDistance = Double.MAX_VALUE;
        for (${N.Entity} entity : ((${N.Level}) level).getEntities((${N.Entity}) null, new ${N.Box}(x - radius, y - radius, z - radius, x + radius, y + radius, z + radius), candidate -> true)) {
            double distance = entity.distanceToSqr(x, y, z);
            if (${N.entityKey("entity.getType()")}.equals(wanted) && distance < bestDistance) {
                best = entity;
                bestDistance = distance;
            }
        }
        return best;
    }

    static java.util.Map<String, Object> menu(Object object) {
        ${N.Player} player = (${N.Player}) object;
        java.util.Map<String, Object> out = new java.util.LinkedHashMap<>();
        out.put("class", player.containerMenu.getClass().getSimpleName());
        out.put("slots", player.containerMenu.slots.size());
        return out;
    }

    /** A slot of the open menu as "count x item", empty text for an empty slot. */
    static String slot(Object object, int index) {
        ${N.Player} player = (${N.Player}) object;
        return describe(player.containerMenu.getSlot(index).getItem());
    }

    /** Whether the open menu's slot takes the item (Slot.mayPlace, what a click and a shift click ask on the server). */
    static boolean mayPlace(Object object, int index, String id, int count) {
        ${N.Player} player = (${N.Player}) object;
        return player.containerMenu.getSlot(index).mayPlace(stack(id, count, ""));
    }

    static void setSlot(Object object, int index, String id, int count) {
        ${N.Player} player = (${N.Player}) object;
        player.containerMenu.getSlot(index).set(id.isEmpty() ? ${N.ItemStack}.EMPTY : stack(id, count, ""));
    }

    /** One tick of a player the way the server's connection runs it: the player tick events and the tick procedures follow. */
    static void tickPlayer(Object player) {
        ((${N.Player}) player).doTick();
    }

    static void closeMenu(Object object) {
        ((${N.Player}) object).closeContainer();
    }

    /** What the server's player tick does for a client: sends the open menu's changes (which also starts its first tick). */
    static void sync(Object object) {
        try {
            ((${N.Player}) object).containerMenu.broadcastChanges();
        } catch (RuntimeException e) {
            // A menu without a client may refuse to broadcast; the step's own result still stands.
        }
    }
}
`;
}

function legacyPlayer(N: Names): string {
  // Action bar (displayClientMessage) and chat (sendMessage; Forge's FakePlayer drops both).
  const override = `public void displayClientMessage(${N.Component} component, boolean overlay) {
                messages.add(${N.describeMessage("component")});
            }

            @Override
            public void sendMessage(${N.Component} component, java.util.UUID sender) {
                messages.add(${N.describeMessage("component")});
            }

            @Override
            public void sendMessage(${N.Component} component, net.minecraft.util.text.ChatType type, java.util.UUID sender) {
                messages.add(${N.describeMessage("component")});
            }`;
  return `        ${N.Player} player = ticking || damageable
            ? new ${N.Player}(server, level, profile, new net.minecraft.server.management.PlayerInteractionManager(level)) {
            @Override
            ${override}
        }
            : new net.minecraftforge.common.util.FakePlayer(level, profile) {
            @Override
            ${override}
        };
        new net.minecraft.network.play.ServerPlayNetHandler(server, new net.minecraft.network.NetworkManager(net.minecraft.network.PacketDirection.CLIENTBOUND), player);`;
}

/** Modern server players send chat and action-bar messages through sendSystemMessage(component, overlay) (Q423). */
const captureMessages = (N: Names) => `@Override
            public void sendSystemMessage(${N.Component} component, boolean overlay) {
                messages.add(${N.describeMessage("component")});
            }`;

function neoforgePlayer(N: Names): string {
  return `        ${N.Player} player = new ${N.Player}(server, level, profile, net.minecraft.server.level.ClientInformation.createDefault()) {
            ${captureMessages(N)}
        };
        net.minecraft.network.Connection connection = new net.minecraft.network.Connection(net.minecraft.network.protocol.PacketFlow.SERVERBOUND);
        // An embedded channel takes the packets (no encoders: they stay in its outbound queue).
        java.lang.reflect.Field channel = net.minecraft.network.Connection.class.getDeclaredField("channel");
        channel.setAccessible(true);
        channel.set(connection, new io.netty.channel.embedded.EmbeddedChannel());
        // Every payload counts as negotiated, as for NeoForge's game test players.
        net.neoforged.neoforge.network.registration.NetworkRegistry.configureMockConnection(connection);
        new net.minecraft.server.network.ServerGamePacketListenerImpl(server, connection, player, net.minecraft.server.network.CommonListenerCookie.createInitial(profile, false));`;
}

/**
 * Fabric: the Fabric API fake player, which refuses to ride anything; a `rider` (Q409) is a plain server player on the
 * Fabric API's fake connection instead (renamed FakePlayerPacketListener in 26.3), so it can drive a vehicle.
 */
function fabricPlayer(N: Names, connection: string): string {
  return `        net.minecraft.server.level.ServerPlayer player;
        if (rider || damageable) {
            player = new net.minecraft.server.level.ServerPlayer(level.getServer(), level, profile, net.minecraft.server.level.ClientInformation.createDefault()) {
            ${captureMessages(N)}
        };
            player.connection = new net.fabricmc.fabric.impl.event.interaction.${connection}(player);
        } else {
            player = new net.fabricmc.fabric.api.entity.FakePlayer(level, profile) {
            ${captureMessages(N)}
        };
        }`;
}
