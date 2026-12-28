// Q527: 26.3 tells by the tag minecraft:blocks_motion which blocks count in heightmaps; before, by their shape. Without it
// the ground of a dimension made of the mod's blocks and every roof of them is not there for mob spawning, rain and
// "height at". Generated tags on every engine (no Gradle); `--run [engine...]` also reads the height over placed blocks.
// usage: node tools/codegen-test/q527-blocks-motion-check.ts [--run [neoforge-26.3 ...]]
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { b, blockProject, runEngines, wait } from "./block-kit.ts";

const MOD = "motionq";
const p = blockProject(MOD, []);
const box = (Mx: number, My: number, Mz: number) => [{ mx: 0, my: 0, mz: 0, Mx, My, Mz, subtract: false }];
/** Block id, its values, and whether it counts as ground. */
const BLOCKS: [string, Record<string, unknown>, boolean][] = [
  ["cube", {}, true], ["glassy", { hasTransparency: true }, true], ["tall", { boundingBoxes: box(4, 16, 4) }, true], ["plate", { boundingBoxes: box(16, 4, 16) }, true],
  ["carpet", { boundingBoxes: box(16, 1, 16) }, false], ["ghost", { isNotColidable: true }, false], ["bars", { blockBase: "Pane" }, true], ["steps", { blockBase: "Stairs" }, true],
];
for (const [id, values] of BLOCKS) p.write("block", id, { name: id, texture: "textures/mob.png", ...values });
p.procedure("height_here", [b("return_number", { value: b("world_height_at", { x: b("dep_number", {}, { dep: "x" }), z: b("dep_number", {}, { dep: "z" }) }) })], { returnType: "number" });

for (const engine of listEngines()) {
  p.generate(engine.id);
  const file = join(p.dir, "out", engine.id, "src/main/resources/data/minecraft/tags/block/blocks_motion_no_leaves.json");
  if (engine.minecraft !== "26.3") assert.ok(!existsSync(file), engine.id);
  // Stairs are in the game's tag through #minecraft:stairs.
  else assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).values.sort(), BLOCKS.filter(([id, , ground]) => ground && id !== "steps").map(([id]) => `${MOD}:${id}`).sort());
  console.log(`${engine.id}: generated tags OK`);
}
const engines = runEngines();
if (engines.length) await p.run(engines, "Q527", () => [
  { op: "command", command: "forceload add 0 0" }, wait(20), { op: "command", command: "fill 0 99 0 15 160 15 minecraft:stone" }, { op: "command", command: "fill 0 100 0 15 160 15 minecraft:air" },
  ...BLOCKS.flatMap(([id, , ground], i) => [
    { op: "setblock", pos: [i, 120, 3], block: `${MOD}:${id}` },
    { label: `height over ${id}`, op: "call", procedure: "height_here", pos: [i, 100, 3], expect: ground ? 121 : 100 },
  ]),
]);
console.log("q527 ok");
