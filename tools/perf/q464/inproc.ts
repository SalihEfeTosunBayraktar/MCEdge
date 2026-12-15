// Q464: one slow MCP core function in-process, repeated, for --cpu-prof. usage: node [--cpu-prof] tools/perf/q464/inproc.ts <summary|validate|broken|unused|search> <project> [reps]
import { projectSummary } from "../../../src/ir/projectSummary.ts";
import { validateProject } from "../../../src/ir/validate.ts";
import { loadReferenceInput } from "../../../src/ir/referenceInput.ts";
import { findAllReferences, unusedElements } from "../../../src/ir/references.ts";
import { loadProject } from "../../../src/ir/storage.ts";
import { enableProjectCache } from "../../../src/ir/storage.ts";
enableProjectCache();
const [what, dir, reps = "4"] = process.argv.slice(2);
const fn: Record<string, () => unknown> = {
  summary: () => projectSummary(dir),
  unused: () => { const i = loadReferenceInput(dir); return unusedElements(i, findAllReferences(i)); },
  validate: () => validateProject(loadProject(dir), dir),
};
for (let i = 0; i < Number(reps); i++) { const t = performance.now(); fn[what](); console.log(what, (performance.now() - t).toFixed(0), "ms"); }
