import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import mcreatorIds from "../../config/mcreator-ids.json" with { type: "json" };
import { defaultValue, elementIdLookup, newElement, nameLangKey, typeFields, validateElement, type Element, type ElementType, type FieldDef, type Values } from "../elements/model.ts";
import { typeRegistry } from "../elements/registry.ts";
import { createProject, newProjectProblem, suggestModId, suggestPackage } from "../ir/createProject.ts";
import { MOD_ID_PATTERN } from "../ir/modId.ts";
import { loadProjectFresh, saveProject } from "../ir/storage.ts";
import type { ModProject, Variable } from "../ir/types.ts";
import { VARIABLE_TYPES } from "../ir/types.ts";
import { ROOT } from "../paths.ts";
import { vanillaCatalog } from "../resources/vanillaAssets.ts";
import { DEFAULT_CATEGORY, SOUND_CATEGORIES, saveSoundEvent, subtitleKey } from "../resources/soundEvents.ts";
import { saveTags, TAG_PROVIDERS, validateTags, type ElementTag, type TagType } from "../tags/tags.ts";
import { fillText, UserError } from "../userError.ts";

/**
 * File > Import MCreator workspace (Q313, Q390): items, blocks, recipes, tools, armor, plants, fluids and loot tables of a
 * workspace (its .mcreator file), its tag lists, sounds and global variables, as a new MCEdge project, with a report of what
 * was left out. Element values are read through the `mcreator` keys of the element types (the type's own `mcreator` is the
 * workspace's element type), so a field that gets such a key is imported without code here. Procedures are not imported; the
 * report lists their names. The workspace is only read.
 */
const IMPORTED = ["item", "block", "recipe", "tool", "armor", "plant", "fluid", "loot_table"];
const REPORT = "mcreator-import.md";
const SOUND_NAME = /^[a-z0-9_]+$/;
const JAVA_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface LeftOut { element: string; type: string; what: string[] }
export interface McreatorImport {
  dir: string;
  /** Imported elements per type id. */
  imported: Record<string, number>;
  textures: number;
  /** Names of the procedures of the workspace; they are not imported. */
  procedures: string[];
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
  /** "ITEMS:minecraft:planks": ["CUSTOM:Name", "Items.X", "TAG:ns:tag", "~CUSTOM:Name"]. */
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
  /** The workspace's element type name ("loottable") to MCEdge's type. */
  const byWorkspaceType = new Map(IMPORTED.map((id) => byId.get(id)!).map((t) => [t.mcreator ?? t.id, t]));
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
  const procedures: string[] = [];
  /** Workspace element name by "<type>/<id>" of the imported element. */
  const workspaceNames = new Map<string, string>();
  const elements: Record<string, Element[]> = {};
  const texturesDir = join(root, "src/main/resources/assets", setting("modid") || modId, "textures");
  const textures = new Map<string, string>();
  const registryName = (e: ModElement) => e.registry_name || e.name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  const importedIds = new Map(workspace.mod_elements.filter((e) => byWorkspaceType.has(e.type)).map((e) => [e.name, { id: registryName(e), type: byWorkspaceType.get(e.type)!.id }]));
  /** Sound events of the workspace that are imported; elements refer to them as "CUSTOM:name". */
  const soundNames = new Set<string>();
  /** What a reference of each kind may name: the mod's elements whose registry holds them. */
  const holders = { item: ["item", "tool", "block", "plant"], block: ["block", "plant", "fluid"] };
  const catalogs = { item: vanillaCatalog("item"), block: vanillaCatalog("block") };

