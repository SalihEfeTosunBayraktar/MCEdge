/**
 * World map (Q518): the look and the placing rules of a world_map element, shared by the generator
 * (src/generator/worldMap.ts writes the same rules in Java, WorldMapPainter) and the editor's preview. Pure functions.
 */
import { ANCHORS, anchorParts, type Anchor } from "./overlayLayout.ts";

/** Blocks per GUI pixel the map can be drawn at. */
export const MAP_ZOOMS = [0.5, 1, 2, 4] as const;
/** Blocks along a tile of the map picture. */
export const MAP_TILE = 256;
/** Tiles a view may need at once; the full map's zoom stops before it needs more. */
export const MAP_VIEW_TILES = 96;
/** Height of the coordinates line under the minimap. */
export const COORDINATES_HEIGHT = 11;

export const MARKER_ICONS = ["dot", "flag", "star", "skull", "chest", "exclamation"] as const;
export type MarkerIcon = (typeof MARKER_ICONS)[number];

/** Marker pictures, 9x9: "#" the dark outline, "o" white (drawn in the waypoint's colour), "." nothing. */
export const MARKER_PIXELS: Record<MarkerIcon | "arrow", string[]> = {
  dot: [".........", "...###...", "..#ooo#..", ".#ooooo#.", ".#ooooo#.", ".#ooooo#.", "..#ooo#..", "...###...", "........."],
  flag: ["##.......", "#o####...", "#ooooo##.", "#oooooo#.", "#ooooo##.", "#o####...", "#o#......", "#o#......", "###......"],
  star: ["....#....", "...#o#...", "####o####", "#ooooooo#", ".#ooooo#.", ".#ooooo#.", "#ooo#ooo#", "#o##.##o#", "##.....##"],
  skull: ["..#####..", ".#ooooo#.", "#ooooooo#", "#o##o##o#", "#o##o##o#", "#ooo#ooo#", ".#ooooo#.", ".#o#o#o#.", "..#####.."],
  chest: [".........", ".#######.", "#ooooooo#", "#ooooooo#", "####o####", "#oo#o#oo#", "#ooo#ooo#", "#ooooooo#", "#########"],
  exclamation: ["...###...", "..#ooo#..", "..#ooo#..", "..#ooo#..", "...#o#...", "...###...", "..#ooo#..", "..#ooo#..", "...###..."],
  arrow: ["....#....", "...#o#...", "...#o#...", "..#ooo#..", "..#ooo#..", ".#ooooo#.", ".#oo#oo#.", "#oo#.#oo#", "###...###"],
};

export interface WorldMapStyle {
  minimap: boolean;
  anchor: Anchor;
  offsetX: number;
  offsetY: number;
  size: number;
  zoom: number;
  frameColor: string;
  showCoordinates: boolean;
}

const int = (value: unknown, fallback: number, min: number, max: number) => {
  const n = Math.round(Number(value ?? NaN));
  return Number.isFinite(n) && value !== "" ? Math.min(max, Math.max(min, n)) : fallback;
};

export function worldMapStyle(element: object): WorldMapStyle {
  const e = element as Record<string, unknown>;
  return {
    minimap: e.minimap !== false,
    anchor: (ANCHORS as readonly unknown[]).includes(e.anchor) ? (e.anchor as Anchor) : "top_right",
    offsetX: int(e.offsetX, 6, 0, 400), offsetY: int(e.offsetY, 6, 0, 400), size: int(e.size, 96, 48, 192),
    zoom: (MAP_ZOOMS as readonly number[]).includes(Number(e.zoom)) ? Number(e.zoom) : 1,
    frameColor: /^#[0-9a-fA-F]{6}$/.test(String(e.frameColor)) ? String(e.frameColor) : "#202020",
    showCoordinates: e.showCoordinates !== false,
  };
}

/** The minimap's square on a screen of w x h GUI pixels: at most half the screen, its offset measured from the anchor, the coordinates line kept on the screen. */
export function minimapBox(style: WorldMapStyle, w: number, h: number): { x: number; y: number; size: number } {
  const size = Math.min(style.size, Math.floor(Math.min(w, h) / 2));
  const tall = size + (style.showCoordinates ? COORDINATES_HEIGHT : 0);
  const { h: across, v: down } = anchorParts(style.anchor);
  const at = (part: 0 | 1 | 2, screen: number, length: number, offset: number) => (part === 0 ? offset : part === 1 ? Math.floor((screen - length) / 2) + offset : screen - length - offset);
  return { x: at(across, w, size, style.offsetX), y: at(down, h, tall, style.offsetY), size };
}

/** The tile a block coordinate is in, and its pixel in that tile. */
export const tileOf = (block: number) => Math.floor(block / MAP_TILE);
export const pixelOf = (block: number) => ((block % MAP_TILE) + MAP_TILE) % MAP_TILE;

/** A marker `dx`, `dy` pixels from the middle of a square `half` pixels each way: moved to the edge in its direction when it is outside. */
export function clampToEdge(dx: number, dy: number, half: number): { x: number; y: number; outside: boolean } {
  const far = Math.max(Math.abs(dx), Math.abs(dy));
  if (far <= half) return { x: dx, y: dy, outside: false };
  return { x: (dx * half) / far, y: (dy * half) / far, outside: true };
}

/** The last index of MAP_ZOOMS a view of w x h GUI pixels can show without more than MAP_VIEW_TILES tiles. */
export function zoomLimit(w: number, h: number): number {
  let last = 0;
  MAP_ZOOMS.forEach((zoom, i) => {
    if ((Math.ceil((w * zoom) / MAP_TILE) + 1) * (Math.ceil((h * zoom) / MAP_TILE) + 1) <= MAP_VIEW_TILES) last = i;
  });
  return last;
}
