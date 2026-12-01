/**
 * Project fonts (Q359), shared by the app (no file system), the generator and src/resources/fonts.ts.
 *
 *   fonts/<name>.ttf | .otf   a TrueType / OpenType font: a "ttf" provider (size, oversample, shift, skip)
 *   fonts/<name>.png          a bitmap font: a 16 x 16 grid of glyph cells, cell n is code point n (as the game's
 *                             ascii.png); a "bitmap" provider (height, ascent)
 *   fonts.json                { "<name>": { "size": 11, "oversample": 2, "shift": [0, 0], "skip": "", ... } }
 *
 * The mod's font is "<modid>:<name>": assets/<modid>/font/<name>.json with the file beside it (a TrueType file as
 * font/<name>.ttf, a bitmap as textures/font/<name>.png). A text widget, toast, hologram or bubble names a project
 * font by its name, a game font by its id ("minecraft:alt"); "" is the game's default font.
 *
 * Provider fields as the game reads them (javap of 1.16.5 TrueTypeGlyphProviderFactory / TextureGlyphProvider$Factory,
 * 1.21.5 and 26.3 TrueTypeGlyphProviderDefinition / BitmapProvider$Definition): ttf `file` (under font/), `size`
 * (default 11), `oversample` (default 1), `shift` ([x, y]), `skip` (a string); bitmap `file` (under textures/),
 * `height` (default 8), `ascent`, `chars`. 1.16.5 has no "space" or "reference" provider (its Font draws the space
 * itself); 1.21.5 and 26.3 take the space from minecraft:include/space.
 */

export const FONTS_FILE = "fonts.json";
export const FONT_FOLDER = "fonts";

export type FontKind = "ttf" | "bitmap";

export interface FontSettings {
  /** ttf: glyph size in GUI pixels (the default font's glyphs are 8 high on a 9 pixel line). */
  size: number;
  /** ttf: how many texture pixels per GUI pixel the glyphs are drawn at; higher is smoother. */
  oversample: number;
  /** ttf: moves every glyph by x, y GUI pixels. */
  shift: [number, number];
  /** ttf: characters the font leaves to the game (they are drawn as missing glyphs). */
  skip: string;
  /** bitmap: height a glyph cell is drawn at, in GUI pixels. */
  height: number;
  /** bitmap: rows of a cell above the baseline. */
  ascent: number;
}

/** A new font starts at oversample 2 (the game's own default is 1, blocky at GUI scale 2 and up). */
export const DEFAULT_FONT_SETTINGS: FontSettings = { size: 11, oversample: 2, shift: [0, 0], skip: "", height: 8, ascent: 7 };

/** Limits the app and the generator keep the settings in. */
export const FONT_LIMITS = { size: [1, 64], oversample: [0.5, 8], shift: [-16, 16], height: [1, 64] } as const;

/** Game fonts a text can pick besides the project's own. */
export const GAME_FONTS = ["minecraft:alt"] as const;

export const fontKindOf = (path: string): FontKind => (/\.png$/i.test(path) ? "bitmap" : "ttf");
/** "fonts/pixel.ttf" -> "pixel". */
export const fontNameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");

const clamp = (v: unknown, [lo, hi]: readonly [number, number], fallback: number) => {
  const n = Number(v);
  return v === undefined || v === null || v === "" || !Number.isFinite(n) ? fallback : Math.min(hi, Math.max(lo, n));
};

/** Stored settings (any shape) as complete settings within the limits. */
export function fontSettingsOf(stored: unknown): FontSettings {
  const s = stored && typeof stored === "object" ? (stored as Record<string, unknown>) : {};
  const d = DEFAULT_FONT_SETTINGS;
  const shift = Array.isArray(s.shift) ? s.shift : [];
  const height = Math.round(clamp(s.height, FONT_LIMITS.height, d.height));
  return {
    size: clamp(s.size, FONT_LIMITS.size, d.size),
    oversample: clamp(s.oversample, FONT_LIMITS.oversample, d.oversample),
    shift: [clamp(shift[0], FONT_LIMITS.shift, 0), clamp(shift[1], FONT_LIMITS.shift, 0)],
    skip: typeof s.skip === "string" ? s.skip : "",
    height,
    // The game refuses an ascent above the height.
    ascent: Math.round(clamp(s.ascent, [0, height], Math.min(d.ascent, height))),
  };
}

/**
 * The font id a text's `font` value draws with: a game font as it is, a project font as "<modid>:<name>" while the
 * project has it; undefined for the default font, and for a project font that is gone (the game's font is used).
 */
export function resolveFont(value: unknown, modId: string, fontNames: Iterable<string>): string | undefined {
  const v = typeof value === "string" ? value.trim() : "";
  if (!v) return undefined;
  if (v.includes(":")) return (GAME_FONTS as readonly string[]).includes(v) ? v : undefined;
  return [...fontNames].includes(v) ? `${modId}:${v}` : undefined;
}

/** `chars` of a bitmap font: 16 rows of 16 code points, cell n is code point n; control characters stay empty. */
export function bitmapChars(): string[] {
  return Array.from({ length: 16 }, (_, row) => Array.from({ length: 16 }, (_, col) => {
    const code = row * 16 + col;
    return code < 0x20 || code === 0x7f ? "\u0000" : String.fromCharCode(code);
  }).join(""));
}

/** assets/<modid>/font/<name>.json for a Minecraft generation ("1.16.5", "1.21.5", "26.3"). */
export function fontDefinition(name: string, kind: FontKind, ext: string, settings: FontSettings, modId: string, mc: string): { providers: unknown[] } {
  if (kind === "bitmap") {
    const bitmap = { type: "bitmap", file: `${modId}:font/${name}.png`, height: settings.height, ascent: settings.ascent, chars: bitmapChars() };
    return { providers: mc === "1.16.5" ? [bitmap] : [{ type: "reference", id: "minecraft:include/space" }, bitmap] };
  }
  return { providers: [{
    type: "ttf", file: `${modId}:${name}${ext}`, size: settings.size, oversample: settings.oversample, shift: settings.shift,
    ...(settings.skip ? { skip: settings.skip } : {}),
  }] };
}
