import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { idExpr, jstr, pascal } from "../java.ts";
import { javaModelNames } from "../javaModels.ts";
import { procedureBuild } from "../procedures.ts";
import { FACE_NAMES, faceCorners } from "../../resources/bbFaces.ts";
import { modClassName } from "../registries.ts";
import type { GenEnv, JavaSourceFile } from "../typeModule.ts";

/**
 * Project entity models. A model field that names no built-in model refers to a file in the project's models/
 * folder: <name>.java (a Blockbench "Modded Entity" Java export, Mojang or MCP names, any version) or
 * <name>.bbmodel (a Blockbench project). Either is read into one geometry description and MCEdge writes the Java
 * model for each engine itself, so one file works on every version: ModelRenderer parts on 1.16.5, a
 * LayerDefinition baked into ModelParts on 1.21.5 and 26.3.
 *
 * Animations come from Blockbench animation exports (Java AnimationDefinition fields, in the model's file or any
 * other .java file of models/) or from a .bbmodel's own animations. MCEdge's keyframe sampler (<Mod>Animator)
 * plays them with the game's keyframe semantics on every version, also where the game has no animation API.
 *
 * Everything below is in entity model space (Y down, rotations in radians). A .bbmodel is turned 180 degrees
 * around Z on reading: (x, y, z) -> (-x, 24 - y, z) for root bones, rotations (-rx, -ry, rz), as Blockbench's
 * own Java export does.
 */

type V3 = [number, number, number];

/**
 * `faces` (a cube with per-face UV, Q408): north, east, south, west, up, down (Blockbench's names, as the box is seen in
 * Blockbench), each the texture pixels of the face's top-left, top-right, bottom-right and bottom-left corner as seen
 * from outside (u, v for each: 8 numbers, a turned face already turned), or null when the face has no texture and keeps
 * the box UV layout of `uv`.
 */
export interface Box { uv: [number, number]; mirror: boolean; at: V3; size: V3; inflate: number; faces?: (number[] | null)[] }
export interface Part { name: string; pivot: V3; rot: V3; boxes: Box[]; children: Part[] }
/** kind 0 rotation (radians), 1 position offset, 2 scale offset; interp 0 linear, 1 Catmull-Rom, 2 step. */
export interface Channel { bone: string; kind: 0 | 1 | 2; keys: { time: number; value: V3; interp: 0 | 1 | 2 }[] }
export interface Animation { name: string; length: number; mode: "loop" | "once" | "hold"; channels: Channel[] }
export interface EntityModel { name: string; className: string; texW: number; texH: number; parts: Part[]; animations: Animation[]; warnings: string[] }

/** Models built into the game, by the name a model field stores. */
export const BUILTIN_MODELS = ["Biped", "Chicken", "Cod", "Cow", "Creeper", "Ghast", "Ocelot", "Pig", "Piglin", "Salmon", "Silverfish", "Slime", "Spider", "Villager", "Witch"];

const dir = (env: GenEnv) => join(env.projectDir, "models");
function sourceFile(env: GenEnv, name: string): string | undefined {
  for (const ext of [".java", ".bbmodel"]) {
    const file = join(dir(env), name + ext);
    if (existsSync(file)) return file;
  }
  return undefined;
}
export const modelExists = (env: GenEnv, name: string) => !!name && !BUILTIN_MODELS.includes(name) && /^[A-Za-z0-9_]+$/.test(name) && !!sourceFile(env, name);
export const modelClass = (env: GenEnv, name: string) => `${env.project.mod.package}.client.model.${pascal(name)}Model`;
export const animatorClass = (env: GenEnv) => `${env.project.mod.package}.client.model.${modClassName(env)}Animator`;

const rad = (deg: number) => (deg * Math.PI) / 180;
const num = (v: unknown, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const v3 = (v: unknown): V3 => (Array.isArray(v) && v.length >= 3 ? [num(v[0]), num(v[1]), num(v[2])] : [0, 0, 0]);
const f = (n: number) => `${Math.round(n * 1e5) / 1e5}F`;

// ---- Reading Java

/** Value of a Java number expression: literals with F/D suffixes, casts, Math.PI and + - * / ( ). */
function evalNum(text: string): number {
  const cleaned = text.replace(/\((?:float|double|int)\)/g, "").replace(/Math\.PI/g, String(Math.PI)).replace(/Mth\.PI/g, String(Math.PI))
    .replace(/(\d(?:[\d.]*)(?:[eE][-+]?\d+)?)[fFdD]\b/g, "$1").trim();
  if (!/^[\d.eE+\-*/()\s]+$/.test(cleaned)) return NaN;
  try { return Number(new Function(`return (${cleaned});`)()); } catch { return NaN; }
}

/** Arguments of the call whose "(" is at `open`; returns them and the index after ")". */
function args(text: string, open: number): { list: string[]; end: number } {
  const list: string[] = [];
  let depth = 0; let start = open + 1; let quote = false;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' && text[i - 1] !== "\\") quote = !quote;
    if (quote) continue;
    if (c === "(") depth++;
    else if (c === ")") {
      depth--;
      if (depth === 0) { list.push(text.slice(start, i).trim()); return { list: list.filter((a, k) => a || k > 0), end: i + 1 }; }
    } else if (c === "," && depth === 1) { list.push(text.slice(start, i).trim()); start = i + 1; }
  }
  return { list, end: text.length };
}

/** Calls of a builder chain (".texOffs(0, 0).addBox(...)") in order. */
function chain(text: string): { name: string; args: string[] }[] {
  const out: { name: string; args: string[] }[] = [];
  const re = /\.(\w+)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const a = args(text, m.index + m[0].length - 1);
    out.push({ name: m[1], args: a.list });
    re.lastIndex = a.end;
  }
  return out;
}

