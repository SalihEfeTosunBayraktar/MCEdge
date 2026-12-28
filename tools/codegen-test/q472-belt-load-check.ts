// Q472: what 100 belts cost on a headless dedicated server (fabric-26.3; heavy: Gradle + server): the server's time per tick
// and the bytes a player beside them gets. The player is a mock one on an EmbeddedChannel, as in the game's own game tests
// (NeoForge asks more of a connection, hence Fabric); its block and block entity packets are encoded and counted, 3 bytes added
// to each for length and id, uncompressed.
// Fails above 20 KB per second.
// usage: node tools/codegen-test/q472-belt-load-check.ts --run fabric-26.3
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { connect } from "../mcp-test/client.ts";
import { makeTempDir } from "../test-temp.ts";

const engine = "fabric-26.3";
const SECONDS = 30;
const LIMIT = 20_000;
const dir = makeTempDir("mcedge-q472l-");
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "load", name: "Load", version: "0.1.0", package: "dev.mcedge.load", authors: ["MCEdge"], description: "Q472", license: "MIT", website: "", credits: "", logo: "", dependencies: [], addons: ["item_transport"] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
copyFileSync(join(import.meta.dirname, "../../config/starters/belt/belt_side.png"), join(dir, "textures/belt.png"));
write("block", "belt", { name: "Belt", texture: "textures/belt.png", connectedPattern: "Path", transportItems: true });
// x: 0 the player comes, 1 it acknowledges its chunks and what it got is dropped, 2 the bytes since then, 3 the packets, 4 the server's
// microseconds per tick over the last 100 ticks.
write("procedure", "spy", { title: "spy", returnType: "number", globalTrigger: "no_ext_trigger", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" },
  { block: "java_code", fields: { deps: "world,x", imports: "", gen: "26.3", loader: "any", code: `net.minecraft.server.level.ServerLevel level = (net.minecraft.server.level.ServerLevel) world;
if (x == 0) {
    net.minecraft.server.network.CommonListenerCookie cookie = net.minecraft.server.network.CommonListenerCookie.createInitial(new com.mojang.authlib.GameProfile(java.util.UUID.randomUUID(), "watcher"), false);
    net.minecraft.server.level.ServerPlayer player = new net.minecraft.server.level.ServerPlayer(level.getServer(), level, cookie.gameProfile(), cookie.clientInformation());
    net.minecraft.network.Connection connection = new net.minecraft.network.Connection(net.minecraft.network.protocol.PacketFlow.SERVERBOUND);
    io.netty.channel.embedded.EmbeddedChannel channel = new io.netty.channel.embedded.EmbeddedChannel(connection);
    level.getServer().getPlayerList().placeNewPlayer(connection, player, cookie);
    player.setPos(16.5, 105, 16.5);
    level.getChunkSource().move(player);
    System.getProperties().put("q472.player", player);
    System.getProperties().put("q472.channel", channel);
    return 0;
}
net.minecraft.server.level.ServerPlayer player = (net.minecraft.server.level.ServerPlayer) System.getProperties().get("q472.player");
io.netty.channel.embedded.EmbeddedChannel channel = (io.netty.channel.embedded.EmbeddedChannel) System.getProperties().get("q472.channel");
if (x == 1) {
    channel.runPendingTasks();
    channel.outboundMessages().clear();
    player.connection.chunkSender.onChunkBatchReceivedByClient(64.0F);
    return 0;
}
if (x == 4) return level.getServer().getAverageTickTimeNanos() / 1000.0;
channel.runPendingTasks();
int bytes = 0, packets = 0;
for (Object message : channel.outboundMessages()) {
    net.minecraft.network.RegistryFriendlyByteBuf out = new net.minecraft.network.RegistryFriendlyByteBuf(io.netty.buffer.Unpooled.buffer(), level.registryAccess());
    if (message instanceof net.minecraft.network.protocol.game.ClientboundBlockEntityDataPacket p) net.minecraft.network.protocol.game.ClientboundBlockEntityDataPacket.STREAM_CODEC.encode(out, p);
    else if (message instanceof net.minecraft.network.protocol.game.ClientboundBlockUpdatePacket p) net.minecraft.network.protocol.game.ClientboundBlockUpdatePacket.STREAM_CODEC.encode(out, p);
    else if (message instanceof net.minecraft.network.protocol.game.ClientboundSectionBlocksUpdatePacket p) net.minecraft.network.protocol.game.ClientboundSectionBlocksUpdatePacket.STREAM_CODEC.encode(out, p);
    else continue;
    packets++;
    bytes += out.readableBytes() + 3;
}
return x == 2 ? bytes : packets;` } },
  { block: "return_number", inputs: { value: -1 } }] }] } });

