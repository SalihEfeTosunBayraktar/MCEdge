// Q345: the painting element's width/height (pixels, multiples of 16) reach the painting on every engine: the data-driven
// painting_variant JSON in blocks on 1.21.5+ (width/16, height/16), the PaintingType(width, height) in pixels on Forge 1.16.5.
// Changing them in the project changes the output, and coverage-check --declared must not list them as idle.
// No Gradle. Run tools/codegen-test/make.ts first when spec.ts changed.
// usage: node tools/codegen-test/painting-size-check.ts
import assert from "node:assert/strict";
import { readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { generateTarget } from "../../src/generator/generate.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { makeTempDir } from "../test-temp.ts";

const T = import.meta.dirname;
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
const project = loadProject(join(T, "project"));
const log = console.log;

function generate(engineId: string, width: number, height: number): Map<string, string> {
  // only the painting element: generating the whole fixture project per call took ~3 s each (35 calls > 100 s)
  const p = { ...project, elements: { painting: project.elements.painting.map((e) => ({ ...e, width, height })) } } as typeof project;
  const out = makeTempDir("mcedge-painting-");
  console.log = () => {};
  try {
    generateTarget(p, join(T, "project"), listEngines().find((e) => e.id === engineId)!, out);
    return new Map(walk(out).map((f) => [f.slice(out.length + 1).replaceAll("\\", "/"), readFileSync(f, "utf8")]));
  } finally { console.log = log; rmSync(out, { recursive: true, force: true }); }
}

for (const engine of listEngines().map((e) => e.id)) {
  for (const [w, h] of [[32, 16], [64, 48], [256, 16]]) {
    const files = generate(engine, w, h);
    if (engine === "forge-1.16.5") {
      const src = [...files].find(([k]) => k.endsWith("Paintings.java"))?.[1] ?? "";
      assert.ok(src.includes(`new net.minecraft.entity.item.PaintingType(${w}, ${h})`), `${engine}: PaintingType(${w}, ${h}) missing`);
    } else {
      const json = JSON.parse([...files].find(([k]) => k.endsWith("painting_variant/ruby_painting.json"))![1]);
      assert.deepEqual([json.width, json.height], [w / 16, h / 16], `${engine}: painting_variant size for ${w}x${h}`);
    }
  }
  assert.notDeepEqual([...generate(engine, 32, 16)], [...generate(engine, 48, 16)], `${engine}: width changes nothing`);
  assert.notDeepEqual([...generate(engine, 32, 16)], [...generate(engine, 32, 32)], `${engine}: height changes nothing`);
  console.log(`${engine}: width/height reach the painting`);
}
console.log("painting-size-check OK");
