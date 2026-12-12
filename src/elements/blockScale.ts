/**
 * Block scale (Q297): a plain block (no base) drawn as a full cube (render type 10, 11 or the tinted 110) or with a
 * project model (JSON, render type 2, or OBJ, render type 3) can be shrunk or grown on each axis (`scaleX`, `scaleY`, `scaleZ`, 0.0625 to 8, default 1; `scaleLinked` is the editor's
 * lock and means nothing here). The pivot is the bottom centre of the block's cell (8, 0, 8 in pixels), so a shrunk
 * model stays on the floor. Everything of the block scales together: its model, its bounding boxes (also the state
 * rows' boxes), its seats and, through the boxes, the cells a multi-block spans.
 *
 * Pure values shared by the generator (src/generator/types/block.ts, models.ts, seats.ts) and the editor's preview, so
 * both draw and collide the block at the same size. The other built-in models (cross, crop, grass block, potted plant),
 * Java models and blocks with a base keep their size: their scale is ignored (the generator warns, the editor says so).
 */

export interface BlockScale { x: number; y: number; z: number }

export const SCALE_MIN = 0.0625;
export const SCALE_MAX = 8;
/** Pivot of the scale in block pixels: the bottom centre of the block's cell. */
export const SCALE_PIVOT: readonly [number, number, number] = [8, 0, 8];
/** Corners of a JSON model element must stay in this range (pixels), or the game refuses the model. */
export const MODEL_MIN = -16;
export const MODEL_MAX = 32;