type P = [number, number, number];
type Step = Record<string, unknown>;
const command = (text: string): Step => ({ label: text.slice(0, 60), op: "command", command: text });
const wait = (ticks: number): Step => ({ op: "wait", ticks });
const belt = ([x, y, z]: P, facing: string) => command(`setblock ${x} ${y} ${z} load:belt[facing=${facing}]`);
const fill = ([x, y, z]: P, stacks: number, count: number) => command(`data merge block ${x} ${y} ${z} {Items:[${Array.from({ length: stacks }, (_, i) => `{Slot:${i}b,id:"minecraft:apple",count:${count}}`).join(",")}]}`);
const spy = (label: string, what: number): Step => ({ label, op: "call", procedure: "spy", pos: [what, 0, 0] });
/** A closed ring of 20 belts, three stacks on each. */
const ring = (z: number): Step[] => {
  const cells: [P, string][] = [];
  for (let x = 2; x < 9; x++) cells.push([[x, 100, z], "east"]);
  for (let d = 0; d < 3; d++) cells.push([[9, 100, z + d], "south"]);
  for (let x = 9; x > 2; x--) cells.push([[x, 100, z + 3], "west"]);
  for (let d = 3; d > 0; d--) cells.push([[2, 100, z + d], "north"]);
  assert.equal(cells.length, 20);
  return [...cells.map(([p, facing]) => belt(p, facing)), ...cells.map(([p]) => fill(p, 3, 16))];
};
/** Ten belts from a hopper under a full chest into a chest. */
const line = (z: number): Step[] => [...Array.from({ length: 10 }, (_, i) => belt([4 + i, 100, z], "east")), command(`setblock 14 100 ${z} minecraft:chest[facing=west]`),
  command(`setblock 3 100 ${z} minecraft:hopper[facing=east]`), command(`setblock 3 101 ${z} minecraft:chest[facing=west]`), fill([3, 101, z], 27, 64)];
const measure = (name: string): Step[] => [...Array.from({ length: 30 }, () => [spy("pump", 1), wait(5)]).flat(), spy("pump", 1), wait(SECONDS * 20),
  spy(`${name}: bytes`, 2), spy(`${name}: packets`, 3), spy(`${name}: time`, 4)];
const steps = [
  command("forceload add 0 0 31 47"), wait(100), command("fill 0 98 0 31 98 47 minecraft:stone"), spy("the player comes", 0), wait(20), ...measure("nothing"),
  ...[0, 1, 2, 3, 4].flatMap((i) => ring(1 + i * 5)), ...measure("100 belts in five rings, three stacks each"),
  command("fill 0 99 0 31 104 47 minecraft:air"), command("kill @e[type=minecraft:item]"),
  ...Array.from({ length: 10 }, (_, i) => line(1 + i * 2)).flat(), wait(200), ...measure("100 belts in ten lines from hopper to chest"),
];
mkdirSync(join(dir, "out", engine, "run"), { recursive: true });
writeFileSync(join(dir, "out", engine, "run/server.properties"), "pause-when-empty-seconds=0\n");
const mcp = await connect(dir);
const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q472 load", freshWorld: true, steps }, timeoutSeconds: 1200 });
await mcp.close();
const value = (label: string) => (result.steps ?? []).find((s: any) => s.label === label);
const errors = (result.steps ?? []).filter((s: any) => s.error && !/No entity|No blocks/.test(s.error)).map((s: any) => `${s.label}: ${s.error}`);
assert.ok(result.steps?.length, JSON.stringify(result).slice(0, 1800));
assert.deepEqual(errors, []);
for (const name of ["nothing", "100 belts in five rings, three stacks each", "100 belts in ten lines from hopper to chest"]) {
  const bytes = Number(value(`${name}: bytes`).value), packets = Number(value(`${name}: packets`).value);
  console.log(`${name}: ${Math.round(bytes / SECONDS)} bytes and ${(packets / SECONDS).toFixed(1)} packets per second, ${Math.round(Number(value(`${name}: time`).value))} microseconds per tick`);
  if (name !== "nothing") assert.ok(packets > 0, `${name}: the player gets something`);
  assert.ok(bytes / SECONDS < LIMIT, `${name}: below ${LIMIT} bytes per second`);
}
console.log("q472-belt-load-check OK");
