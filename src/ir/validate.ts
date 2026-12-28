import { existsSync } from "node:fs";
import { fileProbe } from "./fileProbe.ts";
import { resolve } from "node:path";
import { elementIdLookup, validateElement, type FieldIssue, type CheckCode, type CheckValues, type ValidationContext } from "../elements/model.ts";
import { typeRegistry } from "../elements/registry.ts";
import { loadIntegrations } from "../elements/integrations.ts";
import { addonIssues } from "./addons.ts";
import { listEngines } from "../engines/registry.ts";
import { gameRuleIssues } from "./gameRules.ts";
import { translatedStoreIssues } from "./translatedStores.ts";
import { javaCodeGenIssues, javaCodeLoaderIssues } from "./javaCodeLoaders.ts";
import { guiImageIssues } from "./guiImages.ts";
import { fontIssues } from "./fontIssues.ts";
import type { Severity } from "./problems.ts";
import { MOD_ID_PATTERN, RESERVED_MOD_IDS } from "./modId.ts";
import { classNameIssues } from "./classNames.ts";
import { registryIdIssues } from "./registryIds.ts";
import { ownIdLookup, programReferenceIssues } from "./brokenReferences.ts";
import { listResources } from "../resources/files.ts";
import { projectSoundFiles, SOUND_EVENTS_FILE, soundEventProblems, soundEvents } from "../resources/soundEvents.ts";
import { VARIABLE_SCOPES, VARIABLE_TYPES, type ModProject } from "./types.ts";

const RESOURCE_ID = /^[a-z][a-z0-9_]*$/;
const JAVA_PACKAGE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/;
// A dependency may name a mod of another loader, so "-" is allowed there; the project's own id follows modId.ts.
const DEPENDENCY_MOD_ID = /^[a-z][a-z0-9_-]{1,63}$/;
const DEPENDENCY_VERSION = /^(\*|>=?\s*[\w.+-]+|[\w.+-]+)$/;
const JAVA_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LANG_CODE = /^[a-z]{2,3}_[a-z]{2,3}$/;

/** Issue path prefix of an element: "item/ruby"; field paths follow after a dot. */
export const elementPath = (typeId: string, id: string) => `${typeId}/${id}`;

export interface ValidationIssue {
  path: string;
  message: string;
  /** A field check (src/elements/model.ts): the app shows it in its own language (KUYRUK 149). */
  code?: CheckCode;
  values?: CheckValues;
  /** Set by classify (src/ir/problems.ts) where the project's problems.json applies. */
  severity?: Severity;
}

/** Checks the rules every target generator relies on; returns all issues instead of throwing. */
/**
 * What validating one element found, kept per element object (Q303): the element rules read the element itself, the ids of
 * all elements and which files exist, so the cache holds while `files` (set by the caller: whatever lists the project's files)
 * and the id set stay the same. A save that re-read one element then validates only that one.
 */
export interface ElementIssueMemo {
  files: string;
  key?: string;
  byElement: WeakMap<object, FieldIssue[]>;
  gui: WeakMap<object, FieldIssue[]>;
}

export const newElementIssueMemo = (): ElementIssueMemo => ({ files: "", byElement: new WeakMap(), gui: new WeakMap() });

