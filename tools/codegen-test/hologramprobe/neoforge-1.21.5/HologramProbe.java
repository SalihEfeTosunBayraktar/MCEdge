package dev.mcedge.wavethree.custom;

// Q288 runtime probe (copied in by tools/codegen-test/hologram-runtime.sh, removed afterwards). "/hologramprobe start"
// spawns an armor stand and runs the hologram_blocks procedure (place shop_sign as "shop" at 2 100 3, attach name_tag to
// the stand, set line 4 of "shop"), then logs the hologram data and the server's store; "check" logs the store again,
// "remove" runs hologram_clear (remove "shop"), "kill" removes the stand (its hologram goes on the next tick), "final"
// logs the store at the end.
@net.neoforged.fml.common.EventBusSubscriber(modid = "wavethree")
public final class HologramProbe {
    private HologramProbe() {}

    private static net.minecraft.world.entity.decoration.ArmorStand stand;

    /** The server's placed holograms: name=style@x,y,z entity=<follows the stand> lines={...} until=<end tick or -1>. */
    private static String placed() throws Exception {
        java.lang.reflect.Field field = dev.mcedge.wavethree.procedures.WavethreeModHolograms.class.getDeclaredField("PLACED");
        field.setAccessible(true);
        StringBuilder out = new StringBuilder();
        for (java.util.Map.Entry<?, ?> entry : ((java.util.Map<?, ?>) field.get(null)).entrySet()) {
            Object p = entry.getValue();
            out.append(' ').append(entry.getKey()).append('=').append(read(p, "style")).append('@').append((int) (double) read(p, "x")).append(',').append((int) (double) read(p, "y")).append(',').append((int) (double) read(p, "z"))
                .append(" entity=").append(stand != null && (int) read(p, "entity") == stand.getId()).append(" lines=").append(read(p, "lines")).append(" timed=").append((long) read(p, "until") >= 0);
        }
        return out.length() == 0 ? " none" : out.toString();
    }

    private static Object read(Object o, String name) throws Exception {
        java.lang.reflect.Field f = o.getClass().getDeclaredField(name);
        f.setAccessible(true);
        return f.get(o);
    }

    private static int log(String what) {
        try {
            System.out.println("[hologram] " + what + placed());
        } catch (Exception e) {
            System.out.println("[hologram] failed " + e);
        }
        return 1;
    }

    @net.neoforged.bus.api.SubscribeEvent
    public static void commands(net.neoforged.neoforge.event.RegisterCommandsEvent event) {
        event.getDispatcher().register(net.minecraft.commands.Commands.literal("hologramprobe")
            .then(net.minecraft.commands.Commands.literal("start").executes(ctx -> {
                try {
                    net.minecraft.server.level.ServerLevel level = ctx.getSource().getLevel();
                    stand = new net.minecraft.world.entity.decoration.ArmorStand(level, 0.5, 100.0, 0.5);
                    stand.setNoGravity(true);
                    level.addFreshEntity(stand);
                    dev.mcedge.wavethree.procedures.HologramBlocksProcedure.execute(level, stand);
                    dev.mcedge.wavethree.procedures.WavethreeModHolograms.Style shop = dev.mcedge.wavethree.procedures.WavethreeModHolograms.style("shop_sign");
                    StringBuilder lines = new StringBuilder();
                    for (dev.mcedge.wavethree.procedures.WavethreeModHolograms.Line line : shop.lines) lines.append(line.kind).append(':').append(line.top).append('+').append(line.height).append(' ');
                    System.out.println("[hologram] style shop_sign " + lines + "height=" + shop.height + " facing=" + shop.facing + " view=" + shop.view + " icon=" + shop.lines.get(1).texture + " frames=" + shop.lines.get(1).frames.count
                        + " key=" + shop.lines.get(0).key + " appear=" + shop.timing.appear.length() + " tag active=" + dev.mcedge.wavethree.procedures.WavethreeModHolograms.style("name_tag").duration);
                } catch (Exception e) {
                    System.out.println("[hologram] failed " + e);
                    e.printStackTrace(System.out);
                }
                return log("start");
            }))
            .then(net.minecraft.commands.Commands.literal("check").executes(ctx -> log("check")))
            .then(net.minecraft.commands.Commands.literal("remove").executes(ctx -> {
                dev.mcedge.wavethree.procedures.HologramClearProcedure.execute(ctx.getSource().getLevel());
                return log("removed");
            }))
            .then(net.minecraft.commands.Commands.literal("kill").executes(ctx -> {
                stand.discard();
                return log("killed");
            }))
            .then(net.minecraft.commands.Commands.literal("final").executes(ctx -> log("final"))));
    }
}
