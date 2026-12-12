import { OWN_CHECKED_KINDS, checkIssue, type Element, type FieldIssue, type ValidationContext } from "../elements/model.ts";
import { BLOCKS_BY_ID } from "../procedures/blocks/index.ts";
import { walkNodes, type ProcedureIR } from "../procedures/model.ts";
import { PROGRAM_REGISTRIES } from "./references.ts";
import { registryClaims, type RegistryClaim } from "./registryIds.ts";
import type { ModProject } from "./types.ts";

/**
 * Q399: references that point at something the project does not have. The checks of element fields live in
 * src/elements/model.ts (they see which fields are shown); this file holds what they need from the whole project, and the
 * references inside procedure programs, which no field check reaches: a call to a procedure, a GUI to open, an item or
 * sound id, a translation key. `find_broken_references` (src/mcp/references.ts) lists the result.
 */

/** Registry a kind's derived ids (a bucket, a spawn egg, a block's item) are claimed in. */
const CLAIM_REGISTRY: Record<string, RegistryClaim["registry"]> = { item: "item", block: "block", entity: "entity_type", fluid: "fluid" };

/** Program registries (besides the registry kinds) whose ids only this mod's elements provide. */
const OWN_PROGRAM_REGISTRIES = ["fluid", "gui", "bubble_element", "hologram_element", "toast_element", "radial_menu_element"];

/** The ids this mod provides for a registry kind or program registry: its elements' ids and the ids generators derive from them. */
export function ownIdLookup(elements: Record<string, Element[]>): (kind: string) => ReadonlySet<string> {
  const cache = new Map<string, Set<string>>();
  const claims = Object.entries(elements).flatMap(([typeId, list]) => list.flatMap((e) => registryClaims(typeId, e)));
  return (kind) => {
    let ids = cache.get(kind);
    if (!ids) {
      ids = new Set((PROGRAM_REGISTRIES[kind] ?? []).flatMap((t) => (elements[t] ?? []).map((e) => e.id)));
      for (const c of claims) if (c.registry === CLAIM_REGISTRY[kind]) ids.add(c.id);
      cache.set(kind, ids);
    }
    return ids;
  };
}

const isProgram = (value: unknown): value is ProcedureIR =>
  !!value && typeof value === "object" && !Array.isArray(value) && (value as ProcedureIR).format === 1 && Array.isArray((value as ProcedureIR).stacks);

/** Every program of an element, wherever it sits, with its place ("program", "components[2].program"). */
function programsOf(element: Element): { program: ProcedureIR; path: string }[] {
  const found: { program: ProcedureIR; path: string }[] = [];
  const visit = (value: unknown, path: string) => {
    if (isProgram(value)) found.push({ program: value, path });
    else if (Array.isArray(value)) value.forEach((v, i) => visit(v, `${path}[${i}]`));
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) visit(v, `${path}.${k}`);
  };
  for (const [key, value] of Object.entries(element)) if (key !== "id") visit(value, key);
  return found;
}

/** Blocks whose literal `key` input is a translation key. */
const TRANSLATION_KEY_BLOCKS = ["text_translate", "player_message_translated"];

/**
 * A key of this mod (one of its dot-separated parts is the mod id) that no language file holds and no element could have
 * created: "item.mymod.ruby" is the name of the element ruby, "gui.mymod.shop.title" a text the GUI shop writes, but
 * "mymod.ghost.title" names nothing. Keys of other mods and the game are not checked.
 */
function missingKey(key: string, modId: string, typed: ReadonlySet<string>, ownIds: ReadonlySet<string>): boolean {
  if (typed.has(key)) return false;
  const parts = key.split(".");
  const at = parts.indexOf(modId);
  if (at < 0) return false;
  return !parts.slice(at + 1).some((part) => ownIds.has(part));
}

/** Problems for references inside programs: procedures, ids, sound events and translation keys that the project does not have. */
export function programReferenceIssues(project: Pick<ModProject, "mod" | "elements" | "localization">, own: NonNullable<ValidationContext["own"]>, procedureIds: ReadonlySet<string>): FieldIssue[] {
  const issues: FieldIssue[] = [];
  const typed = new Set(Object.values(project.localization).flatMap(Object.keys));
  const everyId = new Set(Object.values(project.elements).flatMap((list) => list.map((e) => e.id)));
  for (const [typeId, list] of Object.entries(project.elements)) {
    for (const element of list) {
      for (const { program, path: base } of programsOf(element)) {
        for (const { node, path } of walkNodes(program)) {
          const at = `${typeId}/${element.id}.${base}.${path}`;
          const def = BLOCKS_BY_ID.get(node.block);
          for (const field of def?.fields ?? []) {
            const value = node.fields?.[field.name];
            if (typeof value !== "string" || !value) continue;
            if (field.kind === "procedure") {
              if (!procedureIds.has(value)) issues.push(checkIssue(`${at}.fields.${field.name}`, "unknownProcedure", { value }));
              continue;
            }
            if (field.kind !== "id" || !field.registry || value.startsWith("#")) continue;
            const id = value.includes(":") ? (value.startsWith(`${project.mod.id}:`) ? value.slice(project.mod.id.length + 1) : "") : value;
            if (!/^[a-z0-9_]+$/.test(id)) continue;
            if (field.registry === "sound") {
              if (!own.soundEvents.has(id)) issues.push(checkIssue(`${at}.fields.${field.name}`, "soundMissing", { value }));
            } else if ((OWN_CHECKED_KINDS.includes(field.registry) || OWN_PROGRAM_REGISTRIES.includes(field.registry)) && !own.ids(field.registry).has(id)) {
              issues.push(checkIssue(`${at}.fields.${field.name}`, "unknownRef", { kind: field.registry, value }));
            }
          }
          const key = TRANSLATION_KEY_BLOCKS.includes(node.block) ? node.inputs?.key : undefined;
          if (typeof key === "string" && key && missingKey(key, project.mod.id, typed, everyId)) issues.push(checkIssue(`${at}.inputs.key`, "translationKeyMissing", { value: key }));
        }
      }
    }
  }
  return issues;
}
