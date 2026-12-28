import type { Element } from "./model.ts";

/**
 * Terrain shapes of a feature element (Q522): crater, spike, blob and scatter. The settings the generator
 * (src/generator/shapes.ts) writes into Java and the curves the editor's preview draws; <Mod>ShapeMath repeats the curves,
 * tools/codegen-test/q522-terrain-shapes-check.ts compares the two.
 */
export const SHAPES = ["crater", "spike", "blob", "scatter"] as const;
export type ShapeKind = (typeof SHAPES)[number];

/** A crater may span chunks; the others need the chunk of their centre next to the one they are placed in. */
export const maxRadius = (kind: ShapeKind) => (kind === "crater" ? 64 : 16);
/** The outline moves in and out by at most this share of the radius at full roughness. */
export const ROUGH = 0.4;
/** Where a crater's rim has fallen back to the ground, in radii (and one more block). */
export const RIM = 1.35;

export interface ShapeSettings {
  kind: ShapeKind;
  where: "surface" | "sea_floor" | "underground";
  /** One chunk in `chunks` has `count` of them. */
  chunks: number;
  count: number;
  radius: [number, number];
  height: [number, number];
  y: [number, number];
  /** Crater: blocks at the largest radius, smaller ones in proportion. */
  depth: number;
  rim: number;
  pointed: boolean;
  /** Blob: half its height as a share of its radius, and the share of it under the ground. */
  flat: number;
  sink: number;
  pieces: number;
  rough: number;
  block: string;
  rimBlock: string;
  floorBlock: string;
  /** Block ids and #tags it stands on; empty: any ground. */
  ground: string[];
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const number = (v: unknown, fallback: number, min: number, max: number) => clamp(typeof v === "number" && Number.isFinite(v) ? v : fallback, min, max);
function range(v: unknown, fallback: [number, number], min: number, max: number): [number, number] {
  const r = (v ?? {}) as { min?: unknown; max?: unknown };
  const a = number(r.min, fallback[0], min, max), b = number(r.max, fallback[1], min, max);
  return [Math.min(a, b), Math.max(a, b)];
}

/** The shape a feature element makes, or undefined when it uses its imported definition. */
export function shapeSettings(e: Element): ShapeSettings | undefined {
  const kind = SHAPES.find((s) => s === e.shape);
  if (!kind) return undefined;
  const rough = kind === "scatter" ? 0 : number(e.shapeRoughness, 25, 0, 100) / 100;
  // The whole outline stays in reach (see maxRadius).
  const widest = kind === "crater" ? maxRadius(kind) : Math.floor(maxRadius(kind) / (1 + ROUGH * rough));
  const where = e.shapeWhere === "sea_floor" ? "sea_floor" : e.shapeWhere === "underground" && kind === "blob" ? "underground" : "surface";
  return {
    kind, where, rough,
    chunks: Math.round(number(e.shapeChunks, 4, 1, 10000)), count: Math.round(number(e.shapeCount, 1, 1, 32)),
    radius: range(e.shapeRadius, [4, 8], 1, widest), height: kind === "scatter" ? range(e.scatterHeight, [1, 1], 1, 16) : range(e.shapeHeight, [6, 14], 1, 128),
    y: range(e.shapeY, [-64, 320], -2032, 2032),
    depth: number(e.craterDepth, 5, 1, 64), rim: number(e.craterRim, 2, 0, 32), pointed: e.spikeTip !== "flat",
    flat: number(e.blobFlat, 100, 10, 200) / 100, sink: number(e.blobSink, 40, 0, 100) / 100, pieces: Math.round(number(e.scatterPieces, 12, 1, 128)),
    block: text(e.shapeBlock) || "minecraft:stone", rimBlock: text(e.rimBlock), floorBlock: text(e.floorBlock),
    ground: (Array.isArray(e.shapeGround) ? e.shapeGround : []).map((r) => text((r as Record<string, unknown>)?.block)).filter(Boolean),
  };
}

/** How far the outline goes at an angle, against the radius: 1 is the radius itself. */
export const outline = (angle: number, rough: number, phases: readonly number[]) =>
  1 + ROUGH * rough * (0.5 * Math.sin(2 * angle + phases[0]) + 0.3 * Math.sin(3 * angle + phases[1]) + 0.2 * Math.sin(5 * angle + phases[2]));

/** Where a crater of this radius ends. */
export const craterEnd = (radius: number) => radius * RIM + 1;

/** How many blocks a crater moves the ground at a distance from its centre: down inside, up at the rim. */
export function crater(distance: number, radius: number, depth: number, rim: number): number {
  const t = distance / radius;
  if (t <= 1) return -depth + (depth + rim) * t * t;
  const end = craterEnd(radius);
  if (distance >= end) return 0;
  const k = 1 - (distance - radius) / (end - radius);
  return rim * k * k;
}

/** A spike's height at a distance; `jitter` (0 to 1, per column) breaks a flat top. */
export function spike(distance: number, radius: number, height: number, pointed: boolean, jitter: number): number {
  if (distance > radius) return 0;
  return pointed ? height * Math.pow(1 - distance / radius, 1.3) : height - 2 * jitter;
}

/** Half a blob's thickness at a distance. */
export const blob = (distance: number, radius: number, half: number) => (distance > radius ? 0 : half * Math.sqrt(1 - (distance / radius) * (distance / radius)));

/** How far a shape reaches from its centre at most. */
export const reach = (s: ShapeSettings) => (s.kind === "crater" ? craterEnd(s.radius[1]) * (1 + ROUGH * s.rough) : s.radius[1] * (1 + ROUGH * s.rough));