function boxesOf(calls: { name: string; args: string[] }[], warn: (t: string) => void, part: string): Box[] {
  const boxes: Box[] = [];
  let uv: [number, number] = [0, 0];
  let mirror = false;
  for (const c of calls) {
    if (c.name === "texOffs" || c.name === "setTextureOffset") uv = [evalNum(c.args[0]), evalNum(c.args[1])];
    else if (c.name === "mirror") mirror = c.args.length === 0 || c.args[0] === "true";
    else if (c.name === "addBox") {
      const a = c.args[0]?.startsWith('"') ? c.args.slice(1) : c.args;
      const n = a.slice(0, 6).map(evalNum);
      if (n.length < 6 || n.some((x) => !Number.isFinite(x))) { warn(`part "${part}": addBox(${c.args.join(", ")}) is not understood`); continue; }
      let inflate = 0;
      let boxMirror = mirror;
      for (const extra of a.slice(6)) {
        const def = /CubeDeformation\s*\(([^)]*)\)/.exec(extra);
        if (def) inflate = evalNum(def[1].split(",")[0]);
        else if (extra === "true" || extra === "false") boxMirror = extra === "true";
        else if (Number.isFinite(evalNum(extra))) inflate = evalNum(extra);
      }
      boxes.push({ uv: [...uv], mirror: boxMirror, at: [n[0], n[1], n[2]], size: [n[3], n[4], n[5]], inflate });
    }
  }
  return boxes;
}

/** Blockbench Java export, Mojang names (1.17+: PartDefinition) or MCP names (1.16 and older: ModelRenderer). */
function readJavaModel(text: string, name: string, warnings: string[]): Omit<EntityModel, "animations" | "className"> {
  const warn = (t: string) => warnings.push(`${name}: ${t}`);
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  const parts = new Map<string, Part>();
  const roots: Part[] = [];
  let texW = 64; let texH = 64;
  if (/\bPartDefinition\b|addOrReplaceChild/.test(code)) {
    const root = /(\w+)\s*=\s*\w+\.getRoot\(\)/.exec(code)?.[1] ?? "partdefinition";
    const size = /LayerDefinition\.create\(\s*\w+\s*,\s*([^,]+),\s*([^)]+)\)/.exec(code);
    if (size) { texW = evalNum(size[1]); texH = evalNum(size[2]); }
    const re = /(?:PartDefinition\s+(\w+)\s*=\s*)?(\w+)\.addOrReplaceChild\s*\(/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(code))) {
      const a = args(code, m.index + m[0].length - 1);
      re.lastIndex = a.end;
      const partName = JSON.parse(a.list[0] ?? '"part"') as string;
      const pose = a.list[2] ?? "";
      const call = /PartPose\.(\w+)\s*\(/.exec(pose);
      const p = call ? args(pose, call.index + call[0].length - 1).list.map(evalNum) : [];
      const part: Part = {
        name: partName,
        pivot: call && call[1] !== "rotation" ? [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0] : [0, 0, 0],
        rot: call?.[1] === "offsetAndRotation" ? [p[3] ?? 0, p[4] ?? 0, p[5] ?? 0] : call?.[1] === "rotation" ? [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0] : [0, 0, 0],
        boxes: boxesOf(chain(a.list[1] ?? ""), warn, partName),
        children: [],
      };
      const parent = m[2] === root ? undefined : parts.get(m[2]);
      if (m[2] !== root && !parent) warn(`part "${partName}" hangs on unknown "${m[2]}", added at the root`);
      (parent ? parent.children : roots).push(part);
      if (m[1]) parts.set(m[1], part);
    }
  } else if (/ModelRenderer/.test(code)) {
    const tw = /(?:texWidth|textureWidth)\s*=\s*(\d+)/.exec(code); const th = /(?:texHeight|textureHeight)\s*=\s*(\d+)/.exec(code);
    if (tw) texW = Number(tw[1]); if (th) texH = Number(th[1]);
    for (const m of code.matchAll(/(\w+)\s*=\s*new\s+ModelRenderer\s*\(/g)) {
      parts.set(m[1].replace(/^this\./, ""), { name: m[1].replace(/^this\./, ""), pivot: [0, 0, 0], rot: [0, 0, 0], boxes: [], children: [] });
    }
    const child = new Set<string>();
    for (const stmt of code.split(";")) {
      const s = stmt.trim().replace(/^this\./, "");
      const target = /^(\w+)\s*\./.exec(s)?.[1];
      let m: RegExpExecArray | null;
      if ((m = /^(\w+)\.(setRotationPoint|setPos)\s*\(([^)]*)\)/.exec(s)) && parts.has(m[1])) parts.get(m[1])!.pivot = v3(m[3].split(",").map(evalNum));
      else if ((m = /^setRotationAngle\s*\(\s*(\w+)\s*,([^)]*)\)/.exec(s)) && parts.has(m[1])) parts.get(m[1])!.rot = v3(m[2].split(",").map(evalNum));
      else if ((m = /^(\w+)\.(xRot|yRot|zRot|rotateAngleX|rotateAngleY|rotateAngleZ)\s*=\s*(.+)$/.exec(s)) && parts.has(m[1])) parts.get(m[1])!.rot[/X|xRot/.test(m[2]) ? 0 : /Y|yRot/.test(m[2]) ? 1 : 2] = evalNum(m[3]);
      else if ((m = /^(\w+)\.addChild\s*\(\s*(?:this\.)?(\w+)\s*\)/.exec(s)) && parts.has(m[1]) && parts.has(m[2])) { parts.get(m[1])!.children.push(parts.get(m[2])!); child.add(m[2]); }
      else if (target && parts.has(target) && /addBox/.test(s)) parts.get(target)!.boxes.push(...boxesOf(chain(s.slice(target.length)), warn, target));
    }
    roots.push(...[...parts].filter(([k]) => !child.has(k)).map(([, p]) => p));
  } else warn("no model parts found (expected a Blockbench Java export)");
  return { name, texW, texH, parts: roots, warnings };
}

