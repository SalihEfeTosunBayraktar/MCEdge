/**
 * Q454: project add-ons in Workspace settings. The example project (plus a ridable mob) lists the Vehicles add-on off,
 * and the mob's form has no vehicle fields; turning it on saves mod.addons and the fields appear; turning it off again
 * hides them. Validation, generation and MCP are checked by tools/codegen-test/q454-vehicles-addon-check.ts.
 * Screenshots go to design/q454/.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { assert, evidence, exampleProject, openDetails, run, type App } from "./cdp.ts";

const project = exampleProject();
const OUT = evidence("design/q454");
const type = typeRegistry().byId.get("living_entity")!;
mkdirSync(join(project, "elements", type.folder), { recursive: true });
writeFileSync(join(project, "elements", type.folder, "pony.json"),
  JSON.stringify({ ...newElement(type, "pony"), mobName: "Pony", ridable: true, canControlForward: true }, null, 2));
const addons = () => (JSON.parse(readFileSync(join(project, "mcedge.json"), "utf8")).mod.addons ?? []) as string[];
const vehicleLabel = (JSON.parse(readFileSync("config/project-addons/vehicles.json", "utf8")).fields[0].fields[0].label) as string;
const hasVehicleField = (app: App) => app.eval<boolean>(`[...document.querySelectorAll(".efrow > label")].some((l) => l.textContent.trim() === ${JSON.stringify(vehicleLabel)})`);

async function openPony(app: App): Promise<void> {
  await app.click(".rtab", "Mod elements");
  await app.waitFor(`document.querySelector(".tile")`);
  await app.click(".tile", "pony", { double: true });
  await app.waitFor(`document.querySelector(".pageindex")`);
  await app.click(".pageindex .pgi", "Behavior");
  await app.waitFor(`[...document.querySelectorAll(".efrow > label")].some((l) => l.textContent.includes("Can be ridden"))`);
}

async function setVehicles(app: App, state: "on" | "off"): Promise<void> {
  await app.click(".rtab", "Workspace settings");
  await app.click(".view [role=tab]", "Add-ons");
  await app.click(".view .grid tbody tr", "Vehicles");
  await openDetails(app);
  await app.waitFor(`document.querySelector("select[aria-label='Vehicles']")`);
  await app.setValue("select[aria-label='Vehicles']", state);
  await app.sleep(800);
  await app.waitFor(`!document.querySelector(".smsg.saving")`);
}

await run(async (app) => {
  await openPony(app);
  assert(!(await hasVehicleField(app)), "off: no vehicle field on a ridable mob");
  await app.click(".ctxbar [data-crumb=section]");

  await setVehicles(app, "on");
  assert(JSON.stringify(addons()) === '["vehicles"]', `on saved: ${JSON.stringify(addons())}`);
  await app.shot(`${OUT}/settings-addons-dark.png`);
  await openPony(app);
  assert(await hasVehicleField(app), `on: the "${vehicleLabel}" field shows`);
  await app.click(".ctxbar [data-crumb=section]");

  await setVehicles(app, "off");
  assert(addons().length === 0, `off saved: ${JSON.stringify(addons())}`);
  await openPony(app);
  assert(!(await hasVehicleField(app)), "off again: the vehicle field is hidden");
  console.log("PASS q454 project add-ons");
}, { project });
