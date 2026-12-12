import type { Part } from "../generator/mob/models.ts";
import { defaultUv, FACES, type FaceName as JsonFace, type ModelElement } from "../resources/blockModel.ts";

/**
 * Q348: where each cube face of an entity model sits in its texture (the box UV layout the game's ModelPart uses).
 * One shared module: the texture editor's reference layer draws these rectangles, and painting on the 3D model (Q349)
 * maps a hit on a face to a texture pixel through the same rectangles. Pure: no disk access, usable in the renderer.
 *
 * Box UV, for a cube of size w x h x d at texture offset (u, v):
 *   top (u+d, v, w, d)         bottom (u+d+w, v, w, d)
 *   right (u, v+d, d, h)       front (u+d, v+d, w, h)       left (u+d+w, v+d, d, h)       back (u+2d+w, v+d, w, h)
 * "right" and "left" are the model's own sides. A mirrored cube keeps the same regions but its sides swap and each
 * region is flipped left to right (`mirror`), so Q349 must flip the u coordinate inside a mirrored face.
 *
 * Q349: each face also carries its `quad`, the points on the model where the corners of its texture rectangle land.
 * Mirror and rotation live in which corner goes where, so a hit on the model maps to a pixel by plain interpolation
 * (`quadLocal`, then `facePixel`), and the 3D paint view textures the same quads with the same corners.
 */

/** Box-model faces (entities), JSON-model faces (blocks, items: compass sides and up/down) and "all" (a flat item layer: the whole texture). */
export type FaceName = "top" | "bottom" | "right" | "front" | "left" | "back" | "north" | "south" | "east" | "west" | "up" | "down" | "all";
export const FACE_NAMES: FaceName[] = ["top", "bottom", "right", "front", "left", "back"];

export type V3 = [number, number, number];
/**
 * Where a face's texture rectangle sits on the model: the points of its top-left, top-right, bottom-right and bottom-left
 * corners, in view space (y up, an entity's front towards +z, 16 units = one block, centred on the block for JSON models).
 */
export type Quad = [V3, V3, V3, V3];

/** A face rectangle in texture pixels of the model's own texture size (texW x texH). */
/** `rotation`: JSON models only, the 0/90/180/270 turn of the region inside its face. `quad`: Q349, where it sits on the model (none for a zero-size face). */
export interface UvFace { part: string; face: FaceName; x: number; y: number; w: number; h: number; mirror: boolean; rotation?: number; quad?: Quad }
/** The faces of a model with the texture size they were laid out for (JSON models: 16 x 16, their 0-16 uv space). `source` names who uses it ("block/ruby"). */
export interface UvMap { model: string; texW: number; texH: number; faces: UvFace[]; source?: string }

interface BoxUv { uv: [number, number]; size: [number, number, number]; mirror: boolean; at?: V3; inflate?: number }

/** Four points with the uv each one gets, as the quad of their rectangle's corners (top-left first); none when the rectangle has no area. */
function quadOf(points: V3[], uvs: [number, number][]): Quad | undefined {
  const u0 = Math.min(...uvs.map((c) => c[0])), v0 = Math.min(...uvs.map((c) => c[1]));
  if (u0 === Math.max(...uvs.map((c) => c[0])) || v0 === Math.max(...uvs.map((c) => c[1]))) return undefined;
  const quad: V3[] = [];
  uvs.forEach(([u, v], i) => (quad[u === u0 ? (v === v0 ? 0 : 3) : v === v0 ? 1 : 2] = points[i]));
  return quad as Quad;
}

/**
 * The six face rectangles of one cube. With the box's corner (`at`, in its part's space) and `place` (part space ->
 * view space) each face gets its quad, built as the game's ModelPart.Cube does: a mirrored cube swaps its x ends and
 * keeps every polygon's uv, so its texture reads right to left on the model.
 */
export function boxFaces(part: string, box: BoxUv, place?: (p: V3) => V3): UvFace[] {
  const [u, v] = box.uv;
  const [w, h, d] = box.size;
  const rect = (face: FaceName, x: number, y: number, fw: number, fh: number): UvFace => ({ part, face, x, y, w: fw, h: fh, mirror: box.mirror });
  const sides = box.mirror ? ["left", "right"] as const : ["right", "left"] as const;
  const faces = [
    rect("top", u + d, v, w, d), rect("bottom", u + d + w, v, w, d),
    rect(sides[0], u, v + d, d, h), rect("front", u + d, v + d, w, h), rect(sides[1], u + d + w, v + d, d, h), rect("back", u + 2 * d + w, v + d, w, h),
  ];
  if (!box.at || !place) return faces;
  const g = box.inflate ?? 0, [ax, ay, az] = box.at;
  let x0 = ax - g, x1 = ax + w + g;
  const y0 = ay - g, y1 = ay + h + g, z0 = az - g, z1 = az + d + g;
  if (box.mirror) [x0, x1] = [x1, x0];
  // The cube's corners (model space, y down) and its polygons, each with the uv rectangle the game gives it.
  const c = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]].map((p) => place(p as V3));
  const poly = (corners: number[], u1: number, v1: number, u2: number, v2: number) =>
    quadOf(corners.map((i) => c[i]), [[u2, v1], [u1, v1], [u1, v2], [u2, v2]]);
  const quads = [
    poly([5, 4, 0, 1], u + d, v, u + d + w, v + d), // down: the top region
    poly([2, 3, 7, 6], u + d + w, v + d, u + d + 2 * w, v), // up: the bottom region, v flipped
    poly([0, 4, 7, 3], u, v + d, u + d, v + d + h), // west
    poly([1, 0, 3, 2], u + d, v + d, u + d + w, v + d + h), // north: the front
    poly([5, 1, 2, 6], u + d + w, v + d, u + 2 * d + w, v + d + h), // east
    poly([4, 5, 6, 7], u + 2 * d + w, v + d, u + 2 * d + 2 * w, v + d + h), // south: the back
  ];
  return faces.map((f, i) => (quads[i] ? { ...f, quad: quads[i] } : f));
}

