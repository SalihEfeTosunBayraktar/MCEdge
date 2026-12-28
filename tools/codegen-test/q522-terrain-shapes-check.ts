// Q522: terrain shapes of feature elements (crater, spike, blob, scatter) and the ground height of own dimensions.
// Generated code on every engine (no Gradle) and, where a JDK of the toolchains is found, <Mod>ShapeMath against the
// editor's curves. `--run [engine...]` also builds the mod and generates chunks of own dimensions on a headless dedicated
// server: every column of every shape that stands alone is compared with the curve, across all the chunks it lies in;
// 1.21.1 and later also place one by command. 1.16.5 has no such command.
// usage: node tools/codegen-test/q522-terrain-shapes-check.ts [--run [neoforge-26.3 ...]]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { blob, crater, outline, shapeSettings, spike } from "../../src/elements/featureShape.ts";
import { typeFields } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { engineCoverage } from "../../src/engines/coverage.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { b, blockProject, runEngines, wait } from "./block-kit.ts";

const MOD = "shapeq", PKG = `dev.mcedge.${MOD}`;
const VOID = [{ biome: "minecraft:the_void" }];
const p = blockProject(MOD, []);
const land = (id: string, height: number, values: Record<string, unknown> = {}) => p.write("dimension", id, { enablePortal: false, biomesInDimension: VOID, terrainShape: "hills", terrainHeight: height, terrainHills: 0, generateOreVeins: false, ...values });
// Each at a height of its own: the shapes find their dimension by it.
land("crater_land", 70);
land("spike_land", 40); // under water
land("blob_land", 100);
land("place_land", 120);
land("hill_land", 155, { terrainHills: 20, terrainHillWidth: 64 });
const range = (min: number, max = min) => ({ min, max });
const shape = (id: string, kind: string, y: number, values: Record<string, unknown>) => p.write("feature", id, { shape: kind, shapeY: range(y - 5, y + 5), restrictionBiomes: VOID, generationStep: "SURFACE_STRUCTURES", ...values });
const CRATER = { shapeChunks: 60, shapeRadius: range(10, 14), craterDepth: 8, craterRim: 3, shapeRoughness: 30 };
const SPIKE = { shapeChunks: 40, shapeRadius: range(5, 7), shapeHeight: range(12, 20), shapeRoughness: 30, shapeBlock: "minecraft:gold_block", shapeWhere: "sea_floor" };
const BLOB = { shapeChunks: 40, shapeRadius: range(5, 8), blobFlat: 100, blobSink: 50, shapeRoughness: 0, shapeBlock: "minecraft:emerald_block" };
shape("hole", "crater", 70, CRATER);
shape("needle", "spike", 40, SPIKE);
shape("boulder", "blob", 100, BLOB);
shape("geode", "blob", 25, { shapeChunks: 2, shapeWhere: "underground", shapeRadius: range(3), shapeBlock: "minecraft:diamond_block" });
shape("rubble", "scatter", 155, { shapeY: range(130, 180), shapeChunks: 2, shapeRadius: range(6), scatterPieces: 20, shapeBlock: "minecraft:iron_block" });
// These must not come: another biome, under water, another ground.
shape("wrong_biome", "spike", 70, { shapeChunks: 1, restrictionBiomes: [{ biome: "minecraft:plains" }] });
shape("wrong_water", "spike", 40, { shapeChunks: 1, shapeWhere: "surface" });
shape("wrong_ground", "spike", 100, { shapeChunks: 1, shapeGround: [{ block: "minecraft:sand" }] });
// Made of the block the land is made of: that is not the ground they ask for.
shape("wrong_hole", "crater", 100, { shapeChunks: 1, shapeGround: [{ block: "minecraft:sand" }], rimBlock: "minecraft:stone", floorBlock: "minecraft:grass_block" });
shape("wrong_rubble", "scatter", 100, { shapeChunks: 1, shapeGround: [{ block: "minecraft:sand" }] });
// Only by command.
shape("placed", "crater", 120, { skipPlacement: true, shapeRadius: range(20), craterDepth: 8, craterRim: 3, shapeRoughness: 0, floorBlock: "minecraft:obsidian" });

