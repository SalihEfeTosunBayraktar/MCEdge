// Q488: the procedure block multiblock_origin gives the origin of the multi-block whose part is at a position (the
// position itself elsewhere), also in a project without multi-blocks. Generated code on every engine (no Gradle); the
// server behaviour is in q486-q489-runtime-check.ts.
// usage: node tools/codegen-test/q488-multiblock-origin-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const pkg = "dev.mcedge.tall";
function project(multiBlock: boolean): string {
  const dir = makeTempDir("mcedge-q488-");
  writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "tall", name: "Tall", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q488", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
  const write = (typeId: string, id: string, values: Record<string, unknown>) => {
    const type = typeRegistry().byId.get(typeId)!;
    mkdirSync(join(dir, "elements", type.folder), { recursive: true });
    writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
  };
  mkdirSync(join(dir, "textures"), { recursive: true });
  writeFileSync(join(dir, "textures/b.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
  if (multiBlock) write("block", "tree", { name: "Tree", texture: "textures/b.png", multiBlock: true, boundingBoxes: [{ mx: 0, my: 0, mz: 0, Mx: 16, My: 48, Mz: 16, subtract: false }] });
  const xyz = { x: 1, y: 2, z: 3 };
  write("procedure", "origin_y", { title: "origin_y", returnType: "number", program: { format: 1, variables: [], stacks: [{ x: 0, y: 0, blocks: [{ block: "start" }, { block: "return_number", inputs: { value: { block: "multiblock_origin", fields: { axis: "Y" }, inputs: xyz } } }] }] } });
  return dir;
}

for (const multiBlock of [true, false]) {
  const dir = project(multiBlock);
  for (const e of listEngines()) {
    const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
    assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
    const base = join(dir, "out", e.id, "src/main/java", pkg.replaceAll(".", "/"));
    assert.match(readFileSync(join(base, "procedures/OriginYProcedure.java"), "utf8"), /TallModMultiBlock\.originCoordinate\(world, 1\.0, 2\.0, 3\.0, 1\)/, `${e.id}: the call`);
    assert.ok(existsSync(join(base, "block/TallModMultiBlock.java")), `${e.id}: the class ${multiBlock ? "with" : "without"} a multi-block`);
    console.log(`${e.id}: generated code OK (${multiBlock ? "with" : "without"} a multi-block)`);
  }
}
console.log("q488 ok");
