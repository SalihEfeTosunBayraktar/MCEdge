// Q401: energy transfer between neighbouring blocks (energyTransfer, energyTransferRate, energyTransferSides) and the
// block_energy_move procedure block on all 5 engines, read from the generated output (temp project, no Gradle). The
// runtime proof is energy-check.sh (dedicated servers).
//  - declared on every engine;
//  - a pushing / pulling block ticks (getTicker, or ITickableTileEntity on 1.16.5), is an EnergyNode and moves energy
//    through the engine's energy API on the chosen sides at the chosen rate;
//  - "none", a rate of 0 or no side leave the block entity without a ticker or transfer code;
//  - block_energy_move calls the moveEnergy helper, which asks both storages before moving.
// usage: node tools/codegen-test/energy-transfer-check.ts
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { engineCoverage } from "../../src/engines/coverage.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { genOf } from "../../src/procedures/javaNames.ts";
import { generateTarget } from "../../src/generator/generate.ts";
import { createProject } from "../../src/ir/createProject.ts";
import { generatedBlocks } from "../../src/procedures/analyze.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { addElement } from "../ui-test/fixtures.ts";
import { makeTempDir } from "../test-temp.ts";

const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const dir = createProject({ parent: makeTempDir("mcedge-q401-"), modId: "et", name: "ET", package: "dev.mcedge.et", template: "empty" });
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/p.png"), PIXEL);
const energy = { texture: "textures/p.png", hasEnergyStorage: true, energyCapacity: 1000, energyMaxReceive: 500, energyMaxExtract: 500 };
addElement(dir, "block", "cable", { ...energy, name: "Cable", energyTransfer: "push", energyTransferRate: 64 });
addElement(dir, "block", "puller", { ...energy, name: "Puller", energyTransfer: "pull", energyTransferRate: 32, energyTransferSides: ["west", "up"] });
addElement(dir, "block", "hub", { ...energy, name: "Hub", energyTransfer: "both", energyTransferRate: 10 });
addElement(dir, "block", "store", { ...energy, name: "Store" });
addElement(dir, "block", "idle", { ...energy, name: "Idle", energyTransfer: "push", energyTransferRate: 10, energyTransferSides: [] });
addElement(dir, "procedure", "mover", { title: "mover", returnType: "none", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" },
  { block: "log", inputs: { text: { block: "text_from_number", inputs: { value: { block: "block_energy_move", inputs: { x: 0, y: 1, z: 0, x2: 1, y2: 1, z2: 0, amount: 50 } } } } } }] }] } });

const project = loadProject(dir);
const read = (path: string) => readFileSync(path, "utf8");
const engines = listEngines();
assert.equal(engines.length, 6, "six engines");
const API: Record<string, string> = {
  "forge-1.16.5": "getCapability(net.minecraftforge.energy.CapabilityEnergy.ENERGY, side.getOpposite())",
  "neoforge-1.21.1": "Capabilities.EnergyStorage.BLOCK, this.worldPosition.relative(side), side.getOpposite()",
  "neoforge-1.21.5": "Capabilities.EnergyStorage.BLOCK, this.worldPosition.relative(side), side.getOpposite()",
  "neoforge-26.3": "Capabilities.Energy.BLOCK, this.worldPosition.relative(side), side.getOpposite()",
  "fabric-1.21.5": "team.reborn.energy.api.EnergyStorage.SIDED.find(this.level, this.worldPosition.relative(side), side.getOpposite())",
  "fabric-26.3": "team.reborn.energy.api.EnergyStorage.SIDED.find(this.level, this.worldPosition.relative(side), side.getOpposite())",
};

