/**
 * Hologram elements (Q288): lines of text, icons and item models floating at a block or above an entity, in hologram
 * pixels: one pixel is a font pixel of a name tag (0.025 blocks) at scale 1. Lines stack top to bottom, centred, with
 * LINE_GAP pixels between them; the hologram's bottom middle sits `offset` blocks over the top of its block or the
 * head of its entity.
 *
 * Pure values shared by the generator (src/generator/holograms.ts writes them into assets/<modid>/holograms.json, which
 * one Java renderer draws) and the editor's live preview, so both place every line the same way.
 */

import { timingOf, type Timing } from "./transitions.ts";

/** Blocks per hologram pixel at scale 1: name-tag text size. */
export const HOLOGRAM_PIXEL_BLOCKS = 0.025;
/** Height of a text line in pixels (the font's 9 plus one). */
export const TEXT_LINE_HEIGHT = 10;
/** Pixels between two lines. */
export const LINE_GAP = 2;

export type HologramLineKind = "text" | "icon" | "item";
export type HologramFacing = "billboard" | "vertical" | "fixed";

export interface HologramLine {
  kind: HologramLineKind;
  text: string;
  /** Project texture path of an icon line. */
  icon: string;
  /** Item id of an item line. */
  item: string;
  /** Top of the line from the hologram's top, and its height, in pixels. */
  top: number;
  height: number;
}

export interface HologramLayout {
  lines: HologramLine[];
  /** Height of all lines with their gaps, in pixels. */
  height: number;
  scale: number;
  facing: HologramFacing;
  /** Degrees of a fixed hologram: 0 is read from the south. */
  rotation: number;
  /** Blocks of the bottom over the block's top or the entity's head. */
  offset: number;
  viewDistance: number;
  /** Show / hide timing (Q228): appear and disappear transitions and the active time (`duration`). */
  timing: Timing;
}

type Values = object;
const raw = (o: Values, key: string): unknown => (o as Record<string, unknown>)[key];
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
function number(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  return clamp(Number.isFinite(n) && value !== "" && value !== null ? n : fallback, min, max);
}
const text = (value: unknown) => (typeof value === "string" ? value : "");

/** The lines of a hologram and where each goes; an unknown kind is a text line. */
export function hologramLayout(hologram: Values): HologramLayout {
  const rows = Array.isArray(raw(hologram, "lines")) ? (raw(hologram, "lines") as Record<string, unknown>[]) : [];
  const lines: HologramLine[] = [];
  let top = 0;
  for (const row of rows) {
    const kind: HologramLineKind = row?.kind === "icon" || row?.kind === "item" ? row.kind : "text";
    const height = kind === "text" ? TEXT_LINE_HEIGHT : Math.round(number(row?.size, 16, 1, 128));
    if (lines.length) top += LINE_GAP;
    lines.push({ kind, text: text(row?.text), icon: text(row?.icon), item: text(row?.item) || "minecraft:air", top, height });
    top += height;
  }
  const facing = raw(hologram, "facing");
  return {
    lines,
    height: top,
    scale: number(raw(hologram, "scale"), 1, 0.1, 8),
    facing: facing === "vertical" || facing === "fixed" ? facing : "billboard",
    rotation: number(raw(hologram, "rotation"), 0, -360, 360),
    offset: number(raw(hologram, "offset"), 0.25, -4, 16),
    viewDistance: Math.round(number(raw(hologram, "viewDistance"), 32, 1, 256)),
    timing: timingOf(hologram, "duration", { appear: { effects: ["fade"], ticks: 10, easing: "ease_out" }, disappear: { effects: ["fade"], ticks: 10, easing: "ease_out" } }),
  };
}

/** Lang key of text line `index` (0-based) of hologram `id`; the key names the line by its number (1-based). */
export const hologramLineKey = (modId: string, id: string, index: number) => `hologram.${modId}.${id}.${index + 1}`;
