// Q303: validation with the per-element memo (what a save or an outside change uses) gives exactly the issues of a full
// validation, after edits that break an element, change the id set and change the files. usage: node tools/codegen-test/validate-memo-check.ts
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadProject } from "../../src/ir/storage.ts";
import { newElementIssueMemo, validateProject } from "../../src/ir/validate.ts";
import type { ModProject } from "../../src/ir/types.ts";

const ROOT = join(import.meta.dirname, "..", "..");
const projects = [join(ROOT, "examples", "hello"), process.env.PERF_PROJECT ?? "C:/MyProjects/AI-Assisted/ETREconomy-MCEdge"].filter((dir) => existsSync(dir));

for (const dir of projects) {
  const base = loadProject(dir);
  const memo = newElementIssueMemo();
  const same = (project: ModProject, label: string) => assert.deepEqual(validateProject(project, dir, memo), validateProject(project, dir), `${dir}: ${label}`);
  same(base, "first run fills the memo");
  same(base, "second run uses it");

  const [typeId, list] = Object.entries(base.elements).find(([, l]) => l.length > 1)!;
  // One element read again with a broken texture (a changed element is validated again, the others come from the memo).
  const broken = { ...list[0], texture: "textures/not/there.png", icon: "textures/not/there.png" };
  const edited: ModProject = { ...base, elements: { ...base.elements, [typeId]: list.with(0, broken) } };
  same(edited, "an element changed");
  same(base, "and changed back");

  // An element added: the id set changed, so every element is validated again (references to ids may have changed).
  const added: ModProject = { ...base, elements: { ...base.elements, [typeId]: [...list, { ...list[0], id: "memo_check_extra" }] } };
  same(added, "an element added");
  same({ ...added, elements: { ...added.elements, [typeId]: list.slice(1) } }, "an element removed");

  // The files changed (the caller sets `files`): every element is validated again.
  memo.files = "textures/other.png";
  same(edited, "the file list changed");
  console.log(`${dir}: ${Object.values(base.elements).reduce((n, l) => n + l.length, 0)} elements, memo and full agree`);
}
console.log("PASS");
