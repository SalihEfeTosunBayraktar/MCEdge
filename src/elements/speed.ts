import type { FieldDef } from "./model.ts";

/**
 * Q409: speeds in km/h for the editor (a field's `kmh`). A movement speed attribute is the speed a mob keeps on the
 * ground: each tick it gains the attribute (on ordinary blocks, friction 0.6) and keeps 0.6 x 0.91 of its motion, so it
 * settles at attribute / (1 - 0.546) blocks a tick. One block is one metre.
 */
const GROUND_KEPT = 0.6 * 0.91;

/** Blocks a second a speed field's value stands for. */
export function blocksPerSecond(kind: NonNullable<FieldDef["kmh"]>, value: number): number {
  return kind === "attribute" ? (value / (1 - GROUND_KEPT)) * 20 : value;
}

/** The value in km/h, rounded for display. */
export function kmh(kind: NonNullable<FieldDef["kmh"]>, value: number): number {
  const v = blocksPerSecond(kind, value) * 3.6;
  return v >= 10 ? Math.round(v) : Math.round(v * 10) / 10;
}
