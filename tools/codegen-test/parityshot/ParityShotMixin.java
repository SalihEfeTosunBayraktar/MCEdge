package dev.mcedge.wavethree.mixin;

// Q308 client probe on Fabric (copied in by tools/codegen-test/parityshot/run.ts and listed in the client mixins,
// removed afterwards): runs ParityShot.tick at the end of every client tick.
@org.spongepowered.asm.mixin.Mixin(net.minecraft.client.Minecraft.class)
public abstract class ParityShotMixin {
    @org.spongepowered.asm.mixin.injection.Inject(method = "tick", at = @org.spongepowered.asm.mixin.injection.At("TAIL"))
    private void wavethree$parityShot(org.spongepowered.asm.mixin.injection.callback.CallbackInfo info) {
        dev.mcedge.wavethree.custom.ParityShot.tick();
    }
}
