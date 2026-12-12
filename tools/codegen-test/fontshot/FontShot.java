package dev.mcedge.hello.custom;

// Q359 client probe on 26.3 (copied in by tools/codegen-test/fontshot/run.ts; lines ending in "// only <loader>" are
// kept for that loader only). In a singleplayer world of the font fixture it saves the frame buffer with the HUD (the
// fonthud overlay: a label in the TrueType test font, one in the bitmap test font), then opens the fontgui screen on the
// client (labels in both test fonts, in minecraft:alt, in the default font, one naming a missing font, a button) and
// saves it. No input is sent; the cursor is released every tick.
@net.neoforged.fml.common.EventBusSubscriber(modid = "hellomcedge", value = net.neoforged.api.distmarker.Dist.CLIENT) // only neoforge
public final class FontShot {
    private static int ticks;
    private static boolean windowSet;
    private static boolean answered;

    private FontShot() {}

    private static void log(String text) {
        System.out.println("[fontshot] " + text);
    }

    private static void shot(net.minecraft.client.Minecraft mc, String name) {
        net.minecraft.client.Screenshot.grab(mc.gameDirectory, name, mc.gameRenderer.mainRenderTarget(), 1, message -> {});
        log("shot " + name + " tick " + ticks + " window " + mc.getWindow().getWidth() + "x" + mc.getWindow().getHeight() + " scale " + mc.getWindow().getGuiScale()
            + " screen " + (mc.gui.screen() == null ? "none" : mc.gui.screen().getClass().getSimpleName()) + " focused=" + mc.isWindowActive() + " grabbed=" + mc.mouseHandler.isMouseGrabbed());
    }

    @net.neoforged.bus.api.SubscribeEvent // only neoforge
    public static void tick(net.neoforged.neoforge.client.event.ClientTickEvent.Post event) { // only neoforge
    public static void tick() { // only fabric
        net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
        if (mc.mouseHandler.isMouseGrabbed()) mc.mouseHandler.releaseMouse();
        if (!windowSet) {
            windowSet = true;
            mc.options.pauseOnLostFocus = false;
            mc.options.guiScale().set(3);
            mc.getWindow().setWindowed(1280, 720);
        }
        if (mc.player == null || mc.level == null) {
            // An experimental-settings warning is answered in code ("I Know What I'm Doing!"), no input event.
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
        if (ticks == 1) mc.getTutorial().setStep(net.minecraft.client.tutorial.TutorialSteps.NONE);
        if (ticks == 100) shot(mc, "font_hud.png");
        if (ticks == 110) {
            var inventory = mc.player.getInventory();
            mc.gui.setScreen(new dev.mcedge.hello.client.gui.FontguiScreen(new dev.mcedge.hello.world.inventory.FontguiMenu(0, inventory), inventory, net.minecraft.network.chat.Component.literal("Fonts")));
        }
        if (ticks == 130) shot(mc, "font_gui.png");
        if (ticks == 140) {
            log("done");
            mc.stop();
        }
    }
}