const rotate = (p: V3, axis: 0 | 1 | 2, angle: number): V3 => {
  const cos = Math.cos(angle), sin = Math.sin(angle), [x, y, z] = p;
  if (axis === 0) return [x, y * cos - z * sin, y * sin + z * cos];
  if (axis === 1) return [x * cos + z * sin, y, -x * sin + z * cos];
  return [x * cos - y * sin, x * sin + y * cos, z];
};
/** Entity model space (y down, front towards -z, feet at y = 24) to view space. */
const entityView = ([x, y, z]: V3): V3 => [x, 24 - y, -z];

/** Every face of every cube of a model's part tree, parents before children; a part turns about its pivot (z, y, x as the game does). */
export function modelFaces(parts: Part[], parent: (p: V3) => V3 = entityView): UvFace[] {
  return parts.flatMap((p) => {
    const place = (q: V3): V3 => {
      const r = rotate(rotate(rotate(q, 0, p.rot[0]), 1, p.rot[1]), 2, p.rot[2]);
      return parent([p.pivot[0] + r[0], p.pivot[1] + r[1], p.pivot[2] + r[2]]);
    };
    return [...p.boxes.flatMap((b) => boxFaces(p.name, b, place)), ...modelFaces(p.children, place)];
  });
}

/** The game's humanoid model ("Biped"), laid out as the 64x64 zombie-style texture. Vanilla models have no data file in MCEdge, so this one is spelled out. */
/** Pivots and boxes as HumanoidModel.createMesh builds them (the hat is the head grown by half a pixel). */
const BIPED: Part[] = ([
  { name: "head", pivot: [0, 0, 0], at: [-4, -8, -4], uv: [0, 0], size: [8, 8, 8], mirror: false },
  { name: "hat", pivot: [0, 0, 0], at: [-4, -8, -4], uv: [32, 0], size: [8, 8, 8], mirror: false, inflate: 0.5 },
  { name: "body", pivot: [0, 0, 0], at: [-4, 0, -2], uv: [16, 16], size: [8, 12, 4], mirror: false },
  { name: "right_arm", pivot: [-5, 2, 0], at: [-3, -2, -2], uv: [40, 16], size: [4, 12, 4], mirror: false },
  { name: "left_arm", pivot: [5, 2, 0], at: [-1, -2, -2], uv: [40, 16], size: [4, 12, 4], mirror: true },
  { name: "right_leg", pivot: [-1.9, 12, 0], at: [-2, 0, -2], uv: [0, 16], size: [4, 12, 4], mirror: false },
  { name: "left_leg", pivot: [1.9, 12, 0], at: [-2, 0, -2], uv: [0, 16], size: [4, 12, 4], mirror: true },
] as { name: string; pivot: V3; at: V3; uv: [number, number]; size: V3; mirror: boolean; inflate?: number }[])
  .map(({ name, pivot, inflate = 0, ...box }) => ({ name, pivot, rot: [0, 0, 0], boxes: [{ ...box, inflate }], children: [] }));
export const biped = (): UvMap => ({ model: "Biped", texW: 64, texH: 64, faces: modelFaces(BIPED) });

/** A face in the pixels of a texture of another size than the model's: the rectangle scales with the texture. */
export function scaleFace(f: UvFace, map: Pick<UvMap, "texW" | "texH">, width: number, height: number): { x: number; y: number; w: number; h: number } {
  const sx = width / map.texW, sy = height / map.texH;
  return { x: f.x * sx, y: f.y * sy, w: f.w * sx, h: f.h * sy };
}

/** Corners of a JSON element's face seen from outside, top-left first, clockwise; they take the uv corners (u1,v1) (u2,v1) (u2,v2) (u1,v2). */
export function faceCorners(e: ModelElement, face: JsonFace): V3[] {
  const [x1, y1, z1] = e.from, [x2, y2, z2] = e.to;
  switch (face) {
    case "north": return [[x2, y2, z1], [x1, y2, z1], [x1, y1, z1], [x2, y1, z1]];
    case "south": return [[x1, y2, z2], [x2, y2, z2], [x2, y1, z2], [x1, y1, z2]];
    case "west": return [[x1, y2, z1], [x1, y2, z2], [x1, y1, z2], [x1, y1, z1]];
    case "east": return [[x2, y2, z2], [x2, y2, z1], [x2, y1, z1], [x2, y1, z2]];
    case "up": return [[x1, y2, z1], [x2, y2, z1], [x2, y2, z2], [x1, y2, z2]];
    case "down": return [[x1, y1, z2], [x2, y1, z2], [x2, y1, z1], [x1, y1, z1]];
  }
}

