// Q441: multiblock structures with a controller block (`structureController`, `structurePattern`), on all 5 engines.
// Generated code and resources on every engine (no Gradle):
//  - the controller's block entity carries its pattern (the checked cells relative to it) and checks it from its tick;
//    the controller and the member blocks of this mod named in the legend get a `formed` state property, and a state
//    override row can give the formed controller its own model;
//  - members are linked block entities that forward storages through the engine's API (NeoForge block capabilities,
//    Fabric ItemStorage / FluidStorage / Team Reborn EnergyStorage, Forge 1.16.5 getCapability) and their right-click
//    to the controller; the procedure blocks structure_formed and structure_members read both.
// `--run [engine...]` also builds the mod (Gradle) and runs two scenarios per engine on a headless dedicated server (no
// game client), the second after a restart of the same world:
//  - a 3x3x3 large furnace (casing, a log by tag, an air cell, the controller in the front wall) forms; the same built
//    turned a quarter forms; one with a wrong block does not; breaking a member unforms it and putting it back forms it;
//  - block_insert_item into a member and a vanilla hopper on a member land in the controller's inventory; energy given to a
//    member (block_energy_receive) and pushed into a member by a generator block reaches the controller; a right-click on a
//    member opens the controller's GUI (menus open for NeoForge and Forge fake players only); structure_members counts;
//  - after the restart the structure is still formed, counts the same and a member still forwards items.
// usage: node tools/codegen-test/q441-multiblock-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { genOf } from "../../src/procedures/javaNames.ts";
import { generatedBlocks } from "../../src/procedures/analyze.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "bigfurnace";
const dir = makeTempDir("mcedge-q441-");
const pkg = "dev.mcedge.bigfurnace";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Big Furnace", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q441", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
for (const name of ["casing", "core", "core_on", "gen"]) writeFileSync(join(dir, `textures/${name}.png`), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));

// ---- The structure: layers bottom to top, rows north to south; the controller (C) in the middle of the front (north) wall.
const LAYERS = [["ccc", "ccc", "ccc"], ["cCc", "cac", "ccc"], ["ccc", "cgc", "ccc"]];
const LEGEND = [{ key: "c", block: "casing" }, { key: "C", block: "controller" }, { key: "a", block: "minecraft:air" }, { key: "g", block: "#minecraft:logs" }];
const MEMBERS = 25; // 26 checked cells, the air one is not a member
write("gui", "furnace_gui", { title: "Big Furnace", type: 1, width: 176, height: 166, components: [0, 1, 2].map((id) => ({ kind: "slot", x: 8 + 18 * id, y: 20, id })) });
write("block", "furnace_core", {
  name: "Furnace Core", texture: "textures/core.png", hasInventory: true, inventorySize: 9, inventoryStackSize: 64,
  inventoryInSlotIDs: Array.from({ length: 9 }, (_, slot) => ({ slot })), inventoryOutSlotIDs: Array.from({ length: 9 }, (_, slot) => ({ slot })),
  guiBoundTo: "furnace_gui", openGUIOnRightClick: true,
  hasEnergyStorage: true, energyCapacity: 100000, energyInitial: 0, energyMaxReceive: 1000, energyMaxExtract: 1000,
  structureController: true, structurePattern: { layers: LAYERS, legend: LEGEND },
  states: [{ stateMap: { formed: "true" }, texture: "textures/core_on.png" }],
});
write("block", "casing", { name: "Furnace Casing", texture: "textures/casing.png" });
// Pushes its 500 energy into its neighbours, 100 per tick (Q401): through the engine's energy API, as other mods' cables do.
write("block", "generator", { name: "Generator", texture: "textures/gen.png", hasEnergyStorage: true, energyCapacity: 500, energyInitial: 500, energyMaxReceive: 0, energyMaxExtract: 100, energyTransfer: "push", energyTransferRate: 100 });

/** Quarter turns clockwise seen from above: [x, z] -> [-z, x] (as the generated matcher turns the pattern). */
const turn = (x: number, z: number, turns: number): [number, number] => {
  for (let i = 0; i < turns; i++) [x, z] = [-z, x];
  return [x, z];
};
const blockOf = (key: string) => (key === "c" ? `${MOD}:casing` : key === "C" ? `${MOD}:furnace_core` : key === "a" ? "minecraft:air" : "minecraft:oak_log");
/** The blocks of the structure built around a controller position in a turn, the controller last. */
function build(controller: number[], turns: number): { pos: number[]; key: string }[] {
  const cells: { pos: number[]; key: string }[] = [];
  LAYERS.forEach((layer, y) => layer.forEach((row, z) => [...row].forEach((key, x) => {
    const [dx, dz] = turn(x - 1, z, turns);
    cells.push({ pos: [controller[0] + dx, controller[1] + y - 1, controller[2] + dz], key });
  })));
  return [...cells.filter((c) => c.key !== "C"), ...cells.filter((c) => c.key === "C")];
}
const A = [10, 102, 2]; // turn 0: the structure reaches south of the controller
const B = [30, 102, 12]; // turn 1: west of it
const W = [10, 102, 22]; // turn 0 with one wrong block
const at = (p: number[], dx: number, dy: number, dz: number) => [p[0] + dx, p[1] + dy, p[2] + dz];
const memberTop = at(A, 0, 1, 0); // casing above the controller
const memberLow = at(A, 1, -1, 1); // a bottom casing
const memberWest = at(A, -1, 0, 1); // west wall casing: the generator stands west of it
const memberHopper = at(A, 0, 1, 2); // top back casing: a hopper above it
const wrongCell = at(W, -1, -1, 0); // a casing replaced by stone

