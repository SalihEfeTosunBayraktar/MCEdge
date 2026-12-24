// Q485: a logic_boolean value is read in any letter case; a value that is neither true nor false is false and warned
// about (editor/MCP analysis and the build log). It used to be true unless it was exactly "false".
// usage: node tools/codegen-test/q485-logic-boolean-check.ts
import assert from "node:assert/strict";
import { analyzeProcedure } from "../../src/procedures/analyze.ts";
import { compileProcedure } from "../../src/procedures/compile.ts";
import type { BlockNode, ProcedureIR } from "../../src/procedures/model.ts";

const boolean = (value: unknown): BlockNode => ({ block: "logic_boolean", fields: { value: value as string } });
const run = (cond: unknown) => {
  const ir: ProcedureIR = { format: 1, variables: [], stacks: [{ x: 0, y: 0, blocks: [{ block: "start" }, { block: "if", inputs: { cond: cond as BlockNode, then: [{ block: "log", inputs: { text: "yes" } }] } }] }] };
  const unit = { id: "p", className: "PProcedure", ir, deps: [], home: "server" as const, skipNullCheck: false };
  const out = compileProcedure(unit, { procedures: new Map([["p", unit]]), globals: new Map(), variablesClass: "V" }, { gen: "26.3", loader: "neoforge", modId: "m", pkg: "a.b", modClass: "M" });
  const analysis = analyzeProcedure(ir, { lookup: { ir: () => undefined, returnType: () => undefined, globalNeedsWorld: () => false } as never });
  return {
    code: /if \((true|false)\)/.exec(out.source)?.[1],
    warned: [out.issues.some((i) => i.kind === "invalid_value"), analysis.warnings.some((w) => w.kind === "invalid_value")],
  };
};

for (const [value, code] of [["true", "true"], ["TRUE", "true"], [" True ", "true"], ["false", "false"], ["False", "false"], [false, "false"], [true, "true"]] as const) {
  assert.deepEqual(run(boolean(value)), { code, warned: [false, false] }, `value ${JSON.stringify(value)}`);
}
for (const value of ["no", "0", "yes", ""]) assert.deepEqual(run(boolean(value)), { code: "false", warned: [true, true] }, `invalid ${JSON.stringify(value)}`);
assert.deepEqual(run({ block: "logic_boolean" }), { code: "true", warned: [false, false] }, "no field: the default, true");
assert.equal(run("True").code, "true", "a literal string on a logic input");
console.log("q485 ok");
