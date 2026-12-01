package dev.mcedge.wavethree.mixin;

// Q308 runtime probe on Fabric (copied in by tools/codegen-test/parity-runtime.sh and listed in the mixin config,
// removed afterwards): ParityProbe.setup 100 server ticks after start, ParityProbe.check 600 ticks later.
@org.spongepowered.asm.mixin.Mixin(net.minecraft.server.MinecraftServer.class)
public abstract class ParityProbeMixin {
    private static int wavethree$parityTicks;

    @org.spongepowered.asm.mixin.injection.Inject(method = "tickServer", at = @org.spongepowered.asm.mixin.injection.At("TAIL"))
    private void wavethree$parityProbe(java.util.function.BooleanSupplier hasTime, org.spongepowered.asm.mixin.injection.callback.CallbackInfo info) {
        net.minecraft.server.MinecraftServer server = (net.minecraft.server.MinecraftServer) (Object) this;
        if (++wavethree$parityTicks == 100) dev.mcedge.wavethree.custom.ParityProbe.setup(server);
        if (wavethree$parityTicks == 700) dev.mcedge.wavethree.custom.ParityProbe.check(server);
    }
}
