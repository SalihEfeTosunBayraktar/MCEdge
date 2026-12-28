// Q480: server particles that reach players beyond 32 blocks, and particles that need more than an id (colour, size,
// second colour, block, item). Measured before the change: without "far" only the player 10 blocks away got the packet
// (the one 100 blocks away did not), and "minecraft:dust" was sent as "minecraft:poof".
// Generated code on all 5 engines (no Gradle). `--run [engine...]` also builds the mod (Gradle) and runs a scenario per
// engine on a headless dedicated server (no game client): fake players 10 and 100 blocks away, how many of them a
// near and a far send reach, and the options the helper builds (encoded into a packet buffer on modern engines).
// usage: node tools/codegen-test/q480-particles-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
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

const MOD = "farp";
const dir = makeTempDir("mcedge-q480-");
const pkg = "dev.mcedge.farp";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Far P", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q480", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (id: string, returnType: string, blocks: unknown[]) => {
  const type = typeRegistry().byId.get("procedure")!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), title: id, returnType, program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } }, null, 2));
};
const at = { x: 0.5, y: 100, z: 0.5 };
const particle = (block: string, id: string, far: boolean, inputs: Record<string, unknown> = {}) => ({ block, fields: { particle: id, far }, inputs: { ...at, ...inputs } });

// The blocks as a user builds them: coloured dust seen from far, a transition, block and item particles.
write("show", "none", [
  particle("particle_server", "minecraft:dust", true, { count: 5, color: "#00FF00", size: 2 }),
  particle("particle_server", "minecraft:dust_color_transition", true, { color: "#FF0000", option: "#0000FF" }),
  particle("particle_server", "minecraft:block", false, { option: "minecraft:gold_block" }),
  particle("particle_server", "minecraft:item", false, { option: "minecraft:diamond" }),
  particle("particle_server", "minecraft:entity_effect", false, { color: "#3366FF" }),
  particle("particle_server", "minecraft:flame", false),
]);
// Client blocks in a server procedure: the values travel in the packet.
write("show_client", "none", [
  particle("particle_spawn", "minecraft:dust", true, { color: "#FFD700", size: 1.5 }),
  particle("particle_burst", "minecraft:dust", false, { color: "#FFFFFF", count: 3 }),
]);

// Probes: what the helpers reach and build, read from java_code in the same package.
const JAVA: Record<string, { level: string; describe: string }> = {
  "1.16.5": {
    level: "net.minecraft.world.server.ServerWorld level = (net.minecraft.world.server.ServerWorld) world;",
    describe: "net.minecraft.particles.IParticleData o = ProcedureHelpers.particleOptions(id, color, size, option); text.append(o.writeToString()).append(';');",
  },
  modern: {
    level: "net.minecraft.server.level.ServerLevel level = (net.minecraft.server.level.ServerLevel) world;",
    // Encoding proves the options are complete: a client gets exactly these bytes.
    describe: "net.minecraft.core.particles.ParticleOptions o = ProcedureHelpers.particleOptions(id, color, size, option); net.minecraft.network.RegistryFriendlyByteBuf buf = new net.minecraft.network.RegistryFriendlyByteBuf(io.netty.buffer.Unpooled.buffer(), level.registryAccess()); net.minecraft.core.particles.ParticleTypes.STREAM_CODEC.encode(buf, o); net.minecraft.core.particles.ParticleOptions back = net.minecraft.core.particles.ParticleTypes.STREAM_CODEC.decode(buf); text.append(net.minecraft.core.registries.BuiltInRegistries.PARTICLE_TYPE.getKey(back.getType())); if (back instanceof net.minecraft.core.particles.DustParticleOptions dust) text.append(' ').append(dust.getColor().x()).append(' ').append(dust.getColor().y()).append(' ').append(dust.getColor().z()).append(' ').append(dust.getScale()); else text.append(' ').append(net.minecraft.core.particles.ParticleTypes.CODEC.encodeStart(level.registryAccess().createSerializationContext(com.mojang.serialization.JsonOps.INSTANCE), back).getOrThrow()); text.append(';');",
  },
};
const CASES = [["minecraft:dust", "#00FF00", "2", ""], ["minecraft:dust", "", "1", ""], ["minecraft:dust_color_transition", "#FF0000", "1", "#0000FF"], ["minecraft:block", "", "1", "minecraft:gold_block"], ["minecraft:item", "", "1", "minecraft:diamond"], ["minecraft:entity_effect", "#3366FF", "1", ""], ["minecraft:flame", "#123456", "1", ""]];
for (const gen of ["1.16.5", "1.21.1", "1.21.5", "26.3"]) {
  const java = JAVA[gen] ?? JAVA.modern;
  const suffix = gen.replaceAll(".", "");
  const code = (body: string) => ({ block: "java_code", fields: { gen, loader: "any", deps: "world", imports: "", code: `${java.level} ${body}` } });
  for (const far of [false, true]) {
    write(`reach_${far ? "far" : "near"}_${suffix}`, "number", [code(`if (true) return (double) ProcedureHelpers.serverParticles(world, "minecraft:dust", 0.5, 100, 0.5, 1, 0, 0, 0, 0, "#00FF00", 1, "", ${far});`)]);
  }
  write(`options_${suffix}`, "string", [code(`StringBuilder text = new StringBuilder(); for (String[] c : new String[][] {${CASES.map((c) => `{${c.map((v) => JSON.stringify(v)).join(", ")}}`).join(", ")}}) { String id = c[0]; String color = c[1]; double size = Double.parseDouble(c[2]); String option = c[3]; ${java.describe} } if (true) return text.toString();`)]);
}

