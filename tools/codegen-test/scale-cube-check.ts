// Q297 (reopened): plain full-cube blocks scale too. Generates the test project on every engine (no Gradle) and checks
// that a scaled single-texture cube, a scaled tinted cube (leaves parent) and a scaled normal cube get one element
// scaled about (8, 0, 8) under their vanilla parent, every face with its texture variable, the whole texture (uv
// 0..16), the leaves' tint index and a cull face only while it lies on the cell's edge; the scaled brick does not hide its
// neighbours (noOcclusion) and has the scaled box; a scaled cross keeps the vanilla cross model.
// usage: node tools/codegen-test/make.ts && node tools/codegen-test/scale-cube-check.ts
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";

const T = import.meta.dirname;
const project = join(T, "project");
let failed = false;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed = true;
};

interface Face { uv?: number[]; texture?: string; tintindex?: number; cullface?: string }
interface Model { parent?: string; textures?: Record<string, string>; elements?: { from: number[]; to: number[]; faces: Record<string, Face> }[] }
const FACES = ["down", "up", "north", "south", "west", "east"];
const EXPECT: Record<string, { parent: string; from: number[]; to: number[]; cull: string[]; tinted: boolean; texture: (face: string) => string }> = {
  scaled_brick: { parent: "cube_all", from: [4, 0, 4], to: [12, 8, 12], cull: ["down"], tinted: false, texture: (f) => `#${f}` },
  scaled_leaves: { parent: "leaves", from: [2, 0, 4], to: [14, 16, 12], cull: ["down", "up"], tinted: true, texture: () => "#all" },
  scaled_cube: { parent: "cube", from: [-4, 0, -4], to: [20, 24, 20], cull: ["down"], tinted: false, texture: (f) => `#${f}` },
};

for (const engine of listEngines()) {
  const gen = spawnSync("node", ["src/cli.ts", "build", project, "--target", engine.id, "--no-gradle"], { cwd: join(T, "../.."), encoding: "utf8" });
  if (gen.status !== 0) { check(false, `${engine.id}: generate\n${gen.stderr}`); continue; }
  const out = join(project, "out", engine.id, "src/main");
  const model = (name: string) => JSON.parse(readFileSync(join(out, "resources/assets/wavethree/models/block", `${name}.json`), "utf8")) as Model;
  for (const [id, e] of Object.entries(EXPECT)) {
    const m = model(id);
    const el = m.elements?.[0];
    const faces = el ? FACES.map((f) => el.faces[f]) : [];
    const culled = el ? FACES.filter((f) => el.faces[f]?.cullface) : [];
    check(m.parent === `minecraft:block/${e.parent}` && m.elements?.length === 1, `${engine.id}: ${id} one element under ${m.parent}`);
    check(JSON.stringify(el?.from) === JSON.stringify(e.from) && JSON.stringify(el?.to) === JSON.stringify(e.to), `${engine.id}: ${id} ${JSON.stringify(el?.from)}..${JSON.stringify(el?.to)}`);
    check(faces.length === 6 && faces.every((f, i) => JSON.stringify(f?.uv) === "[0,0,16,16]" && f?.texture === e.texture(FACES[i]) && (f?.tintindex === 0) === e.tinted),
      `${engine.id}: ${id} faces keep their textures, whole uv${e.tinted ? ", tint index 0" : ""}`);
    check(JSON.stringify(culled) === JSON.stringify(e.cull), `${engine.id}: ${id} cull faces ${culled.join(",")}`);
  }
  const cross = model("scaled_cross");
  check(cross.parent === "minecraft:block/cross" && !cross.elements, `${engine.id}: scaled_cross keeps the cross model`);
  const java = readFileSync(join(out, "java/dev/mcedge/wavethree/block/ScaledBrickBlock.java"), "utf8");
  check(java.includes(".noOcclusion()") && java.includes("box(4, 0, 4, 12, 8, 12)"), `${engine.id}: scaled_brick noOcclusion and box 4,0,4..12,8,12`);
  check(/scaled_cross: the scale is only applied/.test(gen.stdout + gen.stderr), `${engine.id}: scaled_cross warns`);
}
if (failed) process.exit(1);
console.log("PASS scale-cube-check");
