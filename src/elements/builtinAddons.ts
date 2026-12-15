import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../paths.ts";
import { userDataDir } from "../userData.ts";
import type { ElementType } from "./model.ts";
import type { ProjectAddonDef } from "./projectAddons.ts";

/**
 * The project add-ons that ship with MCEdge (Q454): one manifest each in config/project-addons/<id>.json. Their generator
 * code stays in the core (src/generator); the manifest says what of it the add-on owns. Add-ons installed from the catalog
 * (Q455, src/ir/addonCatalog.ts) are the second source: <userData>/project-addons/<id>/addon.json.
 */
export const BUILTIN_ADDONS_DIR = join(ROOT, "config", "project-addons");

/** Where catalog add-ons are installed, one folder each (read when needed: tests set MCEDGE_USER_DATA). */
export const installedAddonsDir = () => join(userDataDir(), "project-addons");

/** Why a manifest cannot be used, or undefined; `id` is what its file or folder name says it is. */
export function manifestProblem(def: ProjectAddonDef, id: string): string | undefined {
  if (def.id !== id) return `id "${def.id}" does not match "${id}"`;
  if (!def.name || !def.version || !Array.isArray(def.engines)) return "name, version and engines are required";
  return undefined;
}

let cached: { addons: ProjectAddonDef[]; problems: string[] } | undefined;

export function loadBuiltinAddons(dir: string = BUILTIN_ADDONS_DIR): { addons: ProjectAddonDef[]; problems: string[] } {
  if (dir === BUILTIN_ADDONS_DIR && cached) return cached;
  const result = readManifests(existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(".json")).sort().map((name) => [name.slice(0, -5), join(dir, name)]) : []);
  if (dir === BUILTIN_ADDONS_DIR) cached = result;
  return result;
}

/** The add-ons installed from the catalog; one whose id a built-in add-on has is left out. */
export function loadInstalledAddons(dir: string = installedAddonsDir()): { addons: ProjectAddonDef[]; problems: string[] } {
  const folders = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "addon.json"))).map((d) => d.name).sort() : [];
  const result = readManifests(folders.map((id) => [id, join(dir, id, "addon.json")]));
  const builtin = new Set(loadBuiltinAddons().addons.map((a) => a.id));
  for (const def of result.addons.filter((a) => builtin.has(a.id))) result.problems.push(`add-on ${def.id}: a built-in add-on has this id; the installed one is left out`);
  return { addons: result.addons.filter((a) => !builtin.has(a.id)), problems: result.problems };
}

let all: { addons: ProjectAddonDef[]; problems: string[] } | undefined;

/** Every project add-on of this MCEdge: the built-in ones, then the installed ones. Cached until forgetProjectAddons(). */
export function loadProjectAddons(): { addons: ProjectAddonDef[]; problems: string[] } {
  if (!all) {
    const builtin = loadBuiltinAddons();
    const installed = loadInstalledAddons();
    all = { addons: [...builtin.addons, ...installed.addons], problems: [...builtin.problems, ...installed.problems] };
  }
  return all;
}

/** After an install, update or removal; the type registry is reset with it (resetTypeRegistry). */
export function forgetProjectAddons(): void {
  all = undefined;
}

function readManifests(files: [id: string, file: string][]): { addons: ProjectAddonDef[]; problems: string[] } {
  const addons: ProjectAddonDef[] = [];
  const problems: string[] = [];
  for (const [id, file] of files) {
    try {
      const def = JSON.parse(readFileSync(file, "utf8")) as ProjectAddonDef;
      const problem = manifestProblem(def, id);
      if (problem) problems.push(`add-on ${id}: ${problem}`);
      else addons.push(def);
    } catch (error) {
      problems.push(`add-on ${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { addons, problems };
}

/** Types with the add-ons' fields put in place, each marked with its add-on's id; a part that names no existing place is a problem. */
export function withAddonFields(types: ElementType[], addons: ProjectAddonDef[]): { types: ElementType[]; problems: string[] } {
  const problems: string[] = [];
  const result = types.map((type) => {
    const parts = addons.flatMap((addon) => (addon.fields ?? []).filter((p) => p.type === type.id).map((part) => ({ addon, part })));
    if (!parts.length) return type;
    const pages = type.pages.map((page) => ({ ...page, groups: page.groups.map((group) => ({ ...group, fields: [...group.fields] })) }));
    for (const { addon, part } of parts) {
      const group = pages.find((p) => p.id === part.page)?.groups.find((g) => g.title === part.group);
      const at = !group ? -1 : part.after === undefined ? group.fields.length : group.fields.findIndex((f) => f.key === part.after) + 1 || -1;
      if (!group || at < 0) {
        problems.push(`add-on ${addon.id}: ${type.id} has no group "${part.group}" on page "${part.page}"${part.after ? ` with a field "${part.after}"` : ""}`);
        continue;
      }
      group.fields.splice(at, 0, ...part.fields.map((f) => ({ ...f, addon: addon.id })));
    }
    return { ...type, pages };
  });
  for (const addon of addons) for (const part of addon.fields ?? []) if (!types.some((t) => t.id === part.type)) problems.push(`add-on ${addon.id}: no element type "${part.type}"`);
  return { types: result, problems };
}