  /** "Items.DIAMOND", "CUSTOM:RubyGem", "TAG:minecraft:logs" as MCEdge writes references. */
  const reference = (kind: "item" | "block", allowTags: boolean, raw: string): string => {
    if (!raw || raw === "Blocks.AIR" || raw === "Items.AIR") return "";
    if (raw.startsWith("CUSTOM:")) {
      const name = raw.slice("CUSTOM:".length);
      const target = importedIds.get(name);
      if (target && holders[kind].includes(target.type)) return target.id;
      // "CUSTOM:Armor.helmet" is one piece of an armor element.
      const dot = name.lastIndexOf(".");
      const armor = dot > 0 ? importedIds.get(name.slice(0, dot)) : undefined;
      const piece = (mcreatorIds.armorPieces as Record<string, string>)[name.slice(dot + 1)];
      // The pieces are not elements of their own, so the id carries the mod id like the ones MCEdge's own packs write.
      if (kind === "item" && armor?.type === "armor" && piece) return `${modId}:${armor.id}_${piece}`;
      throw new Lost(say("missingElement", { name }));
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
    for (const folder of kinds.flatMap((k) => [k, `${k}s`, k.replace(/y$/, "ies")])) {
      const source = join(texturesDir, folder, `${plain}.png`);
      if (!existsSync(source)) continue;
      const target = `textures/${folder.replace(/ies$/, "y").replace(/s$/, "")}/${plain.toLowerCase()}.png`;
      textures.set(target, source);
      return target;
    }
    throw new Lost(say("texture", { name }));
  };

  /** An armor's texture pair: "enderite" is textures/models/armor/enderite_layer_1.png and _layer_2.png; MCEdge keeps them in textures/armor. */
  const armorTexture = (name: string): string => {
    const plain = name.replace(/\.png$/, "").replace(/_layer_[12]$/, "");
    const pair = [1, 2].map((layer) => ({ source: join(texturesDir, "models/armor", `${plain}_layer_${layer}.png`), target: `textures/armor/${plain.toLowerCase()}_layer_${layer}.png` }));
    const missing = pair.find((p) => !existsSync(p.source));
    if (missing) throw new Lost(say("texture", { name: basename(missing.source) }));
    for (const p of pair) textures.set(p.target, p.source);
    return pair[0].target;
  };

  const convert = (field: FieldDef, raw: unknown, type: ElementType): unknown => {
    const value = unwrap(raw);
    switch (field.type) {
      case "text": case "multiline":
        // Lines of a tooltip are a list in newer workspaces.
        if (isObject(value)) break;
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
      case "texture":
        if (field.textureKind === "armor") return armorTexture(String(value));
        return texture(String(value), [...new Set([field.textureKind ?? type.id, type.id, "block", "item"])]);
      case "model":
        // "Name:JSON" is a model file of the workspace; the built-in ones have plain names.
        if (typeof value !== "string" || value.includes(":")) throw new Lost(say("model", { name: String(value) }));
        return value;
      case "item": case "block": return reference(field.type, field.allowTags === true, String(value));
      case "sound":
        if (String(value).startsWith("CUSTOM:")) {
          const name = String(value).slice("CUSTOM:".length);
          if (!soundNames.has(name)) throw new Lost(say("missingElement", { name }));
          return `${modId}:${name}`;
        }
        return String(value).includes(":") ? String(value) : `minecraft:${String(value)}`;
      case "procedure": throw new Lost(say("procedure", { name: String(isObject(raw) ? raw.name : value) }));
      case "recipe_grid":
        if (!Array.isArray(raw)) break;
        return each(Array.from({ length: (field.size ?? 3) ** 2 }, (_, i) => raw[i]), (slot) => reference("item", true, asText(unwrap(slot))), "");
      case "list":
        if (!Array.isArray(raw) || !field.fields || field.fields.some((f) => f.type === "map")) break;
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

  /** What was left out of the workspace's own lists (variables, sounds, tags), under one heading of the report. */
  const general: string[] = [];

  // Sounds: events with their files; a file the event needs and the workspace lacks drops that file.
  const soundsDir = join(root, "src/main/resources/assets", setting("modid") || modId, "sounds");
  const soundFiles = new Map<string, string>();
  const soundPlans: { name: string; category: string; files: string[]; subtitle: string }[] = [];
  for (const raw of workspace.sound_elements ?? []) {
    if (!isObject(raw)) continue;
    const name = asText(raw.name);
    if (!SOUND_NAME.test(name)) {
      general.push(say("soundName", { name }));
      continue;
    }
    const wanted = (Array.isArray(raw.files) ? raw.files : []).map(asText);
    const files = wanted.filter((f) => SOUND_NAME.test(f) && existsSync(join(soundsDir, `${f}.ogg`)));
    for (const f of wanted.filter((w) => !files.includes(w))) general.push(say("soundFile", { name, file: f }));
    if (!files.length) {
      general.push(say("soundNone", { name }));
      continue;
    }
    const asked = asText(raw.category).toLowerCase();
    const known = (SOUND_CATEGORIES as readonly string[]).includes(asked);
    if (asked && !known) general.push(say("soundCategory", { name, category: asked, fallback: DEFAULT_CATEGORY }));
    for (const f of files) soundFiles.set(`sounds/${f}.ogg`, join(soundsDir, `${f}.ogg`));
    soundPlans.push({ name, category: known ? asked : DEFAULT_CATEGORY, files: [...new Set(files)], subtitle: asText(raw.subtitle).trim() });
    soundNames.add(name);
  }

  // Global variables.
  const variables: Variable[] = [];
  for (const raw of workspace.variable_elements ?? []) {
    if (!isObject(raw)) continue;
    const name = asText(raw.name);
    const type = asText(raw.type).toLowerCase() as Variable["type"];
    const scope = (mcreatorIds.variableScopes as Record<string, string>)[asText(raw.scope).toLowerCase().replace(/^global_/, "")] as Variable["scope"] | undefined;
    const initial = raw.value === undefined || raw.value === null ? "" : String(raw.value).trim();
    const why = (key: string, values: Record<string, string | number> = {}) => general.push(say(key, { name, ...values }));
    if (!JAVA_NAME.test(name) || variables.some((v) => v.name === name)) why("variableName");
    else if (!VARIABLE_TYPES.includes(type)) why("variableType", { type: asText(raw.type) });
    else if (!scope) why("variableScope", { scope: asText(raw.scope) });
    else if (type === "number" && initial !== "" && Number.isNaN(Number(initial))) why("variableValue", { value: initial });
    else if (type === "logic" && initial !== "" && !["true", "false"].includes(initial)) why("variableValue", { value: initial });
    // An empty value is the variable type's own default.
    else variables.push({ name, type, scope, initial: initial || (type === "number" ? "0" : type === "logic" ? "false" : "") });
  }

  for (const entry of workspace.mod_elements) {
    const lost: string[] = [];
    const note = () => lost.length && leftOut.push({ element: entry.name, type: entry.type, what: lost });
    if (entry.type === "procedure") {
      // Procedures are listed by name in one line of the report.
      procedures.push(entry.name);
      continue;
    }
    if (!byWorkspaceType.has(entry.type)) {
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
    const type = byWorkspaceType.get(entry.type)!;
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
      // "luminance.fixedValue" is a part of a value, "trees[1]" an entry of a list.
      const [, key, index, part] = field.mcreator.match(/^([^.[]+)(?:\[(\d+)\])?(?:\.(.+))?$/)!;
      used.add(key);
      let raw: unknown = definition[key];
      if (index !== undefined) raw = Array.isArray(raw) ? raw[Number(index)] : undefined;
      // "luminance.fixedValue": older workspaces hold the plain value.
      if (part) raw = isObject(raw) && part in raw ? raw[part] : part === "fixedValue" && !isObject(raw) ? raw : undefined;
      if (raw === undefined || raw === null || (isBlank(raw) && !["boolean", "integer", "number"].includes(field.type))) continue;
      // A texture field that holds one of the workspace's "no texture" words.
      if (field.type === "texture" && (mcreatorIds.noTexture as string[]).includes(String(unwrap(raw)))) continue;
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
    workspaceNames.set(`${type.id}/${element.id}`, entry.name);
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
        const name = workspaceNames.get(`${typeId}/${element.id}`)!;
        const row = leftOut.find((l) => l.element === name) ?? leftOut[leftOut.push({ element: name, type: typeId, what: [] }) - 1];
        row.what.push(`${field.label}: ${issue.message}`);
      }
    }
  }

  /** One entry of a tag list as MCEdge writes it: a mod element's id, a game id or "#namespace:tag". */
  const tagEntry = (type: TagType, raw: string): string => {
    const external = raw.match(/^EXTERNAL:([a-z0-9_.-]+:[a-z0-9_./-]+)$/)?.[1];
    if (external) return external;
    if (type === "item" || type === "block") return reference(type, true, raw);
    if (raw.startsWith("#")) raw = `TAG:${raw.slice(1)}`;
    if (raw.startsWith("TAG:")) return `#${raw.slice("TAG:".length)}`;
    if (raw.startsWith("CUSTOM:")) {
      const name = raw.slice("CUSTOM:".length);
      const target = importedIds.get(name);
      if (target && TAG_PROVIDERS[type].includes(target.type)) return target.id;
      throw new Lost(say("missingElement", { name }));
    }
    if (/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(raw)) return raw;
    throw new Lost(say("value", { value: raw }));
  };

  // Tag lists: "ITEMS:minecraft:planks": ["CUSTOM:Name", "Items.X", "TAG:ns:tag", "~CUSTOM:Name"]. A leading ~ marks an entry
  // MCreator adds on its own from an element's fields (mining tool, armor slot, tool kind, repair items); the generators of
  // MCEdge write the same tags from the same fields, so these entries are counted, not imported.
  const tags: ElementTag[] = [];
  let automatic = 0;
  for (const [key, list] of Object.entries(workspace.tag_elements ?? {})) {
    const [, kind, id] = key.match(/^([A-Z_]+):(.+)$/) ?? [];
    const type = (mcreatorIds.tagTypes as Record<string, TagType>)[kind];
    if (!type) {
      general.push(say("tagType", { tag: key }));
      continue;
    }
    const entries: string[] = [];
    for (const raw of Array.isArray(list) ? list : []) {
      if (asText(raw).startsWith("~")) {
        automatic++;
        continue;
      }
      try {
        const value = tagEntry(type, asText(raw));
        if (value && !entries.includes(value)) entries.push(value);
      } catch (error) {
        if (!(error instanceof Lost)) throw error;
        general.push(say("tagEntry", { tag: key, reason: error.message }));
      }
    }
    tags.push({ type, id, entries });
  }
  // What the tag check of MCEdge refuses (an id that is not one, an armor piece, a name used twice) is left out.
  const badTag = new Set<number>();
  const badEntry = new Set<string>();
  for (const issue of validateTags(tags, { mod: { id: modId }, elements } as unknown as ModProject)) {
    const [, i, j] = issue.path.match(/^tags\[(\d+)\](?:\.entries\[(\d+)\])?/) ?? [];
    if (j === undefined) badTag.add(Number(i));
    else badEntry.add(`${i}/${j}`);
    general.push(say("tagEntry", { tag: `${tags[Number(i)].type}:${tags[Number(i)].id}`, reason: issue.message }));
  }
  const keptTags = tags.map((t, i) => ({ ...t, entries: t.entries.filter((_, j) => !badEntry.has(`${i}/${j}`)) })).filter((t, i) => !badTag.has(i) && t.entries.length);
  if (automatic) general.push(say("tagAuto", { count: automatic }));
  if (procedures.length) general.push(say("procedures", { count: procedures.length, names: procedures.join(", ") }));
  if (general.length) leftOut.push({ element: modName, type: "workspace", what: general });

  const dir = createProject(options);
  const project = loadProjectFresh(dir); // mutated below, so not the shared cached project (Q461)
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
  project.variables = variables;
  // Translations of the imported elements and the subtitles of sound events; English comes from their names and the sounds.
  const keys = new Set(Object.entries(elements).flatMap(([typeId, list]) => list.map((e) => nameLangKey(byId.get(typeId)!, modId, e))));
  const subtitles = new Map(soundPlans.map((p) => [`subtitles.${p.name}`, subtitleKey(modId, p.name)]));
  for (const [language, texts] of Object.entries(workspace.language_map ?? {})) {
    if (language === "en_us") continue;
    const own = Object.fromEntries(Object.entries(texts).flatMap(([key, text]) => (keys.has(key) ? [[key, text]] : subtitles.has(key) ? [[subtitles.get(key)!, text]] : [])));
    if (Object.keys(own).length) project.localization[language] = own;
  }
  saveProject(dir, project);
  for (const [target, source] of textures) {
    mkdirSync(dirname(join(dir, target)), { recursive: true });
    copyFileSync(source, join(dir, target));
    if (existsSync(`${source}.mcmeta`)) copyFileSync(`${source}.mcmeta`, join(dir, `${target}.mcmeta`));
  }
  for (const [target, source] of soundFiles) {
    mkdirSync(dirname(join(dir, target)), { recursive: true });
    copyFileSync(source, join(dir, target));
  }
  for (const plan of soundPlans) saveSoundEvent(dir, plan);
  saveTags(dir, keptTags);
  const imported = { ...Object.fromEntries(IMPORTED.map((t) => [t, elements[t]?.length ?? 0])), tags: keptTags.length, sounds: soundPlans.length, variables: variables.length };
  const counts = [...Object.entries(imported).map(([t, n]) => `- ${byId.get(t)?.name ?? say(`kind.${t}`)}: ${n}`), `- ${say("textures")}: ${textures.size}`];
  const rows = leftOut.flatMap((l) => [`### ${l.element} (${l.type})`, "", ...l.what.map((w) => `- ${w}`), ""]);
  const report = [`# ${say("reportTitle", { name: modName })}`, "", `## ${say("imported")}`, "", ...counts, "", `## ${say("leftOut")}`, "", ...(rows.length ? rows : [say("nothing")])];
  writeFileSync(join(dir, REPORT), report.join("\n").trimEnd() + "\n");
  return { dir, imported, textures: textures.size, procedures, leftOut, report: REPORT };
}
