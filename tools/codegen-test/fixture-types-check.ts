// Q329: every element type in element-types/*/type.json has at least one element in the codegen fixture (spec.ts), so the Gradle
// builds and server runs load what each type generates. A new type without a fixture element fails here.
// usage: node tools/codegen-test/fixture-types-check.ts
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { SPEC } from "./spec.ts";

const root = join(import.meta.dirname, "..", "..", "element-types");
const types = readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
const missing = types.filter((t) => Object.keys(SPEC[t] ?? {}).length === 0);
const unknown = Object.keys(SPEC).filter((t) => !types.includes(t));
assert.deepEqual(missing, [], `element types without a fixture element in tools/codegen-test/spec.ts: ${missing.join(", ")}`);
assert.deepEqual(unknown, [], `spec.ts has elements of unknown types: ${unknown.join(", ")}`);
console.log(`ok: all ${types.length} element types have a fixture element`);
