import type { Condition, ElementType, FieldDef, GroupDef, PageDef } from "../elements/model.ts";
import { elementJsonSchema } from "../elements/registry.ts";

/** What `element_type_schema` can narrow to: a page (id or title), a group (title) and/or field keys. Q402. */
export interface TypeSchemaFilter {
  page?: string;
  group?: string;
  fields?: string[];
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** One-line text of a showIf condition, e.g. `mode=fixed & size>2`. */
export function conditionText(c: Condition): string {
  if ("all" in c) return c.all.map((x) => ("any" in x ? `(${conditionText(x)})` : conditionText(x))).join(" & ");
  if ("any" in c) return c.any.map((x) => ("all" in x ? `(${conditionText(x)})` : conditionText(x))).join(" | ");
  const parts: string[] = [];
  if ("equals" in c) parts.push(`${c.key}=${JSON.stringify(c.equals)}`);
  if ("notEquals" in c) parts.push(`${c.key}!=${JSON.stringify(c.notEquals)}`);
  if (c.in) parts.push(`${c.key} in ${JSON.stringify(c.in)}`);
  if (c.notIn) parts.push(`${c.key} not in ${JSON.stringify(c.notIn)}`);
  for (const [op, sym] of [["gt", ">"], ["gte", ">="], ["lt", "<"], ["lte", "<="]] as const) if (c[op] !== undefined) parts.push(`${c.key}${sym}${c[op]}`);
  return parts.join(" & ") || c.key;
}

/** A field without label, help and the editor-only extras: key, type, required, default, option values, limits, showIf text, nested fields. */
export function compactField(f: FieldDef): Record<string, unknown> {
  const out: Record<string, unknown> = { key: f.key, type: f.type };
  if (f.required) out.required = true;
  if (f.default !== undefined) out.default = f.default;
  if (f.options) out.options = f.options.map((o) => o.value);
  for (const k of ["min", "max", "minItems", "maxItems", "maxLength", "pattern", "multiple", "allowCustom", "elementTypes", "textureKind", "tagKind"] as const) if (f[k] !== undefined) out[k] = f[k];
  if (f.showIf) out.showIf = conditionText(f.showIf);
  if (f.fields) out.fields = f.fields.map(compactField);
  if (f.keyField) out.keyField = compactField(f.keyField);
  if (f.valueField) out.valueField = compactField(f.valueField);
  return out;
}

function filterGroup(g: GroupDef, fields: string[] | undefined): GroupDef | undefined {
  if (!fields) return g;
  const kept = g.fields.filter((f) => fields.some((k) => same(k, f.key)));
  return kept.length ? { ...g, fields: kept } : undefined;
}

/** Pages/groups/fields that match the filter; throws naming the choices when nothing does. */
export function filterPages(t: ElementType, filter: TypeSchemaFilter): PageDef[] {
  let pages = t.pages;
  if (filter.page) {
    pages = pages.filter((p) => same(p.id, filter.page!) || same(p.title, filter.page!));
    if (!pages.length) throw new Error(`type ${t.id} has no page "${filter.page}"; pages: ${t.pages.map((p) => p.id).join(", ")}`);
  }
  if (filter.group) {
    const needle = filter.group.toLowerCase();
    pages = pages.map((p) => ({ ...p, groups: p.groups.filter((g) => g.title.toLowerCase().includes(needle)) })).filter((p) => p.groups.length);
    if (!pages.length) throw new Error(`type ${t.id} has no group matching "${filter.group}"`);
  }
  if (filter.fields?.length) {
    pages = pages.map((p) => ({ ...p, groups: p.groups.map((g) => filterGroup(g, filter.fields)).filter((g): g is GroupDef => !!g) })).filter((p) => p.groups.length);
    const have = new Set(pages.flatMap((p) => p.groups.flatMap((g) => g.fields.map((f) => f.key.toLowerCase()))));
    const missing = filter.fields.filter((k) => !have.has(k.toLowerCase()));
    if (!pages.length) throw new Error(`type ${t.id} has none of the fields ${filter.fields.join(", ")}`);
    if (missing.length) throw new Error(`type ${t.id} has no field ${missing.join(", ")} in the chosen pages/groups`);
  }
  return pages;
}

export interface TypeSchemaOptions extends TypeSchemaFilter {
  compact?: boolean;
  /** The JSON schema of the elements; by default only the unfiltered full form carries it. */
  jsonSchema?: boolean;
}

/** The value `element_type_schema` returns. Full and unfiltered is the original shape. */
export function typeSchemaView(t: ElementType, o: TypeSchemaOptions): object {
  const filtered = !!(o.page || o.group || o.fields?.length);
  const pages = filtered ? filterPages(t, { page: o.page, group: o.group, fields: o.fields?.length ? o.fields : undefined }) : t.pages;
  const withJsonSchema = o.jsonSchema ?? (!o.compact && !filtered);
  const view: Record<string, unknown> = { id: t.id, name: t.name, description: t.description };
  view.pages = o.compact
    ? pages.map((p) => ({ id: p.id, title: p.title, groups: p.groups.map((g) => ({ title: g.title, fields: g.fields.map(compactField) })) }))
    : pages;
  if (withJsonSchema) view.jsonSchema = elementJsonSchema(t);
  if (filtered || o.compact) view.note = `${o.compact ? "compact form; " : ""}${filtered ? "filtered; " : ""}call element_type_schema with only \`type\` for the full form`;
  return view;
}
