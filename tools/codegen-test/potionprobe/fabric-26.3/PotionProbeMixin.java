package dev.mcedge.wavethree.mixin;

// Q347 runtime probe on Fabric (copied in by tools/codegen-test/potion-runtime.sh and listed in the mixin config,
// removed afterwards): runs PotionProbe once, 100 server ticks after start.
@org.spongepowered.asm.mixin.Mixin(net.minecraft.server.MinecraftServer.class)
public abstract class PotionProbeMixin {
    private static int wavethree$potionTicks;

    @org.spongepowered.asm.mixin.injection.Inject(method = "tickServer", at = @org.spongepowered.asm.mixin.injection.At("TAIL"))
    private void wavethree$potionProbe(java.util.function.BooleanSupplier hasTime, org.spongepowered.asm.mixin.injection.callback.CallbackInfo info) {
        if (++wavethree$potionTicks == 100) dev.mcedge.wavethree.custom.PotionProbe.run((net.minecraft.server.MinecraftServer) (Object) this);
    }
}
