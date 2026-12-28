// Q524: "set velocity", "push" and "aim at" with a speed move a player: the player's own client gets the motion packet.
// A server only tells other clients about a moved player unless the entity's own velocity flag is set (hurtMarked up to
// 1.21.5, syncVelocity in 26.3; 26.3's needsSync is not that flag).
// Generated code on every engine (no Gradle); `--run [engine...]` also builds the mod (Gradle) and runs a scenario per
// engine on a headless dedicated server (no game client): a player whose connection counts the packets it is sent.
// usage: node tools/codegen-test/q524-player-motion-check.ts [--run [neoforge-26.3 ...]]
import assert from "node:assert/strict";
import { listEngines } from "../../src/engines/registry.ts";
import { arena, b, blockProject, dep, runEngines, wait } from "./block-kit.ts";

const p = blockProject("motionq", []);
const java = (gen: string, code: string) => b("java_code", {}, { gen, loader: "any", deps: "entity", imports: "", code });
const record = (type: string) => `if (packet instanceof ${type}) System.setProperty("q524", System.getProperty("q524") + " " + player.getDeltaMovement().x);`;
const watch = (gen: string) => gen === "1.16.5" ? java(gen, `net.minecraft.entity.player.ServerPlayerEntity player = (net.minecraft.entity.player.ServerPlayerEntity) entity;
player.connection = new net.minecraft.network.play.ServerPlayNetHandler(player.server, player.connection.connection, player) {
    @Override public void send(net.minecraft.network.IPacket<?> packet) { ${record("net.minecraft.network.play.server.SEntityVelocityPacket")} }
};
System.setProperty("q524", "");`) : java(gen, `net.minecraft.server.level.ServerPlayer player = (net.minecraft.server.level.ServerPlayer) entity;
net.minecraft.network.Connection connection;
try {
    java.lang.reflect.Field own = net.minecraft.server.network.ServerCommonPacketListenerImpl.class.getDeclaredField("connection");
    own.setAccessible(true);
    connection = (net.minecraft.network.Connection) own.get(player.connection);
} catch (ReflectiveOperationException e) { throw new IllegalStateException(e); }
player.connection = new net.minecraft.server.network.ServerGamePacketListenerImpl(((net.minecraft.server.level.ServerLevel) player.level()).getServer(), connection, player, net.minecraft.server.network.CommonListenerCookie.createInitial(player.getGameProfile(), false)) {
    @Override public void send(net.minecraft.network.protocol.Packet<?> packet) { ${record("net.minecraft.network.protocol.game.ClientboundSetEntityMotionPacket")} }
};
System.setProperty("q524", "");`);
const gens = ["1.16.5", "1.21.1", "1.21.5", "26.3"];
p.procedure("watch", gens.map(watch));
// The sideways speed in the last motion packet since the last look, 0 when none came.
p.procedure("seen", [...gens.map((gen) => java(gen, `String[] seen = System.getProperty("q524").trim().split(" ");
System.setProperty("q524", "");
return seen[seen.length - 1].isEmpty() ? 0.0 : Double.parseDouble(seen[seen.length - 1]);`)), b("return_number", { value: -1 })], { returnType: "number" });
p.procedure("set_it", [b("entity_set_velocity", { entity: dep(), vx: 0.8, vy: 0.4, vz: 0 })]);
p.procedure("push_it", [b("entity_push", { entity: dep(), vx: 0.8, vy: 0.4, vz: 0 })]);
p.procedure("aim_it", [b("entity_aim_at", { entity: dep(), x: 100, y: 110, z: 8.5, speed: 0.8 })]);

for (const e of listEngines()) {
  const { java: read } = p.generate(e.id);
  const flag = new RegExp(`\\.${e.minecraft === "26.3" ? "syncVelocity" : "hurtMarked"} = true;`);
  for (const file of ["SetItProcedure", "PushItProcedure", "ProcedureHelpers"]) assert.match(read(`procedures/${file}`), flag, `${e.id}: ${file} sends the motion to the player too`);
  console.log(`${e.id}: generated code OK`);
}

const on = (procedure: string, more: Record<string, unknown> = {}) => ({ label: `call ${procedure}`, op: "call", procedure, player: "Tester", ...more });
await p.run(runEngines(), "Q524 motion of a player", () => [
  ...arena(), on("watch"), wait(10), on("seen", { label: "nothing is sent to a standing player", expect: 0 }),
  ...["set_it", "push_it", "aim_it"].flatMap((name) => [
    on(name), wait(3), on("seen", { label: `${name}: the player's client is told`, expect: { min: 0.3 } }), wait(40), on("seen", { label: `${name}: rest` }),
  ]),
]);
console.log(`q524-player-motion-check OK (${p.dir})`);