export function validateProject(project: ModProject, projectDir: string, memo?: ElementIssueMemo): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  // The English message is what MCP and the CLI show; the code and values let the app show it in its language (KUYRUK 157).
  const check = (ok: boolean, path: string, message: string, code?: CheckCode, values?: CheckValues) => {
    if (!ok) issues.push({ path, message, ...(code ? { code, ...(values ? { values } : {}) } : {}) });
  };

  check(project.schemaVersion === 2, "schemaVersion", "unsupported schema version", "schemaVersion");
  check(RESOURCE_ID.test(project.mod.id), "mod.id", "must be lowercase snake_case", "snakeCase");
  // The loaders refuse ids of 1 or over 64 characters and the ids they own (Q325).
  if (RESOURCE_ID.test(project.mod.id)) {
    check(MOD_ID_PATTERN.test(project.mod.id), "mod.id", "must be 2-64 characters", "modIdLength");
    check(!RESERVED_MOD_IDS.has(project.mod.id), "mod.id", `"${project.mod.id}" is reserved by the game or a mod loader`, "modIdReserved", { value: project.mod.id });
  }
  check(JAVA_PACKAGE.test(project.mod.package), "mod.package", "must be a lowercase Java package", "javaPackage");
  // Element files loading skipped (conflict markers, a cut-off write): the project opens without them (Q324).
  for (const unreadable of project.loadIssues ?? []) {
    check(false, unreadable.path, `${unreadable.path} cannot be read and was skipped: ${unreadable.error}`, "elementUnreadable", { file: unreadable.path, error: unreadable.error });
  }
  const knownEngines = new Set(listEngines().map((e) => e.id));
  for (const engine of project.mod.engines ?? []) check(knownEngines.has(engine), "mod.engines", `unknown engine "${engine}"`, "unknownEngine", { value: engine });

  // Recipes live in their own registry, so a recipe may share its id with the item it makes.
  const registry = typeRegistry();
  const seen = { recipe: new Set<string>(), shared: new Set<string>() };
  // One stat per distinct path per validation: a project names the same few hundred textures thousands of times (Q280).
  const exists = fileProbe();
  // Sound events the elements may name (an unreadable sound_events.json is reported below, and nothing is checked against it, Q399).
  let events: Set<string> | undefined;
  try {
    events = new Set(soundEvents(projectDir, project.mod.id, projectSoundFiles(projectDir)).map((e) => e.name));
  } catch {
    events = undefined;
  }
  const ownIds = ownIdLookup(project.elements);
  const ctx: ValidationContext = {
    elementIds: elementIdLookup(project.elements),
    fileExists: (path) => exists(resolve(projectDir, path)),
    ...(events ? { own: { modId: project.mod.id, ids: ownIds, soundEvents: events } } : {}),
  };
  if (memo) {
    // What a reference check reads besides the element: ids, derived ids, sound events, model files and structure templates (Q399).
    const resources = [...(events ?? [])].join(",") + [...ownIds("item"), ...ownIds("block"), ...ownIds("entity")].join(",")
      + listResources(projectDir, "model").join(",") + listResources(projectDir, "structure").join(",");
    const key = `${memo.files}
${resources}
${Object.entries(project.elements).map(([typeId, list]) => `${typeId}:${list.map((e) => e.id).join(",")}`).join(";")}`;
    if (memo.key !== key) (memo.key = key, memo.byElement = new WeakMap(), memo.gui = new WeakMap());
  }
  // One map runtime holds the settings of one element (Q518).
  for (const extra of (project.elements.world_map ?? []).slice(1)) {
    check(false, elementPath("world_map", extra.id), "a project has one World map element; delete this one or the other", "worldMapTwice");
  }
  for (const [typeId, elements] of Object.entries(project.elements)) {
    const type = registry.byId.get(typeId);
    for (const element of elements) {
      const path = elementPath(typeId, element.id);
      if (!type) {
        check(false, path, `unknown element type "${typeId}"`, "unknownType", { value: typeId });
        continue;
      }
      const ids = typeId === "recipe" ? seen.recipe : seen.shared;
      check(RESOURCE_ID.test(element.id), `${path}.id`, "must be lowercase snake_case", "snakeCase");
      check(!ids.has(element.id), `${path}.id`, `duplicate id "${element.id}"`, "duplicateId", { value: element.id });
      ids.add(element.id);
      let found = memo?.byElement.get(element);
      if (!found) (found = validateElement(type, element, ctx), memo?.byElement.set(element, found));
      for (const issue of found) issues.push({ ...issue, path: `${path}.${issue.path}` });
    }
  }

  // References inside procedure programs to procedures, ids, sounds and translation keys the project lacks (Q399).
  if (ctx.own) issues.push(...programReferenceIssues(project, ctx.own, ctx.elementIds("procedure")));
  // Ids the generators derive (a bucket, a spawn egg, a wall sign) must not collide with another element's ids.
  issues.push(...registryIdIssues(project));
  // Ids that differ only by "_" or case give one Java class or one file on Windows (Q322).
  issues.push(...classNameIssues(project));
  // A world_game_rule_* block must name a Minecraft rule or a game_rule element of the project.
  issues.push(...gameRuleIssues(project.elements));
  // text_translate in a server procedure written into a text store the clients read (KUYRUK 204).
  issues.push(...translatedStoreIssues(project.elements, project.variables, registry.byId));
  // java_code written for one loader (set, or found in its imports) against the engines the project builds (Q305).
  issues.push(...javaCodeLoaderIssues(project.elements, project.mod.engines));
  // A procedure with java_code but none for an engine's Minecraft version: it returns nothing there (Q445).
  issues.push(...javaCodeGenIssues(project.elements, project.mod.engines));
  // GUI and overlay images drawn at a size that blurs them, GUI images larger than the GUI (Q275).
  issues.push(...guiImageIssues(project.elements, projectDir, memo?.gui));
  // Texts in a font the project does not have; they fall back to the default font (Q359).
  issues.push(...fontIssues(project.elements, projectDir, project.mod.id));

  // Sound events (sound_events.json, KUYRUK 132).
  try {
    const files = projectSoundFiles(projectDir);
    for (const problem of soundEventProblems(soundEvents(projectDir, project.mod.id, files), files)) issues.push({ path: SOUND_EVENTS_FILE, ...problem });
  } catch (e) {
    issues.push({ path: SOUND_EVENTS_FILE, message: (e as Error).message });
  }

  const { mod } = project;
  check(!mod.logo || existsSync(resolve(projectDir, mod.logo)), "mod.logo", `file not found: ${mod.logo}`, "fileNotFound", { path: mod.logo });
  const integrationIds = new Set(loadIntegrations().integrations.map((i) => i.id));
  (mod.integrations ?? []).forEach((integration, i) => check(integrationIds.has(integration.id), `mod.integrations[${i}].id`, `no integration "${integration.id}"`, "unknownIntegration", { value: integration.id }));
  // Project add-ons (Q454): unknown ids, unsupported engines, and elements that use an add-on the project has not turned on.
  issues.push(...addonIssues(project));
  mod.dependencies.forEach((dep, i) => {
    check(DEPENDENCY_MOD_ID.test(dep.modId), `mod.dependencies[${i}].modId`, "must be a valid mod id", "modId");
    check(DEPENDENCY_VERSION.test(dep.version.trim()), `mod.dependencies[${i}].version`, 'use "*", "1.2.0" or ">=1.2.0"', "dependencyVersion");
  });

  const names = new Set<string>();
  project.variables.forEach((v, i) => {
    const path = `variables[${i}]`;
    check(JAVA_IDENTIFIER.test(v.name), `${path}.name`, "must be a Java identifier", "javaIdentifier");
    check(!names.has(v.name), `${path}.name`, `duplicate variable "${v.name}"`, "duplicateVariable", { value: v.name });
    names.add(v.name);
    check(VARIABLE_TYPES.includes(v.type), `${path}.type`, "unknown type", "unknownVariableType");
    check(VARIABLE_SCOPES.includes(v.scope), `${path}.scope`, "unknown scope", "unknownScope");
    if (v.type === "number") check(v.initial.trim() !== "" && !Number.isNaN(Number(v.initial)), `${path}.initial`, "must be a number", "number");
    if (v.type === "logic") check(v.initial === "true" || v.initial === "false", `${path}.initial`, "must be true or false", "boolean");
  });

  for (const lang of Object.keys(project.localization)) check(LANG_CODE.test(lang), `localization.${lang}`, "language code like en_us", "languageCode");
  return issues;
}
