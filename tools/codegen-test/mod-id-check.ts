// Q325: a mod id must be one the loaders accept (2-64 characters of a-z 0-9 _, starting with a letter, not an id the game or
// a loader owns), in validation, the new-project dialog and the identity change alike; a command whose id is a Java keyword
// ("goto") generates Java that has no keyword as a method name. Temp project, no Gradle.
// usage: node tools/codegen-test/mod-id-check.ts
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { generateTarget } from "../../src/generator/generate.ts";
import { createProject, newProjectProblem } from "../../src/ir/createProject.ts";
import { identityProblem } from "../../src/ir/modIdentity.ts";
import { MOD_ID_PATTERN, modIdProblem, RESERVED_MOD_IDS } from "../../src/ir/modId.ts";
import { loadProject, saveElement } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { makeTempDir } from "../test-temp.ts";

const parent = makeTempDir("mcedge-q325-");
const options = (modId: string) => ({ parent, modId, name: "Check", package: "dev.mcedge.check", template: "empty" as const });
const ok = ["ab", "ruby_tools", "a1", "a".repeat(64)];
const bad = ["a", "x", "a".repeat(65), "a".repeat(70), "1abc", "_abc", "Abc", "a-b", "a b", ""];
for (const id of ok) assert.ok(MOD_ID_PATTERN.test(id) && !modIdProblem(id), id);
for (const id of bad) assert.ok(!MOD_ID_PATTERN.test(id) && modIdProblem(id), JSON.stringify(id));
for (const id of ["minecraft", "forge", "neoforge", "fabric", "fabricloader", "java", "c"]) assert.ok(RESERVED_MOD_IDS.has(id) && modIdProblem(id), id);

// The dialog and the identity change refuse what the validation refuses.
for (const id of [...bad, "minecraft", "fabricloader"]) {
  assert.ok(newProjectProblem(options(id)), `new project accepts ${id}`);
  assert.ok(identityProblem({ id: "ruby", package: "dev.mcedge.check" }, { modId: id }), `identity change accepts ${id}`);
}
assert.equal(newProjectProblem(options("ruby_tools")), undefined);

// Validation of an existing project (a hand-edited mcedge.json): length and reserved ids are errors with their own codes.
const dir = createProject(options("check_mod"));
const validate = (id: string) => {
  const project = loadProject(dir);
  project.mod.id = id;
  return validateProject(project, dir).filter((i) => i.path === "mod.id").map((i) => i.code);
};
assert.deepEqual(validate("check_mod"), []);
assert.deepEqual(validate("x"), ["modIdLength"]);
assert.deepEqual(validate("a".repeat(70)), ["modIdLength"]);
assert.deepEqual(validate("minecraft"), ["modIdReserved"]);
assert.deepEqual(validate("fabricloader"), ["modIdReserved"]);
assert.deepEqual(validate("Bad-Id"), ["snakeCase"]);
// A dependency may still name a reserved id: that is how a mod depends on the game or a loader.
const withDep = loadProject(dir);
withDep.mod.dependencies = [{ modId: "fabricloader", version: ">=0.15.0", mandatory: true, side: "both" } as never, { modId: "minecraft", version: "*", mandatory: true, side: "both" } as never];
assert.deepEqual(validateProject(withDep, dir).filter((i) => i.path.startsWith("mod.dependencies")), []);

// A Java keyword as a command id: the runner method is run_<id> on every engine, client commands too.
const command = typeRegistry().byId.get("command")!;
for (const [id, scope] of [["goto", "server"], ["new", "client"], ["default", "server"], ["run", "client"]] as const) {
  saveElement(dir, "command", { ...newElement(command, id), commandName: id, ...(scope === "client" ? { type: "CLIENTSIDE" } : {}) });
}
const project = loadProject(dir);
assert.deepEqual(validateProject(project, dir), [], "keyword ids validate");
const javaFiles = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? javaFiles(join(folder, e.name)) : e.name.endsWith(".java") ? [join(folder, e.name)] : []));
for (const engine of listEngines()) {
  generateTarget(project, dir, engine, join(dir, "out", engine.id));
  const text = javaFiles(join(dir, "out", engine.id, "src")).map((f) => readFileSync(f, "utf8")).join("\n");
  for (const id of ["goto", "default"]) {
    assert.ok(text.includes(`run_${id}(`) || text.includes(`::run_${id}`), `${engine.id}: run_${id} missing`);
    assert.ok(!new RegExp(String.raw`(int|void)\s+${id}\s*\(|::${id}\b|[\s{(]${id}\(input\)`).test(text), `${engine.id}: a method named ${id}`);
  }
}
console.log("ok: mod id rules and keyword command ids");
