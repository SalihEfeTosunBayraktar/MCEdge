// Q483: a delayed (Wait) body sees the values the locals had when Wait ran, not the last value a loop left in them.
// Locals that delayed bodies themselves change stay shared, so a later delayed body sees the change.
// Generated code on all 5 engines (no Gradle). `--run [engine...]` also builds the mod (Gradle) and runs a scenario per
// engine on a headless dedicated server (no game client): loops with Wait inside, checked through global variables.
// usage: node tools/codegen-test/q483-wait-capture-check.ts [--run neoforge-26.3 fabric-1.21.5 ...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const runAt = process.argv.indexOf("--run");
const runEngines = runAt < 0 ? [] : process.argv.slice(runAt + 1);

const MOD = "waitq";
const dir = makeTempDir("mcedge-q483-");
const pkg = "dev.mcedge.waitq";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Wait Q", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q483", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const GLOBALS = ["loop_digits", "list_digits", "set_digits", "shared_count", "shared_seen", "nested_digits", "list_size_seen", "before_change"];
writeFileSync(join(dir, "variables.json"), JSON.stringify({ variables: GLOBALS.map((name) => ({ name, type: "number", scope: "global_map", initial: "0" })) }));
const write = (id: string, blocks: unknown[], variables: unknown[]) => {
  const type = typeRegistry().byId.get("procedure")!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), title: id, returnType: "none", program: { format: 1, variables, stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] } }, null, 2));
};

const num = (name: string) => ({ name, type: "number" });
const get = (name: string) => ({ block: "local_number_get", fields: { var: name } });
const set = (name: string, value: unknown) => ({ block: "local_number_set", fields: { var: name }, inputs: { value } });
const change = (name: string, amount: unknown) => ({ block: "local_number_change", fields: { var: name }, inputs: { amount } });
const global = (name: string) => ({ block: "global_number_get", fields: { var: name } });
const setGlobal = (name: string, value: unknown) => ({ block: "global_number_set", fields: { var: name }, inputs: { value } });
const math = (op: string, a: unknown, b: unknown) => ({ block: "math_arithmetic", fields: { op }, inputs: { a, b } });
/** digits = digits * 10 + value: the order and the values of the delayed bodies in one number. */
const append = (name: string, value: unknown) => setGlobal(name, math("ADD", math("MULTIPLY", global(name), 10), value));
const forRange = (variable: string, from: unknown, to: unknown, body: unknown[]) => ({ block: "for_range", fields: { var: variable }, inputs: { from, to, step: 1, do: body } });
const wait = (ticks: unknown, body: unknown[]) => ({ block: "wait", inputs: { ticks, do: body } });
const list = { block: "local_list_get", fields: { var: "items" } };

// A loop variable read later: 123, not 333.
write("loop_wait", [forRange("i", 1, 3, [wait(math("MULTIPLY", get("i"), 2), [append("loop_digits", get("i"))])])], [num("i")]);
// A value the loop body sets before each Wait, and the loop of a list.
write("set_wait", [forRange("i", 1, 3, [set("double_i", math("MULTIPLY", get("i"), 2)), wait(math("MULTIPLY", get("i"), 2), [append("set_digits", get("double_i"))])])], [num("i"), num("double_i")]);
write("list_wait", [
  { block: "local_list_set", fields: { var: "items" }, inputs: { value: { block: "list_new" } } },
  ...[5, 6, 7].map((value) => ({ block: "list_add", inputs: { list, value } })),
  { block: "for_each_list", fields: { index: "k" }, inputs: { list, do: [wait(math("ADD", math("MULTIPLY", get("k"), 2), 1), [append("list_digits", { block: "list_get_number", inputs: { list, index: get("k") } }), setGlobal("list_size_seen", { block: "list_size", inputs: { list } })])] } },
], [num("k"), { name: "items", type: "list" }]);
// Locals the delayed bodies change stay shared: three bodies count, a later one reads 3.
write("shared_wait", [
  forRange("i", 1, 3, [wait(2, [change("counter", 1), setGlobal("shared_count", get("counter"))])]),
  wait(10, [setGlobal("shared_seen", get("counter"))]),
], [num("i"), num("counter")]);
// Wait inside a loop inside Wait: the inner loop variable is captured per inner Wait, the outer per outer Wait.
write("nested_wait", [forRange("i", 1, 2, [wait(math("MULTIPLY", get("i"), 20), [forRange("j", 1, 2, [wait(math("MULTIPLY", get("j"), 2), [append("nested_digits", math("ADD", math("MULTIPLY", get("i"), 3), get("j")))])])])])], [num("i"), num("j")]);
// A value changed after Wait does not reach the delayed body.
write("change_after", [set("v", 4), wait(2, [setGlobal("before_change", get("v"))]), set("v", 9)], [num("v")]);

const base = `src/main/java/${pkg.replaceAll(".", "/")}/procedures`;
for (const e of listEngines().filter((e) => !runEngines.length || runEngines.includes(e.id))) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const read = (name: string) => readFileSync(join(dir, "out", e.id, base, `${name}.java`), "utf8");
  const loop = read("LoopWaitProcedure");
  assert.match(loop, /final double _i(\d+) = var_i;\s*ProcedureHelpers\.queue\(/, `${e.id}: the loop variable is copied when Wait runs`);
  assert.doesNotMatch(loop, /var_i\[0\]/, `${e.id}: no shared box for a variable delayed bodies only read`);
  assert.match(read("SharedWaitProcedure"), /final double\[\] var_counter = \{0\};[\s\S]*var_counter\[0\] \+= 1\.0;/, `${e.id}: a variable a delayed body changes stays shared`);
  console.log(`${e.id}: generated code OK`);
}

if (runEngines.length) {
  const { connect } = await import("../mcp-test/client.ts");
  for (const engine of runEngines) {
    // One server at a time; game mode stops the run before Gradle starts.
    if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting Gradle or a server");
    const call = (procedure: string) => ({ label: `call ${procedure}`, op: "call", procedure });
    const read = (label: string, name: string, expect: number) => ({ label, op: "read", what: "var", name, expect });
    const steps = [
      ...["loop_wait", "set_wait", "list_wait", "shared_wait", "nested_wait", "change_after"].map(call),
      { op: "wait", ticks: 80 },
      read("each delayed body has its own loop value", "loop_digits", 123),
      read("and the value the loop set before it", "set_digits", 246),
      read("for each list index", "list_digits", 567),
      read("a list read in a delayed body", "list_size_seen", 3),
      read("delayed bodies count in one variable", "shared_count", 3),
      read("a later delayed body sees the count", "shared_seen", 3),
      read("wait in a loop in wait in a loop", "nested_digits", 4578),
      read("a change after Wait is not seen", "before_change", 4),
    ];
    const mcp = await connect(dir);
    const result = await mcp.call<any>("run_scenario", { engine, scenario: { name: "Q483 wait capture", steps }, timeoutSeconds: 900 });
    await mcp.close();
    for (const s of result.steps ?? []) if (s.label || s.error) console.log(`  ${engine} ${s.label ?? s.op}: ${JSON.stringify(s.value ?? s.error)}${s.pass === undefined ? "" : s.pass ? " PASS" : " FAIL"}`);
    assert.ok(result.ok && result.failed === 0, `${engine}: scenario failed ${JSON.stringify({ ...result, steps: undefined }).slice(0, 800)}`);
    console.log(`${engine}: scenario OK (${result.passed} passed)`);
  }
}
console.log(`q483-wait-capture-check OK (${dir})`);
