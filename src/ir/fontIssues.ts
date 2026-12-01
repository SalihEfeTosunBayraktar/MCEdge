import { checkIssue, type Element, type FieldIssue } from "../elements/model.ts";
import { fontNameOf, resolveFont } from "../resources/fontTypes.ts";
import { listResources } from "../resources/files.ts";

/**
 * Q359: texts drawn in a font the project no longer has (its file deleted or renamed) or in a game font this app does
 * not know. The build still works: those texts are drawn in the game's default font, so this is a warning.
 */

/** The `font` fields of an element: [field path, value]. */
function fontFields(typeId: string, element: Element): [string, unknown][] {
  if (typeId === "gui" || typeId === "overlay") {
    const widgets = Array.isArray(element.components) ? (element.components as Record<string, unknown>[]) : [];
    return widgets.flatMap((w, i) => (w && typeof w === "object" && "font" in w ? [[`components[${i}].font`, w.font] as [string, unknown]] : []));
  }
  if (typeId === "toast" || typeId === "hologram") return [["font", element.font]];
  if (typeId === "bubble") return [["captionFont", element.captionFont]];
  return [];
}

export function fontIssues(elements: Record<string, Element[]>, projectDir: string, modId: string): FieldIssue[] {
  const names = listResources(projectDir, "font").map(fontNameOf);
  const issues: FieldIssue[] = [];
  for (const [typeId, list] of Object.entries(elements)) {
    for (const element of list) {
      for (const [path, value] of fontFields(typeId, element)) {
        if (typeof value !== "string" || !value.trim() || resolveFont(value, modId, names)) continue;
        issues.push(checkIssue(`${typeId}/${element.id}.${path}`, "fontMissing", { font: value }));
      }
    }
  }
  return issues;
}
