package dev.mcedge.wavethree.custom;

// Q288/Q289 client probe (copied in by tools/codegen-test/rpshot/run.sh, removed afterwards). In a singleplayer world it
// runs the real hologram and toast procedures with the connected player and saves the game's own frame buffer at fixed
// ticks. No input is sent; the client runs on a private desktop.
@net.neoforged.fml.common.EventBusSubscriber(modid = "wavethree", value = net.neoforged.api.distmarker.Dist.CLIENT)
public final class RpShot {
    private static final int START = 160;
    private static final int REMOVE = START + 130;
    private static final int END = START + 300;
    private static final java.util.Map<Integer, String> SHOTS = java.util.Map.of(
        START + 4, "rp_appear.png",
        START + 35, "rp_full.png",
        START + 58, "rp_guard_west.png",
        START + 72, "rp_guard_side.png",
        START + 95, "rp_news_gone.png",
        REMOVE + 3, "rp_disappear.png",
        REMOVE + 40, "rp_shop_removed.png",
        START + 280, "rp_all_gone.png");

    private static int ticks;

    private RpShot() {}

    private static void log(String text) {
        System.out.println("[rpshot] " + text);
    }

    private static void onServer(net.minecraft.client.Minecraft mc, java.util.function.Consumer<net.minecraft.server.level.ServerPlayer> action) {
        net.minecraft.server.MinecraftServer server = mc.getSingleplayerServer();
        server.execute(() -> {
            try {
                action.accept(server.getPlayerList().getPlayers().get(0));
            } catch (RuntimeException e) {
                log("failed " + e);
                e.printStackTrace(System.out);
            }
        });
    }

    private static void command(net.minecraft.server.level.ServerPlayer player, String text) {
        net.minecraft.server.MinecraftServer server = player.level().getServer();
        server.getCommands().performPrefixedCommand(server.createCommandSourceStack(), text);
    }

    private static void prepareArea(net.minecraft.server.level.ServerPlayer player) {
        command(player, "gamemode spectator @a");
        command(player, "time set noon");
        command(player, "tp @a 1.5 100 -2.5 0 0");
    }

    private static void placeScene(net.minecraft.server.level.ServerPlayer player) {
        net.minecraft.server.level.ServerLevel level = (net.minecraft.server.level.ServerLevel) player.level();
        net.minecraft.world.entity.decoration.ArmorStand stand = new net.minecraft.world.entity.decoration.ArmorStand(level, 0.0, 100.0, 3.5);
        stand.setNoGravity(true);
        level.addFreshEntity(stand);
        dev.mcedge.wavethree.procedures.HologramBlocksProcedure.execute(level, stand);
        dev.mcedge.wavethree.procedures.ToastBlocksProcedure.execute(level, player);
        log("scene placed");
    }

    @net.neoforged.bus.api.SubscribeEvent
    public static void tick(net.neoforged.neoforge.client.event.ClientTickEvent.Post event) {
        net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
        // The probe must never hold the cursor, even on its private desktop.
        if (mc.mouseHandler.isMouseGrabbed()) mc.mouseHandler.releaseMouse();
        if (mc.player == null || mc.level == null) return;
        ticks++;
        if (ticks == 1) {
            mc.options.pauseOnLostFocus = false;
            mc.options.guiScale().set(2);
            mc.getWindow().setWindowed(1280, 720);
        }
        if (ticks >= START - 60 && mc.gui.screen() != null) mc.gui.setScreen(null);
        if (ticks == START - 60) onServer(mc, RpShot::prepareArea);
        if (ticks == START - 30) onServer(mc, player -> command(player, "fill -8 94 -6 10 110 10 air"));
        if (ticks == START) onServer(mc, RpShot::placeScene);
        // The vanilla tutorial toast would cover the top right corner where the quest toast is drawn.
        if (ticks >= START - 5) mc.gui.toastManager().clear();
        // Both views keep the "shop" hologram (x = 2) out of the line to the armor stand's label.
        if (ticks == START + 45) onServer(mc, player -> command(player, "tp @a -5.5 100 3.5 -90 0"));
        if (ticks == START + 60) onServer(mc, player -> command(player, "tp @a 5.5 100 6.5 118.6 0"));
        if (ticks == START + 85) onServer(mc, player -> command(player, "tp @a 1.5 100 -2.5 0 0"));
        if (ticks == REMOVE) onServer(mc, player -> {
            dev.mcedge.wavethree.procedures.HologramClearProcedure.execute((net.minecraft.server.level.ServerLevel) player.level());
            log("shop removed");
        });
        String shot = SHOTS.get(ticks);
        if (shot != null) {
            net.minecraft.client.Screenshot.grab(mc.gameDirectory, shot, mc.gameRenderer.mainRenderTarget(), 1, message -> {});
            log("shot " + shot + " window " + mc.getWindow().getWidth() + "x" + mc.getWindow().getHeight() + " focused=" + mc.isWindowActive() + " grabbed=" + mc.mouseHandler.isMouseGrabbed());
        }
        if (ticks == END) log("done");
    }
}
