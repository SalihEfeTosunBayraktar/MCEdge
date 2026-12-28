// Q442: the stored energy of a block reaches the client, so a GUI energy bar (block_energy read on the client) shows it.
// How the GUI reads it: a screen runs its procedures on the client; block_energy asks the client's copy of the block entity
// (Forge/NeoForge capability, the block entity itself on Fabric). That copy is filled by the block entity update packet:
// every energy change calls storageChanged() -> sendBlockUpdated -> getUpdatePacket() carrying getUpdateTag(), which holds the
// saved "energyStorage" (an int, so values above 32767 survive; no ContainerData/data slots are involved).
// Generated code on every engine (no Gradle): the update packet and tag, the energy saved in them, the change hook.
// `--run [engine...]` also builds the mod (Gradle) and runs a scenario on a headless dedicated server per engine, without a
// client: the block entity's update packet is taken as the server would send it, a fresh block entity (what the client
// creates) loads its tag, and the energy of that copy equals the server's (40000, 60000, 10000: all above 32767 or changing).
// Not verified here: the packet crossing the network and the GUI drawing the bar (needs a game client).
// usage: node tools/codegen-test/q442-energy-client-sync-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "sync";
const dir = makeTempDir("mcedge-q442-");
const pkg = "dev.mcedge.sync";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Sync", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q442", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/plain.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
write("block", "bank", { name: "Bank", texture: "textures/plain.png", hasEnergyStorage: true, energyCapacity: 1000000, energyInitial: 0, energyMaxReceive: 1000000, energyMaxExtract: 1000000 });

