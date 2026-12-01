package dev.mcedge.wavethree.custom;

// Q346 client probe (copied in by tools/codegen-test/slotlayershot/run.sh, removed afterwards). In a singleplayer world
// it opens slot_layer_gui with a stack in each of its four slots and saves the game's own frame buffer: the "Under"
// button is drawn under its slot's item, "Over", the ruby image button and "Small" over theirs. No input is sent; the
// client runs on a private desktop.
@net.neoforged.fml.common.EventBusSubscriber(modid = "wavethree", value = net.neoforged.api.distmarker.Dist.CLIENT)
public final class SlotLayerShot {
    private static int ticks;

    private SlotLayerShot() {}

    private static void log(String text) {
        System.out.println("[slotlayershot] " + text);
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
            mc.options.guiScale().set(4);
            mc.getWindow().setWindowed(1280, 720);
        }
        if (ticks == 60) {
            net.minecraft.world.entity.player.Inventory inventory = mc.player.getInventory();
            dev.mcedge.wavethree.world.inventory.SlotLayerGuiMenu menu = new dev.mcedge.wavethree.world.inventory.SlotLayerGuiMenu(0, inventory);
            mc.gui.setScreen(new dev.mcedge.wavethree.client.gui.SlotLayerGuiScreen(menu, inventory, net.minecraft.network.chat.Component.literal("Slot layer")));
            log("gui opened");
        }
        if (ticks == 70 && mc.gui.screen() instanceof dev.mcedge.wavethree.client.gui.SlotLayerGuiScreen screen) {
            net.minecraft.world.item.Item[] items = { net.minecraft.world.item.Items.DIAMOND_BLOCK, net.minecraft.world.item.Items.DIAMOND_BLOCK,
                net.minecraft.world.item.Items.GOLD_BLOCK, net.minecraft.world.item.Items.EMERALD_BLOCK };
            for (int i = 0; i < 4; i++) screen.getMenu().getSlot(i).set(new net.minecraft.world.item.ItemStack(items[i], 64));
            log("slots filled");
        }
        if (ticks == 90) {
            net.minecraft.client.Screenshot.grab(mc.gameDirectory, "slot_layer.png", mc.gameRenderer.mainRenderTarget(), 1, message -> {});
            log("shot slot_layer.png window " + mc.getWindow().getWidth() + "x" + mc.getWindow().getHeight() + " scale " + mc.getWindow().getGuiScale()
                + " screen " + (mc.gui.screen() == null ? "none" : mc.gui.screen().getClass().getSimpleName()) + " focused=" + mc.isWindowActive() + " grabbed=" + mc.mouseHandler.isMouseGrabbed());
        }
        if (ticks == 100) log("done");
    }
}
