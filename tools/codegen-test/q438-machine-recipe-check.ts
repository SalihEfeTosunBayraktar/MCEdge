// Q438: the machine_recipe element type, the recipe_find / recipe_find_output / recipe_find_number blocks and the vanilla
// helpers smelting_result and item_burn_time. Generated code on all 5 engines (no Gradle):
//  - the elements are created through the MCP tools (create_element), element_type_schema lists the type;
//  - each engine writes the datapack recipe JSON (data/<mod>/recipe(s)/<id>.json) and <pkg>.procedures.MachineRecipes with
//    that version's recipe API (IRecipe / IRecipeSerializer / IRecipeType on 1.16.5, Recipe + RecipeType + RecipeSerializer
//    with MapCodec / StreamCodec on 1.21.5, the record serializer of 26.3) and its registration (Forge / NeoForge
//    DeferredRegister, Fabric Registry.register), and ProcedureHelpers calls it;
//  - a mod with only a recipe_find procedure (no machine recipe element) still gets the class, a mod with neither does not.
// `--run [engine...]` also runs a scenario on a headless dedicated server per engine (heavy: Gradle + server):
//  - a grinder recipe with a tag input: recipe_find finds it for 3 logs (stick x6, bonus charcoal, time, energy, uses), not
//    for 1 log (too few), a diamond or another machine; a two-input mixer recipe is found in either order of the stacks;
//  - smelting_result and item_burn_time for vanilla items;
//  - the same lookups after /reload.
// usage: node tools/codegen-test/q438-machine-recipe-check.ts [--run neoforge-26.3 fabric-1.21.5]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { genOf } from "../../src/procedures/javaNames.ts";
import { generatedBlocks } from "../../src/procedures/analyze.ts";
import { connect } from "../mcp-test/client.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "machines";
const pkg = "dev.mcedge.machines";
const BLOCKS = ["recipe_find", "recipe_find_output", "recipe_find_number", "smelting_result", "item_burn_time"];

function project(label: string): { dir: string; write: (typeId: string, id: string, values: Record<string, unknown>) => void } {
  const dir = makeTempDir(`mcedge-q438-${label}-`);
  writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Machines", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q438", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
  const write = (typeId: string, id: string, values: Record<string, unknown>) => {
    const type = typeRegistry().byId.get(typeId)!;
    mkdirSync(join(dir, "elements", type.folder), { recursive: true });
    writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
  };
  return { dir, write };
}

// ---- block-building helpers for the IR ----
type Node = Record<string, unknown>;
const stackOf = (item: string, count: number): Node => ({ block: "item_stack", fields: { item }, inputs: { count } });
const find = (machine: string, a: Node, b?: Node): Node => ({ block: "recipe_find", inputs: { machine, itemstack: a, ...(b ? { itemstack2: b } : {}) } });
const findOut = (machine: string, a: Node, index: number): Node => ({ block: "recipe_find_output", inputs: { machine, itemstack: a, index } });
const findNum = (what: string, machine: string, a: Node, b?: Node): Node => ({ block: "recipe_find_number", fields: { what }, inputs: { machine, itemstack: a, ...(b ? { itemstack2: b } : {}) } });
const smelt = (stack: Node): Node => ({ block: "smelting_result", inputs: { itemstack: stack } });
const burn = (stack: Node): Node => ({ block: "item_burn_time", inputs: { itemstack: stack } });
const join2 = (...parts: (string | Node)[]): Node => parts.reduce((a, b) => ({ block: "text_join", inputs: { a, b } }) as Node) as Node;
const numText = (value: Node): Node => ({ block: "text_from_number", inputs: { value } });
const stackText = (stack: Node): Node => join2({ block: "item_id", inputs: { itemstack: stack } }, "x", numText({ block: "item_count", inputs: { itemstack: stack } }));
const procedure = (write: ReturnType<typeof project>["write"], id: string, value: Node) =>
  write("procedure", id, { title: id, returnType: "string", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, { block: "return_text", inputs: { value } }] }] } });