const SIZE = 24; // chunks a side
type Kind = "crater" | "spike" | "blob" | "hills";
/** Java that generates a square of chunks and compares it; a difference is an error of the call. */
function scan(gen: string, kind: Kind, id = "", extra = ""): string {
  const legacy = gen === "1.16.5";
  const Level = legacy ? "net.minecraft.world.server.ServerWorld" : "net.minecraft.server.level.ServerLevel";
  const Pos = legacy ? "net.minecraft.util.math.BlockPos" : "net.minecraft.core.BlockPos";
  const M = `${PKG}.worldgen.ShapeqModShapeMath`;
  const s = kind === "hills" ? undefined : shapeSettings({ type: "feature", id, shape: kind, ...{ crater: CRATER, spike: SPIKE, blob: BLOB }[kind] } as never)!;
  let salt = 17;
  for (const ch of `${MOD}:${id}`) salt = (Math.imul(salt, 31) + ch.charCodeAt(0)) | 0;
  const ground = { crater: 70, spike: 40, blob: 100, hills: 155 }[kind];
  const head = `${Level} level = (${Level}) world;
int side = ${SIZE * 16};
int[][] tops = new int[side][side];
int found = 0;
for (int cx = 0; cx < ${SIZE}; cx++) for (int cz = 0; cz < ${SIZE}; cz++) {
    level.getChunk(cx, cz);
}
for (int x = 0; x < side; x++) for (int z = 0; z < side; z++) {
    int y = 200;
    while (y > 1 && (level.getBlockState(new ${Pos}(x, y, z)).isAir() || !level.getFluidState(new ${Pos}(x, y, z)).isEmpty())) y--;
    tops[x][z] = y;
    ${extra ? `for (int d = ${kind === "hills" ? "y; d >= y - 1" : "18; d <= 32"}; d${kind === "hills" ? "--" : "++"}) if (String.valueOf(level.getBlockState(new ${Pos}(x, d, z))).contains("${extra}")) found++;` : ""}
}
${extra ? `if (found < 20) throw new IllegalStateException("${extra}: only " + found);` : ""}`;
  if (!s) return `${head}
int min = 999, max = -999, jump = 0;
for (int x = 1; x < side; x++) for (int z = 1; z < side; z++) {
    if (String.valueOf(level.getBlockState(new ${Pos}(x, tops[x][z], z))).contains("iron_block") || String.valueOf(level.getBlockState(new ${Pos}(x - 1, tops[x - 1][z], z))).contains("iron_block")) continue;
    min = Math.min(min, tops[x][z]);
    max = Math.max(max, tops[x][z]);
    jump = Math.max(jump, Math.abs(tops[x][z] - tops[x - 1][z]));
}
System.out.println("Q522 hills " + min + " to " + max + ", steps up to " + jump + ", iron " + found);
if (min < 135 || max > 175 || max - min < 20 || jump > 4) throw new IllegalStateException("hills " + min + " to " + max + ", steps up to " + jump);`;
  return `${head}
java.util.List<double[]> spots = new java.util.ArrayList<>();
for (int cx = -4; cx < ${SIZE + 4}; cx++) for (int cz = -4; cz < ${SIZE + 4}; cz++) {
    java.util.Random random = ${M}.random(level.getSeed(), cx, cz, ${salt});
    if (random.nextInt(${s.chunks}) != 0) continue;
    int x = (cx << 4) + random.nextInt(16), z = (cz << 4) + random.nextInt(16);
    double radius = ${s.radius[0]} + random.nextDouble() * ${s.radius[1] - s.radius[0]}, height = ${s.height[0]} + random.nextInt(${s.height[1] - s.height[0] + 1});
    spots.add(new double[] {x, z, radius, height, random.nextDouble() * Math.PI * 2, random.nextDouble() * Math.PI * 2, random.nextDouble() * Math.PI * 2});
}
int alone = 0, columns = 0, chunks = 0, moved = 0, touched = 0;
for (int x = 0; x < side; x++) for (int z = 0; z < side; z++) if (tops[x][z] != ${ground}) touched++;
for (double[] a : spots) {
    boolean free = true;
    for (double[] other : spots) if (other != a && Math.abs(a[0] - other[0]) < 50 && Math.abs(a[1] - other[1]) < 50) free = false;
    if (!free) continue;
    java.util.Set<Long> in = new java.util.HashSet<>();
    int before = columns;
    for (int x = Math.max(0, (int) a[0] - 24); x < Math.min(side, (int) a[0] + 25); x++) for (int z = Math.max(0, (int) a[1] - 24); z < Math.min(side, (int) a[1] + 25); z++) {
        double dx = x - a[0], dz = z - a[1];
        double d = Math.sqrt(dx * dx + dz * dz) / ${M}.outline(Math.atan2(dz, dx), ${s.rough}, a[4], a[5], a[6]);
        int expect = ${ground};
${{ crater: `        expect += (int) Math.round(${M}.crater(d, a[2], Math.max(1, ${s.depth} * a[2] / ${s.radius[1]}), ${s.rim} * a[2] / ${s.radius[1]}));`,
    spike: `        if (d <= a[2]) expect += (int) Math.round(${M}.spike(d, a[2], a[3], true, 0));`,
    blob: `        if (d <= a[2]) expect = Math.max(expect, (int) Math.floor(${ground}.5 + ${M}.blob(d, a[2], a[2])));` }[s.kind as "crater"]}
        if (tops[x][z] != expect) throw new IllegalStateException("${kind} at " + a[0] + " " + a[1] + " radius " + a[2] + ": column " + x + " " + z + " is " + tops[x][z] + ", not " + expect);
        columns++;
        if (expect != ${ground}) {
            moved++;
            in.add((long) (x >> 4) << 32 | (z >> 4));
        }
    }
    if (columns > before) alone++;
    chunks = Math.max(chunks, in.size());
}
System.out.println("Q522 ${kind}: " + alone + " alone of " + spots.size() + ", " + columns + " columns compared, " + moved + " changed, one in up to " + chunks + " chunks, ${extra || "other"} " + found);
if (alone == 0 || moved < 50 || chunks < 2) throw new IllegalStateException("nothing to compare: " + alone + " " + moved + " " + chunks);`;
}
const GENS = ["1.16.5", "1.21.1", "1.21.5", "26.3"];
const java = (code: (gen: string) => string) => GENS.map((gen) => b("java_code", {}, { gen, loader: "any", deps: "world", imports: "", code: code(gen) }));
p.procedure("scan_crater", java((g) => scan(g, "crater", "hole")));
p.procedure("scan_spike", java((g) => scan(g, "spike", "needle")));
p.procedure("scan_blob", java((g) => scan(g, "blob", "boulder", "diamond_block")));
p.procedure("scan_hills", java((g) => scan(g, "hills", "", "iron_block")));