for (const engine of engines) {
  const legacy = engine.minecraft === "1.16.5";
  const coverage = engineCoverage(engine);
  // The energy blocks count as generated on every engine (1.16.5 and Fabric had no energyHandler, so the editor and
  // procedure_blocks said they were not, and agents fell back to java_code).
  const generated = generatedBlocks(genOf(engine.minecraft), engine.loader as "forge" | "neoforge" | "fabric");
  for (const id of ["block_energy", "block_energy_receive", "block_energy_extract", "block_energy_move"]) assert.ok(generated.has(id), `${engine.id}: ${id} is generated`);
  for (const field of ["energyTransfer", "energyTransferRate", "energyTransferSides"]) assert.ok(coverage.block?.[field], `${engine.id}: block.${field} declared`);
  const out = join(dir, "out", engine.id);
  const result = generateTarget(project, dir, engine, out);
  assert.ok(!result.warnings.some((w) => /block\/|procedure\/mover/.test(w)), `${engine.id}: no warning: ${result.warnings.join("; ")}`);
  const java = join(out, "src/main/java/dev/mcedge/et");
  const be = (id: string) => read(join(java, `block/entity/${id}BlockEntity.java`));
  const block = (id: string) => read(join(java, `block/${id}Block.java`));
  const Dir = legacy ? "net.minecraft.util.Direction" : "net.minecraft.core.Direction";
  assert.ok(existsSync(join(java, "block/entity/EnergyNode.java")), `${engine.id}: EnergyNode interface`);

  const cable = be("Cable");
  assert.ok(cable.includes("dev.mcedge.et.block.entity.EnergyNode"), `${engine.id}: cable is an EnergyNode`);
  assert.ok(cable.includes(API[engine.id]), `${engine.id}: cable finds the neighbour through the engine's energy API`);
  assert.ok(cable.includes(`${Dir}.DOWN, ${Dir}.UP, ${Dir}.NORTH, ${Dir}.SOUTH, ${Dir}.WEST, ${Dir}.EAST}`), `${engine.id}: cable uses all six sides by default`);
  assert.ok(cable.includes("if (node == null || node.energyTakes())") && cable.includes("int limit = relay ? balance(") && cable.includes(": 64;") && cable.includes("if (limit > 0) moveEnergy(this.energyStorage, target, limit);"), `${engine.id}: cable pushes 64 per side, only into blocks that take energy`);
  assert.ok(/energyGives\(\) \{\s*return true;/.test(cable) && /energyTakes\(\) \{\s*return false;/.test(cable) && cable.includes("boolean relay = false && "), `${engine.id}: a pusher is a source, not a relay`);
  assert.ok(!cable.includes("moveEnergy(target, this.energyStorage"), `${engine.id}: cable does not pull`);
  const puller = be("Puller");
  assert.ok(puller.includes(`ENERGY_SIDES = {${Dir}.UP, ${Dir}.WEST}`), `${engine.id}: puller sides west and up only`);
  assert.ok(puller.includes("if ((node == null || node.energyGives()))") && puller.includes("if (limit > 0) moveEnergy(target, this.energyStorage, limit);") && puller.includes(": 32;"), `${engine.id}: puller pulls 32 per side, only from blocks that give energy`);
  const hub = be("Hub");
  assert.ok(hub.includes("int pushed = 0;") && hub.includes("if (limit > 0) pushed = moveEnergy(this.energyStorage, target, limit);") && hub.includes("if (pushed == 0 && (node == null || node.energyGives()))"), `${engine.id}: hub pushes, then pulls when nothing was pushed`);
  assert.ok(hub.includes("boolean relay = true && node != null && node.energyGives() && node.energyTakes();") && hub.includes("private static int balance(double fromStored"), `${engine.id}: two both-blocks balance their fill ratios`);
  for (const id of ["Store", "Idle"]) {
    assert.ok(!be(id).includes("transferEnergy") && !be(id).includes("EnergyNode"), `${engine.id}: ${id} has no transfer`);
    assert.ok(!block(id).includes("getTicker"), `${engine.id}: ${id} does not tick`);
  }
  if (legacy) {
    assert.ok(cable.includes("net.minecraft.tileentity.ITickableTileEntity") && /public void tick\(\) \{\s*transferEnergy\(\);/.test(cable), "1.16.5: the tile entity ticks the transfer");
  } else {
    assert.ok(block("Cable").includes("if (blockEntity instanceof dev.mcedge.et.block.entity.CableBlockEntity machine) machine.transferEnergy();"), `${engine.id}: the block ticks the transfer on the server`);
  }
  if (engine.minecraft === "26.3" && engine.loader === "neoforge") assert.ok(/Transaction simulation = [\w.]+\.openRoot\(\)/.test(cable) && cable.includes("transaction.commit();"), "neoforge-26.3: simulated, then committed");
  if (engine.loader === "fabric") {
    assert.ok(cable.includes("team.reborn.energy.api.EnergyStorageUtil.move(from, to, max, null)"), `${engine.id}: Team Reborn Energy move`);
    assert.ok(cable.includes("public int receiveEnergy(int amount, boolean simulate)") && cable.includes("if (!simulate) transaction.commit();"), `${engine.id}: simulated receive for block_energy_move`);
    assert.ok(read(join(out, "build.gradle")).includes("teamreborn:energy"), `${engine.id}: Team Reborn Energy bundled`);
  }
  const helpers = read(join(java, "procedures/ProcedureHelpers.java"));
  assert.ok(/static double moveEnergy\([\w.]+ world, double x, double y, double z, double x2, double y2, double z2, double amount\)/.test(helpers), `${engine.id}: moveEnergy helper`);
  assert.ok(read(join(java, "procedures/MoverProcedure.java")).includes("moveEnergy("), `${engine.id}: block_energy_move calls moveEnergy`);
  console.log(`${engine.id}: energy transfer OK`);
}
console.log("energy-transfer-check OK");
