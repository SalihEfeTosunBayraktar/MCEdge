// Q496: the ai_stay_near_home goal (radius, speed): a mob's home is where it first spawned, saved with it. Outside the
// radius it walks back; wandering goals stay inside through the vanilla home restriction, whose names differ per engine.
// Generated code on every engine (no Gradle). `--run [engine...]` also runs two scenarios on a headless dedicated server
// per engine (heavy: Gradle + server; no game client), the second after a restart of the same world: ten mobs wander
// inside the radius, walk back from 35 blocks away, and do so again after the restart; a lead borrows the home only.
// usage: node tools/codegen-test/q496-stay-near-home-check.ts [--run neoforge-26.3 ...]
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

const MOD = "homes";
const pkg = "dev.mcedge.homes";
const RADIUS = 8;
const dir = makeTempDir("mcedge-q496-");
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Homes", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q496", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/mob.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
const ai = (...goals: [string, Record<string, unknown>?][]) => ({ format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...goals.map(([block, fields]) => ({ block, fields: fields ?? {} }))] }] });
const mob = { mobModelTexture: "textures/mob.png", mobModelName: "Cow", spawnThisMob: false, doesDespawnWhenIdle: false, mobBehaviourType: "Creature" };
write("living_entity", "homebody", { ...mob, mobName: "Homebody", aixml: ai(["ai_stay_near_home", { radius: RADIUS, speed: 1.2 }], ["ai_wander", { speed: 1 }]) });
write("living_entity", "roamer", { ...mob, mobName: "Roamer", aixml: ai(["ai_wander", { speed: 1 }]) });

// Vanilla saves the home restriction (home_pos) on 26.3 only; before, procedures read it from the mob.
const led = (gen: string, world: string, entity: string, mob: string, tags: string, body: string) => ({ block: "java_code", fields: { deps: "world", imports: "", gen, loader: "any",
  code: `for (${entity} e : ((${world}) world).getAllEntities()) if (e.${tags}().contains("led")) { ${mob} m = (${mob}) e; ${body} }` } });
const proc = (id: string, returnType: string, blocks: unknown[]) =>
  write("procedure", id, { title: id, returnType, globalTrigger: "no_ext_trigger", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } });
const OLD121: [string, string, string, string, string] = ["1.21.5", "net.minecraft.server.level.ServerLevel", "net.minecraft.world.entity.Entity", "net.minecraft.world.entity.Mob", "getTags"];
const NEO1211: [string, string, string, string, string] = ["1.21.1", OLD121[1], OLD121[2], OLD121[3], OLD121[4]];
const OLD116: [string, string, string, string, string] = ["1.16.5", "net.minecraft.world.server.ServerWorld", "net.minecraft.entity.Entity", "net.minecraft.entity.MobEntity", "getTags"];
for (const [id, axis] of [["led_home_x", "getX"], ["led_home_z", "getZ"]]) {
  proc(id, "number", [led(...OLD121, `return m.getRestrictCenter().${axis}();`), led(...NEO1211, `return m.getRestrictCenter().${axis}();`), led(...OLD116, `return m.getRestrictCenter().${axis}();`), { block: "return_number", inputs: { value: -1 } }]);
}
// 1.16.5 keeps the lead when its tag is removed with /data.
proc("drop_lead", "none", [led(...OLD116, "m.dropLeash(true, false);")]);

