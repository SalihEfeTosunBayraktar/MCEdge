package dev.mcedge.wavethree.custom;

// Test only (26.3): takes a screenshot when run/shot.request appears and opens an "experimental settings" world that asks
// first when run/confirm.request appears. The game's window library ignores keys sent to a
// window without focus, so the F2 of shot.ps1 does not reach it. Copied in and started by run.ts.
public final class ShotOnRequest {
    private ShotOnRequest() {}

    public static void start() {
        Thread thread = new Thread(() -> {
            java.nio.file.Path request = java.nio.file.Path.of("shot.request");
            java.nio.file.Path confirm = java.nio.file.Path.of("confirm.request");
            while (true) {
                try {
                    Thread.sleep(200);
                    if (java.nio.file.Files.deleteIfExists(request)) Client.shot();
                    if (java.nio.file.Files.deleteIfExists(confirm)) Client.confirm();
                } catch (InterruptedException | java.io.IOException e) {
                    return;
                }
            }
        }, "ShotOnRequest");
        thread.setDaemon(true);
        thread.start();
    }

    /** Of its own, so a server never loads a client class. */
    private static final class Client {
        private static void shot() {
            net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
            mc.execute(() -> net.minecraft.client.Screenshot.grab(mc.gameDirectory, null, mc.gameRenderer.mainRenderTarget(), 1, message -> {}));
        }

        private static void confirm() {
            net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
            mc.execute(() -> {
                try {
                    net.minecraft.client.gui.screens.Screen screen = mc.gui.screen();
                    if (!(screen instanceof net.minecraft.client.gui.screens.BackupConfirmScreen)) return;
                    java.lang.reflect.Field proceed = net.minecraft.client.gui.screens.BackupConfirmScreen.class.getDeclaredField("onProceed");
                    proceed.setAccessible(true);
                    ((net.minecraft.client.gui.screens.BackupConfirmScreen.Listener) proceed.get(screen)).proceed(false, false);
                } catch (ReflectiveOperationException e) {
                    e.printStackTrace(System.out);
                }
            });
        }
    }
}
