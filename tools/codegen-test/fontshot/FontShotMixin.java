package dev.mcedge.hello.mixin;

// Q359 client probe on Fabric (copied in by tools/codegen-test/fontshot/run.ts and listed in the client mixins): runs
// FontShot.tick at the end of every client tick.
@org.spongepowered.asm.mixin.Mixin(net.minecraft.client.Minecraft.class)
public abstract class FontShotMixin {
    @org.spongepowered.asm.mixin.injection.Inject(method = "tick", at = @org.spongepowered.asm.mixin.injection.At("TAIL"))
    private void hellomcedge$fontShot(org.spongepowered.asm.mixin.injection.callback.CallbackInfo info) {
        dev.mcedge.hello.custom.FontShot.tick();
    }
}
