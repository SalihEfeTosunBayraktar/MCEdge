// Q495: a mob seated by entity_sit_on_block is saved with its seat: it survives a chunk unload and a server restart and
// still sits; no orphan or second seat is left, breaking the block or standing up still removes the seat, and a player who
// logged out while seated stands beside the block after logging in. (Before, the seat was never saved: the mob was lost
// with it, and the player landed at the world origin.)
// Generated code on every engine (no Gradle). `--run [engine...]` also runs three servers on one world, one after another
// (heavy: Gradle + server; no game client): seat the mobs; load and stop with /stop; look at them again.
// usage: node tools/codegen-test/q495-seat-restart-check.ts [--run neoforge-26.3 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { useFreeServerPort } from "../../src/build/runs.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "seatkeep";
const pkg = "dev.mcedge.seatkeep";
const dir = makeTempDir("mcedge-q495-");
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Seat Keep", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q495", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/seat.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
const seatBlock = (id: string, pose: string) => write("block", id, { name: id, texture: "textures/seat.png", seatable: true, seats: [{ x: 8, y: 0, z: 8, yaw: 90, pose }],
  boundingBoxes: [{ mx: 0, my: 0, mz: 0, Mx: 16, My: 8, Mz: 16, subtract: false }] });
seatBlock("chair", "sit");
seatBlock("bed", "lie");

const proc = (id: string, blocks: unknown[], variables: unknown[] = []) =>
  write("procedure", id, { title: id, returnType: "none", globalTrigger: "no_ext_trigger", program: { format: 1, variables, stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
const dep = (name: string) => ({ block: "dep_number", fields: { dep: name } });
const here = { x: dep("x"), y: dep("y"), z: dep("z") };
const mob = { block: "local_entity_get", fields: { var: "e" } };
const player = { block: "dep_entity", fields: { dep: "entity" } };
const each = (body: unknown) => [{ block: "for_each_entity", fields: { var: "e" }, inputs: { ...here, range: 1.5, do: [body] } }];
proc("sit_here", each({ block: "entity_sit_on_block", inputs: { entity: mob, ...here } }), [{ name: "e", type: "entity" }]);
proc("stand_here", each({ block: "entity_stand_up", inputs: { entity: mob } }), [{ name: "e", type: "entity" }]);
proc("player_sits", [{ block: "entity_sit_on_block", inputs: { entity: player, ...here } }]);
// What the server does with a seated player's vehicle at logout and login (PlayerList.remove, loadAndSpawnParentVehicle).
const java = (gen: string, deps: string, code: string) => ({ block: "java_code", fields: { deps, imports: "", gen, loader: "any", code } });
proc("relog", [java("1.21.5", "entity", `net.minecraft.server.level.ServerPlayer player = (net.minecraft.server.level.ServerPlayer) entity;
net.minecraft.nbt.CompoundTag out = new net.minecraft.nbt.CompoundTag();
player.saveWithoutId(out);
net.minecraft.world.entity.Entity seat = player.getVehicle();
player.stopRiding();
seat.setRemoved(net.minecraft.world.entity.Entity.RemovalReason.UNLOADED_WITH_PLAYER);
player.loadAndSpawnParentVehicle(out);`),
// 1.21.1 and 1.16.5 have no method for it: the vehicle part of PlayerList.placeNewPlayer.
java("1.21.1", "entity", `net.minecraft.server.level.ServerPlayer player = (net.minecraft.server.level.ServerPlayer) entity;
net.minecraft.server.level.ServerLevel level = player.serverLevel();
net.minecraft.nbt.CompoundTag out = player.saveWithoutId(new net.minecraft.nbt.CompoundTag());
net.minecraft.world.entity.Entity seat = player.getVehicle();
player.stopRiding();
seat.setRemoved(net.minecraft.world.entity.Entity.RemovalReason.UNLOADED_WITH_PLAYER);
if (out.contains("RootVehicle", 10)) {
    net.minecraft.world.entity.Entity back = net.minecraft.world.entity.EntityType.loadEntityRecursive(out.getCompound("RootVehicle").getCompound("Entity"), level, e -> level.addWithUUID(e) ? e : null);
    if (back != null) player.startRiding(back, true);
}`),
java("1.16.5", "entity", `net.minecraft.entity.player.ServerPlayerEntity player = (net.minecraft.entity.player.ServerPlayerEntity) entity;
net.minecraft.world.server.ServerWorld level = (net.minecraft.world.server.ServerWorld) player.level;
net.minecraft.nbt.CompoundNBT out = player.saveWithoutId(new net.minecraft.nbt.CompoundNBT());
net.minecraft.entity.Entity seat = player.getVehicle();
player.stopRiding();
level.despawn(seat);
if (out.contains("RootVehicle", 10)) {
    net.minecraft.entity.Entity back = net.minecraft.entity.EntityType.loadEntityRecursive(out.getCompound("RootVehicle").getCompound("Entity"), level, e -> level.addWithUUID(e) ? e : null);
    if (back != null) player.startRiding(back, true);
}`),
{ block: "java_code", fields: { deps: "entity", imports: "", gen: "26.3", loader: "any", code: `net.minecraft.server.level.ServerPlayer player = (net.minecraft.server.level.ServerPlayer) entity;
net.minecraft.world.level.storage.TagValueOutput out = net.minecraft.world.level.storage.TagValueOutput.createWithContext(net.minecraft.util.ProblemReporter.DISCARDING, player.registryAccess());
player.saveWithoutId(out);
net.minecraft.world.entity.Entity seat = player.getVehicle();
player.stopRiding();
seat.setRemoved(net.minecraft.world.entity.Entity.RemovalReason.UNLOADED_WITH_PLAYER);
player.loadAndSpawnParentVehicle(net.minecraft.world.level.storage.TagValueInput.create(net.minecraft.util.ProblemReporter.DISCARDING, player.registryAccess(), out.buildResult()));` } }]);

// How long the far pig ticked since it was loaded: small after a real chunk reload.
write("procedure", "far_ticks", { title: "far_ticks", returnType: "number", globalTrigger: "no_ext_trigger", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" },
  java("26.3", "world", `for (net.minecraft.world.entity.Entity e : ((net.minecraft.server.level.ServerLevel) world).getAllEntities()) if (e.entityTags().contains("on_far")) return e.tickCount;`),
  java("1.21.5", "world", `for (net.minecraft.world.entity.Entity e : ((net.minecraft.server.level.ServerLevel) world).getAllEntities()) if (e.getTags().contains("on_far")) return e.tickCount;`),
  java("1.21.1", "world", `for (net.minecraft.world.entity.Entity e : ((net.minecraft.server.level.ServerLevel) world).getAllEntities()) if (e.getTags().contains("on_far")) return e.tickCount;`),
  java("1.16.5", "world", `for (net.minecraft.entity.Entity e : ((net.minecraft.world.server.ServerWorld) world).getAllEntities()) if (e.getTags().contains("on_far")) return e.tickCount;`),
  { block: "return_number", inputs: { value: -1 } }] }] } });