/** AnimationDefinition fields of Blockbench animation exports, with the game's vector conventions. */
function readJavaAnimations(text: string, warnings: string[], file: string): Animation[] {
  const out: Animation[] = [];
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  const cls = /class\s+(\w+)/.exec(code)?.[1] ?? file;
  const re = /AnimationDefinition\s+(\w+)\s*=\s*AnimationDefinition\.Builder\.withLength\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    const len = args(code, m.index + m[0].length - 1);
    const end = code.indexOf(".build()", len.end);
    const body = code.slice(len.end, end < 0 ? code.length : end);
    const channels: Channel[] = [];
    for (const call of chain(body).filter((c) => c.name === "addAnimation")) {
      const bone = JSON.parse(call.args[0] ?? '""') as string;
      const ch = /new\s+AnimationChannel\s*\(/.exec(call.args[1] ?? "");
      if (!ch) continue;
      const a = args(call.args[1], ch.index + ch[0].length - 1).list;
      const kind = /ROTATION/.test(a[0]) ? 0 : /POSITION/.test(a[0]) ? 1 : /SCALE/.test(a[0]) ? 2 : -1;
      if (kind < 0) { warnings.push(`${cls}.${m[1]}: channel ${a[0]} is not supported`); continue; }
      const keys = a.slice(1).map((k) => {
        const kf = /new\s+Keyframe\s*\(/.exec(k);
        const ka = kf ? args(k, kf.index + kf[0].length - 1).list : [];
        const vec = /KeyframeAnimations\.(\w+)\s*\(/.exec(ka[1] ?? "");
        const raw = vec ? args(ka[1], vec.index + vec[0].length - 1).list.map(evalNum) : [0, 0, 0];
        // degreeVec: degrees -> radians; posVec: y flipped; scaleVec: offset from 1.
        const value: V3 = vec?.[1] === "degreeVec" ? [rad(raw[0]), rad(raw[1]), rad(raw[2])] : vec?.[1] === "posVec" ? [raw[0], -raw[1], raw[2]]
          : vec?.[1] === "scaleVec" ? [raw[0] - 1, raw[1] - 1, raw[2] - 1] : [raw[0], raw[1], raw[2]];
        return { time: evalNum(ka[0] ?? "0"), value, interp: (/CATMULLROM/.test(ka[2] ?? "") ? 1 : 0) as 0 | 1 };
      });
      channels.push({ bone, kind: kind as 0 | 1 | 2, keys });
    }
    out.push({ name: `${cls}.${m[1]}`, length: evalNum(len.list[0] ?? "0"), mode: /\.looping\(\)/.test(body) ? "loop" : "hold", channels });
    re.lastIndex = len.end;
  }
  return out;
}

// ---- Reading .bbmodel

function readBbmodel(json: Record<string, unknown>, name: string, warnings: string[]): Omit<EntityModel, "className"> {
  const res = (json.resolution ?? {}) as Record<string, unknown>;
  interface Cube { from: V3; to: V3; origin: V3; rotation: V3; uv: [number, number]; inflate: number; mirror: boolean; faces?: (number[] | null)[] }
  const cubes = new Map<string, Cube>();
  for (const el of (json.elements ?? []) as Record<string, unknown>[]) {
    if (el.type && el.type !== "cube") continue;
    const uv = Array.isArray(el.uv_offset) ? el.uv_offset : [0, 0];
    // A cube with per-face UV keeps each face's rectangle; its box UV offset only places the faces without one.
    const faces = el.box_uv === false ? FACE_NAMES.map((side) => faceCorners(((el.faces ?? {}) as Record<string, Record<string, unknown> | undefined>)[side])) : undefined;
    if (faces && faces.every((f) => !f)) warnings.push(`${name}: cube "${String(el.name)}" uses per-face UV but none of its faces has a texture; it is drawn with its box UV`);
    cubes.set(String(el.uuid), { from: v3(el.from), to: v3(el.to), origin: v3(el.origin), rotation: v3(el.rotation), uv: [num(uv[0]), num(uv[1])], inflate: num(el.inflate), mirror: el.mirror_uv === true, faces: faces?.some((f) => f) ? faces : undefined });
  }
  const turn = (r: V3): V3 => [rad(-r[0]), rad(-r[1]), rad(r[2])];
  const boxOf = (c: Cube, o: V3): Box => ({ uv: c.uv, mirror: c.faces ? false : c.mirror, inflate: c.inflate, faces: c.faces, at: [o[0] - c.to[0], o[1] - c.to[1], c.from[2] - o[2]], size: [c.to[0] - c.from[0], c.to[1] - c.from[1], c.to[2] - c.from[2]] });
  const ids = new Map<string, string>();
  let extra = 0;
  const group = (g: Record<string, unknown>, parentOrigin?: V3): Part => {
    const o = v3(g.origin);
    const part: Part = {
      name: String(g.name ?? "bone"),
      pivot: parentOrigin ? [-(o[0] - parentOrigin[0]), -(o[1] - parentOrigin[1]), o[2] - parentOrigin[2]] : [-o[0], 24 - o[1], o[2]],
      rot: turn(v3(g.rotation)), boxes: [], children: [],
    };
    ids.set(String(g.uuid), part.name);
    for (const child of (g.children ?? []) as unknown[]) {
      if (typeof child === "string") {
        const c = cubes.get(child);
        if (!c) continue;
        if (c.rotation.every((r) => r === 0)) part.boxes.push(boxOf(c, o));
        // A rotated cube becomes a child part turned around the cube's own origin.
        else part.children.push({ name: `mcedge_cube_${extra++}`, pivot: [-(c.origin[0] - o[0]), -(c.origin[1] - o[1]), c.origin[2] - o[2]], rot: turn(c.rotation), boxes: [boxOf(c, c.origin)], children: [] });
      } else if (child && typeof child === "object") part.children.push(group(child as Record<string, unknown>, o));
    }
    return part;
  };
  const parts: Part[] = [];
  const loose: Box[] = [];
  for (const node of (json.outliner ?? []) as unknown[]) {
    if (typeof node === "string") { const c = cubes.get(node); if (c) loose.push(boxOf(c, [0, 24, 0])); }
    else if (node && typeof node === "object") parts.push(group(node as Record<string, unknown>));
  }
  if (loose.length) parts.push({ name: "mcedge_loose", pivot: [0, 0, 0], rot: [0, 0, 0], boxes: loose, children: [] });
  const animations: Animation[] = [];
  for (const a of (json.animations ?? []) as Record<string, unknown>[]) {
    const channels: Channel[] = [];
    for (const [uuid, animator] of Object.entries((a.animators ?? {}) as Record<string, Record<string, unknown>>)) {
      const bone = ids.get(uuid) ?? String(animator.name);
      const byKind = new Map<number, Channel["keys"]>();
      for (const k of (animator.keyframes ?? []) as Record<string, unknown>[]) {
        const kind = ({ rotation: 0, position: 1, scale: 2 } as Record<string, number>)[String(k.channel)];
        if (kind === undefined) continue;
        const p = ((k.data_points ?? []) as Record<string, unknown>[])[0] ?? {};
        const raw = ["x", "y", "z"].map((axis) => {
          const n = Number(String(p[axis] ?? "0").trim() || "0");
          if (!Number.isFinite(n)) warnings.push(`${name}/${String(a.name)}: Molang "${String(p[axis])}" is not supported, 0 is used`);
          return Number.isFinite(n) ? n : 0;
        });
        const value: V3 = kind === 0 ? [rad(-raw[0]), rad(-raw[1]), rad(raw[2])] : kind === 1 ? [-raw[0], -raw[1], raw[2]] : [raw[0] - 1, raw[1] - 1, raw[2] - 1];
        const keys = byKind.get(kind) ?? byKind.set(kind, []).get(kind)!;
        keys.push({ time: num(k.time), value, interp: k.interpolation === "step" ? 2 : k.interpolation === "catmullrom" ? 1 : 0 });
      }
      for (const [kind, keys] of byKind) channels.push({ bone, kind: kind as 0 | 1 | 2, keys: keys.sort((x, y) => x.time - y.time) });
    }
    const loop = String(a.loop ?? "once");
    animations.push({ name: String(a.name ?? "animation"), length: num(a.length), mode: loop === "loop" ? "loop" : loop === "hold" ? "hold" : "once", channels });
  }
  return { name, texW: num(res.width, 64), texH: num(res.height, 64), parts, animations, warnings };
}

// ---- Loading

const cache = new Map<string, { stamp: string; model: EntityModel }>();

/** Animation exports among the project's models/*.java files (other than the model's own file). */
function externalAnimations(env: GenEnv, except: string, warnings: string[]): Animation[] {
  if (!existsSync(dir(env))) return [];
  return readdirSync(dir(env)).filter((n) => n.endsWith(".java") && n !== except).flatMap((n) => {
    const text = readFileSync(join(dir(env), n), "utf8");
    return /AnimationDefinition/.test(text) ? readJavaAnimations(text, warnings, n.slice(0, -5)) : [];
  });
}

/** One model file's animations, as the Resources Animations tab and MCP list them (KUYRUK 132). */
export interface AnimationSource { path: string; animations: { name: string; length: number; mode: Animation["mode"] }[]; warnings: string[] }

/** Animations in the project's models/ folder: Blockbench Java animation exports (any .java file) and .bbmodel animations. */
export function projectAnimations(projectDir: string): AnimationSource[] {
  const folder = join(projectDir, "models");
  if (!existsSync(folder)) return [];
  return readdirSync(folder).sort().flatMap((n) => {
    const warnings: string[] = [];
    let animations: Animation[] = [];
    try {
      const text = readFileSync(join(folder, n), "utf8");
      if (n.endsWith(".java") && /AnimationDefinition/.test(text)) animations = readJavaAnimations(text, warnings, n.slice(0, -5));
      else if (n.endsWith(".bbmodel")) animations = readBbmodel(JSON.parse(text) as Record<string, unknown>, n.slice(0, -8), warnings).animations;
    } catch (e) {
      warnings.push((e as Error).message);
    }
    return animations.length ? [{ path: `models/${n}`, animations: animations.map((a) => ({ name: a.name, length: a.length, mode: a.mode })), warnings }] : [];
  });
}

export function loadModel(env: GenEnv, name: string): EntityModel {
  const file = sourceFile(env, name)!;
  const text = readFileSync(file, "utf8");
  const others = existsSync(dir(env)) ? readdirSync(dir(env)).filter((n) => n.endsWith(".java")).map((n) => `${n}:${readFileSync(join(dir(env), n), "utf8").length}`).join("|") : "";
  const stamp = `${text}\u0000${others}`;
  const known = cache.get(file);
  if (known?.stamp === stamp) return known.model;
  const warnings: string[] = [];
  let model: EntityModel;
  if (file.endsWith(".bbmodel")) {
    model = { ...readBbmodel(JSON.parse(text) as Record<string, unknown>, name, warnings), className: `${pascal(name)}Model` };
  } else {
    const geometry = readJavaModel(text, name, warnings);
    model = { ...geometry, className: `${pascal(name)}Model`, animations: [...readJavaAnimations(text, warnings, name), ...externalAnimations(env, `${name}.java`, warnings)] };
  }
  // Animations only keep channels of bones this model has, like the game's safe baking.
  const bones = new Set(flatten(model.parts).map((p) => p.part.name));
  model.animations = model.animations.map((a) => ({ ...a, channels: a.channels.filter((c) => bones.has(c.bone)) }));
  cache.set(file, { stamp, model });
  return model;
}

/** Index of an animation: its full name ("Beast.WALK", "animation.beast.walk") or its last segment, any case. */
export function findAnimation(model: EntityModel, name: string): number {
  const short = (n: string) => n.split(".").pop()!.toLowerCase();
  const exact = model.animations.findIndex((a) => a.name === name);
  return exact >= 0 ? exact : model.animations.findIndex((a) => short(a.name) === short(name));
}

/** Bone names of a project model in BONE_NAMES order (parents before their children). */
export const boneNames = (env: GenEnv, name: string) => flatten(loadModel(env, name).parts).map((b) => b.part.name);

/**
 * How far a project model reaches from the entity's feet, in blocks: sideways (at any turn) and up. A bound, not the
 * exact size: the lengths of child pivots and box corners are added, so any part rotation stays inside. A vehicle's
 * culling box uses it (Q406).
 */
export function modelBounds(env: GenEnv, name: string): { radius: number; top: number } {
  if (!modelExists(env, name)) return { radius: 0, top: 0 };
  let radius = 0, top = 0;
  // Model space has Y down from 24 px above the feet.
  const walk = (parts: Part[], root: boolean, h: number, u: number) => {
    for (const p of parts) {
      const ph = root ? Math.hypot(p.pivot[0], p.pivot[2]) : h + Math.hypot(...p.pivot);
      const pu = root ? 24 - p.pivot[1] : u + Math.hypot(...p.pivot);
      for (const b of p.boxes) {
        for (const x of [b.at[0] - b.inflate, b.at[0] + b.size[0] + b.inflate]) {
          for (const y of [b.at[1] - b.inflate, b.at[1] + b.size[1] + b.inflate]) {
            for (const z of [b.at[2] - b.inflate, b.at[2] + b.size[2] + b.inflate]) {
              const corner = Math.hypot(x, y, z);
              radius = Math.max(radius, ph + corner);
              top = Math.max(top, pu + corner);
            }
          }
        }
      }
      walk(p.children, false, ph, pu);
    }
  };
  walk(loadModel(env, name).parts, true, 0, 0);
  return { radius: radius / 16, top: top / 16 };
}

function flatten(parts: Part[], parent?: Part, out: { part: Part; parent?: Part }[] = []) {
  for (const p of parts) { out.push({ part: p, parent }); flatten(p.children, p, out); }
  return out;
}

// ---- Writing Java

/** Numbers as text without their F, split so that each piece fits a Java string constant (65535 bytes). */
function textChunks(values: string[]): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < values.length; i += 2000) chunks.push(values.slice(i, i + 2000).join(" ").replaceAll("F", ""));
  return chunks;
}

