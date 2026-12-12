/**
 * Q286: saves reply with immer patches, not the whole snapshot, and the window still ends up with exactly the
 * project on disk: element, tags and variables saves; an outside file change; a window that is out of step with the
 * main process (the full snapshot is fetched); undo and redo (a save back to an earlier state) patches that mirror the edit.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, run, type App } from "./cdp.ts";

const project = exampleProject();
const dir = JSON.stringify(project);

interface Reply { channel: string; keys: string[]; bytes: number; patches: { op: string; path: (string | number)[] }[] }

/** The snapshot without its revision, which every snapshot of the main process has a new one of. */
const plain = `(s) => { const { rev, ...rest } = s; return JSON.stringify(rest, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)); }`;

await run(async (app: App) => {
  await app.waitFor(`document.querySelector(".tile")`, 15000);
  await app.mainEval(`(() => {
    const { ipcMain } = (process.mainModule ? process.mainModule.require : require)("electron");
    globalThis.__replies = [];
    for (const channel of ["element:save", "tags:save", "variables:save"]) {
      const fn = ipcMain._invokeHandlers.get(channel);
      ipcMain._invokeHandlers.set(channel, async (...a) => {
        const r = await fn(...a);
        globalThis.__replies.push({ channel, keys: Object.keys(r), bytes: JSON.stringify(r).length, patches: r.patch ? r.patch.patches.map((p) => ({ op: p.op, path: p.path })) : [] });
        return r;
      });
    }
    const reload = ipcMain._invokeHandlers.get("project:reload");
    globalThis.__reloads = 0;
    ipcMain._invokeHandlers.set("project:reload", (...a) => (a[0]?.sender && globalThis.__reloads++, reload(...a)));
    return 1;
  })()`);
  const reloads = () => app.mainEval<number>(`globalThis.__reloads`);
  const replies = () => app.mainEval<Reply[]>(`JSON.parse(JSON.stringify(globalThis.__replies))`);
  /** The snapshot the saves returned equals one freshly loaded from disk. */
  const inStep = async (what: string) => {
    const result = await app.eval<boolean>(`(async () => { const plain = ${plain}; return plain(globalThis.__last) === plain(await window.mcedge.reloadProject(${dir})); })()`);
    if (!result) console.log(await app.eval(`(async () => { const a = globalThis.__last, b = await window.mcedge.reloadProject(${dir}); return Object.keys(b).filter((k) => k !== "rev" && JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => k + ": " + JSON.stringify(a[k]).slice(0, 300) + " VS " + JSON.stringify(b[k]).slice(0, 300)); })()`));
    assert(result, `${what}: the patched snapshot equals the one loaded from disk`);
  };

  // The first call hands the window a snapshot; the saves after it build on it.
  await app.eval(`(async () => { globalThis.__last = await window.mcedge.reloadProject(${dir}); return 1; })()`);
  const item = await app.eval<{ id: string; stackSize: number }>(`(() => { const e = globalThis.__last.project.elements.item[0]; return { id: e.id, stackSize: e.stackSize ?? 1 }; })()`);
  const save = (stackSize: number) => app.eval(`(async () => {
    const e = structuredClone(globalThis.__last.project.elements.item.find((x) => x.id === ${JSON.stringify(item.id)}));
    e.stackSize = ${stackSize};
    globalThis.__last = await window.mcedge.saveElement(${dir}, "item", e);
    return globalThis.__last.project.elements.item.find((x) => x.id === e.id).stackSize;
  })()`);

  // Element save, then undo (back to the earlier value) and redo.
  assert((await save(item.stackSize + 1)) === item.stackSize + 1, "edit applied");
  await inStep("element save");
  assert((await save(item.stackSize)) === item.stackSize, "undo applied");
  await inStep("undo");
  assert((await save(item.stackSize + 1)) === item.stackSize + 1, "redo applied");
  await inStep("redo");
  const [edit, undo, redo] = (await replies()).filter((r) => r.channel === "element:save");
  assert([edit, undo, redo].every((r) => r.keys.length === 1 && r.keys[0] === "patch"), `saves reply with a patch, got ${JSON.stringify([edit, undo, redo].map((r) => r?.keys))}`);
  assert(edit.bytes < 20000, `an element save sends a small patch (${edit.bytes} bytes)`);
  const paths = (r: Reply) => JSON.stringify(r.patches.map((p) => p.path).sort());
  assert(paths(edit) === paths(undo) && paths(undo) === paths(redo), "undo and redo touch the paths of the edit");
  assert(edit.patches.some((p) => p.path.join(".").startsWith("project.elements.item")), "the edit patches the element");

  // Project-level saves.
  await app.eval(`(async () => { globalThis.__last = await window.mcedge.saveVariables(${dir}, [{ name: "q286var", type: "number", scope: "global_world", initial: "0" }]); return 1; })()`);
  await inStep("variables save");
  const tags = await app.eval<unknown[]>(`globalThis.__last.tags`);
  await app.eval(`(async () => { globalThis.__last = await window.mcedge.saveTags(${dir}, [...globalThis.__last.tags, { type: "item", id: "q286:tag", entries: [] }]); return 1; })()`);
  await inStep("tags save");
  assert(!(await replies()).some((r) => r.keys.includes("snapshot")), `no save sent the whole snapshot (tags before: ${tags.length})`);

  // An outside change: the window reloads through the watcher; the next save still ends in step.
  const file = join(project, "elements", "items", `${item.id}.json`);
  const outside = JSON.parse(readFileSync(file, "utf8"));
  outside.stackSize = 7;
  writeFileSync(file, JSON.stringify(outside, null, 2));
  await app.sleep(1500);
  await app.eval(`(async () => { globalThis.__last = await window.mcedge.reloadProject(${dir}); return 1; })()`);
  const settled = await reloads();
  assert((await save(9)) === 9, "save after an outside change");
  assert((await reloads()) === settled, "a save in step asks for no reload");
  await inStep("after an outside change");

  // A window out of step: the main process made a snapshot this window never got.
  await app.mainEval(`ipcMain = (process.mainModule ? process.mainModule.require : require)("electron").ipcMain, ipcMain._invokeHandlers.get("project:reload")({}, ${dir}), 1`);
  const before = await reloads();
  assert((await save(10)) === 10, "save while out of step");
  assert((await reloads()) === before + 1, "the window asked for the whole snapshot once");
  await inStep("out of step (full snapshot fetched)");
  console.log("save replies:", JSON.stringify((await replies()).map((r) => `${r.channel}:${r.keys}:${r.bytes}B`)));
}, { project });
