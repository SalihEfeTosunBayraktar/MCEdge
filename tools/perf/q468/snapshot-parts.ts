// Q468: where the time of the app's full project snapshot (app/main/ipc.ts snapshot()) goes, part by part, on a COPY of the
// real project. Each part is run 5 times in the same process (first = cold, then the median of the rest). The parts mirror snapshot().
// usage: node tools/perf/q468/snapshot-parts.ts <project copy>
import { loadProject, loadProjectIncremental, needsMigration, loadProblemSettings } from "../../../src/ir/storage.ts";
import { loadTags, validateTags } from "../../../src/tags/tags.ts";
import { validateProject, newElementIssueMemo } from "../../../src/ir/validate.ts";
import { classify } from "../../../src/ir/problems.ts";
import { projectPngs } from "../../../src/resources/projectPngs.ts";
import { listResources } from "../../../src/resources/files.ts";
import { projectFonts } from "../../../src/resources/fonts.ts";
import { soundEvents, projectSoundFiles } from "../../../src/resources/soundEvents.ts";
import { projectAnimations } from "../../../src/generator/mob/models.ts";
import { lockedElements } from "../../../src/generator/lockedCode.ts";
import { codeEditElements } from "../../../src/generator/codeEdits.ts";

const dir = process.argv[2];
const time = (label: string, fn: () => unknown, reps = 5) => {
  const xs: number[] = [];
  for (let i = 0; i < reps; i++) { const t = performance.now(); fn(); xs.push(performance.now() - t); }
  const rest = xs.slice(1).sort((a, b) => a - b);
  console.log(`${label.padEnd(34)} first ${xs[0].toFixed(0).padStart(5)} ms | median ${rest[Math.floor(rest.length / 2)].toFixed(0).padStart(5)} ms`);
};
let project = loadProject(dir);
time("loadProject", () => (project = loadProject(dir)));
time("loadProjectIncremental (cached)", () => (project = loadProjectIncremental(dir)));
const tags = loadTags(dir);
time("loadTags", () => loadTags(dir));
let textures: string[] = [];
time("projectPngs", () => (textures = projectPngs(dir)));
const memo = newElementIssueMemo();
memo.files = textures.join("\n");
time("validateProject (shared memo)", () => classify([...validateProject(project, dir, memo), ...validateTags(tags, project)], loadProblemSettings(dir)));
time("validateProject (fresh memo)", () => { const m = newElementIssueMemo(); m.files = textures.join("\n"); validateProject(project, dir, m); });
time("needsMigration", () => needsMigration(dir));
time("listResources x4", () => ["sound", "model", "structure", "font"].forEach((k) => listResources(dir, k as never)));
time("projectFonts", () => projectFonts(dir));
time("soundEvents", () => soundEvents(dir, project.mod.id, projectSoundFiles(dir)));
time("projectAnimations", () => projectAnimations(dir));
time("lockedElements", () => lockedElements(dir));
time("codeEditElements", () => codeEditElements(dir));