// ---- Procedures: fixed positions, the scenario calls them.
const xyz = (p: number[]) => ({ x: p[0], y: p[1], z: p[2] });
const proc = (id: string, returnType: string, blocks: unknown[]) =>
  write("procedure", id, { title: id, returnType, program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
const text = (value: unknown) => ({ block: "text_from_number", inputs: { value } });
const join2 = (...parts: unknown[]) => parts.reduce((a, b) => ({ block: "text_join", inputs: { a, b } }));
const logic = (value: unknown) => ({ block: "text_from_logic", inputs: { value } });
const formed = (p: number[]) => logic({ block: "structure_formed", inputs: xyz(p) });
const members = (p: number[]) => text({ block: "structure_members", inputs: xyz(p) });
const slot = (p: number[], n: number) => ({ block: "block_slot_item", inputs: { ...xyz(p), slot: n } });
const stackText = (stack: unknown) => join2({ block: "item_id", inputs: { itemstack: stack } }, "x", text({ block: "item_count", inputs: { itemstack: stack } }));
const stack = (item: string, count: number) => ({ block: "item_stack", fields: { item }, inputs: { count } });
const insert = (p: number[]) => text({ block: "item_count", inputs: { itemstack: { block: "block_insert_item", inputs: { ...xyz(p), side: { block: "direction", fields: { value: "UP" } }, itemstack: stack("minecraft:cobblestone", 16) } } } });
proc("state_a", "string", [{ block: "return_text", inputs: { value: join2(formed(A), " ", formed(memberTop), " ", members(A), " ", members(memberLow)) } }]);
proc("state_b", "string", [{ block: "return_text", inputs: { value: join2(formed(B), " ", members(B)) } }]);
proc("state_w", "string", [{ block: "return_text", inputs: { value: join2(formed(W), " ", members(W)) } }]);
// What does not fit comes back: 0 into a member of the formed structure, all 16 into a member of the unformed one.
proc("insert_members", "string", [{ block: "return_text", inputs: { value: join2(insert(memberLow), " ", insert(at(W, 1, -1, 1))) } }]);
proc("core_slots", "string", [{ block: "return_text", inputs: { value: join2(stackText(slot(A, 0)), " ", stackText(slot(A, 1))) } }]);
proc("energy_member", "none", [{ block: "block_energy_receive", inputs: { ...xyz(memberTop), amount: 300 } }]);
proc("core_energy", "number", [{ block: "return_number", inputs: { value: { block: "block_energy", fields: { what: "stored" }, inputs: xyz(A) } } }]);

// ---- Generated code and resources
const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const legacy = e.minecraft === "1.16.5";
  const gen = genOf(e.minecraft);
  for (const id of ["structure_formed", "structure_members"]) assert.ok(generatedBlocks(gen, e.loader as "forge" | "neoforge" | "fabric").has(id), `${e.id}: ${id} is generated`);
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  assert.doesNotMatch(out.stdout + out.stderr, /block\/(furnace_core|casing)|structure_(formed|members)|not generated/, `${e.id}: no warning about the blocks`);
  const root = join(dir, "out", e.id);
  const read = (path: string) => readFileSync(join(root, base, path), "utf8");
  const core = read("block/FurnaceCoreBlock.java"), coreBe = read("block/entity/FurnaceCoreBlockEntity.java");
  const casing = read("block/CasingBlock.java"), casingBe = read("block/entity/CasingBlockEntity.java");
  // The pattern: 26 checked cells (the air cell too, the controller and nothing for "any" left out), turned by the matcher.
  const pattern = /STRUCTURE = new [\w.]+Structures\.Pattern\(new int\[\] \{([^}]*)\}, new int\[\] \{([^}]*)\}, new int\[\] \{([^}]*)\}, new String\[\] \{([^}]*)\}\)/.exec(coreBe);
  assert.ok(pattern, `${e.id}: the controller carries its pattern`);
  const matches = pattern[4].split(", ").map((s) => JSON.parse(s));
  assert.equal(matches.length, 26, `${e.id}: 26 checked cells`);
  assert.equal(matches.filter((m: string) => m === `${MOD}:casing`).length, 24, `${e.id}: 24 casings`);
  assert.ok(matches.includes("#minecraft:logs") && matches.includes("minecraft:air"), `${e.id}: the tag and the air cell`);
  assert.deepEqual([pattern[1], pattern[2], pattern[3]].map((s) => s.split(", ").map(Number)).map((a) => [Math.min(...a), Math.max(...a)]), [[-1, 1], [-1, 1], [0, 2]], `${e.id}: offsets from the controller`);
  assert.match(coreBe, /public void structureTick\(\)/, `${e.id}: the controller checks from its tick`);
  assert.ok(legacy ? /public void tick\(\) \{\s*structureTick\(\);/.test(coreBe) : /machine\.structureTick\(\)/.test(core), `${e.id}: the tick calls the check`);
  assert.ok(legacy ? core.includes(").structureRemoved();") : e.minecraft === "1.21.1" ? core.includes("controller.structureRemoved();") : coreBe.includes("structureRemoved();\n        this.items.clear();") || /preRemoveSideEffects[^}]*structureRemoved\(\);/.test(coreBe), `${e.id}: a broken controller unlinks its members`);
  for (const [name, code] of [["controller", core], ["member", casing]]) assert.match(code, /public static final [\w.]+BooleanProperty FORMED = [\w.]+BooleanProperty\.create\("formed"\);/, `${e.id}: the ${name} has the formed property`);
  assert.match(casing, /private static boolean useStructure\(/, `${e.id}: a member forwards its right-click`);
  assert.match(casingBe, /implements [^{]*StructurePart/, `${e.id}: the member block entity is a structure part`);
  assert.match(casingBe, /public void linkStructure\(/, `${e.id}: the member keeps its link`);
  assert.match(coreBe, /implements [^{]*StructurePart/, `${e.id}: the controller block entity is a structure part`);
  const registry = read(`init/BigfurnaceModBlockEntities.java`);
  assert.ok(registry.includes("CASING"), `${e.id}: the member has a block entity type`);
  const all = [read("BigfurnaceMod.java"), read("init/BigfurnaceModBlockEntities.java")].join("\n");
  if (e.loader === "neoforge") assert.equal(all.match(/entity\.structureCapability\(/g)?.length, 3, `${e.id}: item, energy and fluid capabilities forward`);
  if (e.loader === "fabric") for (const lookup of ["structureItems", "structureEnergy", "structureFluids"]) assert.ok(all.includes(`entity.${lookup}(side)`), `${e.id}: ${lookup} is registered`);
  if (legacy) assert.match(casingBe, /getCapability\([^)]*\) \{\s*if \(!this\.remove\) \{\s*[\w.]+ controller = structureController\(\);/, `${e.id}: 1.16.5 getCapability forwards first`);
  assert.ok(existsSync(join(root, base, "block/entity/Structures.java")), `${e.id}: the matcher`);
  assert.match(read("procedures/ProcedureHelpers.java"), /static boolean structureFormed\(/, `${e.id}: structureFormed helper`);
  assert.match(read("procedures/ProcedureHelpers.java"), /static double structureMembers\(/, `${e.id}: structureMembers helper`);
  // The formed controller has its own model (Q440 state rows), the unformed one the block's own.
  const state = JSON.parse(readFileSync(join(root, "src/main/resources/assets", MOD, "blockstates/furnace_core.json"), "utf8"));
  assert.equal(state.variants["formed=true"]?.model, `${MOD}:block/furnace_core_state0`, `${e.id}: formed model`);
  assert.equal(state.variants["formed=false"]?.model, `${MOD}:block/furnace_core`, `${e.id}: unformed model`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    const legacy = engine === "forge-1.16.5";
    const place = (label: string, p: number[], block: string) => ({ op: "setblock", label, pos: p, block });
    const call = (label: string, procedure: string, expect?: unknown) => ({ op: "call", label, procedure, ...(expect === undefined ? {} : { expect }) });
    const readBlock = (label: string, p: number[], expect: unknown) => ({ op: "read", what: "block", label, pos: p, expect });
    const wait = (ticks: number) => ({ op: "wait", ticks });
    const structure = (name: string, controller: number[], turns: number, wrong?: number[]) =>
      build(controller, turns).map((c, i) => place(`${name} ${i}`, c.pos, wrong && c.pos.join() === wrong.join() ? "minecraft:stone" : blockOf(c.key)));
    const fill = legacy ? "replaceitem block %p container.0 minecraft:dirt 4" : "item replace block %p container.0 with minecraft:dirt 4";
    const hopperAt = at(memberHopper, 0, 1, 0);
    // Menus open for NeoForge and Forge fake players (docs/MCP.md); on Fabric the right-click result is checked only.
    const menu = engine.startsWith("fabric") ? [] : [{ op: "read", what: "menu", label: "the right-click on a member opened the controller's GUI", expect: { contains: "FurnaceGui" } }, { op: "closeMenu" }];
    const first = [
      { op: "command", label: "forceload", command: "forceload add 0 0 40 40" },
      wait(20),
      { op: "command", label: "floor", command: "fill 0 100 0 40 100 40 minecraft:stone" },
      // "fill" fails when it changes nothing, so the clear always has one block to remove.
      place("clear marker", [0, 101, 0], "minecraft:stone"),
      { op: "command", label: "clear", command: "fill 0 101 0 40 106 40 minecraft:air" },
      ...structure("A", A, 0), ...structure("B", B, 1), ...structure("W", W, 0, wrongCell),
      wait(25),
      call("the large furnace formed: controller, member, member count at both", "state_a", `true true ${MEMBERS} ${MEMBERS}`),
      readBlock("the formed controller's state", A, { contains: "formed=true" }),
      readBlock("a formed member's state", memberTop, { contains: "formed=true" }),
      call("built a quarter turned it forms too", "state_b", `true ${MEMBERS}`),
      call("a wrong block keeps it from forming", "state_w", "false 0"),
      readBlock("the unformed member's state", at(W, 1, -1, 1), { contains: "formed=false" }),
      // Items: into a member through the engine's item API, and by a vanilla hopper on a member.
      call("an insert into a member fits; into an unformed member it comes back", "insert_members", "0 16"),
      place("hopper", hopperAt, "minecraft:hopper[facing=down]"),
      { op: "command", label: "hopper items", command: fill.replace("%p", hopperAt.join(" ")) },
      wait(60),
      call("both landed in the controller", "core_slots", "minecraft:cobblestonex16 minecraft:dirtx4"),
      // Energy: given to a member, then pushed into a member by a generator.
      call("energy into a member", "energy_member"),
      call("reached the controller", "core_energy", 300),
      place("generator", at(memberWest, -1, 0, 0), `${MOD}:generator`),
      wait(40),
      call("the generator's push reached the controller", "core_energy", 800),
      // GUI: a right-click on a member is the controller's.
      { op: "player", name: "Dev", pos: [A[0] + 0.5, 101, A[2] - 3.5] },
      { op: "useBlock", label: "right-click a member", pos: memberTop, face: "north", expect: "SUCCESS" },
      ...menu,
      // Breaking a member unforms it; putting it back forms it again.
      place("break a member", memberLow, "minecraft:air"),
      wait(15),
      call("a broken member unforms it", "state_a", "false false 0 0"),
      readBlock("the unformed controller's state", A, { contains: "formed=false" }),
      place("put it back", memberLow, `${MOD}:casing`),
      wait(15),
      call("it forms again", "state_a", `true true ${MEMBERS} ${MEMBERS}`),
      { op: "command", label: "save the world", command: "save-all flush" },
    ];
    // The forced chunks are saved with the world, so they load again on their own.
    const second = [
      wait(40),
      call("still formed after the restart", "state_a", `true true ${MEMBERS} ${MEMBERS}`),
      call("the quarter turned one too", "state_b", `true ${MEMBERS}`),
      call("the items stayed", "core_slots", "minecraft:cobblestonex16 minecraft:dirtx4"),
      call("a member still forwards energy after the restart", "energy_member"),
      call("the controller got it", "core_energy", 1100),
    ];
    const run = async (name: string, steps: unknown[]) => {
      // One server at a time; game mode stops the run before Gradle starts.
      if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
      const mcp = await connect(dir);
      const result = await mcp.call<any>("run_scenario", { engine, scenario: { name, steps }, timeoutSeconds: 1500 });
      await mcp.close();
      // The server log outlives the temp project (next to the worktree) for a failed run.
      if (result.log && existsSync(result.log)) copyFileSync(result.log, join(ROOT, "..", `q441-${engine}-server.log`));
      for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${s.error ? `ERROR ${s.error}` : JSON.stringify(s.value)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
      // A step that throws can still leave the run "OK" (Q444): every step error fails the check.
      const errors = (result.steps ?? []).filter((s: any) => s.error);
      assert.ok(!result.fatal && result.failed === 0 && !errors.length, `${engine}: ${name} failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
      return result;
    };
    const a = await run("Q441 multiblock", first);
    const b = await run("Q441 multiblock after a restart", second);
    console.log(`${engine}: scenarios OK (${a.passed} + ${b.passed} passed)`);
  }
}
console.log(`q441-multiblock-check OK (${dir})`);
