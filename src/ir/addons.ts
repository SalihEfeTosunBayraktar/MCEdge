import { loadProjectAddons } from "../elements/builtinAddons.ts";
import type { Element, ElementType, ProjectIssue } from "../elements/model.ts";
import { addonInfo, disabledAddons, elementAddonUses, enabledAddons, projectAddonUses, type ProjectAddonInfo } from "../elements/projectAddons.ts";
import { typeRegistry } from "../elements/registry.ts";
import { isProjectDir, loadProject, needsMigration, saveModInfo } from "./storage.ts";
import type { ModInfo, ModProject } from "./types.ts";

/** Project add-ons on the project side (Q454): which exist, what validation says about their use, and turning them on at open. */

export const projectAddons = (language = "en"): ProjectAddonInfo[] => loadProjectAddons().addons.map((def) => addonInfo(def, language));

const disabledMessage = (addon: ProjectAddonInfo) =>
  `uses the ${addon.name} add-on, which this project has not turned on (Workspace settings > Add-ons, or set_project_addon)`;

/** Problems of one element: what it uses of add-ons the project has not turned on. */
export function elementAddonIssues(mod: Pick<ModInfo, "addons">, type: ElementType, element: Element): ProjectIssue[] {
  const off = disabledAddons(projectAddons(), mod);
  return elementAddonUses(type, element, off).map((use) => {
    const addon = off.find((a) => a.id === use.addon)!;
    return { path: use.path, message: disabledMessage(addon), code: "addonDisabled", values: { addon: addon.name } };
  });
}

/** Problems of the project's add-ons: unknown ids, engines an add-on does not support, and uses of add-ons that are off. */
export function addonIssues(project: Pick<ModProject, "mod" | "elements">): ProjectIssue[] {
  const all = projectAddons();
  const issues: ProjectIssue[] = [];
  (project.mod.addons ?? []).forEach((id, i) => {
    const addon = all.find((a) => a.id === id);
    if (!addon) return issues.push({ path: `mod.addons[${i}]`, message: `no add-on "${id}"`, code: "unknownAddon", values: { value: id } });
    for (const engine of project.mod.engines ?? []) {
      if (!addon.engines.includes(engine)) issues.push({ path: `mod.addons[${i}]`, message: `the ${addon.name} add-on does not support ${engine}`, code: "addonEngine", values: { addon: addon.name, engine } });
    }
  });
  const off = disabledAddons(all, project.mod);
  if (!off.length) return issues;
  const registry = typeRegistry();
  for (const use of projectAddonUses(project.elements, (id) => registry.byId.get(id), off)) {
    const addon = off.find((a) => a.id === use.addon)!;
    issues.push({ path: use.path, message: disabledMessage(addon), code: "addonDisabled", values: { addon: addon.name } });
  }
  return issues;
}

/** Why the generator leaves an element out on an engine because of add-ons (off, or not supporting the engine); undefined to generate it. */
export function addonSkipReason(mod: Pick<ModInfo, "addons">, engineId: string, type: ElementType, element: Element): string | undefined {
  const all = projectAddons();
  const on = enabledAddons(mod);
  const blocked = all.filter((a) => !on.has(a.id) || !a.engines.includes(engineId));
  const use = elementAddonUses(type, element, blocked)[0];
  if (!use) return undefined;
  const addon = blocked.find((a) => a.id === use.addon)!;
  return on.has(addon.id) ? `the ${addon.name} add-on does not support ${engineId}` : `it uses the ${addon.name} add-on, which this project has not turned on`;
}

/**
 * When a project is opened (app, MCP server, CLI build): add-ons the project already uses but has not turned on (a project
 * made before the feature became an add-on) are turned on, so it opens and generates as before. Returns the ids turned on.
 */
export function enableUsedAddons(dir: string): string[] {
  if (!isProjectDir(dir) || needsMigration(dir)) return [];
  const project = loadProject(dir);
  const off = disabledAddons(projectAddons(), project.mod);
  if (!off.length) return [];
  const registry = typeRegistry();
  const used = [...new Set(projectAddonUses(project.elements, (id) => registry.byId.get(id), off).map((u) => u.addon))];
  if (used.length) saveModInfo(dir, { ...project.mod, addons: [...(project.mod.addons ?? []), ...used] });
  return used;
}