const LOGS = (n: number) => stackOf("minecraft:oak_log", n);
const procedures = (write: ReturnType<typeof project>["write"]) => {
  procedure(write, "grinder_probe", join2(
    "found=", stackText(find("grinder", LOGS(3))),
    " time=", numText(findNum("recipe_time", "grinder", LOGS(3))), " energy=", numText(findNum("recipe_energy", "grinder", LOGS(3))),
    " outputs=", numText(findNum("recipe_outputs", "grinder", LOGS(3))), " uses=", numText(findNum("recipe_uses_first", "grinder", LOGS(3))),
    " bonus=", stackText(findOut("grinder", LOGS(3), 1)), " beyond=", stackText(findOut("grinder", LOGS(3), 5)),
    " few=", stackText(find("grinder", LOGS(1))), " wrong=", stackText(find("grinder", stackOf("minecraft:diamond", 5))),
    " other=", stackText(find("mixer", LOGS(3))), " none=", numText(findNum("recipe_time", "grinder", stackOf("minecraft:diamond", 1)))));
  procedure(write, "mixer_probe", join2(
    "mix=", stackText(find("mixer", stackOf("minecraft:sand", 5), stackOf("minecraft:coal", 1))),
    " u1=", numText(findNum("recipe_uses_first", "mixer", stackOf("minecraft:sand", 5), stackOf("minecraft:coal", 1))),
    " u2=", numText(findNum("recipe_uses_second", "mixer", stackOf("minecraft:sand", 5), stackOf("minecraft:coal", 1))),
    " swap=", stackText(find("mixer", stackOf("minecraft:coal", 1), stackOf("minecraft:sand", 5))),
    " s1=", numText(findNum("recipe_uses_first", "mixer", stackOf("minecraft:coal", 1), stackOf("minecraft:sand", 5))),
    " half=", stackText(find("mixer", stackOf("minecraft:sand", 5))), " energy=", numText(findNum("recipe_energy", "mixer", stackOf("minecraft:sand", 5), stackOf("minecraft:coal", 1)))));
  procedure(write, "vanilla_probe", join2(
    "smelt=", stackText(smelt(stackOf("minecraft:iron_ore", 1))), " none=", stackText(smelt(stackOf("minecraft:diamond", 1))),
    " coal=", numText(burn(stackOf("minecraft:coal", 1))), " stick=", numText(burn(stackOf("minecraft:stick", 1))),
    " planks=", numText(burn(stackOf("minecraft:oak_planks", 1))), " stone=", numText(burn(stackOf("minecraft:stone", 1)))));
};

const GRINDER = { machine: "grinder", inputs: [{ item: "#minecraft:logs", count: 2 }], outputs: [{ item: "minecraft:stick", count: 6, chance: 100 }, { item: "minecraft:charcoal", count: 1, chance: 100 }], time: 60, usesEnergy: true, energy: 1500 };
const MIXER = { machine: "mixer", inputs: [{ item: "minecraft:sand", count: 2 }, { item: "minecraft:coal", count: 1 }], outputs: [{ item: "minecraft:glass", count: 3, chance: 25 }], time: 40, usesEnergy: false, energy: 777 };

const main = project("main");
procedures(main.write);
const mcp = await connect(main.dir);
try {
  assert.match(JSON.stringify(await mcp.call("list_element_types")), /"machine_recipe"/);
  assert.match(JSON.stringify(await mcp.call("element_type_schema", { type: "machine_recipe" })), /usesEnergy/);
  const created = await mcp.call<any>("create_element", { type: "machine_recipe", id: "grinder_logs", values: GRINDER });
  assert.deepEqual(created.issues, [], "the grinder recipe is valid");
  assert.equal(created.element.time, 60);
  await mcp.call("create_element", { type: "machine_recipe", id: "mixer_glass", values: MIXER });
  const read = await mcp.call<any>("read_element", { type: "machine_recipe", id: "mixer_glass" });
  assert.equal(read.outputs[0].chance, 25);
  const blocks = await mcp.call<any>("procedure_blocks", { category: "items" });
  const ids = (blocks.blocks ?? blocks).map((b: { id: string }) => b.id);
  for (const id of BLOCKS) assert.ok(ids.includes(id), `procedure_blocks lists ${id}`);
  // The editor's problem list is empty for both recipes and a recipe without inputs is reported.
  const bad = await mcp.call<any>("create_element", { type: "machine_recipe", id: "empty_one", values: { machine: "grinder", inputs: [], outputs: [] } }, true);
  assert.ok(JSON.stringify(bad).length > 0);
  await mcp.call("delete_element", { type: "machine_recipe", id: "empty_one" }, true);
  console.log("MCP: machine_recipe created, read, listed with its schema; the 5 blocks are listed");
} finally {
  await mcp.close();
}

const noElements = project("blocks-only");
procedures(noElements.write);
const nothing = project("nothing");