/** A JSON face's quad in view space (the block centred): the element's rotation about its origin (rescale stretches the other axes) and the face's uv turn. */
function jsonQuad(e: ModelElement, face: JsonFace, uv: [number, number, number, number], turn: number): Quad | undefined {
  if (!Array.isArray(e.from) || !Array.isArray(e.to)) return undefined;
  const r = e.rotation;
  const axis = r && r.angle ? (["x", "y", "z"] as const).indexOf(r.axis) : -1;
  const angle = ((r?.angle ?? 0) * Math.PI) / 180, stretch = r?.rescale ? 1 / Math.cos(angle) : 1;
  const origin = r?.origin ?? [8, 8, 8];
  const points = faceCorners(e, face).map((p): V3 => {
    if (axis < 0) return [p[0] - 8, p[1] - 8, p[2] - 8];
    const q = rotate(p.map((n, i) => (n - origin[i]) * (i === axis ? 1 : stretch)) as V3, axis as 0 | 1 | 2, angle);
    return [q[0] + origin[0] - 8, q[1] + origin[1] - 8, q[2] + origin[2] - 8];
  });
  const [u1, v1, u2, v2] = uv;
  const corners: [number, number][] = [[u1, v1], [u2, v1], [u2, v2], [u1, v2]];
  const k = ((turn / 90) % 4 + 4) % 4;
  return quadOf(points, points.map((_, i) => corners[(i - k + 4) % 4]));
}

/**
 * Faces of Minecraft JSON model elements (blocks, items) whose texture `keep` accepts, in the 0-16 uv space; a face
 * without uv takes the element box, a uv written backwards (u1 > u2) is a mirrored face. `part` is the element's name,
 * else `base` ("block", "item"), numbered when the model has several unnamed elements.
 */
export function jsonModelFaces(elements: ModelElement[], keep: (textureRef: string) => boolean, base: string): UvFace[] {
  return elements.flatMap((e, i) => FACES.flatMap((face) => {
    const f = e.faces?.[face];
    if (!f || !keep(f.texture)) return [];
    const [u1, v1, u2, v2] = f.uv ?? defaultUv(e, face);
    const part = e.name || (elements.length > 1 ? `${base} ${i + 1}` : base);
    const quad = jsonQuad(e, face, [u1, v1, u2, v2], f.rotation ?? 0);
    return [{ part, face, x: Math.min(u1, u2), y: Math.min(v1, v2), w: Math.abs(u2 - u1), h: Math.abs(v2 - v1), mirror: u1 > u2, rotation: f.rotation ?? 0, ...(quad && { quad }) }];
  }));
}

/** A flat item layer (item/generated, handheld): the whole texture as one region, drawn as a 16 x 16 plane facing +z. */
export const flatFace = (part = "item"): UvFace => ({ part, face: "all", x: 0, y: 0, w: 16, h: 16, mirror: false, rotation: 0, quad: [[-8, 8, 0], [8, 8, 0], [8, -8, 0], [-8, -8, 0]] });

/** Where a point on a face's quad falls in it: s from the top-left corner towards the top-right, t towards the bottom-left (0..1 inside). */
export function quadLocal(q: Quad, p: V3): [number, number] {
  const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const across = sub(q[1], q[0]), down = sub(q[3], q[0]), r = sub(p, q[0]);
  return [dot(r, across) / dot(across, across), dot(r, down) / dot(down, down)];
}

/** The pixel of a width x height texture that (s, t) of a face lands on (see `quadLocal`); undefined outside the texture. */
export function facePixel(f: UvFace, map: Pick<UvMap, "texW" | "texH">, s: number, t: number, width: number, height: number): [number, number] | undefined {
  const r = scaleFace(f, map, width, height);
  const at = (start: number, size: number, k: number) => Math.min(Math.floor(start + Math.min(1, Math.max(0, k)) * size), Math.ceil(start + size) - 1);
  const x = at(r.x, r.w, s), y = at(r.y, r.h, t);
  return x >= 0 && y >= 0 && x < width && y < height ? [x, y] : undefined;
}

/** Faces that share one rectangle of one part are drawn as one region (a cube_all block is one region, not six); `faces` lists theirs. */
export function groupFaces(faces: UvFace[]): (UvFace & { faces: FaceName[] })[] {
  const groups = new Map<string, UvFace & { faces: FaceName[] }>();
  for (const f of faces) {
    const key = `${f.part}|${f.x},${f.y},${f.w},${f.h}`;
    const g = groups.get(key);
    if (g) g.faces.push(f.face);
    else groups.set(key, { ...f, faces: [f.face] });
  }
  return [...groups.values()];
}
