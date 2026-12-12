/**
 * Q303: what an outside edit (an AI agent over MCP), a texture save and an animated import cost, and what an idle
 * project costs. Q280's method (hidden window, copy of a big project, IPC handlers timed in the main process, React
 * commits counted), run on one build at a time so "before" and "after" come from two builds:
 *
 *   npm run build:app
 *   node tools/ui-test/perf-outside-edit.ts [label] [project]      (default project: the ETREconomy copy)
 *   PERF_PROJECT=examples/hello ...                                (the small one)
 *
 * Prints one JSON line. Never visible; never writes into the source project (a copy is used).
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { copyProject, exampleProject, launchApp } from "./cdp.ts";
import { makeTempDir } from "../test-temp.ts";

const label = process.argv[2] ?? "run";
const source = process.argv[3] === "hello" ? exampleProject() : (process.argv[3] ?? "C:\\MyProjects\\AI-Assisted\\ETREconomy-MCEdge");
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const round = (n: number) => Math.round(n * 10) / 10;

const REACT_HOOK = `(() => {
  const state = (window.__react = { commits: 0 });
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, renderers: new Map(), isDisabled: false, inject(r) { this.renderers.set(1, r); return 1; },
    onCommitFiberRoot() { state.commits++; }, onPostCommitFiberRoot() {}, onCommitFiberUnmount() {}, checkDCE() {}, onScheduleFiberRoot() {}, setStrictMode() {} };
})()`;

const dir = copyProject(source, "perf");
const userData = makeTempDir("mcedge-perf-data-");
const preferences = { language: "en", theme: "dark", fontScale: 1, uiFont: "", codeFont: "", level: "java", mode: "advanced" };
writeFileSync(join(userData, "app-state.json"), JSON.stringify({ exportFolders: {}, recent: [{ dir, name: "perf", openedAt: new Date().toISOString() }], preferences }));
const app = await launchApp({ userData });
const out: Record<string, unknown> = { label, project: source };
try {
  await app.waitFor(`document.querySelector(".grid tbody tr")`, 60000);
  await app.cdp("Page.enable");
  await app.cdp("Page.addScriptToEvaluateOnNewDocument", { source: REACT_HOOK });
  await app.eval(`window.__old = 1`);
  await app.cdp("Page.reload");
  await app.waitFor(`!window.__old && window.__react && document.querySelector(".grid tbody tr")`, 60000);
  await app.mainEval(`(() => {
    const { ipcMain } = (process.mainModule ? process.mainModule.require : require)("electron");
    globalThis.__ipc = {};
    for (const [ch, fn] of [...ipcMain._invokeHandlers]) {
      ipcMain._invokeHandlers.set(ch, async (...a) => { const t = performance.now(); const r = await fn(...a); const e = (globalThis.__ipc[ch] ||= { n: 0, ms: 0, bytes: 0, last: 0, lastEnd: 0 }); e.n++; e.last = performance.now() - t; e.lastEnd = Date.now(); e.ms += e.last; try { e.bytes = JSON.stringify(r)?.length ?? 0; } catch {} return r; });
    }
    return 1;
  })()`);
  await app.click(".grid tbody tr", undefined, { double: true });
  await app.waitFor(`document.querySelector(".tiles .tile")`, 60000);
  await app.sleep(3000);

  // Idle: React commits over 21 s with nothing happening (the old root clock committed every 5 s).
  const c0 = await app.eval<number>(`window.__react.commits`);
  await app.sleep(21000);
  out.idle_commits_21s = (await app.eval<number>(`window.__react.commits`)) - c0;

  // Outside edits: an item's stack size rewritten on disk the way an agent's update_element does.
  const folder = join(dir, "elements", "items");
  const file = readdirSync(folder).find((f) => /"stackSize"/.test(readFileSync(join(folder, f), "utf8")));
  if (!file) throw new Error("no item with stackSize in the project");
  const path = join(folder, file);
  const channel = (await app.eval<boolean>(`typeof window.mcedge.writeTextureFile === "function"`)) ? "project:changed" : "project:reload";
  const ms: number[] = [], e2e: number[] = [], kb: number[] = [], commits: number[] = [];
  for (let i = 0; i < 9; i++) {
    const json = JSON.parse(readFileSync(path, "utf8"));
    json.stackSize = i % 2 ? 16 : 32;
    const before = await app.mainEval<number>(`globalThis.__ipc[${JSON.stringify(channel)}]?.n ?? 0`);
    const cBefore = await app.eval<number>(`window.__react.commits`);
    const t = Date.now();
    writeFileSync(path, JSON.stringify(json, null, 2));
    for (let w = 0; w < 100; w++) {
      if ((await app.mainEval<number>(`globalThis.__ipc[${JSON.stringify(channel)}]?.n ?? 0`)) > before) break;
      await app.sleep(50);
    }
    const e = await app.mainEval<{ last: number; bytes: number; lastEnd: number }>(`globalThis.__ipc[${JSON.stringify(channel)}]`);
    await app.sleep(400);
    if (i > 0) (ms.push(e.last), e2e.push(e.lastEnd - t), kb.push(e.bytes / 1024), commits.push((await app.eval<number>(`window.__react.commits`)) - cBefore));
  }
  Object.assign(out, { outside_edit_channel: channel, outside_edit_main_ms: round(median(ms)), outside_edit_main_all_ms: ms.map(round), outside_edit_write_to_reply_ms: round(median(e2e)), outside_edit_reply_kb: round(median(kb)), outside_edit_commits: median(commits) });

  // Texture saves: write an existing PNG again, the way the texture editor's Save does.
  const png = await app.eval<string>(`window.mcedge.reloadProject(${JSON.stringify(dir)}).then((s) => s.textures[0])`);
  const b64 = readFileSync(join(dir, png)).toString("base64");
  const tex: number[] = [];
  for (let i = 0; i < 6; i++) {
    tex.push(await app.eval<number>(`(async () => { const s = performance.now(); await window.mcedge.writeTexture(${JSON.stringify(dir)}, ${JSON.stringify(png)}, ${JSON.stringify(b64)}); return performance.now() - s; })()`));
  }
  const w = await app.mainEval<{ bytes: number }>(`globalThis.__ipc["texture:write"]`);
  out.texture_save_roundtrip_ms = round(median(tex.slice(1)));
  out.texture_save_reply_kb = round(w.bytes / 1024);

  // Animated import of 6 files: the dialog's loop (a write per file, one reload at the end).
  const quiet = await app.eval<boolean>(`typeof window.mcedge.writeTextureFile === "function"`);
  out.import_animated_6_files_ms = round(await app.eval<number>(`(async () => {
    const s = performance.now();
    for (let i = 0; i < 6; i++) await window.mcedge.${quiet ? "writeTextureFile" : "writeTexture"}(${JSON.stringify(dir)}, "textures/perf_anim_" + i + ".png", ${JSON.stringify(b64)});
    await window.mcedge.reloadProject(${JSON.stringify(dir)});
    return performance.now() - s;
  })()`));
  out.import_animated_uses_quiet_write = quiet;
  console.log(JSON.stringify(out));
} finally {
  await app.close();
}
