// Q487: procedure blocks entity_aim_at_entity / entity_aim_at turn an entity to a target and turn a projectile's flight
// with it. Generated code and block texts on every engine (no Gradle); the server behaviour is in
// q486-q489-runtime-check.ts.
// usage: node tools/codegen-test/q487-aim-check.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { generatedBlocks } from "../../src/procedures/analyze.ts";
import { compileProcedure } from "../../src/procedures/compile.ts";
import type { BlockNode, ProcedureIR } from "../../src/procedures/model.ts";

const ROOT = join(import.meta.dirname, "../..");
const texts = ["en", "tr"].map((lang) => JSON.parse(readFileSync(join(ROOT, `config/procedure-blocks/${lang}.json`), "utf8")));
const entity: BlockNode = { block: "dep_entity", fields: { dep: "entity" } };
const target: BlockNode = { block: "dep_entity", fields: { dep: "sourceentity" } };
for (const id of ["entity_aim_at_entity", "entity_aim_at"]) {
  for (const t of texts) assert.ok(t.blocks[id] && t.tips[id], `${id} texts`);
  const inputs: Record<string, BlockNode | number> = id === "entity_aim_at" ? { entity, x: 1, y: 2, z: 3, speed: 2 } : { entity, target, speed: 0 };
  const ir: ProcedureIR = { format: 1, variables: [], stacks: [{ x: 0, y: 0, blocks: [{ block: "start" }, { block: id, inputs }] }] };
  const unit = { id: "p", className: "PProcedure", ir, deps: ["entity", "sourceentity"] as ("entity" | "sourceentity")[], home: "server" as const, skipNullCheck: false };
  for (const [gen, loader] of [["1.16.5", "forge"], ["1.21.5", "neoforge"], ["1.21.5", "fabric"], ["26.3", "neoforge"], ["26.3", "fabric"]] as const) {
    assert.ok(generatedBlocks(gen, loader).has(id), `${gen} ${loader}: ${id}`);
    const out = compileProcedure(unit, { procedures: new Map([["p", unit]]), globals: new Map(), variablesClass: "V" }, { gen, loader, modId: "m", pkg: "a.b", modClass: "M" });
    assert.deepEqual(out.issues, [], `${gen} ${loader}: ${id}`);
    assert.match(out.source, id === "entity_aim_at" ? /aimAt\(entity, 1\.0, 2\.0, 3\.0, 2\.0\)/ : /aimAtEntity\(entity, sourceentity, 0\.0\)/, `${gen} ${loader}: the call\n${out.source}`);
  }
}
console.log("q487 ok");