const NUMBER_READERS = `    private static float[] floats(String... text) {
        String[] parts = String.join(" ", text).split(" ");
        float[] values = new float[parts.length];
        for (int i = 0; i < values.length; i++) values[i] = Float.parseFloat(parts[i]);
        return values;
    }

    private static int[] ints(String... text) {
        String[] parts = String.join(" ", text).split(" ");
        int[] values = new int[parts.length];
        for (int i = 0; i < values.length; i++) values[i] = Integer.parseInt(parts[i]);
        return values;
    }`;

/** The Java model class of a project model for this engine. */
export function modelSource(env: GenEnv, name: string): JavaSourceFile {
  const m = loadModel(env, name);
  const pkg = `${env.project.mod.package}.client.model`;
  const all = flatten(m.parts);
  // Generated names must be unique per parent for getChild; Blockbench names already are.
  const A = animatorClass(env);
  // Java allows 64 KB of code to a method, and all these fields are set in one, and 65535 constants to a class (Q530). An
  // array element takes about 8 bytes of code: past the limit the numbers are text, each animation in a method of its own.
  const large = m.animations.flatMap((a) => a.channels).reduce((bytes, c) => bytes + 40 * (c.keys.length + 1), 0) > 48_000;
  const numbers = (type: "float" | "int", values: string[]) => (large && values.length
    ? `${type}s(${textChunks(values).map((t) => `"${t}"`).join(", ")})` : `new ${type}[] {${values.join(", ")}}`);
  const anims = m.animations.map((a, i) => {
    const channels = a.channels.map((c) => {
      const bone = all.findIndex((b) => b.part.name === c.bone);
      return `new ${A}.Channel(${bone}, ${c.kind}, ${numbers("float", c.keys.map((k) => f(k.time)))}, ${numbers("float", c.keys.flatMap((k) => k.value.map(f)))}, ${numbers("int", c.keys.map((k) => String(k.interp)))})`;
    });
    const doc = `    /** ${a.name.replace(/\*\//g, "")} */\n    public static final ${A}.Animation ANIMATION_${i} = `;
    const value = (indent: string) => `new ${A}.Animation(${f(a.length)}, ${a.mode === "loop"}, ${a.mode === "hold"}, new ${A}.Channel[] {${channels.length ? `\n            ${channels.join(",\n            ")}\n${indent}` : ""}});`;
    return large ? `${doc}animation${i}();\n\n    private static ${A}.Animation animation${i}() {\n        return ${value("        ")}\n    }` : `${doc}${value("    ")}`;
  });
  if (large) anims.push(NUMBER_READERS);
  const table = `    /** Animations of this model, in source order. */\n    public static final ${A}.Animation[] ANIMATIONS = {${m.animations.map((_, i) => `ANIMATION_${i}`).join(", ")}};`;
  const boxArgs = (b: Box) => [...b.at, ...b.size].map(f).join(", ");
  // Per-face UV (Q408): written for each cube that has it on engines whose model parts can take it; 1.16.5's cannot.
  const faceUvCalls = all.flatMap(({ part }, i) => part.boxes.flatMap((b, cube) => (b.faces
    ? [`${A}.faceUv(this.bones[${i}], ${cube}, new float[] {${b.faces.flatMap((face) => face ?? Array(8).fill(NaN)).map((n) => (Number.isNaN(n) ? "Float.NaN" : f(n))).join(", ")}}, ${m.texW}.0F, ${m.texH}.0F);`] : [])));
  if (faceUvCalls.length && env.mc === "1.16.5") {
    const text = `models/${name}.bbmodel: ${faceUvCalls.length} cube${faceUvCalls.length === 1 ? "" : "s"} use per-face UV, which Minecraft 1.16.5 model parts cannot take; they are drawn with their box UV (offset), so the texture may not fit. Use box UV in Blockbench for this engine`;
    if (!procedureBuild(env).warnings.includes(text)) procedureBuild(env).warnings.push(text);
  }
  let code: string;
  if (env.mc === "1.16.5") {
    const R = "net.minecraft.client.renderer.model.ModelRenderer";
    const lines: string[] = [`this.texWidth = ${m.texW};`, `this.texHeight = ${m.texH};`];
    all.forEach(({ part, parent }, i) => {
      lines.push(`this.bones[${i}] = new ${R}(this);`, `this.bones[${i}].setPos(${part.pivot.map(f).join(", ")});`);
      if (part.rot.some((x) => x !== 0)) lines.push(`this.bones[${i}].xRot = ${f(part.rot[0])};`, `this.bones[${i}].yRot = ${f(part.rot[1])};`, `this.bones[${i}].zRot = ${f(part.rot[2])};`);
      if (parent) lines.push(`this.bones[${all.findIndex((b) => b.part === parent)}].addChild(this.bones[${i}]);`);
      for (const b of part.boxes) lines.push(`this.bones[${i}].texOffs(${b.uv[0]}, ${b.uv[1]}).addBox(${boxArgs(b)}, ${f(b.inflate)}, ${b.mirror});`);
    });
    const roots = all.map((b, i) => (b.parent ? -1 : i)).filter((i) => i >= 0);
    code = `package ${pkg};

/** Generated by MCEdge from models/${name}. */
public class ${m.className}<T extends net.minecraft.entity.Entity> extends net.minecraft.client.renderer.entity.model.EntityModel<T> {
    public static final String[] BONE_NAMES = {${all.map((b) => jstr(b.part.name)).join(", ")}};
    public final ${R}[] bones = new ${R}[${all.length}];
    protected final float[][] rest;

${anims.join("\n\n")}

${table}

    public ${m.className}() {
${lines.map((l) => `        ${l}`).join("\n")}
        this.rest = ${A}.capture(this.bones);
    }

    /** Puts every bone back in its modelled pose before animations add to it. */
    public void resetBones() {
        ${A}.restore(this.bones, this.rest);
    }

    @Override
    public void setupAnim(T entity, float limbSwing, float limbSwingAmount, float ageInTicks, float netHeadYaw, float headPitch) {
        this.resetBones();
    }

    @Override
    public void renderToBuffer(com.mojang.blaze3d.matrix.MatrixStack pose, com.mojang.blaze3d.vertex.IVertexBuilder buffer, int light, int overlay, float red, float green, float blue, float alpha) {
${roots.map((i) => `        this.bones[${i}].render(pose, buffer, light, overlay, red, green, blue, alpha);`).join("\n")}
    }
}
`;
  } else {
    const P = "net.minecraft.client.model.geom.ModelPart";
    const B = "net.minecraft.client.model.geom.builders";
    const S = "net.minecraft.client.renderer.entity.state.LivingEntityRenderState";
    const defs: string[] = [`${B}.MeshDefinition mesh = new ${B}.MeshDefinition();`, `${B}.PartDefinition root = mesh.getRoot();`];
    all.forEach(({ part, parent }, i) => {
      const cubes = part.boxes.map((b) => `.texOffs(${b.uv[0]}, ${b.uv[1]})${b.mirror ? ".mirror()" : ""}.addBox(${boxArgs(b)}, new ${B}.CubeDeformation(${f(b.inflate)}))${b.mirror ? ".mirror(false)" : ""}`).join("");
      defs.push(`${B}.PartDefinition p${i} = ${parent ? `p${all.findIndex((b) => b.part === parent)}` : "root"}.addOrReplaceChild(${jstr(part.name)}, ${B}.CubeListBuilder.create()${cubes}, net.minecraft.client.model.geom.PartPose.offsetAndRotation(${[...part.pivot, ...part.rot].map(f).join(", ")}));`);
    });
    const paths = all.map(({ part, parent }) => {
      const chainNames = [part.name];
      let up = parent;
      while (up) { chainNames.unshift(up.name); const u = up; up = all.find((b) => b.part === u)?.parent; }
      return `root${chainNames.map((n) => `.getChild(${jstr(n)})`).join("")}`;
    });
    // Before 1.21.2 models are typed with the entity and draw their root part themselves.
    const old = env.mc === "1.21.1";
    code = `package ${pkg};

/** Generated by MCEdge from models/${name}. */
public class ${m.className}${old ? "<T extends net.minecraft.world.entity.Entity>" : ""} extends net.minecraft.client.model.EntityModel<${old ? "T" : S}> {
    public static final net.minecraft.client.model.geom.ModelLayerLocation LAYER_LOCATION = new net.minecraft.client.model.geom.ModelLayerLocation(${idExpr(env, `${env.modId}:${name.toLowerCase()}`)}, "main");
    public static final String[] BONE_NAMES = {${all.map((b) => jstr(b.part.name)).join(", ")}};
    public final ${P}[] bones;${old ? `\n    private final ${P} root;` : ""}
    protected final float[][] rest;

${anims.join("\n\n")}

${table}

    public ${m.className}(${P} root) {
        ${old ? "this.root = root;" : "super(root);"}
        this.bones = new ${P}[] {${paths.join(", ")}};${faceUvCalls.map((c) => `
        ${c}`).join("")}
        this.rest = ${A}.capture(this.bones);
    }

    public static ${B}.LayerDefinition createBodyLayer() {
${defs.map((l) => `        ${l}`).join("\n")}
        return ${B}.LayerDefinition.create(mesh, ${m.texW}, ${m.texH});
    }

    /** Puts every bone back in its modelled pose before animations add to it. */
    public void resetBones() {
        ${A}.restore(this.bones, this.rest);
    }

${old ? `    @Override
    public void setupAnim(T entity, float limbSwing, float limbSwingAmount, float ageInTicks, float netHeadYaw, float headPitch) {
        this.resetBones();
    }

    @Override
    public void renderToBuffer(com.mojang.blaze3d.vertex.PoseStack pose, com.mojang.blaze3d.vertex.VertexConsumer buffer, int light, int overlay, int color) {
        this.root.render(pose, buffer, light, overlay, color);
    }` : `    @Override
    public void setupAnim(${S} state) {
        super.setupAnim(state);
        this.resetBones();
    }`}
}
`;
  }
  return { path: `${pkg.replaceAll(".", "/")}/${m.className}.java`, code };
}

