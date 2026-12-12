package com.legendnoobe.tasittest.mixin;

import net.neoforged.neoforge.client.loading.earlydisplay.EarlyWindowHandoff;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

/** The game window is created hidden by the game (SDL_WINDOW_HIDDEN) and shown after the loading-screen handoff: never show it, so nothing reaches the user's screen, mouse or keyboard. */
@Mixin(EarlyWindowHandoff.class)
public class WindowMixin {
    @Redirect(method = "completeWindowHandoff", at = @At(value = "INVOKE", target = "Lorg/lwjgl/sdl/SDLVideo;SDL_ShowWindow(J)Z"), require = 1)
    private static boolean tasittest$keepHidden(long window) {
        return true;
    }
}