const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  if (process.argv.includes("--no-code-checks")) continue;
  const read = (path: string) => readFileSync(join(dir, "out", e.id, base, path), "utf8");
  const seats = read("seat/SeatkeepModSeats.java"), types = read("init/SeatkeepModSeatEntities.java");
  assert.ok(!/noSave\(\)/.test(types), `${e.id}: the seat's type can be saved`);
  assert.ok(!/boolean shouldBeSaved/.test(seats), `${e.id}: the seat follows the vanilla saving rule`);
  for (const key of ["SeatBlock", "SeatBlockType", "SeatDismount", "SeatBefore", "SeatLying"]) assert.equal(seats.split(`"${key}`).length - 1 >= 2, true, `${e.id}: ${key} is written and read`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const SEAT = `${MOD}:mcedge_seat`;
  const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
  const wait = (ticks: number) => ({ op: "wait", ticks });
  const call = (label: string, procedure: string, pos: number[]) => ({ label, op: "call", procedure, pos });
  const STONE = [5, 100, 5], CHAIR = [11, 100, 5], BED = [17, 100, 5], PCHAIR = [23, 100, 5], OLD = [29, 100, 5], FAR = [1000, 100, 1000];
  const seated = (tag: string) => `execute if entity @e[type=${SEAT},nbt={Passengers:[{Tags:["${tag}"]}]}]`;
  const noSeatAt = (label: string, [x, y, z]: number[]) => command(`${label}: no seat left at the block`, `execute unless entity @e[type=${SEAT},x=${x},y=${y - 1},z=${z},dx=0,dy=2,dz=0]`, 1);
  const isSeated = (label: string, tag: string) => command(`${label}: ${tag} sits`, seated(tag), 1);
  const at = (label: string, tag: string, [x, y, z]: number[]) => command(`${label}: ${tag} is at its block`, `execute if entity @e[tag=${tag},x=${x},y=${y - 1},z=${z},dx=0,dy=2,dz=0]`, 1);
  const seatCount = (label: string, n: number) => command(`${label}: ${n} seats`, n ? `execute if entity @e[type=${SEAT}]` : `execute unless entity @e[type=${SEAT}]`, n || 1);
  const ALL: [string, number[]][] = [["on_stone", STONE], ["on_chair", CHAIR], ["on_bed", BED], ["on_far", FAR]];
  const allSit = (label: string) => [...ALL.flatMap(([tag, pos]) => [isSeated(label, tag), at(label, tag, pos)]), seatCount(label, 4),
    command(`${label}: one lies`, `execute if entity @e[type=${SEAT},nbt={SeatLying:1b}]`, 1)];
  const place = (tag: string, block: string, pos: number[]) => [
    { op: "setblock", label: `block of ${tag}`, pos, block },
    command(`pig ${tag}`, `summon minecraft:pig ${pos[0] + 0.5} ${pos[1] + 1} ${pos[2] + 0.5} {Tags:["${tag}"]${tag === "on_far" ? ",NoAI:1b" : ""}}`),
    ...(tag === "on_far" ? [wait(20)] : []),
    call(`sit ${tag}`, "sit_here", pos),
  ];
  const first = [
    command("chunks", "forceload add -16 -16 47 31"),
    command("far chunk", "forceload add 1000 1000"),
    wait(100),
    command("floor", "fill 0 99 0 34 99 10 minecraft:stone"),
    { op: "setblock", label: "corner", pos: [34, 111, 10], block: "minecraft:stone" },
    command("air", "fill 0 100 0 34 111 10 minecraft:air"),
    wait(5),
    // The far place may lie inside a hill, where the pig would suffocate; the ceiling holds up sand and gravel.
    command("far ceiling", "fill 996 108 996 1004 108 1004 minecraft:barrier"),
    command("far floor", "fill 996 99 996 1004 99 1004 minecraft:stone"),
    { op: "setblock", label: "far corner", pos: [1004, 107, 1004], block: "minecraft:stone" },
    command("far air", "fill 996 100 996 1004 107 1004 minecraft:air"),
    ...place("on_stone", "minecraft:stone", STONE), ...place("on_chair", `${MOD}:chair`, CHAIR), ...place("on_bed", `${MOD}:bed`, BED), ...place("on_far", "minecraft:stone", FAR),
    ...allSit("seated"),
    // ---- The far chunk unloads and loads again.
    command("the far chunk unloads", "forceload remove 1000 1000"),
    wait(200),
    command("the far pig is unloaded", "execute unless entity @e[tag=on_far]", 1),
    command("the far chunk loads", "forceload add 1000 1000"),
    wait(60),
    { op: "call", label: "the far pig was really loaded again", procedure: "far_ticks", expect: { min: 1, max: 100 } },
    ...allSit("chunk reload"),
    // ---- A player logs out seated and comes back: it stands on its block, the seat is gone.
    { op: "setblock", label: "the player's chair", pos: PCHAIR, block: `${MOD}:chair` },
    { op: "player", name: "Dev", pos: [23.5, 100, 7.5], rider: true },
    { ...call("Dev sits", "player_sits", PCHAIR), player: "Dev" },
    wait(5),
    seatCount("Dev sits", 5),
    { op: "call", label: "Dev logs out and in", procedure: "relog", player: "Dev" },
    wait(5),
    { op: "read", label: "Dev x", what: "position", player: "Dev" },
    seatCount("Dev is back", 4),
    noSeatAt("Dev is back", PCHAIR),
    { op: "removePlayer", name: "Dev" },
    // ---- A seat saved by an older build has no block: its rider stands up where it is.
    command("an old seat", `summon ${SEAT} 29.5 100 5.5 {Pos:[29.5d,100.0d,5.5d],Passengers:[{id:"minecraft:pig",Tags:["on_old"],NoAI:1b}]}`),
    wait(5),
    at("old seat", "on_old", OLD),
    seatCount("old seat", 4),
    noSeatAt("old seat", OLD),
    command("the old pig goes", "kill @e[tag=on_old]"),
    // The run ends by killing the server: the world is saved here; the next run ends with a real /stop.
    command("save the world", "save-all flush"),
    wait(20),
  ];
  const third = [
    // 1.16.5 loads the forced chunks of a restarted world over several seconds.
    wait(300),
    ...allSit("after the restarts"),
    // ---- The block is broken, the rider stands up, the rider dies: each seat goes.
    { op: "setblock", label: "the stone is broken", pos: STONE, block: "minecraft:air" },
    call("the chair's pig stands up", "stand_here", CHAIR),
    command("the bed's pig dies", "kill @e[tag=on_bed]"),
    wait(30),
    noSeatAt("stone broken", STONE), noSeatAt("chair stood up", CHAIR), noSeatAt("bed pig dead", BED),
    command("the stone's pig lives", "execute if entity @e[tag=on_stone]", 1),
    seatCount("only the far seat is left", 1),
    // The pig that stood up may have walked out of the procedure's reach.
    command("the chair's pig is back at the chair", `tp @e[tag=on_chair] ${CHAIR[0] + 0.5} ${CHAIR[1] + 1} ${CHAIR[2] + 0.5}`),
    call("the chair can be used again", "sit_here", CHAIR),
    wait(5),
    isSeated("again", "on_chair"),
    seatCount("again", 2),
  ];
  const { connect } = await import("../mcp-test/client.ts");
  const gate = () => {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
  };
  const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
  for (const engine of runEngines) {
    const problems: string[] = [];
    let passed = 0;
    const scenario = async (name: string, steps: unknown[], freshWorld: boolean) => {
      gate();
      const mcp = await connect(dir);
      const result = await mcp.call<any>("run_scenario", { engine, scenario: { name, steps }, freshWorld, timeoutSeconds: 1500 });
      await mcp.close();
      if (result.log && existsSync(result.log)) copyFileSync(result.log, join(dir, `server-${engine}.log`));
      for (const s of result.steps ?? []) {
        if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${s.error ? `ERROR ${s.error}` : JSON.stringify(s.value)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
        if (s.error || s.pass === false) problems.push(`${name}: ${s.label ?? s.op}`);
      }
      if (result.fatal) problems.push(`${name}: ${result.fatal}`);
      passed += result.passed;
      return result;
    };
    const a = await scenario("Q495 seats", first, true);
    const dev = a.steps.find((s: any) => s.label === "Dev x")?.value;
    if (!Array.isArray(dev) || Math.hypot(dev[0] - 23.5, dev[1] - 100.5, dev[2] - 5.5) > 1) problems.push(`Dev is not at the chair after logging in: ${JSON.stringify(dev)}`);
    // ---- A normal server: loads the world, sees the pigs seated and stops with /stop.
    gate();
    const mcp = await connect(dir);
    // A port of its own: with the default one a server of another check, or the user's, keeps this one from starting.
    await useFreeServerPort(join(dir, "out", engine));
    await mcp.call("run_server", { engine });
    const until = async (what: string, filter: string) => {
      for (let i = 0; i < 600; i++) {
        if (String(await mcp.call("server_log", { lines: 5, filter })).match(new RegExp(filter))) return;
        await sleep(1000);
      }
      throw new Error(`${engine}: no "${what}" in the server log`);
    };
    await until("Done", "Done \\(");
    // The first server is killed, so its forced chunk marks may not be on disk (1.16.5): force them again; /stop saves them.
    await mcp.call("server_command", { commands: ["forceload add -16 -16 47 31", "forceload add 1000 1000"] });
    await sleep(15000);
    const replies = await mcp.call<{ command: string; reply: string }[]>("server_command", { commands: [...ALL.map(([tag]) => `execute if entity @e[tag=${tag}]`), `execute if entity @e[type=${SEAT}]`] });
    for (const r of replies) {
      console.log(`  ${engine} second server, ${r.command}: ${r.reply}`);
      if (!new RegExp(`count: ${r.command.includes(SEAT) ? 4 : 1}\\b`, "i").test(r.reply)) problems.push(`second server: ${r.command}: ${r.reply}`);
    }
    await mcp.call("server_command", { commands: ["stop"] }, true);
    await until("stopped", "BUILD SUCCESSFUL|BUILD FAILED");
    await mcp.close();
    await scenario("Q495 after the restarts", third, false);
    assert.deepEqual(problems, [], `${engine}: Q495 failed`);
    console.log(`${engine}: Q495 OK (${passed} passed)`);
  }
}
console.log(`q495-seat-restart-check OK (${dir})`);
