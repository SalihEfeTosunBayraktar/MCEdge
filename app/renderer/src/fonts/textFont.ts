import { createContext, useEffect, useMemo, useState } from "react";
import type { ProjectSnapshot } from "../../../shared/api.ts";
import { DEFAULT_FONT_SETTINGS, fontKindOf, fontNameOf, resolveFont, type FontSettings } from "../../../../src/resources/fontTypes.ts";
import { api } from "../api.ts";

/**
 * Q359: texts of the editor previews in the font a text names (Resources > Fonts, or the game's minecraft:alt), drawn
 * the way the game lays them out: GUI pixels, a 9 pixel line, the line top at y. A TrueType font is drawn at its
 * oversample and scaled up without smoothing, as the game samples its glyph texture; a bitmap font from its 16 x 16
 * cells, each glyph as wide as its rightmost inked column. The default font is not drawn here (undefined): callers keep
 * their own drawing for it, as the game falls back to its default font for a font that is gone.
 */
export interface TextFont {
  /** Advance of `text` in GUI pixels at text size 1. */
  width(text: string): number;
  /** Draws `text` with its line top at x, y (GUI pixels), `px` canvas pixels per GUI pixel. */
  draw(g: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, rgb: [number, number, number]): void;
  /** GUI pixels the glyphs reach above the line top and below its 9 rows (the game draws them there too). */
  above: number;
  below: number;
}

type Asset =
  | { kind: "ttf"; family: string }
  | { kind: "bitmap"; image: HTMLImageElement; widths: number[]; cellW: number; cellH: number; only?: RegExp };

const assets = new Map<string, Promise<Asset | null>>();
let families = 0;

/** Forgets loaded fonts (a font imported again under the same name). */
export const forgetFonts = () => assets.clear();

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((done, fail) => {
    const image = new Image();
    image.onload = () => done(image);
    image.onerror = () => fail(new Error("image"));
    image.src = src;
  });
}

/** Each cell's inked width: its rightmost column with a visible pixel, plus one (the game's getActualGlyphWidth). */
function cellWidths(image: HTMLImageElement): { widths: number[]; cellW: number; cellH: number } {
  const cellW = Math.floor(image.width / 16), cellH = Math.floor(image.height / 16);
  const c = document.createElement("canvas");
  Object.assign(c, { width: image.width, height: image.height });
  const g = c.getContext("2d")!;
  g.drawImage(image, 0, 0);
  const data = g.getImageData(0, 0, image.width, image.height).data;
  const widths = Array.from({ length: 256 }, (_, n) => {
    const ox = (n % 16) * cellW, oy = Math.floor(n / 16) * cellH;
    for (let x = cellW - 1; x >= 0; x--) for (let y = 0; y < cellH; y++) if (data[((oy + y) * image.width + ox + x) * 4 + 3] > 0) return x + 1;
    return 0;
  });
  return { widths, cellW, cellH };
}

async function bitmapAsset(src: string, only?: RegExp): Promise<Asset> {
  const image = await loadImage(src);
  return { kind: "bitmap", image, only, ...cellWidths(image) };
}

function load(key: string, make: () => Promise<Asset>): Promise<Asset | null> {
  let found = assets.get(key);
  if (!found) assets.set(key, (found = make().catch(() => null)));
  return found;
}

const base64 = (bytes: Uint8Array) => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

/** A project font file, loaded once. */
function projectAsset(dir: string, path: string): Promise<Asset | null> {
  return load(`${dir}|${path}`, async () => {
    const bytes = await api.readResourceBytes(dir, path);
    // The page's CSP takes data: images, not blob: ones.
    if (fontKindOf(path) === "bitmap") return bitmapAsset(`data:image/png;base64,${base64(bytes)}`);
    const family = `mcedge-font-${++families}`;
    const face = new FontFace(family, bytes as BufferSource);
    document.fonts.add(await face.load());
    return { kind: "ttf", family };
  });
}

