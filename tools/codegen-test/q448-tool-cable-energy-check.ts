// Q448 + Q449 + Q450 on all 5 engines.
//  Q448: a tool with durability (usageCount) 0 is unbreakable. The modern engines get the unbreakable component (a
//        0-use tool would break at its first use); 1.16.5 reads 0 uses as not damageable.
//  Q449: connectedPattern "Cable": six connection states, a multipart blockstate with an arm per direction, the shape
//        table, and the neighbour test through the engine's energy / item API.
//  Q450: energy between blocks of one mod goes by role, and two "both" blocks (relays) balance their fill ratios.
// Generated code is read on every engine (no Gradle). `--run [engine...]` also runs a scenario on a headless dedicated
// server per engine (heavy: Gradle + server, no game client):
//  - a durability-0 pickaxe mines 5 stones and is still there, undamaged, not damageable; a durability-3 pickaxe mining 2
//    is damaged by 2 (so the harness really damages tools);
//  - a cable placed first shows east=true toward an energy block and west=false toward stone, east=false again once the
//    neighbour is gone; a pipe that connects to items shows south=true toward a chest and east=false toward an energy block;
//  - generator (20000, 20 %) -> small cable -> battery set to both: the battery ends with most of the energy; a battery set
//    to both (50000) -> small cable -> pulling sink: the sink fills.
// usage: node tools/codegen-test/q448-tool-cable-energy-check.ts [--run neoforge-26.3 fabric-1.21.5]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "qcheck";
const dir = makeTempDir("mcedge-q448-");
const pkg = "dev.mcedge.qcheck";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "QCheck", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q448", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/block.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
writeFileSync(join(dir, "textures/pick.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_pickaxe.png")));

// ---- Elements
const pick = { texture: "textures/pick.png", toolType: "Pickaxe", blockDropsTier: "STONE", efficiency: 6 };
write("tool", "drill0", { ...pick, name: "Drill 0", usageCount: 0 });
write("tool", "drill3", { ...pick, name: "Drill 3", usageCount: 3 });
const energy = { texture: "textures/block.png", hasEnergyStorage: true, energyCapacity: 1000, energyMaxReceive: 1000, energyMaxExtract: 1000, energyInitial: 0 };
write("block", "cable", { ...energy, name: "Cable", connectedPattern: "Cable", energyTransfer: "both", energyTransferRate: 1000 });
write("block", "pipe", { texture: "textures/block.png", name: "Pipe", connectedPattern: "Cable", connectedEnergy: false, connectedItems: true, connectedSame: true });
write("block", "gen", { ...energy, name: "Gen", energyCapacity: 100000, energyInitial: 20000, energyTransfer: "push", energyTransferRate: 1000 });
write("block", "bat", { ...energy, name: "Battery", energyCapacity: 100000, energyTransfer: "both", energyTransferRate: 1000 });
write("block", "bat_full", { ...energy, name: "Full battery", energyCapacity: 100000, energyInitial: 50000, energyTransfer: "both", energyTransferRate: 1000 });
write("block", "sink", { ...energy, name: "Sink", energyCapacity: 5000, energyTransfer: "pull", energyTransferRate: 1000 });

