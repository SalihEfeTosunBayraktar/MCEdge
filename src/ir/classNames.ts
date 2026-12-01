import type { ProjectIssue } from "../elements/model.ts";
import { pascal } from "../procedures/project.ts";
import type { ModProject } from "./types.ts";

/**
 * Every generated Java class is named from the element id in CamelCase plus the type ("gem_2" -> Gem2Item), which drops
 * the underscores: "gem2" and "gem_2" would share one class (the later silently replaces the earlier), and "gem_b" and
 * "gemb" (GemBItem, GembItem) are one file on Windows, where javac then refuses the build. Class names are not
 * uniquified because users reference them from locked and Java code, so a clash is reported instead.
 * Recipes are data only and have no class.
 */
export function classNameIssues(project: ModProject): ProjectIssue[] {
  const owners = new Map<string, { path: string; cls: string }>();
  const issues: ProjectIssue[] = [];
  for (const [typeId, elements] of Object.entries(project.elements)) {
    if (typeId === "recipe") continue;
    for (const element of elements) {
      const path = `${typeId}/${element.id}`;
      const cls = pascal(element.id) + pascal(typeId);
      const key = cls.toLowerCase();
      const owner = owners.get(key);
      if (owner && owner.path !== path) {
        issues.push({ path: `${path}.id`, message: `class name "${cls}" clashes with ${owner.path} ("${owner.cls}", same name ignoring case): rename one of them`, code: "classNameClash", values: { value: cls, owner: owner.path, ownerClass: owner.cls } });
      } else if (!owner) owners.set(key, { path, cls });
    }
  }
  return issues;
}
