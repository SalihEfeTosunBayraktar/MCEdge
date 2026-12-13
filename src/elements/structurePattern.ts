/**
 * Multiblock structure patterns (Q441): the shape a controller block checks around itself, drawn as layers of a grid
 * with a legend of characters. Pure values shared by the validator (model.ts), the editor and the generator
 * (src/generator/structures.ts).
 *
 * `layers` go bottom to top; each layer is rows from north to south, each row a string from west to east, as seen from
 * above with north at the top. A legend entry maps one character to a block id, a block tag ("#minecraft:logs"),
 * "controller" (the cell of the controller block, exactly one) or "any" (not checked). A space is "any" too. The
 * structure forms when the blocks stand like that around the controller in any of the four horizontal turns.
 */

export const CONTROLLER = "controller";
export const ANY = "any";
/** More than this many cells along one side makes the check costly; the editor and the validator stop there. */
export const MAX_SIDE = 16;

export interface LegendEntry { key: string; block: string }
export interface StructurePattern { layers: string[][]; legend: LegendEntry[] }

/** A checked cell: its offset from the controller as drawn (north up) and the block id or "#tag" it must hold. */
export interface PatternCell { x: number; y: number; z: number; match: string }

export const DEFAULT_PATTERN: StructurePattern = { layers: [["   ", " C ", "   "]], legend: [{ key: "C", block: CONTROLLER }] };

/** A stored value read as a pattern; anything malformed reads as empty parts. */
export function readPattern(value: unknown): StructurePattern {
  const raw = (value && typeof value === "object" ? value : {}) as Partial<Record<keyof StructurePattern, unknown>>;
  const layers = Array.isArray(raw.layers) ? raw.layers.map((layer) => (Array.isArray(layer) ? layer.map((row) => (typeof row === "string" ? row : "")) : [])) : [];
  const legend = Array.isArray(raw.legend) ? raw.legend.map((entry) => {
    const e = (entry && typeof entry === "object" ? entry : {}) as Partial<LegendEntry>;
    return { key: typeof e.key === "string" ? e.key : "", block: typeof e.block === "string" ? e.block : "" };
  }) : [];
  return { layers, legend };
}

/** Width (x), depth (z) and height (y) of a pattern: its longest row, its most rows and its layer count. */
export function patternSize(pattern: StructurePattern): { width: number; depth: number; height: number } {
  return {
    width: Math.max(0, ...pattern.layers.flatMap((layer) => layer.map((row) => row.length))),
    depth: Math.max(0, ...pattern.layers.map((layer) => layer.length)),
    height: pattern.layers.length,
  };
}

/** The pattern with every layer padded or cut to the size; new cells are spaces (any block). */
export function resizePattern(pattern: StructurePattern, width: number, depth: number, height: number): StructurePattern {
  const row = (text: string) => text.slice(0, width).padEnd(width, " ");
  const layer = (rows: string[]) => Array.from({ length: depth }, (_, z) => row(rows[z] ?? ""));
  return { ...pattern, layers: Array.from({ length: height }, (_, y) => layer(pattern.layers[y] ?? [])) };
}

/** What a character stands for: its legend entry's block, "any" for a space, undefined when the legend lacks it. */
export function legendOf(pattern: StructurePattern, key: string): string | undefined {
  if (key === " ") return ANY;
  return pattern.legend.find((e) => e.key === key)?.block;
}

export type PatternProblem =
  | { code: "patternShape"; values: { max: number } }
  | { code: "patternLegendKey"; values: { value: string } }
  | { code: "patternKey"; values: { value: string } }
  | { code: "patternController"; values: { count: number } }
  | { code: "patternEmpty"; values: Record<string, never> };

/** Problems that keep a pattern from being built: shape, legend keys, characters without an entry, controller count. */
export function patternProblems(pattern: StructurePattern): PatternProblem[] {
  const problems: PatternProblem[] = [];
  const { width, depth, height } = patternSize(pattern);
  const ragged = pattern.layers.some((layer) => layer.length !== depth || layer.some((row) => row.length !== width));
  if (!height || !width || !depth || width > MAX_SIDE || depth > MAX_SIDE || height > MAX_SIDE || ragged) problems.push({ code: "patternShape", values: { max: MAX_SIDE } });
  const seen = new Set<string>();
  for (const { key } of pattern.legend) {
    if ([...key].length !== 1 || key === " " || seen.has(key)) problems.push({ code: "patternLegendKey", values: { value: key } });
    seen.add(key);
  }
  const unknown = new Set<string>();
  let controllers = 0;
  let members = 0;
  for (const layer of pattern.layers) for (const row of layer) for (const key of row) {
    const block = legendOf(pattern, key);
    if (block === undefined) unknown.add(key);
    else if (block === CONTROLLER) controllers++;
    else if (block !== ANY) members++;
  }
  for (const key of unknown) problems.push({ code: "patternKey", values: { value: key } });
  if (controllers !== 1) problems.push({ code: "patternController", values: { count: controllers } });
  else if (!members) problems.push({ code: "patternEmpty", values: {} });
  return problems;
}

/** Block ids and "#tags" the legend names (its entries other than the controller and "any"), in legend order. */
export function legendBlocks(pattern: StructurePattern): string[] {
  return pattern.legend.map((e) => e.block).filter((block) => block && block !== CONTROLLER && block !== ANY);
}

/**
 * The checked cells relative to the controller, bottom to top, north to south, west to east; undefined when the pattern
 * has problems. Cells that are "any" (or a space) are left out, and so is the controller itself.
 */
export function patternCells(pattern: StructurePattern): PatternCell[] | undefined {
  if (patternProblems(pattern).length) return undefined;
  const cells: (PatternCell & { controller: boolean })[] = [];
  pattern.layers.forEach((layer, y) => layer.forEach((row, z) => [...row].forEach((key, x) => {
    const block = legendOf(pattern, key)!;
    if (block !== ANY) cells.push({ x, y, z, match: block, controller: block === CONTROLLER });
  })));
  const origin = cells.find((c) => c.controller)!;
  return cells.filter((c) => !c.controller).map((c) => ({ x: c.x - origin.x, y: c.y - origin.y, z: c.z - origin.z, match: c.match }));
}
