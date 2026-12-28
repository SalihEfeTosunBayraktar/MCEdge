// Q511: an element whose texture is empty, or names a file the project does not have, does not stop the generation with a raw
// copyfile error: every other file is written and the generation's warnings name the element (and its field). Every element
// type with texture fields, on every engine, through the generator itself (the paths that do not validate first: MCP runs,
// export, regenerate). No Gradle.
// usage: node tools/codegen-test/q511-missing-texture-check.ts
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement, typeFields } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { generateTarget } from "../../src/generator/generate.ts";
import { loadProjectFresh } from "../../src/ir/storage.ts";
import { makeTempDir } from "../test-temp.ts";

const MISSING = "textures/none.png";
const types = [...typeRegistry().byId.values()].filter((t) => typeFields(t).some((f) => f.type === "texture"));
const failures: string[] = [];
let runs = 0;
for (const value of ["", MISSING]) for (const type of types) {
  const textures = typeFields(type).filter((f) => f.type === "texture");
  const dir = makeTempDir("mcedge-q511-");
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "tex", name: "Tex", version: "0.1.0", package: "dev.mcedge.tex", authors: ["MCEdge"], description: "Q511", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }));
  writeFileSync(join(dir, "elements", type.folder, "b.json"), JSON.stringify({ ...newElement(type, "b"), name: "B", ...Object.fromEntries(textures.map((f) => [f.key, value])) }));
  for (const engine of listEngines()) {
    runs++;
    const out = join(dir, "out", engine.id);
    try {
      const { warnings } = generateTarget(loadProjectFresh(dir), dir, engine, out);
      const raw = warnings.filter((w) => /EPERM|EISDIR|copyfile/.test(w));
      assert.deepEqual(raw, [], "no raw file system error");
      assert.ok(warnings.every((w) => w.startsWith(`${type.id}/b`)), `the warnings name the element, got ${JSON.stringify(warnings)}`);
      assert.ok(existsSync(join(out, "build.gradle")) || existsSync(join(out, "build.gradle.kts")), "the rest is generated");
      if (type.id !== "block" && type.id !== "plant") continue;
      const wanted = value ? `${type.id}/b.texture: file not found: ${MISSING}` : `${type.id}/b.texture: required`;
      assert.equal(warnings.filter((w) => w === wanted).length, 1, `one warning "${wanted}", got ${JSON.stringify(warnings)}`);
    } catch (error) {
      failures.push(`${type.id} "${value}" ${engine.id}: ${(error as Error).message.split("\n")[0].replaceAll(dir, "").slice(0, 200)}`);
    }
  }
}
assert.equal(failures.length, 0, `${failures.length} of ${runs}:\n${failures.join("\n")}`);
console.log(`q511-missing-texture-check OK (${types.length} element types, ${runs} generations)`);