/** minecraft:alt, the enchanting table letters, from a client jar Gradle downloaded; null without one. */
function altAsset(minecraft?: string): Promise<Asset | null> {
  return load("minecraft:alt", async () => {
    const src = await api.vanillaAltFont(minecraft);
    if (!src) throw new Error("no client jar");
    return bitmapAsset(src, /[A-Za-z]/);
  });
}

/** The game's missing glyph: a 5 x 8 box, 6 pixels wide. */
function missing(g: CanvasRenderingContext2D, x: number, y: number, px: number) {
  g.fillRect(x * px, y * px, 5 * px, px);
  g.fillRect(x * px, (y + 7) * px, 5 * px, px);
  g.fillRect(x * px, y * px, px, 8 * px);
  g.fillRect((x + 4) * px, y * px, px, 8 * px);
}

const SPACE = 4;
const tinted = new WeakMap<HTMLImageElement, Map<string, HTMLCanvasElement>>();

/** The font image with its glyphs multiplied by a colour, as the game colours text. */
function tint(image: HTMLImageElement, rgb: [number, number, number]): HTMLCanvasElement {
  const key = rgb.join(",");
  let byColor = tinted.get(image);
  if (!byColor) tinted.set(image, (byColor = new Map()));
  let c = byColor.get(key);
  if (c) return c;
  c = document.createElement("canvas");
  Object.assign(c, { width: image.width, height: image.height });
  const g = c.getContext("2d")!;
  g.drawImage(image, 0, 0);
  g.globalCompositeOperation = "multiply";
  g.fillStyle = `rgb(${key})`;
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = "destination-in";
  g.drawImage(image, 0, 0);
  byColor.set(key, c);
  return c;
}

function bitmapFont(a: Extract<Asset, { kind: "bitmap" }>, s: FontSettings): TextFont {
  const scale = s.height / a.cellH;
  const glyph = (ch: string) => {
    const code = ch.codePointAt(0)!;
    return code < 256 && code >= 0x20 && code !== 0x7f && (!a.only || a.only.test(ch)) && a.widths[code] > 0 ? code : -1;
  };
  const advance = (ch: string) => (ch === " " ? SPACE : glyph(ch) < 0 ? 6 : Math.floor(0.5 + a.widths[glyph(ch)] * scale) + 1);
  return {
    above: Math.max(0, s.ascent - 7),
    below: Math.max(0, s.height - s.ascent - 2),
    width: (text) => [...text].reduce((n, ch) => n + advance(ch), 0),
    draw(g, text, x, y, px, rgb) {
      g.imageSmoothingEnabled = false;
      const image = tint(a.image, rgb);
      g.fillStyle = `rgb(${rgb.join(",")})`;
      let at = x;
      for (const ch of text) {
        const code = glyph(ch);
        if (ch !== " " && code < 0) missing(g, at, y, px);
        else if (code >= 0) {
          const sx = (code % 16) * a.cellW, sy = Math.floor(code / 16) * a.cellH;
          g.drawImage(image, sx, sy, a.cellW, a.cellH, at * px, (y + 7 - s.ascent) * px, a.cellW * scale * px, a.cellH * scale * px);
        }
        at += advance(ch);
      }
    },
  };
}

