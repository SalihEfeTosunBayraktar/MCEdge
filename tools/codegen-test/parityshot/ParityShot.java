package dev.mcedge.wavethree.custom;

// Q308 client probe on Fabric (copied in by tools/codegen-test/parityshot/run.ts with ParityShotMixin, removed
// afterwards; lines ending in "// only <mc>" are kept for that Minecraft version only). In a singleplayer world it
// builds a scene by server commands (the parity block in front of water, glass in front of water for comparison),
// gives the player the hidden effect and speed, and saves the frame buffer: HUD, the creative inventory (effects
// beside it), the creative search tab. The search tab is selected and searched in code. No input is sent; the cursor is released every tick.
public final class ParityShot {
    private static int ticks;
    private static int waiting;
    private static boolean windowSet;
    private static boolean answered;
    private static net.minecraft.client.gui.screens.inventory.CreativeModeInventoryScreen creative;

    private ParityShot() {}

    private static void log(String text) {
        System.out.println("[parityshot] " + text);
    }

    private static net.minecraft.client.gui.screens.Screen screen(net.minecraft.client.Minecraft mc) {
        return mc.screen; // only 1.21.5
        return mc.gui.screen(); // only 26.3
    }

    private static void setScreen(net.minecraft.client.Minecraft mc, net.minecraft.client.gui.screens.Screen screen) {
        mc.setScreen(screen); // only 1.21.5
        mc.gui.setScreen(screen); // only 26.3
    }

    private static void shot(net.minecraft.client.Minecraft mc, String name) {
        net.minecraft.client.Screenshot.grab(mc.gameDirectory, name, mc.getMainRenderTarget(), message -> {}); // only 1.21.5
        net.minecraft.client.Screenshot.grab(mc.gameDirectory, name, mc.gameRenderer.mainRenderTarget(), 1, message -> {}); // only 26.3
        net.minecraft.client.gui.screens.Screen open = screen(mc);
        log("shot " + name + " tick " + ticks + " screen " + (open == null ? "none" : open.getClass().getSimpleName())
            + " focused=" + mc.isWindowActive() + " grabbed=" + mc.mouseHandler.isMouseGrabbed());
    }

    private static void command(net.minecraft.client.Minecraft mc, String... commands) {
        var server = mc.getSingleplayerServer();
        server.execute(() -> {
            for (String c : commands) server.getCommands().performPrefixedCommand(server.createCommandSourceStack(), c);
        });
    }

    private static Object call(Object target, String method, Class<?> type, Object arg) throws ReflectiveOperationException {
        var m = type == null ? target.getClass().getDeclaredMethod(method) : target.getClass().getDeclaredMethod(method, type);
        m.setAccessible(true);
        return type == null ? m.invoke(target) : m.invoke(target, arg);
    }

    private static void search(String text) throws ReflectiveOperationException {
        var field = net.minecraft.client.gui.screens.inventory.CreativeModeInventoryScreen.class.getDeclaredField("searchBox");
        field.setAccessible(true);
        var box = (net.minecraft.client.gui.components.EditBox) field.get(creative);
        box.setValue(text);
        call(creative, "refreshSearchResults", null, null);
        StringBuilder names = new StringBuilder();
        for (var stack : creative.getMenu().items) names.append(net.minecraft.core.registries.BuiltInRegistries.ITEM.getKey(stack.getItem())).append(' ');
        log("search '" + text + "' box visible=" + box.isVisible() + " items=" + names.toString().trim());
    }

