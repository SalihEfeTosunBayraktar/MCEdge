// Q469: the validation worker (app/main/validationWorker.ts) answers with the same problems as validating in this process, also
// after an element file changed (its incremental load + memo must see the change). Plain Node, no window. usage: node tools/codegen-test/q469-validation-worker-check.ts
import assert from "node:assert/strict";
import { cpSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { classify } from "../../src/ir/problems.ts";
import { loadElement, loadProblemSettings, loadProjectFresh, saveElement } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { loadTags, validateTags } from "../../src/tags/tags.ts";
import { projectPngs } from "../../src/resources/projectPngs.ts";
import { newElementIssueMemo } from "../../src/ir/validate.ts";
import { makeTempDir } from "../test-temp.ts";

const dir = join(makeTempDir("mcedge-q469-"), "hello");
cpSync(join(import.meta.dirname, "../../examples/hello"), dir, { recursive: true, filter: (p) => !/[\\/](out|build|run|\.gradle|\.git)$/.test(p) });

const local = () => {
  const project = loadProjectFresh(dir);
  const memo = newElementIssueMemo();
  memo.files = projectPngs(dir).join("\n");
  return classify([...validateProject(project, dir, memo), ...validateTags(loadTags(dir), project)], loadProblemSettings(dir));
};
const worker = new Worker(new URL("../../app/main/validationWorker.ts", import.meta.url));
let id = 0;
const remote = () => new Promise<{ shown: unknown[]; ignored: unknown[] }>((resolve, reject) => {
  const n = ++id;
  const on = (reply: { id: number; shown?: unknown[]; ignored?: unknown[]; error?: string }) => {
    if (reply.id !== n) return;
    worker.off("message", on);
    reply.error ? reject(new Error(reply.error)) : resolve({ shown: reply.shown!, ignored: reply.ignored! });
  };
  worker.on("message", on);
  worker.postMessage({ id: n, dir });
});
try {
  const a = await remote();
  assert.deepEqual(a, local(), "worker and local problems differ on the untouched project");
  // Break an item: a texture that does not exist, written the way the app writes (atomic).
  const itemId = "ruby";
  const item = loadElement(dir, "item", itemId) ?? (() => { throw new Error("examples/hello has no item ruby"); })();
  const broken = { ...item, texture: "textures/does_not_exist.png" } as typeof item;
  saveElement(dir, "item", broken);
  const b = await remote();
  assert.deepEqual(b, local(), "worker and local problems differ after an element changed");
  assert.notDeepEqual(b, a, "the change did not show up in the worker's problems");
  saveElement(dir, "item", item);
  assert.deepEqual(await remote(), local(), "worker and local problems differ after the element was restored");
  console.log("q469-validation-worker-check: OK");
} finally {
  await worker.terminate();
}
