// Q536: an input a block does not have (entity on entity_vehicle_driver, else on if) is left out of the code; it used to
// go without a word. Now the editor/MCP analysis and the build log name it.
// usage: node tools/codegen-test/q536-unknown-input-check.ts
import assert from "node:assert/strict";
import { analyzeProcedure } from "../../src/procedures/analyze.ts";
import { compileProcedure } from "../../src/procedures/compile.ts";
import type { BlockNode, ProcedureIR } from "../../src/procedures/model.ts";

const run = (...blocks: BlockNode[]) => {
  const ir: ProcedureIR = { format: 1, variables: [], stacks: [{ x: 0, y: 0, blocks: [{ block: "start" }, ...blocks] }] };
  const unit = { id: "p", className: "PProcedure", ir, deps: [], home: "server" as const, skipNullCheck: false };
  const out = compileProcedure(unit, { procedures: new Map([["p", unit]]), globals: new Map(), variablesClass: "V" }, { gen: "26.3", loader: "neoforge", modId: "m", pkg: "a.b", modClass: "M" });
  const analysis = analyzeProcedure(ir, { lookup: { ir: () => undefined, returnType: () => undefined, globalNeedsWorld: () => false } as never });
  return {
    compiled: out.issues.filter((i) => i.kind === "unknown_input").map((i) => `${i.path} ${i.message}`),
    analyzed: analysis.warnings.filter((w) => w.kind === "unknown_input").map((w) => `${w.path} ${w.input}`),
  };
};
const log = (text: string): BlockNode => ({ block: "log", inputs: { text } });

// A statement block: the whole "else" branch of an "if" was lost.
assert.deepEqual(run({ block: "if", inputs: { cond: true, then: [log("a")], else: [log("b")] } }), {
  compiled: ['stacks[0].blocks[1] no input "else"; it is left out'],
  analyzed: ["stacks[0].blocks[1] else"],
});
// A value block inside another.
const driver: BlockNode = { block: "entity_vehicle_driver", inputs: { entity: { block: "dep_entity", fields: { dep: "entity" } } } };
assert.deepEqual(run({ block: "entity_discard", inputs: { entity: driver } }), {
  compiled: ['stacks[0].blocks[1].inputs.entity no input "entity"; it is left out'],
  analyzed: ["stacks[0].blocks[1].inputs.entity entity"],
});
// The right names say nothing.
assert.deepEqual(run({ block: "if", inputs: { cond: true, then: [log("a")] } }), { compiled: [], analyzed: [] });
console.log("q536 unknown input ok");
