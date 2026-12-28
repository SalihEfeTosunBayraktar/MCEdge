// Q319: a dimension whose time of day stands still: a timeline of constant tracks on 26.x, the dimension type's fixed_time
// before. Generated files on every engine (no Gradle). `--run [engine...]` also reads the dimension's sky light, sun angle
// and burning monsters on a headless 26.x server, before and after the overworld's clock is changed (heavy).
// usage: node tools/codegen-test/fixed-time-check.ts [--run neoforge-26.3 fabric-26.3]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { fixedTimeline } from "../../src/generator/fixedTime.ts";
import { connect } from "../mcp-test/client.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

// The values of the game's own day: noon and midnight, the sun a quarter turn around 12800, the day wrapping at 0.
const value = (time: number, attribute: string) => (fixedTimeline(time) as any).tracks[`minecraft:${attribute}`].keyframes[0].value;
assert.deepEqual([value(6000, "visual/sun_angle"), value(6000, "gameplay/sky_light_level"), value(6000, "gameplay/monsters_burn"), value(6000, "visual/sky_color")], [0, 1, true, "#ffffff"]);
assert.deepEqual([value(18000, "visual/sun_angle"), value(18000, "gameplay/sky_light_level"), value(18000, "gameplay/monsters_burn"), value(18000, "visual/sky_color")], [180, 0.2667, false, "#000000"]);
assert.ok(Math.abs(value(12800, "visual/sun_angle") - 90) < 1);
assert.ok(value(0, "visual/sun_angle") > 280 && value(0, "visual/sun_angle") < 284);
assert.equal(value(30000, "visual/sun_angle"), value(6000, "visual/sun_angle"));

const MOD = "still";
const dir = makeTempDir("mcedge-q319-");
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Still", version: "0.1.0", package: "dev.mcedge.still", authors: ["MCEdge"], description: "Q319", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
const biomes = { enablePortal: false, enableIgniter: false, biomesInDimension: [{ biome: "minecraft:plains" }] };
write("dimension", "night", { ...biomes, worldGenType: "Void gen", skyType: "NORMAL", hasSkyLight: true, hasFixedTime: true, fixedTimeValue: 18000 });
write("dimension", "day", { ...biomes, worldGenType: "Void gen", skyType: "NORMAL", hasSkyLight: true });
const read = (id: string, code: string) => {
  const level = 'net.minecraft.server.level.ServerLevel there = ((net.minecraft.server.level.ServerLevel) world).getServer().getLevel(net.minecraft.resources.ResourceKey.create(net.minecraft.core.registries.Registries.DIMENSION, net.minecraft.resources.Identifier.parse("still:ID")));';
  return write("procedure", `read_${id}`, {
    title: `read_${id}`, returnType: "string", globalTrigger: "no_ext_trigger",
    program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, { block: "java_code", fields: { code: level.replace("ID", id) + code, deps: "world", imports: "", gen: "26.3" } }] }] },
  });
};
const attributes = "net.minecraft.world.attribute.EnvironmentAttributes";
const report = `there.updateSkyBrightness(); return there.dimensionType().hasFixedTime() + " light " + there.environmentAttributes().getValue(${attributes}.SKY_LIGHT_LEVEL, net.minecraft.world.phys.Vec3.ZERO) + " sun " + there.environmentAttributes().getValue(${attributes}.SUN_ANGLE, net.minecraft.world.phys.Vec3.ZERO) + " burn " + there.environmentAttributes().getValue(${attributes}.MONSTERS_BURN, net.minecraft.world.phys.Vec3.ZERO) + " bright " + there.isBrightOutside();`;
read("night", report);
read("day", report);

for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const data = join(dir, "out", e.id, "src/main/resources/data", MOD);
  const json = (path: string) => JSON.parse(readFileSync(join(data, path), "utf8"));
  const night = json("dimension_type/night.json");
  if (e.minecraft === "26.3") {
    assert.deepEqual([night.has_fixed_time, night.timelines, night.default_clock], [true, ["still:night", "minecraft:villager_schedule"], undefined], `${e.id}: the dimension's own timeline`);
    assert.deepEqual(json("timeline/night.json"), fixedTimeline(18000), `${e.id}: the timeline`);
    assert.ok(!existsSync(join(data, "timeline/day.json")) && json("dimension_type/day.json").timelines === "#minecraft:in_overworld", `${e.id}: other dimensions keep the game's day`);
  } else assert.equal(night.fixed_time, 18000, `${e.id}: fixed_time`);
  console.log(`${e.id}: generated OK`);
}

for (const engine of runEngines) {
  const command = (label: string, text: string) => ({ label, op: "command", command: text });
  const night = { matches: "true light 4\\.0\\d* sun 180\\.0 burn false bright false" };
  const steps = [
    command("no day cycle", "gamerule minecraft:advance_time false"),
    command("noon in the overworld", "time set noon"),
    { op: "wait", ticks: 20 },
    { label: "the fixed dimension at noon", op: "call", procedure: "read_night", expect: night },
    { label: "another dimension at noon", op: "call", procedure: "read_day", expect: { matches: "false light 15\\.0 sun (0|360)\\.0 burn true bright true" } },
    command("midnight in the overworld", "time set midnight"),
    { op: "wait", ticks: 20 },
    { label: "the fixed dimension at midnight", op: "call", procedure: "read_night", expect: night },
    { label: "another dimension at midnight", op: "call", procedure: "read_day", expect: { matches: "false light 4\\.0\\d* sun 180\\.0 burn false bright false" } },
  ];
  const mcp = await connect(dir);
  const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q319 fixed time", steps }, timeoutSeconds: 900 });
  await mcp.close();
  for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
  assert.ok(result.ok && result.failed === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 2500)}`);
  console.log(`${engine}: scenario OK (${result.passed} passed)`);
}
console.log(`fixed-time-check OK (${dir})`);
