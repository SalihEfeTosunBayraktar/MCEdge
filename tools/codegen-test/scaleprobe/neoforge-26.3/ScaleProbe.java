package dev.mcedge.wavethree.custom;

// Q297 runtime probe (copied in by tools/codegen-test/scale-runtime.sh, removed afterwards). "/scaleprobe start" places
// the scaled test blocks at 0 100 0 and on: scaled_chair (tall_chair model and boxes at half size, facing north),
// scaled_lamp (ruby_lamp at half size), scaled_brick (a single-texture cube at half size) and big_lamp (ruby_lamp
// doubled, a multi-block), prints the outline and collision bounds of the chair, the lamp and the brick, counts the big
// lamp's parts and seats player a on the chair. "/scaleprobe check" (2 s later) prints a's seat: offset, height of the
// seat above the block and the 0.6 drop to the feet.
@net.neoforged.fml.common.EventBusSubscriber(modid = "wavethree")
public final class ScaleProbe {
    private ScaleProbe() {}

    private static net.minecraft.server.level.ServerPlayer a;
    private static net.minecraft.core.BlockPos chair;

    /** A server player with an embedded connection, as vanilla's game tests make one (NeoForge's fake players refuse to ride). */
    private static net.minecraft.server.level.ServerPlayer player(net.minecraft.server.level.ServerLevel level, String name) {
        com.mojang.authlib.GameProfile profile = new com.mojang.authlib.GameProfile(java.util.UUID.nameUUIDFromBytes(name.getBytes(java.nio.charset.StandardCharsets.UTF_8)), name);
        net.minecraft.server.network.CommonListenerCookie cookie = net.minecraft.server.network.CommonListenerCookie.createInitial(profile, false);
        net.minecraft.server.level.ServerPlayer player = new net.minecraft.server.level.ServerPlayer(level.getServer(), level, profile, cookie.clientInformation());
        net.minecraft.network.Connection connection = new net.minecraft.network.Connection(net.minecraft.network.protocol.PacketFlow.SERVERBOUND);
        new io.netty.channel.embedded.EmbeddedChannel(connection);
        new net.minecraft.server.network.ServerGamePacketListenerImpl(level.getServer(), connection, player, cookie);
        return player;
    }

    private static String bounds(net.minecraft.world.phys.shapes.VoxelShape shape) {
        if (shape.isEmpty()) return "empty";
        net.minecraft.world.phys.AABB b = shape.bounds();
        return String.format(java.util.Locale.ROOT, "%.4f,%.4f,%.4f..%.4f,%.4f,%.4f", b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ);
    }

    private static String shapes(net.minecraft.server.level.ServerLevel level, net.minecraft.core.BlockPos pos) {
        net.minecraft.world.level.block.state.BlockState state = level.getBlockState(pos);
        return "outline " + bounds(state.getShape(level, pos)) + " collision " + bounds(state.getCollisionShape(level, pos));
    }

    /** Blocks of a kind around a point. */
    private static int count(net.minecraft.server.level.ServerLevel level, net.minecraft.core.BlockPos around, net.minecraft.world.level.block.Block block) {
        int found = 0;
        for (net.minecraft.core.BlockPos p : net.minecraft.core.BlockPos.betweenClosed(around.offset(-3, -1, -3), around.offset(3, 3, 3))) if (level.getBlockState(p).is(block)) found++;
        return found;
    }

    @net.neoforged.bus.api.SubscribeEvent
    public static void commands(net.neoforged.neoforge.event.RegisterCommandsEvent event) {
        event.getDispatcher().register(net.minecraft.commands.Commands.literal("scaleprobe")
            .then(net.minecraft.commands.Commands.literal("start").executes(ctx -> {
                try {
                    net.minecraft.server.level.ServerLevel level = ctx.getSource().getLevel();
                    chair = new net.minecraft.core.BlockPos(0, 100, 0);
                    net.minecraft.core.BlockPos lamp = chair.east(3), big = chair.south(6);
                    level.setBlockAndUpdate(chair, dev.mcedge.wavethree.WavethreeMod.SCALED_CHAIR.get().defaultBlockState());
                    level.setBlockAndUpdate(lamp, dev.mcedge.wavethree.WavethreeMod.SCALED_LAMP.get().defaultBlockState());
                    net.minecraft.world.level.block.Block bigBlock = dev.mcedge.wavethree.WavethreeMod.BIG_LAMP.get();
                    level.setBlockAndUpdate(big, bigBlock.defaultBlockState());
                    System.out.println("[scale] chair " + shapes(level, chair));
                    System.out.println("[scale] lamp " + shapes(level, lamp));
                    // A plain single-texture cube at half size (render type 11): its default full box scaled.
                    net.minecraft.core.BlockPos brick = chair.west(3);
                    level.setBlockAndUpdate(brick, dev.mcedge.wavethree.WavethreeMod.SCALED_BRICK.get().defaultBlockState());
                    System.out.println("[scale] brick " + shapes(level, brick) + " occludes=" + level.getBlockState(brick).canOcclude());
                    System.out.println("[scale] big parts=" + count(level, big, bigBlock));
                    a = player(level, "scale_a");
                    a.setPos(chair.getX() + 0.5, chair.getY(), chair.getZ() - 1.5);
                    boolean used = dev.mcedge.wavethree.seat.WavethreeModSeats.use(a, a.level(), chair, new net.minecraft.world.phys.Vec3(chair.getX() + 0.5, chair.getY() + 0.5, chair.getZ() + 0.5), true);
                    System.out.println("[scale] use a=" + used);
                } catch (Exception ex) {
                    System.out.println("[scale] failed " + ex);
                    ex.printStackTrace(System.out);
                }
                return 1;
            }))
            .then(net.minecraft.commands.Commands.literal("check").executes(ctx -> {
                net.minecraft.world.entity.Entity seat = a == null ? null : a.getVehicle();
                if (!(seat instanceof dev.mcedge.wavethree.seat.WavethreeModSeats.Seat)) System.out.println("[scale] seat none");
                else System.out.println(String.format(java.util.Locale.ROOT, "[scale] seat dx=%.4f dz=%.4f height=%.4f drop=%.4f", seat.getX() - chair.getX(), seat.getZ() - chair.getZ(), seat.getY() - chair.getY(), seat.getY() - a.getY()));
                return 1;
            })));
    }
}
