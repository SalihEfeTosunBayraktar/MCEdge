import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import mcreatorIds from "../../config/mcreator-ids.json" with { type: "json" };
import { defaultValue, elementIdLookup, newElement, nameLangKey, typeFields, validateElement, type Element, type ElementType, type FieldDef, type Values } from "../elements/model.ts";
import { typeRegistry } from "../elements/registry.ts";
import { createProject, newProjectProblem, suggestModId, suggestPackage } from "../ir/createProject.ts";
import { MOD_ID_PATTERN } from "../ir/modId.ts";
import { loadProject, saveProject } from "../ir/storage.ts";
import { ROOT } from "../paths.ts";
import { vanillaCatalog } from "../resources/vanillaAssets.ts";
import { fillText, UserError } from "../userError.ts";

/**
 * File > Import MCreator workspace (Q313): items, blocks and recipes of a workspace (its .mcreator file) as a new MCEdge
 * project, with a report of what was left out. The values are read through the `mcreator` keys of the element types, so a
 * field that gets such a key is imported without code here. The workspace is only read.
 */
const IMPORTED = ["item", "block", "recipe"];
const REPORT = "mcreator-import.md";

export interface LeftOut { element: string; type: string; what: string[] }
export interface McreatorImport {
  dir: string;
  /** Imported elements per type id. */
  imported: Record<string, number>;
  textures: number;
  /** What was left out, per workspace element. */
  leftOut: LeftOut[];
  /** The report, in the project folder. */
  report: string;
}

interface ModElement { name: string; type: string; registry_name?: string; locked_code?: boolean }
interface Workspace {
  mod_elements?: ModElement[];
  variable_elements?: unknown[];
  sound_elements?: unknown[];
  tag_elements?: Record<string, unknown>;
  language_map?: Record<string, Record<string, string>>;
  workspaceSettings?: Record<string, unknown>;
}

/** A value that was not imported, with the reason; `rest` is what is left of a list or grid. */
class Lost extends Error {
  readonly rest?: unknown;
  constructor(reason: string, rest?: unknown) {
    super(reason);
    this.rest = rest;
  }
}
/** Converts every entry; what is lost takes `empty` (or goes, without one) and the rest stays. */
function each(list: readonly unknown[], convert: (value: unknown) => unknown, empty?: unknown): unknown[] {
  const reasons: string[] = [];
  const out = list.flatMap((value) => {
    try {
      return [convert(value)];
    } catch (error) {
      if (!(error instanceof Lost)) throw error;
      reasons.push(error.message);
      return empty === undefined ? [] : [empty];
    }
  });
  if (reasons.length) throw new Lost(reasons.join(", "), out);
  return out;
}

type Texts = Record<string, string>;
/** Texts of the report: the app's language, English for what it does not translate. */
function reportTexts(language: string): Texts {
  const file = (code: string) => join(ROOT, "config/ui-strings", `${code}.json`);
  const load = (code: string): Texts => JSON.parse(readFileSync(file(code), "utf8"));
  return { ...load("en"), ...(/^[a-z_]+$/.test(language) && existsSync(file(language)) ? load(language) : {}) };
}

const isObject = (v: unknown): v is Values => typeof v === "object" && v !== null && !Array.isArray(v);
/** Enum-like values and item references are stored as {"value": "..."}. */
const unwrap = (v: unknown): unknown => (isObject(v) && "value" in v ? v.value : v);
/** "nothing set": no element uses it, so leaving it out is not worth a line. */
const isBlank = (v: unknown): boolean => v === undefined || v === null || v === "" || v === false || v === 0
  || (Array.isArray(v) && v.every(isBlank)) || (isObject(v) && Object.values(v).every(isBlank));
const asText = (v: unknown) => (typeof v === "string" ? v : "");

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new UserError("error.mcreator.unreadable", { file: basename(file), detail: error instanceof Error ? error.message : String(error) });
  }
}

