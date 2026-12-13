// Q444: an exception in a scenario step fails the step and the scenario, with the exception text in the report.
// A procedure with a java_code block that throws an Error (like forge-1.16.5's NoSuchMethodError in Q439) is called by a
// step with `expect` and by one without; a third step passes. The check builds the mod (Gradle) and runs the scenario on a
// headless dedicated server, so it only runs with `--run <engine...>` (nothing to check without a server).
// usage: node tools/codegen-test/q444-scenario-error-check.ts --run neoforge-1.21.5 [forge-1.16.5]
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);
if (!runEngines.length) {
  console.log("q444-scenario-error-check skipped (needs --run <engine>)");
  process.exit(0);
}

const dir = makeTempDir("mcedge-q444-");
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "q444mod", name: "Q444", version: "0.1.0", package: "dev.mcedge.q444mod", authors: ["MCEdge"], description: "Q444", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (id: string, blocks: unknown[]) => {
  const type = typeRegistry().byId.get("procedure")!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), title: id, returnType: "string", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } }, null, 2));
};
write("fine", [{ block: "return_text", inputs: { value: "fine" } }]);

for (const engine of runEngines) {
  // One server at a time; game mode stops the run before Gradle starts.
  if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
  const minecraft = listEngines().find((e) => e.id === engine)!.minecraft;
  const gen = minecraft === "1.16.5" ? "1.16.5" : minecraft === "26.3" ? "26.3" : "1.21.5"; // a java_code block of another gen is not generated
  // Throws an Error (not an Exception), the way a missing method does; the `if (true)` keeps the return reachable.
  write("boom", [{ block: "java_code", fields: { gen, deps: "", imports: "", code: 'if (true) throw new NoSuchMethodError("q444 boom");\nreturn "never";' } }]);
  const steps = [
    { op: "call", label: "fine", procedure: "fine", expect: "fine" },
    { op: "call", label: "boom with expect", procedure: "boom", expect: "never" },
    { op: "call", label: "boom without expect", procedure: "boom" },
  ];
  const { connect } = await import("../mcp-test/client.ts");
  const mcp = await connect(dir);
  let result: any;
  try {
    result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q444 throwing step", steps }, timeoutSeconds: 1500 });
  } finally {
    await mcp.close();
  }
  console.log(`  ${engine}: ${JSON.stringify({ ok: result.ok, passed: result.passed, failed: result.failed, errors: result.errors, failures: result.failures })}`);
  assert.equal(result.ok, false, `${engine}: a throwing step fails the scenario`);
  assert.equal(result.passed, 1, `${engine}: only the fine step passes`);
  assert.equal(result.failed, 1, `${engine}: the throwing step with expect fails its expectation`);
  assert.equal(result.errors, 2, `${engine}: both throwing steps are errors`);
  assert.equal(result.steps[1].pass, false, `${engine}: pass is false, not absent`);
  assert.match(result.steps[1].error, /NoSuchMethodError: q444 boom/, `${engine}: the exception text is in the step`);
  assert.equal(result.failures.length, 2, `${engine}: failures lists both steps`);
  assert.match(result.failures.join("\n"), /boom with expect.*q444 boom/, `${engine}: failures carries the exception text`);
  console.log(`${engine}: throwing step fails the scenario OK`);
}
console.log(`q444-scenario-error-check OK (${dir})`);
