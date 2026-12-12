package dev.mcedge.wavethree.custom;

// Q353 client probe (copied in by tools/codegen-test/rvjeishot/run.ts, removed afterwards). In a singleplayer world it
// opens the JEI recipe page of rv_press (GUI machine) and later of rv_mill (plain machine) through the JEI runtime and
// saves the game's own frame buffer several ticks apart. No input is sent; the cursor is released every tick.
@net.neoforged.fml.common.EventBusSubscriber(modid = "wavethree", value = net.neoforged.api.distmarker.Dist.CLIENT)
public final class RvJeiShot {
    private static final int[] PRESS_SHOTS = { 10, 55, 100, 145 };
    private static final int[] MILL_SHOTS = { 20, 70 };
    private static int ticks;
    private static int pressAt = -1;
    private static int millAt = -1;
    private static boolean windowSet;
    private static boolean answered;

    private RvJeiShot() {}

    private static void log(String text) {
        System.out.println("[rvjeishot] " + text);
    }

    private static void shot(net.minecraft.client.Minecraft mc, String name) {
        net.minecraft.client.Screenshot.grab(mc.gameDirectory, name, mc.gameRenderer.mainRenderTarget(), 1, message -> {});
        log("shot " + name + " tick " + ticks + " window " + mc.getWindow().getWidth() + "x" + mc.getWindow().getHeight() + " scale " + mc.getWindow().getGuiScale()
            + " screen " + (mc.gui.screen() == null ? "none" : mc.gui.screen().getClass().getSimpleName()) + " focused=" + mc.isWindowActive() + " grabbed=" + mc.mouseHandler.isMouseGrabbed());
    }

    @net.neoforged.bus.api.SubscribeEvent
    public static void tick(net.neoforged.neoforge.client.event.ClientTickEvent.Post event) {
        net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
        // The probe never holds the cursor.
        if (mc.mouseHandler.isMouseGrabbed()) mc.mouseHandler.releaseMouse();
        if (!windowSet) {
            windowSet = true;
            mc.options.pauseOnLostFocus = false;
            mc.options.guiScale().set(3);
            mc.getWindow().setWindowed(1280, 720);
        }
        if (mc.player == null || mc.level == null) {
            // The test world is flagged experimental: the warning screen is answered in code ("I Know What I'm Doing!"), no input event.
            net.minecraft.client.gui.screens.Screen screen = mc.gui.screen();
            if (screen != null && !answered) {
                for (net.minecraft.client.gui.components.events.GuiEventListener child : screen.children()) {
                    if (child instanceof net.minecraft.client.gui.components.Button button && button.getMessage().getString().contains("I Know")) {
                        try {
                            java.lang.reflect.Field f = net.minecraft.client.gui.components.Button.class.getDeclaredField("onPress");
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
        if (pressAt < 0) {
            if (ticks >= 60 && RvJeiShotPlugin.runtime != null) {
                pressAt = ticks;
                RvJeiShotPlugin.runtime.getRecipesGui().showTypes(java.util.List.of(dev.mcedge.wavethree.integration.WavethreeModJeiPlugin.RVPRESS_TYPE));
                log("rv_press page opened at tick " + ticks);
            } else if (ticks == 1500) {
                log("JEI runtime never became available");
            }
            return;
        }
        for (int i = 0; i < PRESS_SHOTS.length; i++) if (ticks == pressAt + PRESS_SHOTS[i]) shot(mc, "rv_press_" + (i + 1) + ".png");
        if (millAt < 0 && ticks == pressAt + PRESS_SHOTS[PRESS_SHOTS.length - 1] + 10) {
            millAt = ticks;
            RvJeiShotPlugin.runtime.getRecipesGui().showTypes(java.util.List.of(dev.mcedge.wavethree.integration.WavethreeModJeiPlugin.RVMILL_TYPE));
            log("rv_mill page opened at tick " + ticks);
        }
        if (millAt >= 0) {
            for (int i = 0; i < MILL_SHOTS.length; i++) if (ticks == millAt + MILL_SHOTS[i]) shot(mc, "rv_mill_" + (i + 1) + ".png");
            if (ticks == millAt + MILL_SHOTS[MILL_SHOTS.length - 1] + 10) {
                log("done");
                mc.stop();
            }
        }
    }
}