const base = `src/main/java/${pkg.replaceAll(".", "/")}/procedures`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const read = (name: string) => readFileSync(join(dir, "out", e.id, base, `${name}.java`), "utf8");
  assert.match(read("ShowProcedure"), /serverParticles\(world, "minecraft:dust", 0\.5, 100\.0, 0\.5, 5\.0, 0\.3, 0\.3, 0\.3, 0\.02, "#00FF00", 2\.0, "", true\);/, `${e.id}: colour, size and far reach the helper`);
  assert.match(read("ShowProcedure"), /"minecraft:flame", [^;]*"", 1\.0, "", false\);/, `${e.id}: defaults`);
  const helpers = read("ProcedureHelpers");
  if (e.id === "forge-1.16.5") assert.match(helpers, /level\.sendParticles\(player, options, true,/, `${e.id}: far goes player by player`);
  else if (e.id === "neoforge-1.21.1") assert.match(helpers, /level\.sendParticles\(player, options, far,/, `${e.id}: far goes player by player`);
  else assert.match(helpers, /level\.sendParticles\(particleOptions\(id, color, size, option\), far, false,/, `${e.id}: far overrides the limit`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const gen = engine.split("-")[1].replaceAll(".", "");
    const call = (label: string, procedure: string, expect?: unknown) => ({ label, op: "call", procedure, ...(expect === undefined ? {} : { expect }) });
    const steps = [
      // Forge's 1.16.5 FakePlayer says it stands at 0 0 0; a ticking one is a real server player (on a floor, or it falls).
      { op: "command", command: "forceload add 0 0 110 0" },
      { op: "wait", ticks: 40 },
      { op: "setblock", pos: [10, 99, 0], block: "minecraft:stone" },
      { op: "setblock", pos: [100, 99, 0], block: "minecraft:stone" },
      { op: "player", name: "Near", pos: [10.5, 100, 0.5], ticking: engine === "forge-1.16.5" },
      { op: "player", name: "Far", pos: [100.5, 100, 0.5], ticking: engine === "forge-1.16.5" },
      call("players a normal send reaches (10 and 100 blocks away)", `reach_near_${gen}`, 1),
      call("players a far send reaches", `reach_far_${gen}`, 2),
      call("server particle blocks run", "show"),
      call("client particle blocks run", "show_client"),
      call("options built", `options_${gen}`),
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q480 particles", steps }, timeoutSeconds: 900 });
    await mcp.close();
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    assert.ok(result.ok && result.failed === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    const built = String(result.steps.at(-1).value).split(";").filter(Boolean);
    assert.equal(built.length, CASES.length, `${engine}: every case built`);
    // 1.16.5 has no dust transition particle: the id is unknown there.
    CASES.forEach((c, i) => assert.ok(built[i].startsWith(engine === "forge-1.16.5" && c[0] === "minecraft:dust_color_transition" ? "minecraft:poof" : c[0]), `${engine}: ${c[0]} is not sent as ${built[i]}`));
    assert.match(built[3], /gold_block/, `${engine}: the block of a block particle`);
    if (engine !== "forge-1.16.5") {
      assert.match(built[4], /minecraft:diamond/, `${engine}: the item of an item particle`);
      assert.match(built[2], /from_color|color/, `${engine}: dust transition colours`);
    }
    assert.match(built[0], engine === "forge-1.16.5" ? /0\.00 1\.00 0\.00 2\.00/ : / 0\.0 1\.0 0\.0 2\.0$/, `${engine}: green dust of size 2`);
    assert.match(built[1], engine === "forge-1.16.5" ? /1\.00 0\.00 0\.00 1\.00/ : / 1\.0 0\.0 0\.0 1\.0$/, `${engine}: dust without a colour is red`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`q480-particles-check OK (${dir})`);
