import * as THREE from "three";
import { boxFaces, FACE_CORNER_SIGNS, FACE_NAMES, faceCorners } from "../../../../src/resources/bbFaces.ts";

/**
 * A Blockbench entity model (.bbmodel) as three.js objects for the seat preview (Q408): its cubes with per-face UV
 * (Blockbench writes the faces of box UV cubes too), its groups with their pivots and turns, in Blockbench's own axes and
 * pixels (+y up, the model's front is -z, 16 pixels a block), unanimated. Meshes and the rest are left out.
 */

type V3 = [number, number, number];
const v3 = (v: unknown): V3 => (Array.isArray(v) && v.length >= 3 ? [Number(v[0]) || 0, Number(v[1]) || 0, Number(v[2]) || 0] : [0, 0, 0]);
const rad = (deg: number) => (deg * Math.PI) / 180;

export interface EntityModelBuild {
  group: THREE.Group;
  dispose(): void;
}

/** Bounding box of a model's cubes (pixels), for framing and the size note. */
export function bbBounds(json: Record<string, unknown>): { min: V3; max: V3 } | undefined {
  const min: V3 = [Infinity, Infinity, Infinity], max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const el of (json.elements ?? []) as Record<string, unknown>[]) {
    if (el.type && el.type !== "cube") continue;
    const from = v3(el.from), to = v3(el.to);
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], from[i], to[i]); max[i] = Math.max(max[i], from[i], to[i]); }
  }
  return Number.isFinite(min[0]) ? { min, max } : undefined;
}

/**
 * `translucent` draws the texture's semi-transparent pixels blended (the entity's Translucent render option); without
 * it the game cuts them out, so any pixel that is not clear shows opaque and the preview does too.
 */
export function buildEntityModel(json: Record<string, unknown>, image: HTMLImageElement | undefined, translucent = false): EntityModelBuild {
  const res = (json.resolution ?? {}) as Record<string, unknown>;
  const texW = Number(res.width) || 64, texH = Number(res.height) || 64;
  const disposables: { dispose(): void }[] = [];
  const texture = image ? new THREE.Texture(image) : undefined;
  if (texture) {
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    disposables.push(texture);
  }
  const material = new THREE.MeshBasicMaterial({ map: texture, color: texture ? 0xffffff : 0x9aa3ad, side: THREE.DoubleSide, alphaTest: 0.1, vertexColors: true, transparent: translucent });
  disposables.push(material);

  const cubes = new Map<string, Record<string, unknown>>();
  for (const el of (json.elements ?? []) as Record<string, unknown>[]) if (!el.type || el.type === "cube") cubes.set(String(el.uuid), el);

  /** One cube: pixels centred on its pivot, turned by its own rotation; faces take the uv rectangle Blockbench wrote. */
  const cube = (el: Record<string, unknown>, parentOrigin: V3): THREE.Group => {
    const from = v3(el.from), to = v3(el.to), origin = v3(el.origin);
    const grow = Number(el.inflate) || 0;
    const half = [0, 1, 2].map((i) => Math.abs(to[i] - from[i]) / 2 + grow);
    const centre = [0, 1, 2].map((i) => (from[i] + to[i]) / 2);
    const positions: number[] = [], uvs: number[] = [], colors: number[] = [], index: number[] = [];
    // A box-UV cube is laid out as the game lays it out; only a per-face cube reads its faces.
    const offset = Array.isArray(el.uv_offset) ? el.uv_offset : [0, 0];
    const faces = el.box_uv === false ? (el.faces ?? {}) as Record<string, Record<string, unknown> | undefined>
      : boxFaces([Number(offset[0]) || 0, Number(offset[1]) || 0], [to[0] - from[0], to[1] - from[1], to[2] - from[2]]);
    const shade = [0.8, 0.6, 0.8, 0.6, 1, 0.5];
    FACE_NAMES.forEach((side, f) => {
      const corners = faceCorners(faces[side]);
      if (!corners) return;
      const base = positions.length / 3;
      FACE_CORNER_SIGNS[side].forEach((sign, k) => {
        positions.push(...sign.map((s, i) => s * half[i] + centre[i] - origin[i]));
        uvs.push(corners[k * 2] / texW, 1 - corners[k * 2 + 1] / texH);
        colors.push(shade[f], shade[f], shade[f]);
      });
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(index);
    disposables.push(geometry);
    const pivot = new THREE.Group();
    pivot.position.set(origin[0] - parentOrigin[0], origin[1] - parentOrigin[1], origin[2] - parentOrigin[2]);
    const rotation = v3(el.rotation);
    pivot.rotation.set(rad(rotation[0]), rad(rotation[1]), rad(rotation[2]), "ZYX");
    pivot.add(new THREE.Mesh(geometry, material));
    return pivot;
  };
  const node = (item: unknown, parentOrigin: V3): THREE.Object3D | undefined => {
    if (typeof item === "string") {
      const el = cubes.get(item);
      return el ? cube(el, parentOrigin) : undefined;
    }
    if (!item || typeof item !== "object") return undefined;
    const g = item as Record<string, unknown>;
    const origin = v3(g.origin);
    const group = new THREE.Group();
    group.position.set(origin[0] - parentOrigin[0], origin[1] - parentOrigin[1], origin[2] - parentOrigin[2]);
    const rotation = v3(g.rotation);
    group.rotation.set(rad(rotation[0]), rad(rotation[1]), rad(rotation[2]), "ZYX");
    for (const child of (g.children ?? []) as unknown[]) {
      const built = node(child, origin);
      if (built) group.add(built);
    }
    return group;
  };
  const group = new THREE.Group();
  for (const item of (json.outliner ?? []) as unknown[]) {
    const built = node(item, [0, 0, 0]);
    if (built) group.add(built);
  }
  return { group, dispose: () => disposables.forEach((d) => d.dispose()) };
}