const base = (dir: string, engine: string) => join(dir, "out", engine, "src/main");
for (const engine of listEngines()) {
  const { text } = p.generate(engine.id);
  assert.ok(!/unknown|coverage/.test(text), `${engine.id}\n${text}`);
  // The editor marks a field no layer declares as not generated.
  for (const type of ["feature", "dimension"]) for (const field of typeFields(typeRegistry().byId.get(type)!)) {
    if (/^(shape|crater|rimBlock|floorBlock|spike|blob|scatter|terrain)/.test(field.key)) assert.ok(engineCoverage(engine)[type][field.key], `${engine.id}: ${type}.${field.key} is declared in a layer`);
  }
  const res = join(base(p.dir, engine.id), "resources/data", MOD);
  const dimension = JSON.parse(readFileSync(join(res, "dimension/crater_land.json"), "utf8"));
  if (engine.minecraft === "1.16.5") assert.equal(dimension.generator.type, `${MOD}:hills`);
  else {
    assert.equal(dimension.generator.type, "minecraft:noise");
    const folder = engine.minecraft === "26.3" ? "feature" : "configured_feature";
    assert.equal(JSON.parse(readFileSync(join(res, "worldgen", folder, "hole.json"), "utf8")).type, `${MOD}:hole`);
    assert.deepEqual(JSON.parse(readFileSync(join(res, "worldgen/placed_feature/hole.json"), "utf8")).placement, []);
  }
  console.log(`${engine.id}: generated code OK`);
}
// Without shapes and hills nothing of it is generated.
{
  const plain = blockProject("plainshape", []);
  plain.write("dimension", "old", { enablePortal: false, biomesInDimension: VOID });
  for (const engine of ["forge-1.16.5", "neoforge-26.3"]) {
    plain.generate(engine);
    const all = (readdirSync(base(plain.dir, engine), { recursive: true }) as string[]).filter((f) => /Shape|Hills/.test(f.replace(/plainshape/gi, "")));
    assert.deepEqual(all, []);
  }
}
// The Java curves are the editor's.
const tools = process.env.MCEDGE_TOOLCHAINS ?? join(import.meta.dirname, "../../.toolchains");
const jdk = existsSync(tools) ? readdirSync(tools).find((d) => existsSync(join(tools, d, "bin", process.platform === "win32" ? "javac.exe" : "javac"))) : undefined;
if (!jdk) console.log("shape maths skipped: no JDK in the toolchains");
else {
  const dir = join(p.dir, "maths");
  mkdirSync(dir, { recursive: true });
  const M = "ShapeqModShapeMath";
  writeFileSync(join(dir, `${M}.java`), readFileSync(join(base(p.dir, "neoforge-26.3"), `java/dev/mcedge/${MOD}/worldgen/${M}.java`), "utf8").replace(/^package .*$/m, ""));
  writeFileSync(join(dir, "Check.java"), `public class Check { public static void main(String[] a) { for (int i = 0; i <= 40; i++) { double d = i * 0.7, w = i * 0.31;
System.out.println(${M}.outline(w, 0.5, 1, 2, 3) + " " + ${M}.crater(d, 13, 6, 2.5) + " " + ${M}.spike(d, 13, 22, true, 0) + " " + ${M}.spike(d, 13, 22, false, 0.5) + " " + ${M}.blob(d, 13, 9)); }
java.util.Set<Long> seen = new java.util.HashSet<>(); int hits = 0;
for (int x = -100; x < 100; x++) for (int z = -100; z < 100; z++) { java.util.Random r = ${M}.random(42, x, z, 7); if (r.nextInt(10) == 0) hits++; seen.add(r.nextLong()); }
if (seen.size() < 39990 || hits < 3700 || hits > 4300) throw new AssertionError("random " + seen.size() + " " + hits); } }`);
  const bin = (name: string) => join(tools, jdk, "bin", name);
  assert.equal(spawnSync(bin("javac"), ["-d", dir, join(dir, `${M}.java`), join(dir, "Check.java")], { encoding: "utf8", windowsHide: true }).status, 0);
  const out = spawnSync(bin("java"), ["-cp", dir, "Check"], { encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, out.stderr);
  const lines = out.stdout.trim().split(/\r?\n/);
  assert.equal(lines.length, 41);
  lines.forEach((line, i) => {
    const d = i * 0.7, w = i * 0.31;
    const here = [outline(w, 0.5, [1, 2, 3]), crater(d, 13, 6, 2.5), spike(d, 13, 22, true, 0), spike(d, 13, 22, false, 0.5), blob(d, 13, 9)];
    line.split(" ").forEach((v, k) => assert.ok(Math.abs(Number(v) - here[k]) < 1e-9, `curve ${k} at step ${i}: ${v} in Java, ${here[k]} in the editor`));
  });
  console.log("shape maths OK");
}
// 26.3 lets a project use the game's own surface rule: grass on stone.
const GROUND = "stone|grass_block";
const engines = runEngines();
if (engines.length) await p.run(engines, "Q522", (engine) => {
  const scanStep = (procedure: string, dimension: string) => [{ label: `${dimension}: ${procedure}`, op: "call", procedure, dimension: `${MOD}:${dimension}`, pos: [0, 200, 0] }, wait(5)];
  const at = (label: string, x: number, y: number, block: string) => ({ label, op: "read", what: "block", dimension: `${MOD}:place_land`, pos: [x, y, 1000], expect: block === GROUND ? { matches: block } : { contains: block } });
  const inPlace = `execute in ${MOD}:place_land run`;
  return [
    ...scanStep("scan_crater", "crater_land"), ...scanStep("scan_spike", "spike_land"), ...scanStep("scan_blob", "blob_land"), ...scanStep("scan_hills", "hill_land"),
    ...(engine === "forge-1.16.5" ? [] : [
      { op: "command", command: `${inPlace} forceload add 960 960 1040 1040` }, wait(100),
      at("flat before", 1000, 120, GROUND), at("air above", 1000, 121, "air"),
      { label: "place", op: "command", command: `${inPlace} place feature ${MOD}:placed 1000 121 1000` },
      at("8 deep: floor block", 1000, 112, "obsidian"), at("open above", 1000, 113, "air"),
      at("rim 3 high", 1020, 123, GROUND), at("not higher", 1020, 124, "air"), at("rim on the other side", 980, 123, GROUND),
      at("ground again", 1029, 120, GROUND), at("nothing on it", 1029, 121, "air"),
    ]),
  ];
});
console.log("q522 ok");