    public static void tick() {
        net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
        if (mc.mouseHandler.isMouseGrabbed()) mc.mouseHandler.releaseMouse();
        if (!windowSet) {
            windowSet = true;
            mc.options.pauseOnLostFocus = false;
            mc.options.guiScale().set(2);
        }
        if (mc.player == null || mc.level == null) {
            if (++waiting % 100 == 0) {
                net.minecraft.client.gui.screens.Screen open = screen(mc);
                log("waiting for the world, screen " + (open == null ? "none" : open.getClass().getName()));
            }
            // An experimental-settings warning is answered in code ("I Know What I'm Doing!"), no input event.
            net.minecraft.client.gui.screens.Screen open = screen(mc);
            if (open != null && !answered) {
                for (var child : open.children()) {
                    if (child instanceof net.minecraft.client.gui.components.Button button && button.getMessage().getString().toLowerCase(java.util.Locale.ROOT).contains("i know")) {
                        try {
                            var f = net.minecraft.client.gui.components.Button.class.getDeclaredField("onPress");
                            f.setAccessible(true);
                            ((net.minecraft.client.gui.components.Button.OnPress) f.get(button)).onPress(button);
                            answered = true;
                            log("experimental warning answered in code");
                        } catch (ReflectiveOperationException e) {
                            log("answer failed " + e);
                        }
                    }
                }
            }
            return;
        }
        ticks++;
        try {
            if (ticks == 1) mc.getTutorial().setStep(net.minecraft.client.tutorial.TutorialSteps.NONE);
            if (ticks == 40) {
                // The scene's chunks are force-loaded and the player moved first, so the commands of tick 60 can build it.
                command(mc, "gamemode creative @a", "time set noon", "weather clear", "forceload add 90 90 110 110", "tp @a 101.5 150 103.5 180 15",
                    "effect clear @a", "effect give @a wavethree:hidden_effect 600 0", "effect give @a minecraft:speed 600 0");
                log("fluid overlay registered=" + net.fabricmc.fabric.api.client.render.fluid.v1.FluidRenderHandlerRegistry.INSTANCE.isBlockTransparent(dev.mcedge.wavethree.WavethreeMod.PARITY_BLOCK)); // only 1.21.5
                log("fluid overlay registered=" + net.fabricmc.fabric.api.client.render.fluid.v1.FluidRenderingRegistry.isBlockTransparent(dev.mcedge.wavethree.WavethreeMod.PARITY_BLOCK)); // only 26.3
            }
            if (ticks == 60) {
                command(mc, "fill 94 149 94 108 149 108 minecraft:stone", "fill 94 150 94 108 156 108 minecraft:air",
                    "fill 98 150 98 104 151 98 minecraft:stone", "fill 98 150 99 104 151 99 minecraft:stone",
                    "setblock 100 150 99 minecraft:water", "setblock 102 150 99 minecraft:water",
                    "setblock 100 150 100 wavethree:parity_block", "setblock 102 150 100 minecraft:glass",
                    "tp @a 101.5 150 103.5 180 15");
            }
            if (ticks == 120) {
                StringBuilder effects = new StringBuilder();
                for (var e : mc.player.getActiveEffects()) effects.append(e.getEffect().unwrapKey().map(k -> k.toString()).orElse("?")).append(' ');
                log("player effects " + effects.toString().trim() + " at " + mc.player.blockPosition() + " health " + mc.player.getHealth());
                shot(mc, "parity_hud.png");
            }
            if (ticks == 190) {
                creative = new net.minecraft.client.gui.screens.inventory.CreativeModeInventoryScreen(mc.player, mc.player.connection.enabledFeatures(), mc.options.operatorItemsTab().get());
                setScreen(mc, creative);
            }
            if (ticks == 200) {
                log("creative screen open=" + (screen(mc) == creative));
                shot(mc, "parity_inventory.png");
                // Fabric API pages the tabs: its own call turns to the tab's page and selects it, as a click on the tab does.
                log("tab selected=" + ((net.fabricmc.fabric.api.client.itemgroup.v1.FabricCreativeInventoryScreen) (Object) creative).setSelectedItemGroup(dev.mcedge.wavethree.WavethreeMod.SEARCH_TAB)); // only 1.21.5
                log("tab selected=" + ((net.fabricmc.fabric.api.client.creativetab.v1.FabricCreativeModeInventoryScreen) (Object) creative).setSelectedTab(dev.mcedge.wavethree.WavethreeMod.SEARCH_TAB)); // only 26.3
                search("");
                search("currency");
                search("#piglin");
                search("zzz");
                search("gem");
            }
            if (ticks == 215) shot(mc, "parity_search.png");
            if (ticks == 225) {
                log("done");
                mc.stop();
            }
        } catch (ReflectiveOperationException e) {
            log("error " + e);
        }
    }
}
