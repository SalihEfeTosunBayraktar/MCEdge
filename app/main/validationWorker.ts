/**
 * Q469: the project's problems (validation of every element plus the project-level checks) computed in a worker thread, so
 * the 150-200 ms of it after an autosave never block the main process or the window's input. The worker keeps its own
 * incremental project load and element memo per project, so a request after one saved element re-reads and re-validates
 * only that element. Plain Node: no Electron module is used.
 */
import { parentPort } from "node:worker_threads";
import { loadProblemSettings, loadProjectIncremental } from "../../src/ir/storage.ts";
import { newElementIssueMemo, validateProject, type ElementIssueMemo, type ValidationIssue } from "../../src/ir/validate.ts";
import { loadTags, validateTags } from "../../src/tags/tags.ts";
import { classify } from "../../src/ir/problems.ts";
import { projectPngs } from "../../src/resources/projectPngs.ts";

export interface ValidationRequest { id: number; dir: string }
export type ValidationReply = { id: number; shown: ValidationIssue[]; ignored: ValidationIssue[] } | { id: number; error: string };

const memos = new Map<string, ElementIssueMemo>();

parentPort?.on("message", ({ id, dir }: ValidationRequest) => {
  try {
    const project = loadProjectIncremental(dir);
    const tags = loadTags(dir);
    let memo = memos.get(dir);
    if (!memo) memos.set(dir, (memo = newElementIssueMemo()));
    memo.files = projectPngs(dir).join("\n");
    const { shown, ignored } = classify([...validateProject(project, dir, memo), ...validateTags(tags, project)], loadProblemSettings(dir));
    parentPort!.postMessage({ id, shown: shown as ValidationIssue[], ignored: ignored as ValidationIssue[] } satisfies ValidationReply);
  } catch (error) {
    parentPort!.postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies ValidationReply);
  }
});