const BANK = [10, 101, 0];
const xyz = { x: BANK[0], y: BANK[1], z: BANK[2] };
const proc = (id: string, returnType: string, blocks: unknown[]) =>
  write("procedure", id, { title: id, returnType, program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
const give = (id: string, amount: number) => proc(id, "none", [{ block: "block_energy_receive", inputs: { ...xyz, amount } }]);
give("give_40000", 40000);
give("give_20000", 20000);
give("take_50000", -50000);

// The server's energy and the energy of a fresh block entity that loaded the update packet's tag, as "server client".
const BE = `${pkg}.block.entity.BankBlockEntity`;
const HOLDER = `${pkg}.procedures.BlockDataHolder`;
const READ: Record<string, (be: string) => string> = {
  "forge-1.16.5": (be) => `${be}.getCapability(net.minecraftforge.energy.CapabilityEnergy.ENERGY, null).map(e -> e.getEnergyStored()).orElse(-1)`,
  "neoforge-1.21.1": (be) => `((${BE}) ${be}).energyStorage().getEnergyStored()`,
  "neoforge-1.21.5": (be) => `((${BE}) ${be}).energyStorage().getEnergyStored()`,
  "neoforge-26.3": (be) => `((${BE}) ${be}).energyStorage().getAmountAsInt()`,
  "fabric-1.21.5": (be) => `((${HOLDER}) ${be}).energy(false)`,
  "fabric-26.3": (be) => `((${HOLDER}) ${be}).energy(false)`,
};
const probeCode = (engine: string) => {
  const read = READ[engine];
  if (engine === "forge-1.16.5") return `net.minecraft.util.math.BlockPos p = new net.minecraft.util.math.BlockPos(${BANK.join(", ")});
net.minecraft.tileentity.TileEntity be = world.getBlockEntity(p);
if (be == null) return "no block entity";
net.minecraft.network.play.server.SUpdateTileEntityPacket pk = be.getUpdatePacket();
if (pk == null) return "no update packet";
net.minecraft.tileentity.TileEntity fresh = be.getType().create();
fresh.load(be.getBlockState(), be.getUpdateTag()); // the packet is built from this tag (SUpdateTileEntityPacket.getTag does not resolve at runtime on 1.16.5)
return ${read("be")} + " " + ${read("fresh")};`;
  const load = engine.endsWith("26.3")
    ? "fresh.loadWithComponents(net.minecraft.world.level.storage.TagValueInput.create(net.minecraft.util.ProblemReporter.DISCARDING, world.registryAccess(), data.getTag()));"
    : "fresh.loadWithComponents(data.getTag(), world.registryAccess());";
  return `net.minecraft.core.BlockPos p = new net.minecraft.core.BlockPos(${BANK.join(", ")});
net.minecraft.world.level.block.entity.BlockEntity be = world.getBlockEntity(p);
if (be == null) return "no block entity";
if (!(be.getUpdatePacket() instanceof net.minecraft.network.protocol.game.ClientboundBlockEntityDataPacket data)) return "no update packet";
net.minecraft.world.level.block.entity.BlockEntity fresh = be.getType().create(p, be.getBlockState());
${load}
return ${read("be")} + " " + ${read("fresh")};`;
};
proc("probe", "string", Object.keys(READ).map((engine) => {
  const [loader, gen] = engine.split("-");
  return { block: "java_code", fields: { gen: gen === "1.16.5" ? "1.16.5" : gen, loader, deps: "world", imports: "", code: probeCode(engine) } };
}));

// ---- Generated code on every engine
const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  assert.doesNotMatch(out.stdout + out.stderr, /block\/bank/, `${e.id}: no warning about the block`);
  const be = readFileSync(join(dir, "out", e.id, base, "block/entity/BankBlockEntity.java"), "utf8");
  const legacy = e.minecraft === "1.16.5";
  assert.match(be, /getUpdatePacket\(\)/, `${e.id}: the block entity has an update packet`);
  assert.match(be, legacy ? /new net\.minecraft\.network\.play\.server\.SUpdateTileEntityPacket\(this\.worldPosition, 0, this\.getUpdateTag\(\)\)/ : /ClientboundBlockEntityDataPacket\.create\(this\)/, `${e.id}: the packet carries the tag`);
  assert.match(be, legacy ? /getUpdateTag\(\) \{\s*return this\.save\(/ : /getUpdateTag\([^)]*\) \{\s*return this\.saveWithoutMetadata\(/, `${e.id}: the update tag is the saved tag`);
  assert.match(be, /tag\.put\("energyStorage"|tag\.putInt\("energyStorage"|output\.putInt\("energyStorage"|\.serialize\(output\.child\("energyStorage"\)\)/, `${e.id}: the saved tag holds the energy`);
  assert.match(be, /private void storageChanged\(\) \{\s*this\.setChanged\(\);\s*if \(this\.level != null\) this\.level\.sendBlockUpdated\(/, `${e.id}: a change is sent to watching clients`);
  assert.doesNotMatch(be, /ContainerData|DataSlot/, `${e.id}: no data slots (shorts) involved`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const call = (label: string, procedure: string, expect?: string) => ({ op: "call", label, procedure, ...(expect === undefined ? {} : { expect }) });
    const wait = { op: "wait", ticks: 10 };
    const steps = [
      { op: "command", command: "forceload add 0 0 40 40" },
      { op: "wait", ticks: 20 },
      { op: "command", command: "fill 8 100 -2 14 100 4 minecraft:stone" },
      { op: "command", label: "place the energy block", command: `setblock ${BANK.join(" ")} ${MOD}:bank` },
      wait,
      call("empty: server and client copy", "probe", "0 0"),
      call("give 40000", "give_40000"), wait,
      call("40000 reaches the client copy (above 32767)", "probe", "40000 40000"),
      call("give 20000", "give_20000"), wait,
      call("60000 reaches the client copy", "probe", "60000 60000"),
      call("take 50000", "take_50000"), wait,
      call("10000 reaches the client copy after a drain", "probe", "10000 10000"),
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q442 energy client sync", steps }, timeoutSeconds: 1200 });
    await mcp.close();
    // The server log outlives the temp project (next to the worktree) for a failed run.
    if (result.log && existsSync(result.log)) copyFileSync(result.log, join(ROOT, "..", `q442-${engine}-server.log`));
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    assert.ok(!result.fatal && result.failed === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    // Q444: a step that threw may still print "scenario OK"; every step must be error-free and every probe must have passed.
    for (const s of result.steps ?? []) assert.ok(!s.error && s.pass !== false, `${engine}: step "${s.label ?? s.op}" failed: ${JSON.stringify(s)}`);
    assert.ok(result.passed >= 4, `${engine}: only ${result.passed} probes passed (4 expected)`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`q442-energy-client-sync-check OK (${dir})`);
