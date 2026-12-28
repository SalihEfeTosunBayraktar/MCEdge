// Q482: a procedure block that draws text or a bitmap with particles (position, facing yaw, scale, colour).
// Generated code on all 5 engines (no Gradle). `--run [engine...]` also builds the mod (Gradle) and runs a scenario per
// engine on a headless dedicated server (no game client): the dots of "2027", of Turkish capitals and of a bitmap, where
// they are for two yaws, and that a player 100 blocks away is sent every one of them.
// usage: node tools/codegen-test/q482-particle-pattern-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { GLYPH_CHARS, GLYPH_ROWS } from "../../src/procedures/pixelFont.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "skyq";
const dir = makeTempDir("mcedge-q482-");
const pkg = "dev.mcedge.skyq";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Sky Q", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q482", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (id: string, returnType: string, blocks: unknown[]) => {
  const type = typeRegistry().byId.get("procedure")!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), title: id, returnType, program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } }, null, 2));
};
const pattern = (content: string, mode: string, inputs: Record<string, unknown> = {}) => ({ block: "particle_pattern", fields: { particle: "minecraft:dust", mode, far: true }, inputs: { content, x: 0.5, y: 100, z: 0.5, ...inputs } });
write("sky", "none", [pattern("2027", "text"), pattern("MUTLU|YILLAR ♥", "text", { yaw: 90, color: "#FF4040", size: 2 }), pattern("#.#/.#./#.#", "bitmap")]);

// Dots per character, from the same font the generator writes into the mod.
const dots = (text: string) => [...text.replaceAll("|", "")].reduce((sum, ch) => {
  const glyph = GLYPH_CHARS.indexOf(ch);
  assert.ok(glyph >= 0, `no glyph for ${ch}`);
  return sum + [...GLYPH_ROWS.slice(glyph * 9, glyph * 9 + 9)].reduce((n, row) => n + parseInt(row, 32).toString(2).replaceAll("0", "").length, 0);
}, 0);
assert.equal(GLYPH_ROWS.length, GLYPH_CHARS.length * 9, "nine rows per glyph");
assert.equal(dots("I"), 11, "the dots of I");
assert.equal(dots("İ"), 12, "the dot above İ");
const TEXTS = ["2027", "ÇĞİÖŞÜ", "MUTLU|YILLAR"];

const code = (gen: string, body: string) => ({ block: "java_code", fields: { gen, loader: "any", deps: "world", imports: "", code: body } });
/** "count minX maxX minY maxY minZ maxZ" of the dots at scale 1 around 0 0 0. */
const box = (content: string, bitmap: boolean, yaw: number) => `{ java.util.List<double[]> cells = ProcedureHelpers.patternCells("${content}", ${bitmap}); double[] low = {1e9, 1e9, 1e9}; double[] high = {-1e9, -1e9, -1e9}; for (double[] c : cells) { double[] p = {c[0] * Math.cos(Math.toRadians(${yaw})), -c[1], c[0] * Math.sin(Math.toRadians(${yaw}))}; for (int i = 0; i < 3; i++) { low[i] = Math.min(low[i], p[i]); high[i] = Math.max(high[i], p[i]); } } text.append(cells.size()); for (int i = 0; i < 3; i++) text.append(' ').append(Math.round(low[i] * 10) / 10.0).append(' ').append(Math.round(high[i] * 10) / 10.0); text.append(';'); }`;
for (const gen of ["1.16.5", "1.21.1", "1.21.5", "26.3"]) {
  const suffix = gen.replaceAll(".", "");
  write(`cells_${suffix}`, "string", [code(gen, `StringBuilder text = new StringBuilder(); ${TEXTS.map((t) => box(t, false, 0)).join(" ")} ${box("#.#/.#./#.#", true, 0)} ${box("###", true, 90)} if (true) return text.toString();`)]);
  write(`send_${suffix}`, "number", [code(gen, `if (true) return (double) ProcedureHelpers.particlePattern(world, "minecraft:dust", 0.5, 100, 0.5, "2027", false, 0, 0.5, "#FFD700", 1, "", true);`)]);
  write(`send_near_${suffix}`, "number", [code(gen, `if (true) return (double) ProcedureHelpers.particlePattern(world, "minecraft:dust", 0.5, 100, 0.5, "2027", false, 0, 0.5, "#FFD700", 1, "", false);`)]);
}

const base = `src/main/java/${pkg.replaceAll(".", "/")}/procedures`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const read = (name: string) => readFileSync(join(dir, "out", e.id, base, `${name}.java`), "utf8");
  const sky = read("SkyProcedure");
  assert.match(sky, /particlePattern\(world, "minecraft:dust", 0\.5, 100\.0, 0\.5, "2027", false, 0\.0, 0\.5, "#FFD700", 1\.0, "", true\);/, `${e.id}: defaults of the block`);
  assert.match(sky, /"#\.#\/\.#\.\/#\.#", true, /, `${e.id}: bitmap mode`);
  assert.match(read("ProcedureHelpers"), /static int particlePattern\(/, `${e.id}: helper`);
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
      { op: "command", command: "forceload add 0 0 110 0" },
      { op: "wait", ticks: 40 },
      { op: "setblock", pos: [100, 99, 0], block: "minecraft:stone" },
      // Forge's 1.16.5 FakePlayer says it stands at 0 0 0; a ticking one is a real server player.
      { op: "player", name: "Far", pos: [100.5, 100, 0.5], ticking: engine === "forge-1.16.5" },
      call("dots of every character sent to a player 100 blocks away", `send_${gen}`, dots("2027")),
      call("and none without far", `send_near_${gen}`, 0),
      call("the blocks run", "sky"),
      call("where the dots are", `cells_${gen}`),
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q482 particle pattern", steps }, timeoutSeconds: 900 });
    await mcp.close();
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    assert.ok(result.ok && result.failed === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    const boxes = String(result.steps.at(-1).value).split(";").filter(Boolean).map((line) => line.split(" ").map(Number));
    TEXTS.forEach((text, i) => assert.equal(boxes[i][0], dots(text), `${engine}: the dots of ${text}`));
    // 4 glyphs of 5 columns and 3 gaps: 23 columns, centred; seven rows around the middle.
    assert.deepEqual(boxes[0].slice(1), [-11, 11, -3, 3, 0, 0], `${engine}: "2027" is centred and upright, facing south`);
    assert.deepEqual(boxes[3], [5, -1, 1, -1, 1, 0, 0], `${engine}: the bitmap`);
    assert.deepEqual(boxes[4], [3, 0, 0, 0, 0, -1, 1], `${engine}: facing west it runs along z`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`q482-particle-pattern-check OK (${dir})`);
