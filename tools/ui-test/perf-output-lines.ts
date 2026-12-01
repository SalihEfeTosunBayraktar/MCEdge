/**
 * Q335: what a run that prints thousands of lines costs the window, and what one autosave reply costs an open element
 * form. Two measurements on one build (run it on a "before" and an "after" build to compare):
 *  1. A fake run (build:event start, 5000 lines, done, sent from the main process the way ipc.ts does): React commits,
 *     renderer main-thread time (DevTools Performance TaskDuration), time until the panel shows the last line, lines
 *     the panel keeps. An element editor is open meanwhile, as when a user edits while a client runs.
 *  2. Autosave replies: a field of the open element changes, and the commits and form rows (FieldRow) that render in the
 *     quiet window after the keystroke, which holds the autosave reply only.
 *
 *   npm run build:app
 *   node tools/ui-test/perf-output-lines.ts [label]
 *
 * Prints one JSON line. Hidden window, a copy of the hello example, nothing from Gradle or a game starts.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { copyProject, exampleProject, launchApp } from "./cdp.ts";
import { makeTempDir } from "../test-temp.ts";

const label = process.argv[2] ?? "run";
const LINES = 5000;
const round = (n: number) => Math.round(n * 10) / 10;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

// Counts commits, and the form rows (memo fibers with a field and a ctx prop) that did work in each commit.
const REACT_HOOK = `(() => {
  const state = (window.__react = { commits: 0, rows: 0 });
  const walk = (fiber) => {
    let n = 0;
    for (let f = fiber; f; ) {
      const p = f.memoizedProps;
      if ((f.tag === 14 || f.tag === 15) && p && p.field && p.ctx && (f.flags & 1)) n++;
      if (f.child) f = f.child;
      else { while (f && !f.sibling && f !== fiber) f = f.return; if (!f || f === fiber) break; f = f.sibling; }
    }
    return n;
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, renderers: new Map(), isDisabled: false, inject(r) { this.renderers.set(1, r); return 1; },
    onCommitFiberRoot(id, root) { state.commits++; try { state.rows += walk(root.current); } catch {} }, onPostCommitFiberRoot() {}, onCommitFiberUnmount() {}, checkDCE() {}, onScheduleFiberRoot() {}, setStrictMode() {} };
})()`;

const dir = copyProject(exampleProject(), "perf-lines");
const userData = makeTempDir("mcedge-perf-data-");
const preferences = { language: "en", theme: "dark", fontScale: 1, uiFont: "", codeFont: "", level: "java", mode: "advanced" };
writeFileSync(join(userData, "app-state.json"), JSON.stringify({ exportFolders: {}, recent: [{ dir, name: "perf", openedAt: new Date().toISOString() }], preferences }));
const app = await launchApp({ userData });
const out: Record<string, unknown> = { label, lines: LINES };
const metric = async (name: string) => ((await app.cdp("Performance.getMetrics")).metrics as { name: string; value: number }[]).find((m) => m.name === name)!.value;
try {
  await app.waitFor(`document.querySelector(".grid tbody tr")`, 60000);
  await app.cdp("Page.enable");
  await app.cdp("Performance.enable");
  await app.cdp("Page.addScriptToEvaluateOnNewDocument", { source: REACT_HOOK });
  await app.eval(`window.__old = 1`);
  await app.cdp("Page.reload");
  await app.waitFor(`!window.__old && window.__react && document.querySelector(".grid tbody tr")`, 60000);
  await app.click(".grid tbody tr", undefined, { double: true });
  await app.waitFor(`document.querySelector(".tiles .tile")`, 60000);
  await app.eval(`[...document.querySelectorAll(".tile")].find((t) => t.querySelector(".tname").textContent === "Ruby").id = "rubytile"`);
  await app.click("#rubytile", undefined, { double: true });
  await app.waitFor(`document.querySelector(".edname")?.textContent === "Ruby"`);
  await app.click(".pageindex .pgi", "Properties");
  await app.click(".menu", "Window");
  await app.click(".menulist button", "Build");
  await app.sleep(1500);

  // 1. The fake run.
  const send = (js: string) => app.mainEval(`(() => { const { BrowserWindow } = (process.mainModule ? process.mainModule.require : require)("electron"); const w = BrowserWindow.getAllWindows()[0].webContents; ${js}; return 1; })()`);
  const c0 = await app.eval<number>(`window.__react.commits`);
  const task0 = await metric("TaskDuration");
  const t0 = Date.now();
  // Lines arrive as a run prints them: ten every 2 ms, as separate IPC messages.
  await send(`w.send("build:event", { type: "start", engineId: "perf client" });
    let i = 0;
    const timer = setInterval(() => {
      for (let n = 0; n < 10 && i < ${LINES}; n++, i++) w.send("build:event", { type: "line", engineId: "perf client", line: "[Render thread/INFO] line " + i + " of the fake run" });
      if (i >= ${LINES}) (clearInterval(timer), w.send("build:event", { type: "done", engineId: "perf client", ok: true }));
    }, 2)`);
  await app.waitFor(`(document.querySelector(".build-view .log")?.textContent ?? "").includes("line ${LINES - 1} of the fake run")`, 120000);
  out.lines_until_last_shown_ms = Date.now() - t0;
  await app.sleep(500);
  out.run_commits = (await app.eval<number>(`window.__react.commits`)) - c0;
  out.run_main_thread_ms = round(((await metric("TaskDuration")) - task0) * 1000);
  const shown = await app.eval<number>(`document.querySelector(".build-view .log").textContent.split("\\n").length`);
  out.lines_kept_in_panel = shown;
  out.heap_mb = round((await metric("JSHeapUsedSize")) / 1048576);

  // 2. Autosave replies of the open element form.
  const rows: number[] = [], commits: number[] = [], ms: number[] = [];
  await app.eval(`window.__react.rows = 0`);
  for (let i = 0; i < 8; i++) {
    await app.setField("Max stack size", String(20 + i));
    await app.sleep(150);
    const r0 = await app.eval<number>(`window.__react.rows`), k0 = await app.eval<number>(`window.__react.commits`), m0 = await metric("TaskDuration");
    await app.sleep(1500);
    if (i > 0) {
      rows.push((await app.eval<number>(`window.__react.rows`)) - r0);
      commits.push((await app.eval<number>(`window.__react.commits`)) - k0);
      ms.push(((await metric("TaskDuration")) - m0) * 1000);
    }
  }
  const formRows = await app.eval<number>(`document.querySelectorAll(".frow").length`);
  Object.assign(out, { form_rows_on_page: formRows, reply_rows_rendered: median(rows), reply_rows_all: rows, reply_commits: median(commits), reply_main_thread_ms: round(median(ms)) });
  console.log(JSON.stringify(out));
} finally {
  await app.close();
}
