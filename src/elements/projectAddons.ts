import { walkNodes, type ProcedureIR } from "../procedures/model.ts";
import { defaultValue, typeFields, visibility, type Element, type ElementType, type FieldDef } from "./model.ts";

/**
 * Project add-ons (Q454, docs/addons.md): optional feature packs a project turns on in its settings (`mod.addons`). An
 * add-on owns element types, fields on existing types and procedure blocks; a project without it does not see them in
 * the editor, validation rejects what uses them, and the generator leaves such elements out. Not to be confused with
 * the app add-ons of src/addons/ (separate programs installed per computer, e.g. the texture generator).
 * No file system access here: the editor, the generator and the MCP server share it (the loader is builtinAddons.ts).
 */

/** Fields an add-on puts into a group of an existing element type, after the field `after` (at the group's end without it). */
export interface AddonFields {
  type: string;
  page: string;
  group: string;
  after?: string;
  fields: FieldDef[];
}

/** An add-on's manifest (config/project-addons/<id>.json for the add-ons that ship with MCEdge). */
export interface ProjectAddonDef {
  id: string;
  name: string;
  author: string;
  /** Semver of the add-on itself. */
  version: string;
  description: string;
  /** Turkish texts. */
  tr?: { name: string; description: string; features?: string[] };
  /** What it brings, one line each. */
  features?: string[];
  homepage?: string;
  /** SPDX identifier. */
  license?: string;
  /** Date of this version, YYYY-MM-DD. */
  updated?: string;
  /** Engine ids (loader and Minecraft version) the add-on supports. */
  engines: string[];
  /** Element types in element-types/ the add-on owns. */
  types?: string[];
  /** Fields it adds to existing element types. */
  fields?: AddonFields[];
  /** Procedure block ids (src/procedures/blocks) it owns. */
  blocks?: string[];
}

/** What the app and agents see of an add-on: texts in a language and what it contributes, by id. */
export interface ProjectAddonInfo {
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
  features: string[];
  engines: string[];
  types: string[];
  /** Field keys by element type id. */
  fields: Record<string, string[]>;
  blocks: string[];
}

export function addonInfo(def: ProjectAddonDef, language = "en"): ProjectAddonInfo {
  const tr = language.startsWith("tr") ? def.tr : undefined;
  const fields: Record<string, string[]> = {};
  for (const part of def.fields ?? []) (fields[part.type] ??= []).push(...part.fields.map((f) => f.key));
  return {
    id: def.id, name: tr?.name ?? def.name, author: def.author, version: def.version, description: tr?.description ?? def.description, features: tr?.features ?? def.features ?? [],
    engines: def.engines, types: def.types ?? [], fields, blocks: def.blocks ?? [],
  };
}

/** The add-ons a project has turned on. */
export const enabledAddons = (mod: { addons?: readonly string[] }): ReadonlySet<string> => new Set(mod.addons ?? []);

/** Something of an element that belongs to an add-on: a field set away from its default, a procedure block, or the element's type. */
export interface AddonUse {
  addon: string;
  /** "car.vehicle", "program.stacks[0].blocks[1]", or "" for the element's type. */
  path: string;
}

const isProgram = (value: unknown): value is ProcedureIR =>
  !!value && typeof value === "object" && !Array.isArray(value) && (value as ProcedureIR).format === 1 && Array.isArray((value as ProcedureIR).stacks);

/**
 * What an element uses of the given add-ons. A field counts while it is shown (its showIf holds, so a vehicle field of a mob
 * that is not a vehicle does not) and differs from its default; a block counts in any program of the element.
 */
export function elementAddonUses(type: ElementType, element: Element, addons: readonly ProjectAddonInfo[]): AddonUse[] {
  const uses: AddonUse[] = [];
  const owner = new Map<string, string>();
  for (const addon of addons) {
    if (addon.types.includes(type.id)) uses.push({ addon: addon.id, path: "" });
    for (const block of addon.blocks) owner.set(block, addon.id);
  }
  const fields = typeFields(type);
  const shown = visibility({ fields, values: element });
  for (const field of fields) {
    const addon = field.addon && addons.find((a) => a.id === field.addon);
    if (addon && shown(field.key) && JSON.stringify(element[field.key]) !== JSON.stringify(defaultValue(field))) uses.push({ addon: addon.id, path: field.key });
  }
  if (owner.size) {
    const visit = (value: unknown, path: string) => {
      if (isProgram(value)) {
        for (const { node, path: at } of walkNodes(value)) if (owner.has(node.block)) uses.push({ addon: owner.get(node.block)!, path: `${path}.${at}` });
      } else if (Array.isArray(value)) value.forEach((v, i) => visit(v, `${path}[${i}]`));
      else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) visit(v, `${path}.${k}`);
    };
    for (const [key, value] of Object.entries(element)) if (key !== "id") visit(value, key);
  }
  return uses;
}

/** Uses of the given add-ons across a project's elements, as "<type>/<id>[.<path>]". */
export function projectAddonUses(elements: Record<string, Element[]>, typeOf: (id: string) => ElementType | undefined, addons: readonly ProjectAddonInfo[]): { addon: string; path: string }[] {
  return Object.entries(elements).flatMap(([typeId, list]) => {
    const type = typeOf(typeId);
    return type ? list.flatMap((e) => elementAddonUses(type, e, addons).map((u) => ({ addon: u.addon, path: `${typeId}/${e.id}${u.path ? `.${u.path}` : ""}` }))) : [];
  });
}

/** The add-ons that are known but not turned on in a project. */
export const disabledAddons = (all: readonly ProjectAddonInfo[], mod: { addons?: readonly string[] }): ProjectAddonInfo[] => {
  const on = enabledAddons(mod);
  return all.filter((a) => !on.has(a.id));
};

/** Whether a procedure block belongs to an add-on the project has not turned on (the editor hides it). */
export function blockHidden(all: readonly ProjectAddonInfo[], mod: { addons?: readonly string[] }): (blockId: string) => boolean {
  const hidden = new Set(disabledAddons(all, mod).flatMap((a) => a.blocks));
  return (blockId) => hidden.has(blockId);
}

/** Whether an element type belongs to an add-on the project has not turned on (New element hides it). */
export function typeHidden(all: readonly ProjectAddonInfo[], mod: { addons?: readonly string[] }): (typeId: string) => boolean {
  const hidden = new Set(disabledAddons(all, mod).flatMap((a) => a.types));
  return (typeId) => hidden.has(typeId);
}