/**
 * Project models every generated element uses (living entity models and layers, projectile models, worn armor). Their Java
 * classes, the animator and the layer registration are written once, by the first of these types that has elements.
 */
export function usedModels(env: GenEnv): string[] {
  const names: string[] = [];
  for (const e of env.generated.living_entity ?? []) {
    names.push(String(e.mobModelName ?? ""));
    for (const row of Array.isArray(e.modelLayers) ? (e.modelLayers as Record<string, unknown>[]) : []) names.push(String(row.model ?? ""));
  }
  for (const p of env.generated.projectile ?? []) names.push(String(p.entityModel ?? ""));
  // Custom worn armor models of enabled pieces.
  for (const a of env.generated.armor ?? []) {
    for (const piece of ["helmet", "body", "leggings", "boots"]) if (a[`enable${piece[0].toUpperCase()}${piece.slice(1)}`] === true) names.push(String(a[`${piece}ModelName`] ?? ""));
  }
  // Block entity and item renderers of Java models.
  names.push(...javaModelNames(env));
  return [...new Set(names.filter((n) => modelExists(env, n)))];
}
/** Type module that writes the model classes; "models" (javaModels.ts) when no entity or armor type is generated. */
export const modelsOwner = (env: GenEnv) => ["living_entity", "projectile", "armor"].find((t) => (env.generated[t] ?? []).length) ?? "models";

