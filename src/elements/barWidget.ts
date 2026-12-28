/**
 * The bar widget (Q516): a rectangle filled as far as a value reaches towards a maximum. One rule for the generator,
 * the editor canvas, the MCP preview and the overlay box. Pure functions.
 */
export const BAR_SIZE = { width: 80, height: 8 };
export const BAR_COLOR = "#4caf50";
export const BAR_DIRECTIONS = ["right", "left", "up", "down"] as const;
export type BarDirection = (typeof BAR_DIRECTIONS)[number];

/** Any widget value (a weak type would refuse interfaces without these keys). */
type BarFields = object;
const get = (w: BarFields, key: string): unknown => (w as Record<string, unknown>)[key];

const number = (v: unknown, fallback: number) => (v !== undefined && v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : fallback);

/** The way the bar grows: "right" (from the left edge) unless another one is chosen. */
export const barDirection = (w: BarFields): BarDirection => BAR_DIRECTIONS.find((d) => d === get(w, "direction")) ?? "right";
export const barValue = (w: BarFields): number => number(get(w, "value"), 0);
export const barMaximum = (w: BarFields): number => number(get(w, "maximum"), 100);
export function barColor(w: BarFields): string {
  const color = get(w, "color");
  return typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color) ? color : BAR_COLOR;
}

/** The filled part (0 to 1) with the widget's own numbers, what an editor preview shows. */
export function barFraction(w: BarFields): number {
  const max = barMaximum(w);
  return max > 0 ? Math.min(1, Math.max(0, barValue(w) / max)) : 0;
}

/** The filled rectangle inside a bar of `width` x `height`, relative to its top left, in whole pixels. */
export function barFill(w: BarFields, width: number, height: number): { x: number; y: number; width: number; height: number } {
  const direction = barDirection(w), f = barFraction(w);
  const across = Math.round(width * f), down = Math.round(height * f);
  switch (direction) {
    case "right": return { x: 0, y: 0, width: across, height };
    case "left": return { x: width - across, y: 0, width: across, height };
    case "down": return { x: 0, y: 0, width, height: down };
    case "up": return { x: 0, y: height - down, width, height: down };
  }
}