export function importMcreatorWorkspace(file: string, parent: string, language = "en", types: readonly ElementType[] = typeRegistry().types): McreatorImport {
  const byId = new Map(types.map((t) => [t.id, t]));
  const texts = reportTexts(language);
  const say = (key: string, values: Record<string, string | number> = {}) => fillText(texts[`mcreator.${key}`], values);
  const read = readJson(file);
  if (!isObject(read) || !Array.isArray(read.mod_elements)) throw new UserError("error.mcreator.notWorkspace", { file: basename(file) });
  const workspace = read as unknown as Workspace & { mod_elements: ModElement[] };
  const root = dirname(file);
  const settings = workspace.workspaceSettings ?? {};
  const setting = (key: string) => asText(settings[key]).trim();
  const modName = setting("modName") || basename(file).replace(/\.mcreator$/, "");
  const modId = MOD_ID_PATTERN.test(setting("modid")) ? setting("modid") : suggestModId(setting("modid") || modName);
  const options = { parent, name: modName, modId, package: setting("modElementsPackage"), template: "empty" as const };
  if (newProjectProblem(options)?.message && !newProjectProblem({ ...options, package: suggestPackage(modId) })) options.package = suggestPackage(modId);
  const problem = newProjectProblem(options);
  if (problem) throw problem;

  // Everything is read before the project folder is made, so a broken workspace leaves nothing behind.
  const leftOut: LeftOut[] = [];
  const elements: Record<string, Element[]> = {};
  const texturesDir = join(root, "src/main/resources/assets", setting("modid") || modId, "textures");
  const textures = new Map<string, string>();
  const registryName = (e: ModElement) => e.registry_name || e.name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  const importedIds = new Map(workspace.mod_elements.filter((e) => IMPORTED.includes(e.type)).map((e) => [e.name, { id: registryName(e), type: e.type }]));
  const catalogs = { item: vanillaCatalog("item"), block: vanillaCatalog("block") };

  /** "Items.DIAMOND", "CUSTOM:RubyGem", "TAG:minecraft:logs" as MCEdge writes references. */
  const reference = (kind: "item" | "block", allowTags: boolean, raw: string): string => {
    if (!raw || raw === "Blocks.AIR" || raw === "Items.AIR") return "";
    if (raw.startsWith("CUSTOM:")) {
      const name = raw.slice("CUSTOM:".length);
      const target = importedIds.get(name);
      if (!target || target.type === "recipe" || (kind === "block" && target.type !== "block")) throw new Lost(say("missingElement", { name }));
      return target.id;
    }
    if (raw.startsWith("TAG:")) {
      if (!allowTags) throw new Lost(say("value", { value: raw }));
      const tag = raw.slice("TAG:".length);
      return `#${tag.includes(":") ? tag : `minecraft:${tag}`}`;
    }
    const known = (mcreatorIds.ids as Record<string, string>)[raw];
    const plain = raw.match(/^(?:Items|Blocks)\.([A-Z0-9_]+)$/)?.[1];
    const id = known ?? (plain ? `minecraft:${plain.toLowerCase()}` : raw.match(/^minecraft:[a-z0-9_]+$/)?.[0]);
    // With a game jar on this machine the id is checked against the game's own list (an item may be a block's).
    if (!id || (catalogs.item.jar && !catalogs.item.ids.includes(id) && !catalogs.block.ids.includes(id))) throw new Lost(say("value", { value: raw }));
    return id;
  };

  const texture = (name: string, kinds: string[]): string => {
    const plain = name.replace(/\.png$/, "");
    for (const folder of kinds.flatMap((k) => [k, `${k}s`])) {
      const source = join(texturesDir, folder, `${plain}.png`);
      if (!existsSync(source)) continue;
      const target = `textures/${folder.replace(/s$/, "")}/${plain.toLowerCase()}.png`;
      textures.set(target, source);
      return target;
    }
    throw new Lost(say("texture", { name }));
  };

  const convert = (field: FieldDef, raw: unknown, type: ElementType): unknown => {
    const value = unwrap(raw);
    switch (field.type) {
      case "text": case "multiline":
        // Lines of a tooltip are a list in newer workspaces.
        return Array.isArray(value) ? value.map(String).join("\n") : String(value);
      case "boolean":
        if (typeof value !== "boolean") break;
        return value;
      case "integer": case "number": {
        const number = Number(value);
        if (value === "" || !Number.isFinite(number)) break;
        return field.type === "integer" ? Math.round(number) : number;
      }
      case "select": {
        const option = field.options?.find((o) => o.value === value) ?? field.options?.find((o) => String(o.value).toLowerCase() === String(value).toLowerCase());
        if (!option) break;
        return option.value;
      }
      case "multiselect":
        return each((Array.isArray(raw) ? raw : [raw]).map(unwrap), (v) => {
          const option = field.options?.find((o) => o.value === v);
          if (!option) throw new Lost(say("value", { value: String(v) }));
          return option.value;
        });
      case "texture": return texture(String(value), [...new Set([field.textureKind ?? type.id, type.id, "block", "item"])]);
      case "model":
        // "Name:JSON" is a model file of the workspace; the built-in ones have plain names.
        if (typeof value !== "string" || value.includes(":")) throw new Lost(say("model", { name: String(value) }));
        return value;
      case "item": case "block": return reference(field.type, field.allowTags === true, String(value));
      case "sound":
        if (String(value).startsWith("CUSTOM:")) break;
        return String(value).includes(":") ? String(value) : `minecraft:${String(value)}`;
      case "procedure": throw new Lost(say("procedure", { name: String(isObject(raw) ? raw.name : value) }));
      case "recipe_grid":
        if (!Array.isArray(raw)) break;
        return each(Array.from({ length: (field.size ?? 3) ** 2 }, (_, i) => raw[i]), (slot) => reference("item", true, asText(unwrap(slot))), "");
      case "list":
        if (!Array.isArray(raw) || !field.fields || field.fields.some((f) => ["list", "map"].includes(f.type))) break;
        return each(raw, (row) => Object.fromEntries(field.fields!.map((f) => {
          const key = f.mcreator ?? f.key;
          const own = isObject(row) && key in row ? row[key] : field.fields!.length === 1 ? row : undefined;
          return [f.key, own === undefined ? defaultValue(f) : convert(f, own, type)];
        })));
      case "color": {
        // A packed RGB number.
        const color = isObject(raw) && typeof raw.value === "number" ? raw.value : raw;
        if (typeof color !== "number") break;
        return `#${(color & 0xffffff).toString(16).padStart(6, "0")}`;
      }
    }
    throw new Lost(say("value", { value: typeof value === "object" ? JSON.stringify(value).slice(0, 80) : String(value) }));
  };

  for (const entry of workspace.mod_elements) {
    const lost: string[] = [];
    const note = () => lost.length && leftOut.push({ element: entry.name, type: entry.type, what: lost });
    if (!IMPORTED.includes(entry.type)) {
      lost.push(say("type", { type: entry.type }));
      note();
      continue;
    }
    const path = join(root, "elements", `${entry.name}.mod.json`);
    let definition: unknown;
    try {
      definition = (readJson(path) as { definition?: unknown }).definition;
    } catch {
      definition = undefined;
    }
    if (!isObject(definition)) {
      lost.push(say("elementFile", { file: `elements/${entry.name}.mod.json` }));
      note();
      continue;
    }
    if (entry.locked_code) lost.push(say("locked"));
    const type = byId.get(entry.type)!;
    const element = newElement(type, registryName(entry));
    if (!/^[a-z][a-z0-9_]*$/.test(element.id)) {
      lost.push(say("id", { id: element.id }));
      note();
      continue;
    }
    if (!typeFields(type).some((f) => f.key === "name" && f.required) && type.id === "recipe") element.title = entry.name;
    const used = new Set<string>();
    for (const field of typeFields(type)) {
      if (!field.mcreator) continue;
      const [key, part] = field.mcreator.split(".");
      used.add(key);
      let raw: unknown = definition[key];
      // "luminance.fixedValue": older workspaces hold the plain value.
      if (part) raw = isObject(raw) && part in raw ? raw[part] : part === "fixedValue" && !isObject(raw) ? raw : undefined;
      if (raw === undefined || raw === null || (isBlank(raw) && !["boolean", "integer", "number"].includes(field.type))) continue;
      try {
        element[field.key] = convert(field, raw, type);
      } catch (error) {
        if (!(error instanceof Lost)) throw error;
        if (error.rest !== undefined) element[field.key] = error.rest;
        lost.push(`${field.label}: ${error.message}`);
      }
    }
    // A model of the workspace was left out: the block is drawn as its built-in cube.
    if (type.id === "block" && [2, 3, 4].includes(Number(element.renderType))) element.renderType = 10;
    for (const [key, value] of Object.entries(definition)) if (!used.has(key) && !isBlank(value)) lost.push(say("field", { field: key }));
    (elements[type.id] ??= []).push(element);
    note();
  }

  // What MCEdge would call an error goes back to the field's default, and into the report.
  const ctx = { elementIds: elementIdLookup(elements), fileExists: (path: string) => textures.has(path) };
  for (const [typeId, list] of Object.entries(elements)) {
    const type = byId.get(typeId)!;
    for (const element of list) {
      for (const issue of validateElement(type, element, ctx)) {
        const key = issue.path.split(/[.[]/)[0];
        const field = typeFields(type).find((f) => f.key === key);
        if (!field || issue.code === "unusualHigh" || issue.code === "unusualLow" || issue.code === "required") continue;
        (element as Values)[key] = defaultValue(field);
        const name = workspace.mod_elements.find((e) => e.type === typeId && registryName(e) === element.id)!.name;
        const row = leftOut.find((l) => l.element === name) ?? leftOut[leftOut.push({ element: name, type: typeId, what: [] }) - 1];
        row.what.push(`${field.label}: ${issue.message}`);
      }
    }
  }

  const other = [["variables", workspace.variable_elements?.length], ["sounds", workspace.sound_elements?.length], ["tags", Object.keys(workspace.tag_elements ?? {}).length]] as const;
  for (const [key, count] of other) if (count) leftOut.push({ element: modName, type: "workspace", what: [say(key, { count })] });

  const dir = createProject(options);
  const project = loadProject(dir);
  project.mod = {
    ...project.mod,
    version: setting("version") || project.mod.version,
    description: setting("description"),
    authors: setting("author") ? [setting("author")] : [],
    website: setting("websiteURL"),
    credits: setting("credits"),
    license: setting("license") || project.mod.license,
  };
  project.elements = elements;
  // Translations of the imported elements; English comes from their names.
  const keys = new Set(Object.entries(elements).flatMap(([typeId, list]) => list.map((e) => nameLangKey(byId.get(typeId)!, modId, e))));
  for (const [language, texts] of Object.entries(workspace.language_map ?? {})) {
    if (language === "en_us") continue;
    const own = Object.fromEntries(Object.entries(texts).filter(([key]) => keys.has(key)));
    if (Object.keys(own).length) project.localization[language] = own;
  }
  saveProject(dir, project);
  for (const [target, source] of textures) {
    mkdirSync(dirname(join(dir, target)), { recursive: true });
    copyFileSync(source, join(dir, target));
    if (existsSync(`${source}.mcmeta`)) copyFileSync(`${source}.mcmeta`, join(dir, `${target}.mcmeta`));
  }
  const imported = Object.fromEntries(IMPORTED.map((t) => [t, elements[t]?.length ?? 0]));
  const counts = [...IMPORTED.map((t) => `- ${byId.get(t)!.name}: ${imported[t]}`), `- ${say("textures")}: ${textures.size}`];
  const rows = leftOut.flatMap((l) => [`### ${l.element} (${l.type})`, "", ...l.what.map((w) => `- ${w}`), ""]);
  const report = [`# ${say("reportTitle", { name: modName })}`, "", `## ${say("imported")}`, "", ...counts, "", `## ${say("leftOut")}`, "", ...(rows.length ? rows : [say("nothing")])];
  writeFileSync(join(dir, REPORT), report.join("\n").trimEnd() + "\n");
  return { dir, imported, textures: textures.size, leftOut, report: REPORT };
}
