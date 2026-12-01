package dev.mcedge.wavethree.custom;

// Q289 runtime probe (copied in by tools/codegen-test/toast-runtime.sh, removed afterwards). "/toastprobe" makes two
// fake players whose connections record the packets sent to them, puts both in the server's player list for the call,
// and runs the toast_blocks procedure with the first: "show toast quest_done to the player" (text "3 rubies") and "show
// toast server_news to all players" (title "Restart"). It logs the ToastShow payloads each one got, a payload sent
// through its stream codec and back, that an armor stand gets none, and the toasts.json entries the client reads.
@net.neoforged.fml.common.EventBusSubscriber(modid = "wavethree")
public final class ToastProbe {
    private ToastProbe() {}

    private static net.neoforged.neoforge.common.util.FakePlayer recording(net.minecraft.server.level.ServerLevel level, String name, java.util.List<String> got) {
        net.neoforged.neoforge.common.util.FakePlayer player = net.neoforged.neoforge.common.util.FakePlayerFactory.get(level,
            new com.mojang.authlib.GameProfile(java.util.UUID.nameUUIDFromBytes(name.getBytes(java.nio.charset.StandardCharsets.UTF_8)), name));
        // Like FakePlayer's own handler (a connection without a channel), recording what is sent instead of dropping it.
        net.minecraft.network.Connection connection = new net.minecraft.network.Connection(net.minecraft.network.protocol.PacketFlow.SERVERBOUND) {
            @Override
            public void setListenerForServerboundHandshake(net.minecraft.network.PacketListener listener) {
            }
        };
        player.connection = new net.minecraft.server.network.ServerGamePacketListenerImpl(level.getServer(), connection, player,
            net.minecraft.server.network.CommonListenerCookie.createInitial(player.getGameProfile(), false)) {
            @Override
            public void send(net.minecraft.network.protocol.Packet<?> packet) {
                if (packet instanceof net.minecraft.network.protocol.common.ClientboundCustomPayloadPacket custom
                    && custom.payload() instanceof dev.mcedge.wavethree.procedures.WavethreeModNetwork.ToastShow toast) got.add(toast.toast() + "|" + toast.title() + "|" + toast.text());
            }
        };
        return player;
    }

    @net.neoforged.bus.api.SubscribeEvent
    public static void commands(net.neoforged.neoforge.event.RegisterCommandsEvent event) {
        event.getDispatcher().register(net.minecraft.commands.Commands.literal("toastprobe").executes(ctx -> {
            try {
                net.minecraft.server.level.ServerLevel level = ctx.getSource().getLevel();
                java.util.List<String> a = new java.util.ArrayList<>(), b = new java.util.ArrayList<>();
                net.neoforged.neoforge.common.util.FakePlayer first = recording(level, "toast_a", a), second = recording(level, "toast_b", b);
                // getPlayers() is a read-only view: the list behind it, for the call only.
                java.lang.reflect.Field field = net.minecraft.server.players.PlayerList.class.getDeclaredField("players");
                field.setAccessible(true);
                @SuppressWarnings("unchecked")
                java.util.List<net.minecraft.server.level.ServerPlayer> players = (java.util.List<net.minecraft.server.level.ServerPlayer>) field.get(level.getServer().getPlayerList());
                players.add(first);
                players.add(second);
                try {
                    dev.mcedge.wavethree.procedures.ToastBlocksProcedure.execute(level, first);
                } finally {
                    players.remove(first);
                    players.remove(second);
                }
                System.out.println("[toast] first " + a + " second " + b);
                // A non-player gets nothing and nothing fails.
                net.minecraft.world.entity.decoration.ArmorStand stand = new net.minecraft.world.entity.decoration.ArmorStand(level, 0.5, 100.0, 0.5);
                dev.mcedge.wavethree.procedures.WavethreeModToasts.show(stand, "quest_done", "", "");
                dev.mcedge.wavethree.procedures.WavethreeModToasts.show(first, "", "", "");
                System.out.println("[toast] stand ok, empty id " + a.size());
                // The payload through its codec, as the client decodes it.
                io.netty.buffer.ByteBuf raw = io.netty.buffer.Unpooled.buffer();
                net.minecraft.network.RegistryFriendlyByteBuf buf = new net.minecraft.network.RegistryFriendlyByteBuf(raw, level.registryAccess());
                dev.mcedge.wavethree.procedures.WavethreeModNetwork.ToastShow.CODEC.encode(buf, new dev.mcedge.wavethree.procedures.WavethreeModNetwork.ToastShow("quest_done", "", "3 rubies"));
                dev.mcedge.wavethree.procedures.WavethreeModNetwork.ToastShow back = dev.mcedge.wavethree.procedures.WavethreeModNetwork.ToastShow.CODEC.decode(buf);
                System.out.println("[toast] codec " + back.toast() + "|" + back.title() + "|" + back.text() + " id=" + back.type().id());
                // The data the client renderer reads.
                try (java.io.InputStream in = ToastProbe.class.getResourceAsStream("/assets/wavethree/toasts.json")) {
                    com.google.gson.JsonObject toasts = com.google.gson.JsonParser.parseReader(new java.io.InputStreamReader(in, java.nio.charset.StandardCharsets.UTF_8)).getAsJsonObject().getAsJsonObject("toasts");
                    com.google.gson.JsonObject quest = toasts.getAsJsonObject("quest_done"), news = toasts.getAsJsonObject("server_news");
                    System.out.println("[toast] data quest_done icon=" + quest.get("icon").getAsString() + " frames=" + quest.get("iconFrames").getAsInt() + " sound=" + quest.get("sound").getAsString()
                        + " server_news corner=" + news.get("corner").getAsString() + " active=" + news.getAsJsonObject("timing").get("active").getAsInt() + " key=" + news.get("titleKey").getAsString());
                }
            } catch (Exception e) {
                System.out.println("[toast] failed " + e);
                e.printStackTrace(System.out);
            }
            return 1;
        }));
    }
}