/** Sources and client registration of every used project model, for the owning type module. */
export function modelOutputs(env: GenEnv, typeId: string): { sources: JavaSourceFile[]; clientInit: string[] } {
  const models = modelsOwner(env) === typeId ? usedModels(env) : [];
  if (!models.length) return { sources: [], clientInit: [] };
  return { sources: [animatorSource(env), ...models.map((m) => modelSource(env, m))], clientInit: [layerRegistration(env, models)].filter(Boolean) };
}

/** Client statement registering the layer definitions of project models (modern engines). */
export function layerRegistration(env: GenEnv, names: string[]): string {
  if (env.mc === "1.16.5" || !names.length) return "";
  if (env.loader === "neoforge") {
    return `modBus.addListener(net.neoforged.neoforge.client.event.EntityRenderersEvent.RegisterLayerDefinitions.class, event -> {
${names.map((n) => `            event.registerLayerDefinition(${modelClass(env, n)}.LAYER_LOCATION, ${modelClass(env, n)}::createBodyLayer);`).join("\n")}
        });`;
  }
  const api = env.mc === "26.3" ? "net.fabricmc.fabric.api.client.rendering.v1.ModelLayerRegistry" : "net.fabricmc.fabric.api.client.rendering.v1.EntityModelLayerRegistry";
  return names.map((n) => `${api}.registerModelLayer(${modelClass(env, n)}.LAYER_LOCATION, ${modelClass(env, n)}::createBodyLayer);`).join("\n        ");
}

