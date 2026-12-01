import { typeFields, type Element, type ElementType, type FieldDef } from "../elements/model.ts";

/**
 * Q331: the one answer to "which project textures are in use". Delete guards (app, MCP delete_texture, Resources folder
 * delete) and the Resources view all call `texturesInUse`, so a texture only a GUI or overlay widget draws is never offered
 * as unused. Pure: no disk access, usable in the renderer.
 */

/** Paths of the textures an element names (texture fields, list rows, map values, GUI widget images). */
export function texturePaths(type: ElementType | undefined, element: Element): string[] {
  const found: string[] = [];
  const visit = (fields: FieldDef[], values: Record<string, unknown>) => {
    for (const field of fields) {
      const value = values[field.key];
      if (field.type === "texture" && typeof value === "string" && value) found.push(value);
      else if (field.type === "list" && Array.isArray(value)) value.forEach((row) => row && typeof row === "object" && visit(field.fields ?? [], row as Record<string, unknown>));
      else if (field.type === "map" && field.valueField?.type === "texture" && value && typeof value === "object" && !Array.isArray(value)) {
        for (const v of Object.values(value)) if (typeof v === "string" && v) found.push(v);
      } else if (field.type === "gui_layout" && Array.isArray(value)) {
        for (const w of value as Record<string, unknown>[]) {
          for (const key of ["image", "hoverImage", "onImage", "onHoverImage", "pressedImage", "onPressedImage"]) if (typeof w?.[key] === "string" && w[key]) found.push(w[key] as string);
          // A state image's states (KUYRUK 186).
          if (Array.isArray(w?.states)) for (const s of w.states as Record<string, unknown>[]) if (typeof s?.image === "string" && s.image) found.push(s.image);
        }
      }
    }
  };
  if (type) visit(typeFields(type), element);
  return found;
}

/** Every texture in use by the elements (and the mod logo, with `logoLabel`): path -> who uses it, e.g. "item/ruby". */
export function texturesInUse(
  elements: Record<string, Element[]>,
  typeOf: (typeId: string) => ElementType | undefined,
  logo?: string,
  logoLabel = "mod logo",
): Map<string, string[]> {
  const used = new Map<string, string[]>();
  const add = (path: string, who: string) => {
    const list = used.get(path);
    if (!list) used.set(path, [who]);
    else if (!list.includes(who)) list.push(who);
  };
  for (const [typeId, list] of Object.entries(elements)) {
    const type = typeOf(typeId);
    if (type) for (const e of list) for (const p of texturePaths(type, e)) add(p, `${typeId}/${e.id}`);
  }
  if (logo) add(logo, logoLabel);
  return used;
}
