// Q376: which changed paths ask for which resource audit (tools/audit/needs-audit.ts).
// usage: node tools/audit/needs-audit-check.ts
import assert from "node:assert/strict";
import { classify } from "./needs-audit.ts";

const r = classify([
  "app/renderer/src/procedures/ProcedureWorkspace.tsx", "app/main/ipc.ts", "app/preload/index.ts", "app/renderer/src/styles.css",
  "src/generator/probeGame.ts", "element-types/block/type.json", "engines/fabric-26.3/engine.json", "layers/fabric-common/layer.json",
  "docs/queue/QUEUE.md", "config/ui-strings/tr.json", "tools/ui-test/leak-q376.ts", "src/mcp/runs.ts", "package.json",
], `-    "blockly": "13.3.0",\n+    "blockly": "13.4.0",`);
assert.deepEqual(r.app, ["app/renderer/src/procedures/ProcedureWorkspace.tsx", "app/main/ipc.ts", "app/preload/index.ts", "package.json"]);
assert.deepEqual(r.engines, ["src/generator/probeGame.ts", "element-types/block/type.json", "engines/fabric-26.3/engine.json", "layers/fabric-common/layer.json"]);
assert.deepEqual(classify(["package.json"], `-    "typecheck": "tsc",\n+    "typecheck": "tsc --noEmit",`).app, [], "a script change is not structural");
console.log("needs-audit-check OK");