/**
 * Animator method giving one cube of a model part the per-face UV of a .bbmodel (Q408). The baked part keeps its cubes
 * private, so ModelPart.visit hands them out (the part's own cubes have an empty path); each face is a polygon whose
 * normal names it (model space: north is -z, the Blockbench model is turned half a turn around Z) and whose four vertices
 * take the UV of the corner they sit in, found from their place around the face's centre.
 */
function faceUvHelper(env: GenEnv): string {
  // Fields on 1.21.1 (opened by the mod's access transformer), records later.
  const call = env.mc === "1.21.1" ? "" : "()";
  const at = (axis: "x" | "y" | "z") => (env.mc === "26.3" ? `vertex.${axis}()` : `vertex.pos${call}.${axis}()`);
  const normal = (axis: "x" | "y" | "z") => `polygon.normal${call}.${axis}()`;
  return `
    /**
     * Gives one cube of a part Blockbench's per-face UV: uv holds six faces (north, east, south, west, up, down) of eight
     * pixel coordinates (top-left, top-right, bottom-right, bottom-left corner as seen from outside); a NaN face keeps
     * the box layout.
     */
    public static void faceUv(net.minecraft.client.model.geom.ModelPart part, int cube, float[] uv, float texW, float texH) {
        part.visit(new com.mojang.blaze3d.vertex.PoseStack(), (pose, path, index, box) -> {
            if (!path.isEmpty() || index != cube) return;
            for (net.minecraft.client.model.geom.ModelPart.Polygon polygon : box.polygons) {
                int face = ${normal("z")} < -0.5F ? 0 : ${normal("z")} > 0.5F ? 2 : ${normal("x")} < -0.5F ? 1 : ${normal("x")} > 0.5F ? 3 : ${normal("y")} < -0.5F ? 4 : 5;
                if (Float.isNaN(uv[face * 8])) continue;
                net.minecraft.client.model.geom.ModelPart.Vertex[] vertices = polygon.vertices${call};
                float cx = 0.0F, cy = 0.0F, cz = 0.0F;
                for (net.minecraft.client.model.geom.ModelPart.Vertex vertex : vertices) {
                    cx += ${at("x")} / vertices.length;
                    cy += ${at("y")} / vertices.length;
                    cz += ${at("z")} / vertices.length;
                }
                for (int i = 0; i < vertices.length; i++) {
                    net.minecraft.client.model.geom.ModelPart.Vertex vertex = vertices[i];
                    // Blockbench's axes: x and y are the model's turned over.
                    float sx = cx - ${at("x")};
                    float sy = cy - ${at("y")};
                    float sz = ${at("z")} - cz;
                    boolean right;
                    boolean top = sy > 0.0F;
                    switch (face) {
                        case 0 -> right = sx < 0.0F;
                        case 1 -> right = sz < 0.0F;
                        case 2 -> right = sx > 0.0F;
                        case 3 -> right = sz > 0.0F;
                        case 4 -> { right = sx > 0.0F; top = sz < 0.0F; }
                        default -> { right = sx > 0.0F; top = sz > 0.0F; }
                    }
                    int corner = top ? (right ? 1 : 0) : (right ? 2 : 3);
                    vertices[i] = vertex.remap(uv[face * 8 + corner * 2] / texW, uv[face * 8 + corner * 2 + 1] / texH);
                }
            }
        });
    }
`;
}

/**
 * <Mod>Animator: samples keyframes (linear, Catmull-Rom, step) and adds them to model parts, with the game's
 * keyframe animation rules. Scale channels need part scales, which 1.16.5 parts do not have.
 */