const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  assert.ok(!/ai_stay_near_home/.test(`${out.stdout}${out.stderr}`), `${e.id}: no warning about the goal\n${out.stdout}${out.stderr}`);
  const read = (id: string) => readFileSync(join(dir, "out", e.id, base, `entity/${id}LivingEntity.java`), "utf8");
  const home = read("Homebody"), roamer = read("Roamer");
  assert.match(home, /addGoal\(1, new [\w.]+\.MoveTowardsRestrictionGoal\(this, 1\.2\)\);/, `${e.id}: the goal`);
  assert.match(home, new RegExp(`this\\.${e.id.endsWith("26.3") ? "setHomeTo" : "restrictTo"}\\(this\\.mcedgeHome, ${RADIUS}\\);`), `${e.id}: the home restriction`);
  assert.equal(home.split('"McedgeHome"').length - 1 >= 2, true, `${e.id}: the home is saved and loaded`);
  assert.ok(!/mcedgeHome|McedgeHome/.test(roamer), `${e.id}: a mob without the goal has no home`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const command = (label: string, text: string, expect?: unknown) => ({ label, op: "command", command: text, ...(expect === undefined ? {} : { expect }) });
  const wait = (ticks: number) => ({ op: "wait", ticks });
  const HOME = [10, 100, 10], COUNT = 10;
  const near = (range: string) => `@e[tag=group,x=${HOME[0] + 0.5},y=100,z=${HOME[2] + 0.5},distance=${range}]`;
  // Positions inside: the restriction compares block positions, so a mob may stand a little over the radius.
  const allHome = (label: string) => command(label, `execute if entity ${near(`..${RADIUS + 1.5}`)}`, COUNT);
  const player = { op: "player", name: "Dev", pos: [10.5, 100, 28.5] };
  const wander = (label: string) => Array.from({ length: 15 }, (_, i) => [wait(40), allHome(`${label} ${i + 1}: all inside`)]).flat();
  const comesBack = (label: string) => [
    command(`${label}: moved 35 blocks away`, "tp @e[tag=group] 45.5 100 10.5"),
    wait(2),
    command(`${label}: all are away`, `execute if entity ${near("30..")}`, COUNT),
    wait(500),
    allHome(`${label}: all came back`),
  ];
  const homeIs = (engine: string, label: string, tag: string, key: string, pos: number[]) => command(label, `execute if data entity @e[tag=${tag},limit=1] {${key}:${engine.endsWith("1.16.5") ? `{X:${pos[0]},Y:${pos[1]},Z:${pos[2]}}` : `[I;${pos.join(",")}]`}}`, 1);
  const vanillaHome = (engine: string, label: string, pos: number[]) => engine.endsWith("26.3") ? [homeIs(engine, label, "led", "home_pos", pos)]
    : [{ op: "call", label: `${label} (x)`, procedure: "led_home_x", expect: pos[0] }, { op: "call", label: `${label} (z)`, procedure: "led_home_z", expect: pos[2] }];
  const leash = (engine: string) => engine.endsWith("1.16.5") ? "Leash:{X:30,Y:100,Z:30}" : "leash:[I;30,100,30]";
  const unleash = (engine: string) => engine.endsWith("1.16.5") ? { op: "call", label: "the lead is gone", procedure: "drop_lead" } : command("the lead is gone", "data remove entity @e[tag=led,limit=1] leash");
  const first = (engine: string) => [
    command("chunks", "forceload add -16 -16 63 47"),
    wait(60),
    command("floor", "fill -12 99 -12 58 99 40 minecraft:stone"),
    { op: "setblock", label: "corner", pos: [58, 105, 40], block: "minecraft:stone" },
    command("air", "fill -12 100 -12 58 105 40 minecraft:air"),
    wait(10),
    // Vanilla mobs only wander while a player is near.
    player,
    ...Array.from({ length: COUNT }, (_, i) => command(`mob ${i + 1}`, `summon ${MOD}:homebody ${HOME[0] + 0.5} 100 ${HOME[2] + 0.5} {Tags:["group"]}`)),
    wait(5),
    homeIs(engine, "home is where it spawned", "group", "McedgeHome", HOME),
    ...wander("wandering"),
    command("they did wander", `execute if entity ${near("3..")}`, { min: 1 }),
    ...comesBack("away"),
    homeIs(engine, "home did not move", "group", "McedgeHome", HOME),
    // ---- A lead sets the vanilla home to its holder; without the lead the mob's own home counts again.
    { op: "setblock", label: "fence", pos: [30, 100, 30], block: "minecraft:oak_fence" },
    command("a mob on a lead", `summon ${MOD}:homebody 28.5 100 30.5 {Tags:["led"],${leash(engine)}}`),
    wait(20),
    ...vanillaHome(engine, "the lead holds it", [30, 100, 30]),
    unleash(engine),
    wait(5),
    ...vanillaHome(engine, "its own home again", [28, 100, 30]),
    // The run ends by killing the server: the world is saved here, as a server stop would.
    command("save the world", "save-all flush"),
    wait(20),
  ];
  const second = (engine: string) => [
    // A killed server may forget its forced chunks.
    command("no forced chunks", "forceload remove all"),
    command("chunks again", "forceload add -16 -16 63 47"),
    // The forced chunks of a restarted world load over several seconds.
    wait(300),
    player,
    homeIs(engine, "home after the restart", "group", "McedgeHome", HOME),
    allHome("inside after the restart"),
    ...comesBack("after the restart"),
    homeIs(engine, "home after coming back", "group", "McedgeHome", HOME),
  ];
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    for (const [name, steps, freshWorld] of [["Q496 home", first(engine), true], ["Q496 home after a restart", second(engine), false]] as const) {
      // One server at a time; game mode stops the run before Gradle starts.
      if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
      const mcp = await connect(dir);
      const result = await mcp.call<any>("run_scenario", { engine, scenario: { name, steps }, freshWorld, timeoutSeconds: 1500 });
      await mcp.close();
      if (result.log && existsSync(result.log)) copyFileSync(result.log, join(dir, `server-${engine}.log`));
      for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${s.error ? `ERROR ${s.error}` : JSON.stringify(s.value)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
      const errors = (result.steps ?? []).filter((s: any) => s.error);
      assert.ok(!result.fatal && result.failed === 0 && !errors.length, `${engine}: ${name} failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 1500)}`);
      console.log(`${engine}: ${name} OK (${result.passed} passed)`);
    }
  }
}
console.log(`q496-stay-near-home-check OK (${dir})`);