const NONE: BlockScale = { x: 1, y: 1, z: 1 };
const axis = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.min(SCALE_MAX, Math.max(SCALE_MIN, value)) : 1);
/** Rounds to 1/10000, so scaled values stay short and free of float noise. */
const round = (value: number) => Math.round(value * 10000) / 10000;
const num = (value: unknown, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

/** The block's scale per axis, clamped to SCALE_MIN..SCALE_MAX (1 for a missing or invalid value). */
export const blockScale = (block: Record<string, unknown>): BlockScale => ({ x: axis(block.scaleX), y: axis(block.scaleY), z: axis(block.scaleZ) });

export const isScaled = (s: BlockScale) => s.x !== 1 || s.y !== 1 || s.z !== 1;
export const isUniform = (s: BlockScale) => s.x === s.y && s.y === s.z;

/** Render types whose model is scaled: the full cubes (normal, single texture, tinted single texture) and project models. */
export const SCALED_RENDERS: readonly number[] = [10, 11, 110, 2, 3];
/** Render types drawn as one full-cube element, which a scale turns into one scaled element (Q297). */
export const CUBE_RENDERS: readonly number[] = [10, 11, 110];

/** Whether a block's scale takes effect: a plain block (no base) drawn as a full cube or with a project JSON or OBJ model. */
export const scaleApplies = (block: Record<string, unknown>) => (block.blockBase ?? "") === "" && SCALED_RENDERS.includes(Number(block.renderType ?? 10));

/** The scale the block is generated and previewed with: its own when it applies, else 1 on every axis. */
export const effectiveScale = (block: Record<string, unknown>): BlockScale => (scaleApplies(block) ? blockScale(block) : NONE);

/** A point in block pixels scaled about the pivot. */
export function scalePoint([x, y, z]: readonly number[], s: BlockScale): [number, number, number] {
  const [px, py, pz] = SCALE_PIVOT;
  return [round(px + (x - px) * s.x), round(py + (y - py) * s.y), round(pz + (z - pz) * s.z)];
}

interface Box { mx: number; my: number; mz: number; Mx: number; My: number; Mz: number; subtract?: boolean }

/** A bounding box (pixels; a missing corner is the full cell's) scaled about the pivot; other keys are kept. */
export function scaleBox<B extends Partial<Box>>(box: B, s: BlockScale): B {
  const [mx, my, mz] = scalePoint([num(box.mx, 0), num(box.my, 0), num(box.mz, 0)], s);
  const [Mx, My, Mz] = scalePoint([num(box.Mx, 16), num(box.My, 16), num(box.Mz, 16)], s);
  return { ...box, mx, my, mz, Mx, My, Mz };
}

/**
 * The block with its scale applied to every value that has a size: bounding boxes, the state rows' bounding boxes and
 * the stored seats (x and z about the pivot, y from the floor; an automatic seat height follows the scaled boxes
 * anyway). The same object when the scale does not apply or is 1, so callers can always pass the block through.
 */
export function scaledBlock<T extends Record<string, unknown>>(block: T): T {
  const s = effectiveScale(block);
  if (!isScaled(s)) return block;
  const boxes = (rows: unknown) => (Array.isArray(rows) ? rows.map((b) => (b && typeof b === "object" ? scaleBox(b as Partial<Box>, s) : b)) : rows);
  const out: Record<string, unknown> = { ...block, boundingBoxes: boxes(block.boundingBoxes) };
  if (Array.isArray(block.states)) {
    out.states = block.states.map((row) => (row && typeof row === "object" && Array.isArray((row as Record<string, unknown>).boundingBoxes)
      ? { ...row, boundingBoxes: boxes((row as Record<string, unknown>).boundingBoxes) } : row));
  }
  if (Array.isArray(block.seats)) {
    out.seats = block.seats.map((seat) => {
      if (!seat || typeof seat !== "object") return seat;
      const r = seat as Record<string, unknown>;
      const [x, y, z] = scalePoint([num(r.x, 8), num(r.y, 16), num(r.z, 8)], s);
      return { ...r, x, y, z };
    });
  }
  return out as T;
}

const AXES = ["x", "y", "z"] as const;

/** What scaling a JSON model's elements found: elements turned on a plane scaled unevenly, and corners out of range. */
export interface ScaledElements {
  elements: Record<string, unknown>[];
  /** Names (or "element <n>") of turned elements whose turn plane is scaled unevenly: the turn shears them in the game. */
  skewed: string[];
  /** Whether a corner left MODEL_MIN..MODEL_MAX after scaling. */
  outside: boolean;
}

/**
 * A JSON model's elements scaled about the pivot: corners (from, to) and turn origins; faces and their UVs stay, so the
 * texture stretches with the element. A turned element keeps its angle, which is exact only while the two axes of its
 * turn plane share one scale; others are listed in `skewed`.
 */
export function scaleModelElements(elements: unknown[], s: BlockScale): ScaledElements {
  const skewed: string[] = [];
  let outside = false;
  const out = elements.filter((el): el is Record<string, unknown> => !!el && typeof el === "object").map((el, i) => {
    const point = (p: unknown, fallback: number[]) => scalePoint(Array.isArray(p) ? fallback.map((f, k) => num(p[k], f)) : fallback, s);
    const from = point(el.from, [0, 0, 0]), to = point(el.to, [16, 16, 16]);
    if ([...from, ...to].some((v) => v < MODEL_MIN || v > MODEL_MAX)) outside = true;
    const next: Record<string, unknown> = { ...el, from, to };
    const rotation = el.rotation as Record<string, unknown> | undefined;
    if (rotation && typeof rotation === "object") {
      next.rotation = { ...rotation, origin: point(rotation.origin, [8, 8, 8]) };
      const turned = typeof rotation.axis === "string" ? (Number(rotation.angle) ? [rotation.axis] : []) : AXES.filter((a) => Number(rotation[a]));
      const even = turned.length === 0 || (turned.length === 1
        ? AXES.filter((a) => a !== turned[0]).every((a, _k, plane) => s[a] === s[plane[0]])
        : isUniform(s));
      if (!even) skewed.push(typeof el.name === "string" && el.name ? el.name : `element ${i + 1}`);
    }
    return next;
  });
  return { elements: out, skewed, outside };
}

const short = (value: number) => String(Math.round(value * 1e6) / 1e6);

/**
 * An OBJ model's text with its geometry scaled about the pivot (OBJ positions are in blocks: 0.5, 0, 0.5): vertex
 * positions scale, normals follow the inverse scale (and are normalized again), every other line stays as it is.
 */
export function scaleObjText(text: string, s: BlockScale): string {
  const [px, py, pz] = SCALE_PIVOT.map((v) => v / 16);
  return text.split(/\r?\n/).map((line) => {
    const [op, ...rest] = line.trim().split(/\s+/);
    if (op !== "v" && op !== "vn") return line;
    const [x, y, z] = rest.slice(0, 3).map(Number);
    if (![x, y, z].every(Number.isFinite)) return line;
    if (op === "v") return `v ${short(px + (x - px) * s.x)} ${short(py + (y - py) * s.y)} ${short(pz + (z - pz) * s.z)}`;
    const n = [x / s.x, y / s.y, z / s.z];
    const length = Math.hypot(...n) || 1;
    return `vn ${n.map((v) => short(v / length)).join(" ")}`;
  }).join("\n");
}

/** A short, path-safe tag of a scale for file names: 0.5 x 1 x 2 -> "0p5_1_2". */
export const scaleTag = (s: BlockScale) => [s.x, s.y, s.z].map((v) => short(v).replace(".", "p")).join("_");
