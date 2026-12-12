// Q405: a block entity made only for energy, a tank, vibrations or a plant's data has no item container on any engine
// (no WorldlyContainer / ISidedInventory, no item handler capability, no saved "Items"), while a block with its own
// inventory keeps its container and its item capability, read from the generated output (temp project, no Gradle).
// usage: node tools/codegen-test/q405-no-item-container-check.ts
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { generateTarget } from "../../src/generator/generate.ts";
import { createProject } from "../../src/ir/createProject.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { addElement } from "../ui-test/fixtures.ts";
import { makeTempDir } from "../test-temp.ts";

const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const dir = createProject({ parent: makeTempDir("mcedge-q405-"), modId: "ni", name: "NI", package: "dev.mcedge.ni", template: "empty" });
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/p.png"), PIXEL);
const base = { texture: "textures/p.png" };
addElement(dir, "block", "battery", { ...base, name: "Battery", hasEnergyStorage: true, energyCapacity: 1000, energyMaxReceive: 100, energyMaxExtract: 100 });
addElement(dir, "block", "tank", { ...base, name: "Tank", isFluidTank: true, fluidCapacity: 4000 });
addElement(dir, "block", "both", { ...base, name: "Both", hasEnergyStorage: true, energyCapacity: 1000, isFluidTank: true, fluidCapacity: 4000, inventoryStackSize: 500 });
addElement(dir, "block", "listener", { ...base, name: "Listener", sensitiveToVibration: true, vibrationSensitivityRadius: 5 });
addElement(dir, "block", "chest", { ...base, name: "Chest", hasInventory: true, inventorySize: 9, inventoryInSlotIDs: [{ slot: 0 }], inventoryOutSlotIDs: [{ slot: 1 }] });
addElement(dir, "block", "powered_chest", { ...base, name: "Powered Chest", hasInventory: true, inventorySize: 2, hasEnergyStorage: true, energyCapacity: 1000, isFluidTank: true, fluidCapacity: 4000 });

const project = loadProject(dir);
const read = (path: string) => readFileSync(path, "utf8");
const engines = listEngines();
assert.equal(engines.length, 5, "five engines");

for (const engine of engines) {
  const legacy = engine.minecraft === "1.16.5";
  const out = join(dir, "out", engine.id);
  const result = generateTarget(project, dir, engine, out);
  assert.deepEqual(result.skipped.filter((s) => s.typeId === "block"), [], `${engine.id}: nothing skipped`);
  const java = join(out, "src/main/java/dev/mcedge/ni");
  const be = (name: string) => read(join(java, `block/entity/${name}BlockEntity.java`));
  const itemless = ["Battery", "Tank", "Both", ...(legacy ? [] : ["Listener"])];
  for (const name of itemless) {
    const code = be(name);
    for (const marker of ["WorldlyContainer", "ISidedInventory", "getContainerSize", "getSlotsForFace", "canPlaceItemThroughFace", "ItemHandler", "SidedInvWrapper", "InvWrapper", "ContainerHelper", "ItemStackHelper", "NonNullList"]) {
      assert.ok(!code.includes(marker), `${engine.id}: ${name} has no ${marker}`);
    }
    assert.ok(!code.includes("this.items"), `${engine.id}: ${name} has no item list`);
  }
  for (const name of ["Chest", "PoweredChest"]) {
    const code = be(name);
    assert.ok(code.includes(legacy ? "ISidedInventory" : "WorldlyContainer"), `${engine.id}: ${name} keeps its container`);
    assert.ok(code.includes("getSlotsForFace") && code.includes("this.items"), `${engine.id}: ${name} keeps its slots`);
    assert.ok(code.includes(legacy ? "ITEM_HANDLER_CAPABILITY" : "ContainerHelper.saveAllItems"), `${engine.id}: ${name} keeps its item ${legacy ? "capability" : "saving"}`);
  }
  assert.ok(be("PoweredChest").includes("energyStorage") && be("PoweredChest").includes("fluidTank"), `${engine.id}: a powered chest keeps energy and tank`);
  // Energy and tank stay reachable on the item-less blocks.
  assert.ok(be("Battery").includes("energyStorage") && be("Tank").includes("fluidTank"), `${engine.id}: energy and tank kept`);
  if (legacy) assert.ok(be("Battery").includes("CapabilityEnergy.ENERGY") && !be("Battery").includes("setRemoved"), `${engine.id}: energy capability kept, no item handler cleanup`);

  // The engine's item registration lists only the blocks with slots.
  const sources = readdirRecursive(java);
  const main = read(sources.find((f) => f.endsWith("BlockEntities.java"))!);
  assert.ok(main.includes("BATTERY") && main.includes("CHEST"), `${engine.id}: block entity types registered`);
  const mod = readdirRecursive(java).map(read).join("\n");
  if (engine.loader === "neoforge") {
    assert.ok(/(Item|ItemHandler)\.BLOCK, [\w.]*\.CHEST\.get\(\)/.test(mod) && /(Item|ItemHandler)\.BLOCK, [\w.]*\.POWERED_CHEST\.get\(\)/.test(mod), `${engine.id}: item capability for the blocks with slots`);
    assert.ok(!/(Item|ItemHandler)\.BLOCK, [\w.]*\.(BATTERY|TANK|BOTH|LISTENER)\.get\(\)/.test(mod), `${engine.id}: item capability only for blocks with slots`);
  }
  // Breaking a block with no slots drops nothing and the block keeps no comparator output.
  const battery = read(join(java, "block/BatteryBlock.java"));
  assert.ok(!battery.includes("hasAnalogOutputSignal") && !battery.includes("InventoryHelper") && !battery.includes("Containers.dropContents"), `${engine.id}: no comparator or drop code on a block with no slots`);
}
console.log("ok: no item container on item-less block entities, kept on blocks with slots, on 5 engines");

function readdirRecursive(root: string): string[] {
  return readdirSync(root).flatMap((n) => (statSync(join(root, n)).isDirectory() ? readdirRecursive(join(root, n)) : [join(root, n)])).filter((f) => f.endsWith(".java"));
}