// ---- Procedures
type Node = Record<string, unknown>;
const proc = (id: string, returnType: string, blocks: Node[]) =>
  write("procedure", id, { title: id, returnType, program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
const stored = (p: number[]): Node => ({ block: "text_from_number", inputs: { value: { block: "block_energy", fields: { what: "stored" }, inputs: { x: p[0], y: p[1], z: p[2] } } } });
const joined = (...parts: (string | Node)[]): Node => parts.reduce((a, b) => ({ block: "text_join", inputs: { a, b } }) as Node) as Node;
const energies = (id: string, ps: number[][]) => proc(id, "string", [{ block: "return_text", inputs: { value: joined(...ps.flatMap((p, i) => [i ? " " : "", stored(p)])) } }]);
// Mining: the held tool breaks n stones from (x, y, z) on, as the player does (damaging the tool).
const mine = (id: string, n: number) => proc(id, "string", [["forge-1.16.5", "1.16.5", "forge"], ["neoforge-1.21.1", "1.21.1", "neoforge"], ["neoforge-1.21.5", "1.21.5", "neoforge"], ["neoforge-26.3", "26.3", "neoforge"], ["fabric-1.21.5", "1.21.5", "fabric"], ["fabric-26.3", "26.3", "fabric"]].map(([, gen, loader]) => {
  const legacy = gen === "1.16.5";
  const Player = legacy ? "net.minecraft.entity.player.ServerPlayerEntity" : "net.minecraft.server.level.ServerPlayer";
  const Pos = legacy ? "net.minecraft.util.math.BlockPos" : "net.minecraft.core.BlockPos";
  const Stack = legacy ? "net.minecraft.item.ItemStack" : "net.minecraft.world.item.ItemStack";
  return { block: "java_code", fields: { gen, loader, deps: "x,y,z,entity", imports: "", code: `${Player} p = (${Player}) entity;
int ok = 0;
for (int i = 0; i < ${n}; i++) if (p.gameMode.destroyBlock(new ${Pos}((int) x + i, (int) y, (int) z))) ok++;
${Stack} st = p.getMainHandItem();
return ok + " " + (st.isEmpty() ? "gone" : "kept") + " " + st.getDamageValue() + " " + st.isDamageableItem();` } };
}));
mine("mine5", 5);
mine("mine2", 2);

const CABLE = [10, 101, 0];
const energyReading = (id: string, ps: number[][]) => energies(id, ps);
energyReading("line_a", [[20, 101, 0], [21, 101, 0], [22, 101, 0]]);
energyReading("line_b", [[20, 101, 4], [21, 101, 4], [22, 101, 4]]);

// ---- Generated code on every engine
const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const legacy = e.minecraft === "1.16.5";
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  assert.doesNotMatch(out.stdout + out.stderr, /block\/(cable|pipe)|tool\/drill/, `${e.id}: no warning about the elements`);
  const root = join(dir, "out", e.id);
  const read = (path: string) => readFileSync(join(root, base, path), "utf8");
  const asset = (path: string) => JSON.parse(readFileSync(join(root, "src/main/resources/assets", MOD, path), "utf8"));
  // Q448
  const UNBREAKABLE = `DataComponents.UNBREAKABLE, ${e.minecraft === "1.21.1" ? "new net.minecraft.world.item.component.Unbreakable(true)" : "net.minecraft.util.Unit.INSTANCE"}`;
  if (legacy) assert.ok(!read("item/Drill0Tool.java").includes("UNBREAKABLE") && read("item/Drill0Tool.java").includes("getUses() { return 0; }"), `${e.id}: 1.16.5 reads 0 uses as not damageable`);
  else {
    assert.ok(read("item/Drill0Tool.java").includes(UNBREAKABLE), `${e.id}: a durability 0 tool is unbreakable`);
    assert.ok(!read("item/Drill3Tool.java").includes("UNBREAKABLE"), `${e.id}: a tool with durability keeps breaking`);
  }
  // Q449
  const cable = read("block/CableBlock.java");
  const pipe = read("block/PipeBlock.java");
  for (const d of ["NORTH", "EAST", "SOUTH", "WEST", "UP", "DOWN"]) assert.ok(cable.includes(`BooleanProperty ${d} = `) && cable.includes(`.setValue(${d}, joins(world, pos,`), `${e.id}: cable state ${d}`);
  assert.equal(cable.split("updateShape(").length - 1, 2, `${e.id}: one updateShape`);
  assert.ok(cable.includes("return connect(super.updateShape("), `${e.id}: a neighbour change updates the states`);
  const ENERGY: Record<string, string> = {
    "forge-1.16.5": "entity.getCapability(net.minecraftforge.energy.CapabilityEnergy.ENERGY, face).isPresent()",
    "neoforge-1.21.1": "level.getCapability(net.neoforged.neoforge.capabilities.Capabilities.EnergyStorage.BLOCK, other, face) != null",
    "neoforge-1.21.5": "level.getCapability(net.neoforged.neoforge.capabilities.Capabilities.EnergyStorage.BLOCK, other, face) != null",
    "neoforge-26.3": "level.getCapability(net.neoforged.neoforge.capabilities.Capabilities.Energy.BLOCK, other, face) != null",
    "fabric-1.21.5": "team.reborn.energy.api.EnergyStorage.SIDED.find(level, other, face) != null",
    "fabric-26.3": "team.reborn.energy.api.EnergyStorage.SIDED.find(level, other, face) != null",
  };
  const ITEMS: Record<string, string> = {
    "forge-1.16.5": "net.minecraftforge.items.CapabilityItemHandler.ITEM_HANDLER_CAPABILITY, face).isPresent()",
    "neoforge-1.21.1": "Capabilities.ItemHandler.BLOCK, other, face) != null",
    "neoforge-1.21.5": "Capabilities.ItemHandler.BLOCK, other, face) != null",
    "neoforge-26.3": "Capabilities.Item.BLOCK, other, face) != null",
    "fabric-1.21.5": "net.fabricmc.fabric.api.transfer.v1.item.ItemStorage.SIDED.find(level, other, face) != null",
    "fabric-26.3": "net.fabricmc.fabric.api.transfer.v1.item.ItemStorage.SIDED.find(level, other, face) != null",
  };
  assert.ok(cable.includes(ENERGY[e.id]) && !cable.includes(ITEMS[e.id]), `${e.id}: the cable asks the energy API only`);
  assert.ok(pipe.includes(ITEMS[e.id]) && !pipe.includes(ENERGY[e.id]), `${e.id}: the pipe asks the item API only`);
  const state = asset("blockstates/cable.json");
  assert.equal(state.multipart.length, 7, `${e.id}: the centre and six arms`);
  const arm = (d: string) => state.multipart.find((p: any) => p.when?.[d] === "true").apply;
  assert.deepEqual([arm("north"), arm("east"), arm("south"), arm("west"), arm("up"), arm("down")].map((a: any) => [a.x ?? 0, a.y ?? 0]), [[0, 0], [0, 90], [0, 180], [0, 270], [270, 0], [90, 0]], `${e.id}: arms turn to their directions`);
  for (const f of ["cable", "cable_arm", "cable_inventory"]) assert.ok(existsSync(join(root, "src/main/resources/assets", MOD, `models/block/${f}.json`)), `${e.id}: model ${f}`);
  assert.match(cable, /new [\w.]+\[64\]/, `${e.id}: a shape for each of the 64 combinations`);
  console.log(`${e.id}: generated code OK`);
}

// Q450 in numbers: the generated balance() rule, replayed on the reported setup (a big battery set to both next to a small cable).
{
  const balance = (fs: number, fc: number, ts: number, tc: number, max: number) => Math.min(max, Math.floor((fs * tc - ts * fc) / (fc + tc)));
  let bat = 50000, wire = 0;
  for (let tick = 0; tick < 5; tick++) {
    // the battery's turn, then the cable's, as in the world; the cable has no other neighbour
    const push = balance(bat, 100000, wire, 1000, 1000);
    if (push > 0) { bat -= push; wire += push; }
    const back = balance(wire, 1000, bat, 100000, 1000);
    if (back > 0) { wire -= back; bat += back; }
  }
  assert.ok(wire > 0 && wire <= 1000 * 0.5 + 1 && Math.abs(wire / 1000 - bat / 100000) < 0.01, `the cable settles at the battery's fill ratio instead of handing everything back (cable ${wire}, battery ${bat})`);
  console.log(`balance replay OK (cable ${wire}, battery ${bat})`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const cmd = (label: string, command: string) => ({ op: "command", label, command });
    const wait = (ticks: number) => ({ op: "wait", ticks });
    const call = (label: string, procedure: string, expect?: string, args?: Record<string, number>) => ({ op: "call", label, procedure, ...(expect === undefined ? {} : { expect }), ...(args ? { args } : {}) });
    const sides = (...s: string[]) => ({ matches: s.map((x) => `(?=.*${x})`).join("") });
    const block = (label: string, pos: number[], ...s: string[]) => ({ label, op: "read", what: "block", pos, expect: sides(...s) });
    const at = (x: number, y: number, z: number) => `${x} ${y} ${z}`;
    const steps = [
      { op: "command", command: "forceload add 0 0 40 40" },
      wait(40),
      { op: "player", name: "Dev", pos: [2.5, 101, -2.5] },
      cmd("survival", "gamemode survival Dev"),
      // Q448: stones to mine along x = 30..34 and 40..41.
      // The world is random terrain: the row may already be stone, and a fill that changes nothing throws. Glass first.
      cmd("glass row", "fill 30 101 0 37 101 0 minecraft:glass"),
      cmd("stones", "fill 30 101 0 34 101 0 minecraft:stone"),
      cmd("more stones", "fill 36 101 0 37 101 0 minecraft:stone"),
      { label: "hold the durability 0 pickaxe", op: "give", item: `${MOD}:drill0`, count: 1, hold: true },
      call("durability 0: five stones mined, the tool is kept, undamaged and not damageable", "mine5", "5 kept 0 false", { x: 30, y: 101, z: 0 }),
      { label: "hold the durability 3 pickaxe", op: "give", item: `${MOD}:drill3`, count: 1, hold: true },
      call("durability 3: two stones mined, the tool is damaged by 2 and damageable", "mine2", "2 kept 2 true", { x: 36, y: 101, z: 0 }),
      // Q449: a cable placed first, neighbours placed after it (a placed block updates its neighbours' states).
      cmd("cable", `setblock ${at(...(CABLE as [number, number, number]))} ${MOD}:cable`),
      cmd("energy block east", `setblock 11 101 0 ${MOD}:bat`),
      // Random terrain may already have stone here, and a setblock that changes nothing throws. Glass first.
      cmd("glass west", "setblock 9 101 0 minecraft:glass"),
      cmd("stone west", "setblock 9 101 0 minecraft:stone"),
      wait(5),
      block("cable: east toward the energy block, west and up not", CABLE, "east=true", "west=false", "up=false", "north=false"),
      cmd("the energy block goes", "setblock 11 101 0 minecraft:air"),
      wait(5),
      block("cable: east is gone with the neighbour", CABLE, "east=false", "west=false"),
      cmd("a chest south of the pipe", "setblock 20 101 20 minecraft:chest"),
      cmd("pipe", `setblock 20 101 19 ${MOD}:pipe`),
      cmd("energy block east of the pipe", `setblock 21 101 19 ${MOD}:bat`),
      cmd("a second pipe west", `setblock 19 101 19 ${MOD}:pipe`),
      wait(5),
      block("pipe: south toward the chest, west toward the pipe, not east toward the energy block", [20, 101, 19], "south=true", "west=true", "east=false", "up=false"),
      // Q450 line A: generator (20000 of 100000) -> small cable -> battery (both).
      cmd("generator", `setblock 20 101 0 ${MOD}:gen`),
      cmd("battery", `setblock 22 101 0 ${MOD}:bat`),
      call("line A at the start: generator, cable, battery", "line_a", "20000 0 0"),
      cmd("cable between", `setblock 21 101 0 ${MOD}:cable`),
      // Q450 line B: battery (both, 50000) -> small cable -> pulling sink.
      cmd("full battery", `setblock 20 101 4 ${MOD}:bat_full`),
      cmd("sink", `setblock 22 101 4 ${MOD}:sink`),
      cmd("cable between", `setblock 21 101 4 ${MOD}:cable`),
      wait(150),
      call("line A after 150 ticks: generator, cable, battery", "line_a"),
      call("line B after 150 ticks: battery, cable, sink", "line_b"),
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q448-Q450", steps }, timeoutSeconds: 1500 });
    await mcp.close();
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    assert.ok(!result.fatal && result.failed === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    // A step that threw may still print "scenario OK": every step must be error-free and every probe must have passed.
    for (const s of result.steps ?? []) assert.ok(!s.error && s.pass !== false, `${engine}: step "${s.label ?? s.op}" failed: ${JSON.stringify(s)}`);
    const value = (label: string) => String((result.steps ?? []).find((s: any) => s.label === label)?.value ?? "");
    const a = value("line A after 150 ticks: generator, cable, battery").split(" ").map(Number);
    const b = value("line B after 150 ticks: battery, cable, sink").split(" ").map(Number);
    assert.equal(a.length, 3, `${engine}: line A read`);
    assert.ok(a[2] >= 15000 && a[0] <= 3000, `${engine}: the battery behind the cable received most of the generator's energy (generator ${a[0]}, cable ${a[1]}, battery ${a[2]})`);
    assert.ok(a[0] + a[1] + a[2] === 20000, `${engine}: no energy lost or made on line A (${a.join(" ")})`);
    assert.ok(b[2] >= 4000, `${engine}: the sink behind the cable and a both-battery filled (battery ${b[0]}, cable ${b[1]}, sink ${b[2]})`);
    assert.ok(b[0] + b[1] + b[2] === 50000, `${engine}: no energy lost or made on line B (${b.join(" ")})`);
    console.log(`${engine}: scenario OK (${result.passed} passed; line A ${a.join(" ")}; line B ${b.join(" ")})`);
  }
}
console.log(`q448-tool-cable-energy-check OK (${dir})`);
