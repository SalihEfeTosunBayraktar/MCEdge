/**
 * Per-face UV of a Blockbench cube (Q408), shared by the generator (entity models, src/generator/mob/models.ts) and the
 * entity seat preview (app/renderer/src/models/EntityModel.ts), so both read a face the same way.
 */

/** Blockbench's face names in the order per-face UV is stored and written. */
export const FACE_NAMES = ["north", "east", "south", "west", "up", "down"] as const;

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/**
 * Corner UVs of a .bbmodel face (its uv rectangle u1, v1, u2, v2 and its rotation in quarter turns of 90 degrees), the
 * face's top-left, top-right, bottom-right, bottom-left as seen from outside: eight numbers, texture pixels. A face
 * turned clockwise by n quarters shows each image corner n corners further on. Null for a face with no texture or uv.
 */
export function faceCorners(face: Record<string, unknown> | undefined): number[] | null {
  if (!face || face.texture === null || face.texture === undefined || face.texture === false || !Array.isArray(face.uv) || face.uv.length < 4) return null;
  const [u1, v1, u2, v2] = face.uv.map(num);
  const image = [[u1, v1], [u2, v1], [u2, v2], [u1, v2]];
  const turns = ((Math.round(num(face.rotation) / 90) % 4) + 4) % 4;
  return [0, 1, 2, 3].flatMap((corner) => image[(corner - turns + 4) % 4]);
}

/**
 * Where a face's top-left, top-right, bottom-right and bottom-left corners are on a cube, as the sign of x, y, z around
 * the cube's centre in Blockbench's axes (+x east, +y up, +z south): the face as seen from outside, "up" being north on
 * the up face and south on the down face.
 */
export const FACE_CORNER_SIGNS: Record<(typeof FACE_NAMES)[number], [number, number, number][]> = {
  north: [[1, 1, -1], [-1, 1, -1], [-1, -1, -1], [1, -1, -1]],
  east: [[1, 1, 1], [1, 1, -1], [1, -1, -1], [1, -1, 1]],
  south: [[-1, 1, 1], [1, 1, 1], [1, -1, 1], [-1, -1, 1]],
  west: [[-1, 1, -1], [-1, 1, 1], [-1, -1, 1], [-1, -1, -1]],
  up: [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]],
  down: [[-1, -1, 1], [1, -1, 1], [1, -1, -1], [-1, -1, -1]],
};

/**
 * The six faces (uv rectangles, as Blockbench writes them) of a box-UV cube with uv offset (u, v) and size w x h x d, in
 * the vanilla entity model layout. Used instead of a box-UV cube's stored faces, which some tools leave inconsistent.
 */
export function boxFaces(offset: [number, number], size: [number, number, number]): Record<(typeof FACE_NAMES)[number], { uv: number[]; texture: number }> {
  const [u, v] = offset;
  const [w, h, d] = size.map(Math.abs);
  const face = (u1: number, v1: number, u2: number, v2: number) => ({ uv: [u1, v1, u2, v2], texture: 0 });
  return {
    north: face(u + d, v + d, u + d + w, v + d + h),
    east: face(u, v + d, u + d, v + d + h),
    south: face(u + d + w + d, v + d, u + d + w + d + w, v + d + h),
    west: face(u + d + w, v + d, u + d + w + d, v + d + h),
    up: face(u + d + w, v + d, u + d, v),
    down: face(u + d + w + w, v, u + d + w, v + d),
  };
}
