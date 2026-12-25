// Q445: a procedure whose java_code blocks have no Java for an engine's Minecraft version is reported before the build
// (Problems, validate_element / validate_project: code javaCodeGen) and, in a --run scenario, its step fails (the probe
// build throws instead of returning ""). A procedure with a block for the engine's version, or one block per version, raises
// nothing and passes. The validation part runs without --run; the scenario part builds the mod (Gradle) and runs a headless
// dedicated server.
// usage: node tools/codegen-test/q445-java-code-gen-check.ts [--run neoforge-1.21.5 ...]
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { classify } from "../../src/ir/problems.ts";
import { loadProblemSettings, loadProject } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { makeTempDir } from "../test-temp.ts";

const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);
const genOf = (minecraft: string) => (minecraft === "1.16.5" || minecraft === "1.21.1" ? minecraft : minecraft.startsWith("1.21") ? "1.21.5" : "26.3");
const engineIds = runEngines.length ? runEngines : ["neoforge-1.21.5"];
const gens = new Set(engineIds.map((id) => genOf(listEngines().find((e) => e.id === id)!.minecraft)));
const other = ["1.16.5", "1.21.1", "1.21.5", "26.3"].find((g) => !gens.has(g))!; // a gen no target engine has

const dir = makeTempDir("mcedge-q445-");
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "q445mod", name: "Q445", version: "0.1.0", package: "dev.mcedge.q445mod", authors: ["MCEdge"], description: "Q445", license: "MIT", website: "", credits: "", logo: "", dependencies: [], engines: engineIds } }, null, 2));
const write = (id: string, blocks: unknown[]) => {
  const type = typeRegistry().byId.get("procedure")!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), title: id, returnType: "string", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } }, null, 2));
};
const java = (gen: string, text: string) => ({ block: "java_code", fields: { gen, deps: "", imports: "", code: `return "${text}";` } });
write("fine", [{ block: "return_text", inputs: { value: "fine" } }]);
write("right_gen", [java(other, "other"), ...[...gens].map((g) => java(g, "right"))]); // one block per version, the engine's among them
write("wrong_gen", [java(other, "other")]); // only another version's block: skipped on every target

// Validation: only wrong_gen is reported, as a warning, by validate_project's source (validateProject + classify) and by MCP.
const shown = classify(validateProject(loadProject(dir), dir), loadProblemSettings(dir)).shown.filter((i) => i.code === "javaCodeGen");
assert.equal(shown.length, 1, `exactly one javaCodeGen problem: ${JSON.stringify(shown)}`);
assert.match(shown[0].path, /^procedure\/wrong_gen\.program\./, "the problem points at the procedure's java_code block");
assert.equal(shown[0].severity, "warning");
assert.ok(engineIds.every((id) => shown[0].message.includes(id)), `the message names the engines: ${shown[0].message}`);
const { connect } = await import("../mcp-test/client.ts");
{
  const mcp = await connect(dir);
  try {
    const element = await mcp.call<any[]>("validate_element", { type: "procedure", id: "wrong_gen" });
    assert.ok(element.some((i) => i.code === "javaCodeGen"), `validate_element reports it: ${JSON.stringify(element)}`);
    assert.equal((await mcp.call<any[]>("validate_element", { type: "procedure", id: "right_gen" })).filter((i) => i.code === "javaCodeGen").length, 0, "a procedure with a block for the version raises nothing");
    const project = await mcp.call<any>("validate_project");
    const list = Array.isArray(project) ? project : project.problems ?? project.issues ?? [];
    assert.ok(list.some((i: any) => i.code === "javaCodeGen" && i.path.startsWith("procedure/wrong_gen")), "validate_project reports it");
  } finally {
    await mcp.close();
  }
}
console.log(`validation OK: ${shown[0].message}`);

if (!runEngines.length) {
  console.log("q445-java-code-gen-check: scenario part skipped (needs --run <engine>)");
  console.log(`q445-java-code-gen-check OK (${dir})`);
  process.exit(0);
}
for (const engine of runEngines) {
  // One server at a time; game mode stops the run before Gradle starts.
  if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
  const steps = [
    { op: "call", label: "fine", procedure: "fine", expect: "fine" },
    { op: "call", label: "right gen", procedure: "right_gen", expect: "right" },
    { op: "call", label: "wrong gen", procedure: "wrong_gen", expect: "" },
    { op: "call", label: "wrong gen without expect", procedure: "wrong_gen" },
  ];
  const mcp = await connect(dir);
  let result: any;
  try {
    result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q445 skipped java_code", steps }, timeoutSeconds: 1500 });
  } finally {
    await mcp.close();
  }
  console.log(`  ${engine}: ${JSON.stringify({ ok: result.ok, passed: result.passed, failed: result.failed, errors: result.errors, failures: result.failures })}`);
  assert.equal(result.ok, false, `${engine}: a skipped java_code step fails the scenario`);
  assert.equal(result.passed, 2, `${engine}: the fine and right-gen steps pass`);
  assert.equal(result.failed, 1, `${engine}: the wrong-gen step with expect fails`);
  assert.equal(result.errors, 2, `${engine}: both wrong-gen steps are errors`);
  assert.match(result.steps[2].error, /wrong_gen: all its java_code blocks are skipped/, `${engine}: the error says why`);
  assert.equal(result.failures.length, 2, `${engine}: failures lists both wrong-gen steps`);
  console.log(`${engine}: skipped java_code step fails the scenario OK`);
}
console.log(`q445-java-code-gen-check OK (${dir})`);
