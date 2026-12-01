// Q340: global and procedure-local variables named like Java keywords (class, int, goto, new) generate code that compiles:
// the session field of <Mod>Variables and every local carry a prefix (var_), the accessors are get_/set_. Names that are not
// Java identifiers are rejected by validation. Written on a temp project and generated on every engine, no Gradle;
// --keep prints the folder and leaves it, so Gradle can build it: node src/cli.ts build <folder> --target neoforge-26.3
// usage: node tools/codegen-test/keyword-variables-check.ts [--keep]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { createProject } from "../../src/ir/createProject.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const keep = process.argv.includes("--keep");
const parent = keep ? mkdtempSync(join(tmpdir(), "mcedge-q340-keep-")) : makeTempDir("mcedge-q340-");
const dir = createProject({ parent, modId: "kwvars", name: "Keyword Variables", package: "dev.mcedge.kwvars", template: "empty" });

const KEYWORDS = ["class", "int", "goto", "new", "static", "final", "default", "boolean", "double", "void"];
const GLOBALS = [
  ...KEYWORDS.slice(0, 4).map((name) => ({ name, type: "number", scope: "global_session", initial: "0" })),
  { name: "static", type: "logic", scope: "global_world", initial: "false" },
  { name: "final", type: "string", scope: "player_persistent", initial: "" },
  { name: "default", type: "number", scope: "global_map", initial: "0" },
];
writeFileSync(join(dir, "variables.json"), JSON.stringify({ variables: GLOBALS }));

const locals = KEYWORDS.slice(0, 4).map((name) => ({ name, type: "number" }));
const blocks = [
  ...locals.map((l) => ({ block: "local_number_set", fields: { var: l.name }, inputs: { value: 1 } })),
  { block: "local_number_change", fields: { var: "goto" }, inputs: { amount: 2 } },
  { block: "global_number_set", fields: { var: "class" }, inputs: { value: { block: "local_number_get", fields: { var: "int" } } } },
  { block: "global_number_change", fields: { var: "new" }, inputs: { amount: { block: "global_number_get", fields: { var: "class" } } } },
  { block: "global_logic_set", fields: { var: "static" }, inputs: { value: true } },
  { block: "global_number_set", fields: { var: "default" }, inputs: { value: 3 } },
];
mkdirSync(join(dir, "elements", "procedures"), { recursive: true });
writeFileSync(join(dir, "elements", "procedures", "keywords.json"), JSON.stringify({
  id: "keywords", globalTrigger: "no_ext_trigger",
  program: { format: 1, variables: locals, stacks: [{ x: 0, y: 0, blocks: [{ block: "start" }, ...blocks] }] },
}, null, 2));

// Valid identifiers (keywords included) pass validation; names that are not identifiers are rejected.
const problems = (names: string[]) => {
  const project = loadProject(dir);
  project.variables = names.map((name) => ({ name, type: "number", scope: "global_session", initial: "0" }));
  return validateProject(project, dir).filter((i) => i.code === "javaIdentifier").map((i) => i.path);
};
assert.deepEqual(problems(KEYWORDS), [], "keyword names are valid variable names");
assert.deepEqual(problems(["1st", "my var", "a-b", ""]), ["variables[0].name", "variables[1].name", "variables[2].name", "variables[3].name"], "non-identifiers are rejected");

const javaFiles = (d: string): string[] => readdirSync(d).flatMap((f) => {
  const path = join(d, f);
  return statSync(path).isDirectory() ? javaFiles(path) : f.endsWith(".java") ? [path] : [];
});
const wanted = process.argv.slice(2).filter((a) => !a.startsWith("--"));
for (const e of listEngines().filter((x) => !wanted.length || wanted.includes(x.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const log = out.stdout + out.stderr;
  assert.ok(!/unknown_variable|javaIdentifier|keywords:/.test(log), `${e.id}: no variable problem\n${log}`);
  const java = join(dir, "out", e.id, "src/main/java/dev/mcedge/kwvars");
  const variables = readFileSync(join(java, "procedures/KwvarsModVariables.java"), "utf8");
  const procedure = readFileSync(join(java, "procedures/KeywordsProcedure.java"), "utf8");
  for (const name of ["class", "int", "goto", "new"]) {
    assert.ok(variables.includes(`var_${name} = `) && variables.includes(`get_${name}()`), `${e.id}: ${name} is a prefixed session field with accessors`);
    assert.ok(procedure.includes(`var_${name}`), `${e.id}: local ${name} is prefixed`);
  }
  for (const text of [variables, procedure]) {
    assert.ok(!/\b(int|double|boolean|String) (class|int|goto|new|static|final|default)\b\s*[=;,)]/.test(text), `${e.id}: no keyword used as an identifier`);
    assert.ok(!/\b(class|int|goto|new) = /.test(text.replace(/var_(class|int|goto|new) = /g, "")), `${e.id}: no bare keyword assignment`);
  }
  assert.ok(javaFiles(java).length > 0);
  console.log(`${e.id} ok`);
}
if (keep) console.log(`kept: ${dir}`);
console.log("keyword-variables-check ok");