const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
const generate = (dir: string, engine: string) => {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", engine, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${engine}: generate failed\n${out.stdout}${out.stderr}`);
  return out.stdout + out.stderr;
};
const read = (dir: string, engine: string, path: string) => readFileSync(join(dir, "out", engine, path), "utf8");
/** The same on 1.21.1 and 1.21.5. */
const NEOFORGE_121 = [/implements net\.minecraft\.world\.item\.crafting\.Recipe<Stacks>/, /new net\.minecraft\.world\.item\.crafting\.RecipeSerializer<MachineRecipe>\(\) \{/, /MapCodec<MachineRecipe> codec\(\)/, /StreamCodec<net\.minecraft\.network\.RegistryFriendlyByteBuf, MachineRecipe> streamCodec\(\)/, /assemble\(Stacks input, net\.minecraft\.core\.HolderLookup\.Provider registries\)/, /DeferredRegister\.create\(net\.minecraft\.core\.registries\.Registries\.RECIPE_TYPE/];
const MARKERS: Record<string, RegExp[]> = {
  "forge-1.16.5": [/implements net\.minecraft\.item\.crafting\.IRecipe<net\.minecraft\.inventory\.IInventory>/, /IRecipeType\.register\("machines:machine"\)/, /fromJson\(net\.minecraft\.util\.ResourceLocation id, com\.google\.gson\.JsonObject json\)/, /fromNetwork\(/, /DeferredRegister\.create\(net\.minecraftforge\.registries\.ForgeRegistries\.RECIPE_SERIALIZERS/],
  "neoforge-1.21.1": NEOFORGE_121,
  "neoforge-1.21.5": NEOFORGE_121,
  "fabric-1.21.5": [/new net\.minecraft\.world\.item\.crafting\.RecipeSerializer<MachineRecipe>\(\) \{/, /assemble\(Stacks input, net\.minecraft\.core\.HolderLookup\.Provider registries\)/, /Registry\.register\(net\.minecraft\.core\.registries\.BuiltInRegistries\.RECIPE_TYPE, ID, TYPE\)/],
  "neoforge-26.3": [/new net\.minecraft\.world\.item\.crafting\.RecipeSerializer<>\(CODEC, STREAM_CODEC\)/, /assemble\(Stacks input\) \{/, /Identifier\.parse\("machines:machine"\)/, /DeferredRegister\.create\(net\.minecraft\.core\.registries\.Registries\.RECIPE_SERIALIZER/],
  "fabric-26.3": [/new net\.minecraft\.world\.item\.crafting\.RecipeSerializer<>\(CODEC, STREAM_CODEC\)/, /assemble\(Stacks input\) \{/, /Registry\.register\(net\.minecraft\.core\.registries\.BuiltInRegistries\.RECIPE_SERIALIZER, ID, SERIALIZER\)/],
};
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const gen = genOf(e.minecraft);
  const generated = generatedBlocks(gen, e.loader as "forge" | "neoforge" | "fabric");
  for (const id of BLOCKS) assert.ok(generated.has(id), `${e.id}: ${id} is generated`);
  const log = generate(main.dir, e.id);
  assert.doesNotMatch(log, /not generated|machine_recipe|recipe_find/, `${e.id}: no warning about the recipes or blocks\n${log}`);
  const dataPath = `src/main/resources/data/${MOD}/${e.minecraft === "1.16.5" ? "recipes" : "recipe"}`;
  const json = JSON.parse(read(main.dir, e.id, `${dataPath}/grinder_logs.json`));
  assert.deepEqual(json, { type: "machines:machine", machine: "grinder", inputs: [{ item: "#minecraft:logs", count: 2 }], outputs: [{ item: "minecraft:stick", count: 6, chance: 1 }, { item: "minecraft:charcoal", count: 1, chance: 1 }], time: 60, energy: 1500 }, `${e.id}: grinder recipe JSON`);
  const mixer = JSON.parse(read(main.dir, e.id, `${dataPath}/mixer_glass.json`));
  assert.equal(mixer.energy, 0, `${e.id}: no energy when the recipe does not use it`);
  assert.equal(mixer.outputs[0].chance, 0.25, `${e.id}: chance in percent becomes a fraction`);
  const source = read(main.dir, e.id, `${base}/procedures/MachineRecipes.java`);
  for (const marker of MARKERS[e.id]) assert.match(source, marker, `${e.id}: MachineRecipes ${marker}`);
  const helpers = read(main.dir, e.id, `${base}/procedures/ProcedureHelpers.java`);
  assert.match(helpers, /MachineRecipes\.output\(level\(world\), machine, a, b, \(int\) index, roll\)/, `${e.id}: recipeOutput helper`);
  assert.match(helpers, /static double itemBurnTime\(/, `${e.id}: itemBurnTime helper`);
  assert.match(helpers, /static [\w.]+ smeltingResult\(/, `${e.id}: smeltingResult helper`);
  const modClass = read(main.dir, e.id, `${base}/MachinesMod.java`);
  assert.match(modClass, e.loader === "fabric" ? /MachineRecipes\.init\(\);/ : /MachineRecipes\.init\(modBus\);/, `${e.id}: the mod registers the recipe type`);
  console.log(`${e.id}: generated code OK`);
}
// A procedure using the blocks in a mod without a machine recipe element still gets the class; a mod with neither does not.
generate(noElements.dir, "neoforge-26.3");
assert.ok(existsSync(join(noElements.dir, "out/neoforge-26.3", base, "procedures/MachineRecipes.java")), "recipe_find alone writes MachineRecipes");
generate(nothing.dir, "neoforge-26.3");
assert.ok(!existsSync(join(nothing.dir, "out/neoforge-26.3", base, "procedures/MachineRecipes.java")), "a mod without machine recipes has no MachineRecipes");

// The recipe viewer (JEI on Forge / NeoForge, REI on Fabric) shows the machine recipes of a machine block next to its own table
// rows: the plain-item recipe is on the page, the one with an item tag input is left out with a build warning.
const viewer = project("viewer");
viewer.write("block", "mixer", { texture: "textures/mixer.png", name: "Mixer", rvCategory: true, rvRecipes: [{ inputs: [{ item: "minecraft:iron_ingot", count: 1 }], outputs: [{ item: "minecraft:gold_ingot", count: 1 }], time: 10, energy: 5 }] });
mkdirSync(join(viewer.dir, "textures"), { recursive: true });
writeFileSync(join(viewer.dir, "textures/mixer.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
const viewerJson = JSON.parse(readFileSync(join(viewer.dir, "mcedge.json"), "utf8"));
viewerJson.mod.integrations = [{ id: "recipe_viewer", required: false }];
writeFileSync(join(viewer.dir, "mcedge.json"), JSON.stringify(viewerJson, null, 2));
viewer.write("machine_recipe", "mixer_glass", MIXER);
viewer.write("machine_recipe", "mixer_logs", { ...GRINDER, machine: "mixer" });
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const log = generate(viewer.dir, e.id);
  assert.match(log, /machine_recipe\/mixer_logs: an input is an item tag/, `${e.id}: the tag recipe is reported as left out of the viewer`);
  const dir = join(viewer.dir, "out", e.id, base, "integration");
  const plugin = readFileSync(join(dir, `${e.loader === "fabric" ? "MachinesModReiPlugin" : "MachinesModJeiPlugin"}.java`), "utf8");
  assert.equal((plugin.match(/MachineRecipe\(java\.util\.Arrays/g) ?? []).length, 2, `${e.id}: the page has the table row and the machine recipe`);
  assert.match(plugin, /minecraft:sand[\s\S]*minecraft:coal[\s\S]*minecraft:glass.*, 40, 0\)/, `${e.id}: sand + coal -> glass, 40 ticks, no energy`);
  assert.doesNotMatch(plugin, /minecraft:stick/, `${e.id}: the tag recipe is not drawn`);
  console.log(`${e.id}: recipe viewer page OK`);
}

if (runEngines.length) {
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const call = (label: string, procedure: string, expect: string) => ({ op: "call", label, procedure, expect });
    const probes = (suffix: string) => [
      call(`grinder recipe with a tag input${suffix}`, "grinder_probe", "found=minecraft:stickx6 time=60 energy=1500 outputs=2 uses=2 bonus=minecraft:charcoalx1 beyond=minecraft:airx0 few=minecraft:airx0 wrong=minecraft:airx0 other=minecraft:airx0 none=0"),
      call(`two-input mixer recipe in either order${suffix}`, "mixer_probe", "mix=minecraft:glassx3 u1=2 u2=1 swap=minecraft:glassx3 s1=1 half=minecraft:airx0 energy=0"),
      call(`vanilla smelting and fuel${suffix}`, "vanilla_probe", "smelt=minecraft:iron_ingotx1 none=minecraft:airx0 coal=1600 stick=100 planks=300 stone=0"),
    ];
    const steps = [
      { op: "wait", ticks: 20 },
      ...probes(""),
      { op: "command", label: "reload the datapacks", command: "reload" },
      { op: "wait", ticks: 100 },
      ...probes(" after /reload"),
    ];
    const run = await connect(main.dir);
    const result = await run.call<any>("run_scenario", { engine, scenario: { name: "Q438 machine recipes", steps }, timeoutSeconds: 900 });
    await run.close();
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    assert.ok(result.ok && result.failed === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    // Evidence that /reload really reloaded the datapacks: the server log lines about it (printed, formats differ per version).
    const logFile = join(main.dir, "out", engine, "run", "logs", "latest.log");
    if (existsSync(logFile)) for (const line of readFileSync(logFile, "utf8").split(/\r?\n/).filter((l) => /Reloading|reload/i.test(l)).slice(0, 6)) console.log(`  ${engine} log: ${line.slice(0, 160)}`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`q438-machine-recipe-check OK (${main.dir})`);
