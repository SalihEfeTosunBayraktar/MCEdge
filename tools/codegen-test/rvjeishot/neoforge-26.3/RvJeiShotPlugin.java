package dev.mcedge.wavethree.custom;

// Q353 probe plugin (copied in by tools/codegen-test/rvjeishot/run.ts, removed afterwards): keeps the JEI runtime for RvJeiShot.
@mezz.jei.api.JeiPlugin
public class RvJeiShotPlugin implements mezz.jei.api.IModPlugin {
    public static volatile mezz.jei.api.runtime.IJeiRuntime runtime;

    @Override
    public net.minecraft.resources.Identifier getPluginUid() {
        return net.minecraft.resources.Identifier.fromNamespaceAndPath("wavethree", "rvjeishot_probe");
    }

    @Override
    public void onRuntimeAvailable(mezz.jei.api.runtime.IJeiRuntime jeiRuntime) {
        runtime = jeiRuntime;
    }

    @Override
    public void onRuntimeUnavailable() {
        runtime = null;
    }
}
