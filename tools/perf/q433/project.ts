// Q433: project-wide checks the MCP tools run per call: load, validate (find_broken_references / validate_project), reference scan (find_references, unused_elements).
// usage: node tools/perf/q433/project.ts [etr|codegen]
import { findAllReferences, unusedElements } from "../../../src/ir/references.ts";
import { loadReferenceInput } from "../../../src/ir/referenceInput.ts";
import { classify } from "../../../src/ir/problems.ts";
import { loadProblemSettings, loadProject } from "../../../src/ir/storage.ts";
import { validateProject } from "../../../src/ir/validate.ts";
import { loadTags, validateTags } from "../../../src/tags/tags.ts";
import { ETR_DIR, makeCodegenProject, row, time } from "./lib.ts";

for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ["etr", "codegen"]) {
  const dir = name === "etr" ? ETR_DIR : makeCodegenProject();
  console.log(`\n=== ${name}: ${dir}`);
  row("loadProject (open_project / every tool call)", await time(() => loadProject(dir)));
  const project = loadProject(dir);
  row("validateProject", await time(() => validateProject(project, dir)));
  row("find_broken_references (load+validate+tags+classify)", await time(() => {
    const p = loadProject(dir);
    return classify([...validateProject(p, dir), ...validateTags(loadTags(dir), p)], loadProblemSettings(dir)).shown.length;
  }));
  row("loadReferenceInput", await time(() => loadReferenceInput(dir)));
  const input = loadReferenceInput(dir);
  row("findAllReferences (find_references core)", await time(() => findAllReferences(input)));
  const all = findAllReferences(input);
  row("unusedElements", await time(() => unusedElements(input, all)));
}
