// Q326: a new element of every element type, made the way the editor makes it (NewElementPopup: newElement defaults, the
// display name, a required texture / item / block field set to the project's first one), must validate and generate on all
// 5 engines. Written on a temp project, no Gradle; --keep prints the folder and leaves it, so Gradle can build it:
//   node src/cli.ts build <folder> --target neoforge-26.3
// usage: node tools/codegen-test/defaults-check.ts [--keep]
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { displayNameField, newElement, REGISTRY_PROVIDERS, typeFields, type Element, type ElementType } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { generateTarget } from "../../src/generator/generate.ts";
import { createProject } from "../../src/ir/createProject.ts";
import { blocksBuild, classify } from "../../src/ir/problems.ts";
import { loadProblemSettings, loadProject, saveElement } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { makeTempDir } from "../test-temp.ts";

const keep = process.argv.includes("--keep");
const parent = keep ? mkdtempSync(join(tmpdir(), "mcedge-q326-keep-")) : makeTempDir("mcedge-q326-");
const dir = createProject({ parent, modId: "defaults_check", name: "Defaults Check", package: "dev.mcedge.defaults_check", template: "empty" });
const texture = "textures/first.png";
mkdirSync(join(dir, "textures"), { recursive: true });
copyFileSync(join(import.meta.dirname, "..", "..", "examples", "hello", "textures", "ruby.png"), join(dir, texture));

const types = [...typeRegistry().types];
// Items and blocks first: a later type's required item or block field starts as the mod's first one, as in the editor.
types.sort((a, b) => Number(b.id === "item" || b.id === "block") - Number(a.id === "item" || a.id === "block") || (a.id === "item" ? -1 : b.id === "item" ? 1 : 0));
assert.equal(types.length, 42, "the check covers every element type");

const made = new Map<string, Element[]>();
const first = (kind: "item" | "block") => REGISTRY_PROVIDERS[kind].flatMap((typeId) => made.get(typeId) ?? [])[0];
function create(type: ElementType): Element {
  const id = `new_${type.id}`;
  const name = `New ${type.id}`;
  const element = newElement(type, id);
  const nameField = displayNameField(type);
  if (nameField) element[nameField.key] = name;
  else element.title = name;
  for (const field of typeFields(type)) {
    if (field.type === "texture" && field.required) element[field.key] = texture;
    if ((field.type === "item" || field.type === "block") && field.required && !element[field.key]) {
      const provider = first(field.type);
      if (provider) element[field.key] = provider.id;
    }
  }
  return element;
}
for (const type of types) {
  const element = create(type);
  saveElement(dir, type.id, element);
  made.set(type.id, [element]);
}

/**
 * Fields no default can fill: the editor leaves them empty and Problems asks the user for them (a name, a description,
 * a biome list, an ingredient). With only defaults exactly these are reported, and nothing else; the values below are what
 * a user would type, and with them every type must validate and generate.
 */
const USER_INPUT: Record<string, Record<string, unknown>> = {
  advancement: { achievementDescription: "Description" },
  armor: { bodyName: "Chestplate", leggingsName: "Leggings", bootsName: "Boots" },
  command: { commandName: "new_command" },
  dimension: { biomesInDimension: [{ biome: "minecraft:plains" }], portalParticles: "minecraft:portal", portalSound: "minecraft:block.portal.ambient" },
  enchantment: { supportedItems: [{ item: "#minecraft:enchantable/sword" }] },
  fluid: { bucketName: "Bucket" },
  function: { name: "new_function" },
  game_rule: { description: "Description" },
  machine_recipe: { inputs: [{ item: "minecraft:cobblestone", count: 1 }], outputs: [{ item: "minecraft:gravel", count: 1, chance: 100 }] },
  potion_item: { potionName: "Potion", splashName: "Splash Potion", lingeringName: "Lingering Potion", arrowName: "Tipped Arrow" },
  recipe: { recipeSlots: ["minecraft:stick", "", "", "", "", "", "", "", ""] },
  structure: { structure: "minecraft:igloo/top", restrictionBiomes: [{ biome: "minecraft:plains" }] },
  villager_profession: { actionSound: "minecraft:entity.villager.work_armorer" },
};

// A Java keyword as an element id is a valid id (Q325): the command becomes a method, which must still compile.
const keywordCommand = { ...create(types.find((t) => t.id === "command")!), id: "goto", commandName: "goto" };
saveElement(dir, "command", keywordCommand);

const failures: string[] = [];
const errorsOf = () => {
  const project = loadProject(dir);
  return classify(validateProject(project, dir), loadProblemSettings(dir)).shown.filter((i) => i.severity === "error");
};

// With defaults only: the errors are the user-input fields and nothing else.
const wanted = Object.entries(USER_INPUT).flatMap(([typeId, fields]) => Object.keys(fields).map((key) => `${typeId}/new_${typeId}.${key}`)).sort();
const found = errorsOf().map((i) => i.path).sort();
for (const path of found.filter((p) => !wanted.includes(p))) failures.push(`defaults: ${path} is invalid with its default`);
for (const path of wanted.filter((p) => !found.includes(p))) failures.push(`defaults: ${path} is in USER_INPUT but validates; remove it`);
console.log(`defaults only: ${found.length} user-input fields in ${Object.keys(USER_INPUT).length} types, no other error`);

// With the user's input: no error, generation on every engine.
for (const [typeId, fields] of Object.entries(USER_INPUT)) saveElement(dir, typeId, { ...made.get(typeId)![0], ...fields });
const project = loadProject(dir);
const shown = classify(validateProject(project, dir), loadProblemSettings(dir)).shown;
for (const issue of shown) {
  if (issue.severity === "error") failures.push(`validate: ${issue.path}: ${issue.message}`);
  else console.log(`  ${issue.severity}: ${issue.path}: ${issue.message}`);
}
assert.ok(blocksBuild(shown) === shown.some((i) => i.severity === "error"));

const engines = listEngines();
/** Files named only by an extension (".json"): an element whose path or name came out empty. */
const emptyNames = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? emptyNames(join(folder, e.name)) : e.name.startsWith(".") && !/^\.(gitignore|gitattributes|mcmeta)$/.test(e.name) && e.name !== ".gitkeep" ? [join(folder, e.name)] : []);
for (const engine of engines) {
  try {
    const { skipped, warnings } = generateTarget(project, dir, engine, join(dir, "out", engine.id));
    for (const file of emptyNames(join(dir, "out", engine.id, "src"))) failures.push(`generate ${engine.id}: file without a name: ${file}`);
    for (const w of warnings) console.log(`  warning on ${engine.id}: ${w}`);
    for (const s of skipped) console.log(`  skipped on ${engine.id}: ${s.typeId}/${s.id}: ${s.reason}`);
  } catch (e) {
    failures.push(`generate ${engine.id}: ${(e as Error).message}`);
  }
}
assert.deepEqual(failures, [], `defaults failures:\n${failures.join("\n")}`);
console.log(`ok: ${types.length} element types with defaults validate and generate on ${engines.length} engines${keep ? `\nproject: ${dir}` : ""}`);
