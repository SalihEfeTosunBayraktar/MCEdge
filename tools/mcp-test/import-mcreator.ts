/**
 * Q389: import_mcreator_workspace imports an MCreator workspace over MCP as File > Import MCreator workspace does, with the same
 * report: elements per type, textures, what was left out, and mcreator-import.md in the new project. A file that is not a
 * workspace and a relative path are refused. The workspace is written in MCreator's file layout, as in
 * tools/codegen-test/mcreator-import-check.ts.
 *   node tools/mcp-test/import-mcreator.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { importMcreatorWorkspace } from "../../src/import/mcreator.ts";
import { localizeTypes, typeLabels, typeRegistry } from "../../src/elements/registry.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { exampleProject } from "../ui-test/cdp.ts";
import { makeTempDir } from "../test-temp.ts";
import { assert, connect } from "./client.ts";

const temp = makeTempDir("mcedge-q389-");
const ws = join(temp, "workspace");
const put = (path: string, content: string | Buffer) => {
  mkdirSync(dirname(join(ws, path)), { recursive: true });
  writeFileSync(join(ws, path), content);
};
const element = (name: string, type: string, definition: unknown) => put(`elements/${name}.mod.json`, JSON.stringify({ _fv: 72, _type: type, definition }));
const v = (value: string) => ({ value });
const entry = (name: string, type: string, registry_name: string) => ({ name, type, compiles: true, registry_name, ids: {}, metadata: {} });
put("gems.mcreator", JSON.stringify({
  mod_elements: [entry("RubyGem", "item", "ruby_gem"), entry("RubyOre", "block", "ruby_ore"), entry("RubyFromOre", "recipe", "ruby_from_ore"), entry("Mob", "livingentity", "mob"), entry("OnUse", "procedure", "on_use")],
  variable_elements: [{ name: "coins", type: "number", scope: "player_persistent", value: "5" }], sound_elements: [], tag_elements: { "ITEMS:gems:gems": ["CUSTOM:RubyGem"] },
  language_map: { en_us: { "item.gems.ruby_gem": "Ruby Gem" } },
  workspaceSettings: { modid: "gems", modName: "Gems", version: "1.0.0", author: "Dev", modElementsPackage: "net.mcreator.gems", currentGenerator: "neoforge-1.21.1" },
}));
const png = readFileSync(join(import.meta.dirname, "../../examples/hello/textures/ruby.png"));
put("src/main/resources/assets/gems/textures/item/ruby_gem.png", png);
put("src/main/resources/assets/gems/textures/block/ruby_ore.png", png);
element("RubyGem", "item", { name: "Ruby Gem", texture: "ruby_gem", rarity: "RARE", stackSize: 16 });
element("RubyOre", "block", { name: "Ruby Ore", texture: "ruby_ore", hardness: 3.5, resistance: 4 });
element("RubyFromOre", "recipe", { recipeType: "Smelting", smeltingInputStack: v("CUSTOM:RubyOre"), smeltingReturnStack: v("CUSTOM:RubyGem"), xpReward: 0.7, cookingTime: 100, namespace: "mod", name: "ruby_from_ore" });
element("Mob", "livingentity", { name: "Mob" });
element("OnUse", "procedure", { procedurexml: "<xml></xml>" });

const mcp = await connect(exampleProject());
try {
  assert(mcp.tools.includes("import_mcreator_workspace"), "tool import_mcreator_workspace");
  const result = await mcp.call("import_mcreator_workspace", { file: join(ws, "gems.mcreator"), parent: join(temp, "out") });
  // The same report as the app's IPC: the importer called directly with the app's arguments.
  const direct = importMcreatorWorkspace(join(ws, "gems.mcreator"), join(temp, "direct"), "en", localizeTypes(typeRegistry().types, typeLabels("en")));
  assert(result.dir === join(temp, "out", "gems") && existsSync(join(result.dir, "mcedge.json")), "project in <parent>/<mod id>");
  assert(JSON.stringify(result.imported) === JSON.stringify(direct.imported) && result.textures === direct.textures && result.textures === 2, `imported ${JSON.stringify(result.imported)}, textures ${result.textures}`);
  assert(result.imported.item === 1 && result.imported.block === 1 && result.imported.recipe === 1, "item, block and recipe imported");
  assert(JSON.stringify(result.leftOut) === JSON.stringify(direct.leftOut) && result.leftOut.some((l: { element: string }) => l.element === "Mob"), "the entity is reported as left out, same as the app");
  assert(JSON.stringify(result.procedures) === JSON.stringify(direct.procedures) && result.procedures[0] === "OnUse", "procedure names are in the report");
  assert(result.imported.variables === 1 && result.imported.tags === 1 && JSON.stringify(loadProject(result.dir).variables) === JSON.stringify(loadProject(direct.dir).variables), "variables and tags are imported, same as the app");
  assert(readFileSync(join(result.dir, "mcreator-import.md"), "utf8").includes("OnUse"), "the report names the procedure");
  assert(result.report === "mcreator-import.md" && readFileSync(join(result.dir, result.report), "utf8").includes("Mob"), "report file in the project");
  const project = loadProject(result.dir);
  assert(project.mod.id === "gems" && validateProject(project, result.dir).length === 0, "the new project is valid");
  const tr = await mcp.call("import_mcreator_workspace", { file: join(ws, "gems.mcreator"), parent: join(temp, "out-tr"), language: "tr" });
  assert(readFileSync(join(tr.dir, tr.report), "utf8") !== readFileSync(join(result.dir, result.report), "utf8"), "the report follows the language");

  // ---- refusals ----
  put("other.mcreator", "{}");
  const notWorkspace = await mcp.call("import_mcreator_workspace", { file: join(ws, "other.mcreator"), parent: join(temp, "out2") }, true);
  assert(typeof notWorkspace === "string" && notWorkspace.includes("other.mcreator is not an MCreator workspace"), `not a workspace: ${notWorkspace}`);
  const relative = await mcp.call("import_mcreator_workspace", { file: "gems.mcreator", parent: join(temp, "out3") }, true);
  assert(typeof relative === "string" && relative.includes("absolute"), "relative path refused");
  console.log("PASS");
} finally {
  await mcp.close();
}
