import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { fontDefinition, resolveFont } from "../resources/fontTypes.ts";
import { projectFonts, type ProjectFont } from "../resources/fonts.ts";
import { jstr } from "./java.ts";
import type { GenEnv } from "./typeModule.ts";

/**
 * Q359: the project's fonts in the mod, and texts drawn in them. Style.withFont takes a ResourceLocation on 1.16.5 and
 * 1.21.5 and a FontDescription (FontDescription.Resource of an Identifier) on 26.3 (javap of each version's Style).
 */

const cache = new WeakMap<GenEnv, ProjectFont[]>();
const fontsOf = (env: GenEnv) => {
  let fonts = cache.get(env);
  if (!fonts) cache.set(env, (fonts = projectFonts(env.projectDir)));
  return fonts;
};

/** The font id a `font` value draws with on this build; undefined for the default font or a project font that is gone. */
export const fontIdOf = (env: GenEnv, value: unknown): string | undefined => resolveFont(value, env.modId, fontsOf(env).map((f) => f.name));

/** Every project font as assets/<modid>/font/<name>.json with its file (font/<name>.ttf or textures/font/<name>.png). */
export function writeProjectFonts(env: GenEnv, outDir: string): void {
  const assets = join(outDir, "src/main/resources/assets", env.modId);
  for (const font of fontsOf(env)) {
    const ext = extname(font.path).toLowerCase();
    mkdirSync(join(assets, "font"), { recursive: true });
    writeFileSync(join(assets, "font", `${font.name}.json`), `${JSON.stringify(fontDefinition(font.name, font.kind, ext, font.settings, env.modId, env.mc), null, 2)}\n`);
    const target = font.kind === "bitmap" ? join(assets, "textures/font", `${font.name}.png`) : join(assets, "font", `${font.name}${ext}`);
    mkdirSync(join(target, ".."), { recursive: true });
    copyFileSync(resolve(env.projectDir, font.path), target);
  }
}

/** Java expression of the font argument of Style.withFont for the id expression `id` (a Java String). */
export function fontArgument(mc: GenEnv["mc"], id: string): string {
  if (mc === "1.16.5") return `new net.minecraft.util.ResourceLocation(${id})`;
  if (mc === "1.21.5") return `net.minecraft.resources.ResourceLocation.parse(${id})`;
  return `new net.minecraft.network.chat.FontDescription.Resource(net.minecraft.resources.Identifier.parse(${id}))`;
}

/** `component` (a mutable text component expression) in the font a `font` value names; unchanged for the default font. */
export function withFont(env: GenEnv, component: string, value: unknown): string {
  const id = fontIdOf(env, value);
  return id ? `${component}.withStyle(fontStyle -> fontStyle.withFont(${fontArgument(env.mc, jstr(id))}))` : component;
}

/** Java of the data-driven renderers (toasts, holograms, bubbles): a text Style read from a font id in their JSON. */
export function fontStyleJava(mc: GenEnv["mc"]) {
  const style = mc === "1.16.5" ? "net.minecraft.util.text.Style" : "net.minecraft.network.chat.Style";
  return {
    /** The Style class. */
    style,
    /** The class of a text component made by `text`. */
    component: mc === "1.16.5" ? "net.minecraft.util.text.IFormattableTextComponent" : "net.minecraft.network.chat.MutableComponent",
    /** A Style of the font id `id` (a Java String; "" is the default font). */
    of: (id: string) => `${id}.isEmpty() ? ${style}.EMPTY : ${style}.EMPTY.withFont(${fontArgument(mc, id)})`,
    /** A text component of `text` in Style `s`. */
    text: (text: string, s: string) => (mc === "1.16.5" ? `new net.minecraft.util.text.StringTextComponent(${text}).setStyle(${s})` : `net.minecraft.network.chat.Component.literal(${text}).setStyle(${s})`),
  };
}
