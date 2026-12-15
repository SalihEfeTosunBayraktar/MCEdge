// Q469: where the main-process time of one element save goes (app/main/ipc.ts element:save), part by part, on a COPY of the real
// project: re-read for the merge check, the atomic write (with fsync), the validation of the changed element + project-level
// checks, and the patch diff against the previous snapshot. usage: node tools/perf/q469/save-parts.ts <project copy> [typeId id]
import { loadElement, loadProject, saveElement, loadProblemSettings } from "../../../src/ir/storage.ts";
import { loadTags, validateTags } from "../../../src/tags/tags.ts";
import { validateProject, newElementIssueMemo } from "../../../src/ir/validate.ts";
import { classify } from "../../../src/ir/problems.ts";
import { projectPngs } from "../../../src/resources/projectPngs.ts";
import { diffPatches } from "../../../app/shared/snapshotPatch.ts";

const [dir, typeId = "item", id = "adminkey"] = process.argv.slice(2);
const tags = loadTags(dir);
const textures = projectPngs(dir);
const memo = newElementIssueMemo();
memo.files = textures.join("\n");
let project = loadProject(dir);
const issues = classify([...validateProject(project, dir, memo), ...validateTags(tags, project)], loadProblemSettings(dir));
let snap: any = { project, issues: issues.shown, textures, tags };
const rows: Record<string, number[]> = {};
const add = (k: string, ms: number) => (rows[k] ??= []).push(ms);
for (let i = 0; i < 12; i++) {
  await new Promise((r) => setImmediate(r));
  let t = performance.now();
  const disk = loadElement(dir, typeId, id)!; add("reread for merge", performance.now() - t);
  const next = { ...disk, name: `x${i}` } as typeof disk;
  t = performance.now(); saveElement(dir, typeId, next); add("atomic write (+fsync)", performance.now() - t);
  t = performance.now();
  const list = snap.project.elements[typeId]; const index = list.findIndex((e: any) => e.id === id);
  const p2 = { ...snap.project, elements: { ...snap.project.elements, [typeId]: list.with(index, next) } };
  const found = classify([...validateProject(p2, dir, memo), ...validateTags(tags, p2)], loadProblemSettings(dir));
  add("validate (element + project)", performance.now() - t);
  t = performance.now();
  const after = { ...snap, project: p2, issues: found.shown };
  diffPatches(snap, after); add("diffPatches", performance.now() - t);
  snap = after;
}
for (const [k, xs] of Object.entries(rows)) { const r = xs.slice(2).sort((a, b) => a - b); console.log(`${k.padEnd(32)} median ${r[Math.floor(r.length / 2)].toFixed(1).padStart(6)} ms  max ${r[r.length - 1].toFixed(1)} ms`); }