export function animatorSource(env: GenEnv): JavaSourceFile {
  const cls = animatorClass(env);
  const pkg = cls.slice(0, cls.lastIndexOf("."));
  const name = cls.slice(cls.lastIndexOf(".") + 1);
  const legacy = env.mc === "1.16.5";
  const P = legacy ? "net.minecraft.client.renderer.model.ModelRenderer" : "net.minecraft.client.model.geom.ModelPart";
  const code = `package ${pkg};

/** Generated by MCEdge: plays keyframe animations on model parts. */
public final class ${name} {
    private ${name}() {}

    /** Keyframes of one bone: kind 0 rotation (radians), 1 position, 2 scale offset; x, y, z per key. */
    public static final class Channel {
        final int bone;
        final int kind;
        final float[] times;
        final float[] values;
        final int[] interpolations;

        public Channel(int bone, int kind, float[] times, float[] values, int[] interpolations) {
            this.bone = bone;
            this.kind = kind;
            this.times = times;
            this.values = values;
            this.interpolations = interpolations;
        }
    }

    public static final class Animation {
        public final float length;
        public final boolean loop;
        public final boolean hold;
        final Channel[] channels;

        public Animation(float length, boolean loop, boolean hold, Channel[] channels) {
            this.length = length;
            this.loop = loop;
            this.hold = hold;
            this.channels = channels;
        }
    }

    public static float[][] capture(${P}[] parts) {
        float[][] rest = new float[parts.length][];
        for (int i = 0; i < parts.length; i++) {
            ${P} p = parts[i];
            rest[i] = new float[] {p.x, p.y, p.z, p.xRot, p.yRot, p.zRot};
        }
        return rest;
    }

    public static void restore(${P}[] parts, float[][] rest) {
        for (int i = 0; i < parts.length; i++) {
            ${P} p = parts[i];
            float[] r = rest[i];
            p.x = r[0];
            p.y = r[1];
            p.z = r[2];
            p.xRot = r[3];
            p.yRot = r[4];
            p.zRot = r[5];${legacy ? "" : "\n            p.xScale = 1.0F;\n            p.yScale = 1.0F;\n            p.zScale = 1.0F;"}
        }
    }

${legacy ? "" : faceUvHelper(env)}
    /** Adds the animation's pose at \`seconds\`, scaled by \`weight\`, to the parts. */
    public static void apply(${P}[] parts, Animation animation, float seconds, float weight) {
        if (seconds < 0.0F) return;
        float t = seconds;
        if (animation.loop) t = animation.length > 0.0F ? seconds % animation.length : 0.0F;
        else if (t > animation.length) {
            if (!animation.hold) return;
            t = animation.length;
        }
        float[] v = new float[3];
        for (Channel c : animation.channels) {
            if (c.bone < 0 || c.bone >= parts.length || c.times.length == 0) continue;
            sample(c, t, v);
            ${P} p = parts[c.bone];
            if (c.kind == 0) {
                p.xRot += v[0] * weight;
                p.yRot += v[1] * weight;
                p.zRot += v[2] * weight;
            } else if (c.kind == 1) {
                p.x += v[0] * weight;
                p.y += v[1] * weight;
                p.z += v[2] * weight;
            }${legacy ? "" : ` else {
                p.xScale += v[0] * weight;
                p.yScale += v[1] * weight;
                p.zScale += v[2] * weight;
            }`}
        }
    }

    /**
     * Brings the parts \`weight\` of the way to the animation (Q517). \`over\`: from the pose they have to the modelled
     * pose plus the animation, only for what it moves, so a bone it leaves out goes on with what it did; else the
     * animation is added. While \`next\` comes in (\`gone\` of the way) over this one, what \`next\` does not move leaves with it.
     */
    public static void layer(${P}[] parts, float[][] rest, Animation animation, float seconds, float weight, boolean over, Animation next, float gone) {
        float t = animation.loop ? (animation.length > 0.0F ? seconds % animation.length : 0.0F) : Math.min(seconds, animation.length);
        float[] v = new float[3];
        for (Channel c : animation.channels) {
            if (c.bone < 0 || c.bone >= parts.length || c.times.length == 0) continue;
            float w = next != null && moves(next, c) ? weight : weight * (1.0F - gone);
            if (w <= 0.0F) continue;
            sample(c, t, v);
            ${P} p = parts[c.bone];
            float[] r = rest[c.bone];
            if (c.kind == 0) {
                p.xRot += over ? turn(r[3] + v[0] - p.xRot, w) : v[0] * w;
                p.yRot += over ? turn(r[4] + v[1] - p.yRot, w) : v[1] * w;
                p.zRot += over ? turn(r[5] + v[2] - p.zRot, w) : v[2] * w;
            } else if (c.kind == 1) {
                p.x += (over ? r[0] + v[0] - p.x : v[0]) * w;
                p.y += (over ? r[1] + v[1] - p.y : v[1]) * w;
                p.z += (over ? r[2] + v[2] - p.z : v[2]) * w;
            }${legacy ? "" : ` else {
                p.xScale += (over ? 1.0F + v[0] - p.xScale : v[0]) * w;
                p.yScale += (over ? 1.0F + v[1] - p.yScale : v[1]) * w;
                p.zScale += (over ? 1.0F + v[2] - p.zScale : v[2]) * w;
            }`}
        }
    }

    /** Part of a turn, the short way round while it is not complete (a spin that ended does not unwind). */
    private static float turn(float angle, float w) {
        return w >= 1.0F ? angle : (float) Math.IEEEremainder(angle, 2.0D * Math.PI) * w;
    }

    private static boolean moves(Animation animation, Channel c) {
        for (Channel other : animation.channels) if (other.bone == c.bone && other.kind == c.kind && other.times.length > 0) return true;
        return false;
    }

    /** Between two weights at a part of a tick, starting and ending softly. */
    public static float blend(float from, float to, float part) {
        float t = from + (to - from) * part;
        return t * t * (3.0F - 2.0F * t);
    }

    private static void sample(Channel c, float t, float[] out) {
        int n = c.times.length;
        int i = 0;
        while (i + 1 < n && c.times[i + 1] <= t) i++;
        int j = Math.min(n - 1, i + 1);
        float alpha = j != i && c.times[j] > c.times[i] ? Math.max(0.0F, Math.min(1.0F, (t - c.times[i]) / (c.times[j] - c.times[i]))) : 0.0F;
        int mode = c.interpolations[j];
        for (int axis = 0; axis < 3; axis++) {
            float a = c.values[i * 3 + axis];
            float b = c.values[j * 3 + axis];
            if (mode == 2) out[axis] = alpha >= 1.0F ? b : a;
            else if (mode == 1) {
                float p0 = c.values[Math.max(0, i - 1) * 3 + axis];
                float p3 = c.values[Math.min(n - 1, j + 1) * 3 + axis];
                float t2 = alpha * alpha;
                float t3 = t2 * alpha;
                out[axis] = 0.5F * (2.0F * a + (b - p0) * alpha + (2.0F * p0 - 5.0F * a + 4.0F * b - p3) * t2 + (3.0F * a - p0 - 3.0F * b + p3) * t3);
            } else out[axis] = a + (b - a) * alpha;
        }
    }
}
`;
  return { path: `${pkg.replaceAll(".", "/")}/${name}.java`, code };
}