function ttfFont(a: Extract<Asset, { kind: "ttf" }>, s: FontSettings): TextFont {
  const css = (size: number) => `${size}px "${a.family}"`;
  const measure = document.createElement("canvas").getContext("2d")!;
  const skipped = (ch: string) => s.skip.includes(ch);
  const advance = (ch: string) => {
    if (skipped(ch)) return 6;
    measure.font = css(s.size);
    return measure.measureText(ch).width;
  };
  measure.font = css(s.size);
  const box = measure.measureText("Hg");
  return {
    above: Math.max(0, Math.ceil(box.fontBoundingBoxAscent - s.shift[1] - 7)),
    below: Math.max(0, Math.ceil(box.fontBoundingBoxDescent + s.shift[1] - 2)),
    width: (text) => Math.ceil([...text].reduce((n, ch) => n + advance(ch), 0)),
    draw(g, text, x, y, px, rgb) {
      // The glyphs at `oversample` texture pixels per GUI pixel, scaled up unsmoothed; the baseline 7 pixels under the line top.
      const os = s.oversample;
      const w = Math.max(1, Math.ceil(([...text].reduce((n, ch) => n + advance(ch), 0) + s.size) * os)), h = Math.ceil((s.size * 2 + 9) * os);
      const off = document.createElement("canvas");
      Object.assign(off, { width: w, height: h });
      const o = off.getContext("2d")!;
      o.font = css(s.size * os);
      o.fillStyle = `rgb(${rgb.join(",")})`;
      o.textBaseline = "alphabetic";
      let at = 0;
      const base = s.size + 7;
      g.fillStyle = o.fillStyle;
      for (const ch of text) {
        if (skipped(ch)) missing(g, x + at, y, px);
        else o.fillText(ch, (at + s.shift[0]) * os, (base + s.shift[1]) * os);
        at += advance(ch);
      }
      g.imageSmoothingEnabled = false;
      g.drawImage(off, 0, 0, w, h, x * px, (y - s.size) * px, (w / os) * px, (h / os) * px);
    },
  };
}

/** What the previews need to know of the project's fonts; one object while they stay the same (memo-friendly). */
export interface FontSource {
  dir: string;
  modId: string;
  fonts: string[];
  settings: Record<string, FontSettings>;
  /** Minecraft version whose client jar gives minecraft:alt. */
  minecraft?: string;
}

/** The project's fonts as a FontSource that changes only when the fonts or their settings do. */
export function useFontSource(snapshot: ProjectSnapshot, minecraft?: string): FontSource {
  const key = JSON.stringify([snapshot.dir, snapshot.project.mod.id, snapshot.fonts, snapshot.fontSettings, minecraft]);
  return useMemo(() => ({ dir: snapshot.dir, modId: snapshot.project.mod.id, fonts: snapshot.fonts, settings: snapshot.fontSettings, minecraft }), [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The GUI editor's canvas widgets read the fonts from here (they are memoised on their own props). */
export const FontSourceContext = createContext<FontSource | undefined>(undefined);

/**
 * The font a text's `font` value draws with in the previews; undefined for the default font, a font that is gone, and
 * while it loads (the caller draws the default font meanwhile).
 */
export function useTextFont(source: FontSource | undefined, value: unknown): TextFont | undefined {
  return useFontState(source, value).font;
}

/** useTextFont, and whether loading the font failed (an unreadable file). */
export function useFontState(source: FontSource | undefined, value: unknown): { font?: TextFont; failed: boolean } {
  const id = source && resolveFont(value, source.modId, source.fonts.map(fontNameOf));
  const path = source && id && !id.startsWith("minecraft:") ? source.fonts.find((p) => fontNameOf(p) === value) : undefined;
  const key = id ? (path ? `${source!.dir}|${path}` : id) : "";
  const [asset, setAsset] = useState<{ key: string; asset: Asset | null }>();
  useEffect(() => {
    if (!key || !source) return;
    let live = true;
    void (path ? projectAsset(source.dir, path) : altAsset(source.minecraft)).then((a) => live && setAsset({ key, asset: a }));
    return () => {
      live = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const a = asset?.key === key ? asset.asset : null;
  const settings = path ? source!.settings[String(value)] : undefined;
  const font = useMemo(() => {
    if (!key || !a) return undefined;
    if (a.kind === "ttf") return ttfFont(a, settings ?? DEFAULT_FONT_SETTINGS);
    // minecraft:alt: ascii_sga.png is 8 high with ascent 7, like the default font.
    return bitmapFont(a, settings ?? { ...DEFAULT_FONT_SETTINGS, height: 8, ascent: 7 });
  }, [key, a, settings]);
  return { font, failed: !!key && asset?.key === key && !asset.asset };
}
