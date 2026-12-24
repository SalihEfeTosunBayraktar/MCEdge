// Q454: vehicles are a project add-on (config/project-addons/vehicles.json). Without it a project does not see the vehicle
// fields or blocks (typeForProject, MCP element_type_schema / procedure_blocks), validation rejects elements that use them
// and the generator leaves those elements out; a ridable mob that is no vehicle is not a use. A project that already uses
// vehicles turns the add-on on when opened (CLI build, MCP server); MCP list_project_addons / set_project_addon refuse to
// turn it off while it is used. Codegen only (no Gradle).
// usage: node tools/codegen-test/q454-vehicles-addon-check.ts
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement, typeFields, typeForProject } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { generatedElements } from "../../src/generator/generate.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { connect } from "../mcp-test/client.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
let failed = false;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed = true;
};

const type = typeRegistry().byId.get("living_entity")!;
const keys = (t: typeof type) => typeFields(t).map((f) => f.key);
check(typeFields(type).filter((f) => f.addon === "vehicles").length === 33, "registry: 33 vehicle fields marked with the add-on");
check(!keys(typeForProject(type, {})).includes("vehicle") && keys(typeForProject(type, {})).includes("seats"), "without the add-on: vehicle fields hidden, seats (core) shown");
check(keys(typeForProject(type, { addons: ["vehicles"] })).join() === keys(type).join(), "with the add-on: every field, in the original order");

/** A project with a car (vehicle fields), a horse (ridable, a hidden tow field) and a procedure with a fuel block. */
function makeProject(addons?: string[], withVehicle = true): string {
  const dir = makeTempDir("mcedge-q454-");
  writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "addons", name: "Addons", version: "0.1.0", package: "dev.mcedge.addons", authors: ["MCEdge"], description: "Q454", license: "MIT", website: "", credits: "", logo: "", dependencies: [], ...(addons ? { addons } : {}) } }, null, 2));
  mkdirSync(join(dir, "textures"), { recursive: true });
  writeFileSync(join(dir, "textures/mob.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
  const write = (typeId: string, id: string, values: Record<string, unknown>) => {
    const t = typeRegistry().byId.get(typeId)!;
    mkdirSync(join(dir, "elements", t.folder), { recursive: true });
    writeFileSync(join(dir, "elements", t.folder, `${id}.json`), JSON.stringify({ ...newElement(t, id), ...values }, null, 2));
  };
  const mob = { mobModelTexture: "textures/mob.png", mobModelName: "Cow", spawnThisMob: false, ridable: true, canControlForward: true };
  write("living_entity", "horse", { ...mob, mobName: "Horse", canTow: true });
  if (withVehicle) {
    write("living_entity", "car", { ...mob, mobName: "Car", vehicle: true, fuel: [{ item: "minecraft:coal", seconds: 60 }] });
    const fuel = { block: "entity_vehicle_fuel", fields: { unit: "percent" }, inputs: { entity: { block: "dep_entity", fields: { dep: "entity" } } } };
    write("procedure", "show_fuel", { program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }] }, { x: 40, y: 140, blocks: [fuel] }] } });
  }
  return dir;
}

// ---- off: rejected by validation, left out by the generator
const off = makeProject([]);
const project = loadProject(off);
const issues = validateProject(project, off).filter((i) => i.code === "addonDisabled");
check(issues.some((i) => i.path === "living_entity/car.vehicle") && issues.some((i) => i.path === "living_entity/car.fuel"), "validation: car.vehicle and car.fuel use a disabled add-on");
check(issues.some((i) => i.path.startsWith("procedure/show_fuel.program.")), "validation: the fuel block in show_fuel uses a disabled add-on");
check(!issues.some((i) => i.path.startsWith("living_entity/horse")), "validation: the horse's hidden tow field is no use");
check(issues.every((i) => i.message.includes("Vehicles add-on")), `validation message names the add-on: ${issues[0]?.message}`);
const engine = listEngines().find((e) => e.id === "neoforge-1.21.5")!;
const { skipped } = generatedElements(project, engine);
check(skipped.some((s) => s.id === "car" && /Vehicles add-on/.test(s.reason)) && skipped.some((s) => s.id === "show_fuel"), "generator: car and show_fuel left out with the reason");
check(!skipped.some((s) => s.id === "horse"), "generator: the horse is generated");
// The CLI build turns the add-on on for a project that uses it (as opening it in the app does).
const before = makeProject();
const build = spawnSync("node", ["src/cli.ts", "build", before, "--target", "neoforge-1.21.5", "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
check(build.status === 0 && /turned on the vehicles add-on/.test(build.stdout), `CLI build turns the add-on on (exit ${build.status})`);
check(JSON.stringify(JSON.parse(readFileSync(join(before, "mcedge.json"), "utf8")).mod.addons) === '["vehicles"]', "mcedge.json: addons [\"vehicles\"]");
check(validateProject(loadProject(before), before).every((i) => i.code !== "addonDisabled"), "on: no add-on problems");

// ---- MCP
const used = await connect(makeProject());
try {
  const list = await used.call("list_project_addons");
  const vehicles = list.find((a: { id: string }) => a.id === "vehicles");
  check(vehicles?.enabled === true && vehicles.uses.includes("living_entity/car.vehicle") && vehicles.author === "MCEdge" && vehicles.engines.length === 5, "MCP: the server start turned it on; uses listed");
  check(String(await used.call("set_project_addon", { id: "vehicles", enabled: false }, true)).includes("is in use"), "MCP: off refused while used");
} finally {
  await used.close();
}
const plain = await connect(makeProject(undefined, false));
try {
  check((await plain.call("list_project_addons")).find((a: { id: string }) => a.id === "vehicles")?.enabled === false, "MCP: a project without vehicles keeps it off");
  const hasField = async () => JSON.stringify(await plain.call("element_type_schema", { type: "living_entity", compact: true, page: "behaviour" })).includes("vehicleMovement");
  const hasBlock = async () => (await plain.call("procedure_blocks", { query: "entity_vehicle_fuel" })).blocks.some((b: { id: string }) => b.id === "entity_vehicle_fuel");
  check(!(await hasField()) && !(await hasBlock()), "MCP off: element_type_schema and procedure_blocks hide the vehicle field and block");
  const created = await plain.call("create_element", { type: "living_entity", id: "kart", values: { ridable: true, vehicle: true } });
  check(created.issues.some((i: { code: string }) => i.code === "addonDisabled"), "MCP off: create_element reports the disabled add-on");
  await plain.call("delete_element", { type: "living_entity", id: "kart" });
  const on = await plain.call("set_project_addon", { id: "vehicles", enabled: true });
  check(on.mod.addons.includes("vehicles") && (await hasField()) && (await hasBlock()), "MCP on: field and block are offered");
  check(!(await plain.call("set_project_addon", { id: "vehicles", enabled: false })).mod.addons.length, "MCP: off when unused");
  check(String(await plain.call("set_project_addon", { id: "nope", enabled: true }, true)).includes("no project add-on"), "MCP: an unknown add-on is refused");
} finally {
  await plain.close();
}
console.log(failed ? "FAILED" : "PASS");
process.exit(failed ? 1 : 0);
