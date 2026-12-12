/**
 * Q376: resource audit of the app (npm run audit:resources). A hidden soak session on a COPY of a big project
 * (default ETREconomy-MCEdge, made with copyProject / tools/test-temp.ts, never written to): every cycle visits each
 * left-rail section, switches many elements, opens the GUI editor, a procedure, the texture editor, the dialogs and
 * menus, and runs a build through a stubbed build handler (no Gradle). After each cycle it forces garbage collection
 * and samples main and renderer memory, DOM nodes, listeners, detached nodes, timers, handles, threads, CPU time and
 * bytes written (user data, project, the app's own TEMP). Growth per cycle is the slope over the cycles; thresholds
 * and the baseline are in docs/audit/ (tools/audit/report.ts), and a threshold that is exceeded fails the run.
 *
 *   npm run build:app
 *   npm run audit:resources -- [--cycles=25] [--switches=40] [--label=run] [--update-baseline]
 *
 * Nothing shows on screen (cdp.ts's hidden window). Skipped while C:/BrainOS/.ingame exists.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { copyProject, expandFolders, launchApp, type App } from "./cdp.ts";
import { makeTempDir } from "../test-temp.ts";
import { folderBytes, gitCommit, growth, machineCpuPct, median, processTree, round, stopIfInGame, writeReport } from "../audit/report.ts";

stopIfInGame();
const args = process.argv.slice(2);
const option = (name: string, fallback: number) => Number(args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback);
const label = args.find((a) => a.startsWith("--label="))?.split("=")[1] ?? "run";
// The default is the length of the committed baseline (25): slopes of a shorter run include the one-off steps (Q414).
const CYCLES = option("cycles", 25);
const SWITCHES = option("switches", 40);
const SOURCE = process.env.PERF_PROJECT ?? "C:/MyProjects/AI-Assisted/ETREconomy-MCEdge";
// Q377 bisect variants: --only=<step>[,<step>] runs only those steps of the cycle; --close-editors closes every open
// editor after each step, which takes the open-editor list of the left menu (Q379) out of the measurement.
const ONLY = args.find((a) => a.startsWith("--only="))?.split("=")[1]?.split(",");
const CLOSE_EDITORS = args.includes("--close-editors");
// --pool=N: the switches rotate through the first N elements only, so later cycles open elements already seen (a cache
// that fills once per element levels off; a leak keeps growing).
const POOL = option("pool", 0);
// --memory-dumps: a Chromium memory-infra dump after the warm-up and after the last cycle (allocator deltas in the notes),
// then a simulated critical memory pressure and one more sample (what Chromium's caches give back).
const DUMPS = args.includes("--memory-dumps");

const dir = copyProject(SOURCE, "etr");
const userData = makeTempDir("mcedge-audit-data-");
// The app's own temp files go to a private folder, so the bytes it writes there can be measured.
const appTemp = join(makeTempDir("mcedge-audit-temp-"), "t");
mkdirSync(appTemp, { recursive: true });
const savedTemp = { TEMP: process.env.TEMP, TMP: process.env.TMP };
process.env.TEMP = appTemp;
process.env.TMP = appTemp;
const notes: string[] = [];
const loadBefore = machineCpuPct();

const elementIds = (() => {
  const ids: string[] = [];
  const walk = (folder: string) => {
    for (const e of readdirSync(folder, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(folder, e.name));
      else if (e.name.endsWith(".json")) ids.push(e.name.replace(/\.json$/, ""));
    }
  };
  walk(join(dir, "elements"));
  return [...new Set(ids)].sort();
})();
const folderOf = (folder: string) => readdirSync(join(dir, "elements", folder)).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")).sort();

// Q377: without this, Playwright's Network buffers keep every data: URL image the app loads (up to 200 MB of renderer RSS).
const app = await launchApp({ project: dir, userData, noNetworkBuffer: true });
process.env.TEMP = savedTemp.TEMP;
process.env.TMP = savedTemp.TMP;
const startup = { welcome_list_ms: app.timings.welcomeMs, project_open_ms: app.timings.openMs };

/** Main-process garbage collection and heap, through an in-process inspector session (no --expose-gc needed). */
const MAIN_GC = `(async () => {
  const inspector = (process.mainModule ? process.mainModule.require : require)("inspector");
  const s = globalThis.__auditSession ??= (() => { const x = new inspector.Session(); x.connect(); return x; })();
  const post = (m, p) => new Promise((res, rej) => s.post(m, p, (e, r) => (e ? rej(e) : res(r))));
  await post("HeapProfiler.collectGarbage"); await post("HeapProfiler.collectGarbage");
  const { ipcMain, webContents, BrowserWindow, app } = (process.mainModule ? process.mainModule.require : require)("electron");
  const ipcListeners = ipcMain.eventNames().reduce((n, e) => n + ipcMain.listenerCount(e), 0);
  const wc = webContents.getAllWebContents();
  const wcListeners = wc.reduce((n, w) => n + w.eventNames().reduce((m, e) => m + w.listenerCount(e), 0), 0);
  const metrics = app.getAppMetrics();
  return {
    heap: process.memoryUsage().heapUsed,
    handles: process._getActiveHandles().length,
    requests: process._getActiveRequests().length,
    ipcListeners, ipcHandlers: ipcMain._invokeHandlers?.size ?? 0, wcListeners, webContents: wc.length, windows: BrowserWindow.getAllWindows().length,
    mainRss: metrics.filter((m) => m.type === "Browser").reduce((s, m) => s + m.memory.workingSetSize, 0),
    rendererRss: metrics.filter((m) => m.type === "Tab").reduce((s, m) => s + m.memory.workingSetSize, 0),
    rendererPrivate: metrics.filter((m) => m.type === "Tab").reduce((s, m) => s + (m.memory.privateBytes ?? 0), 0),
    gpuRss: metrics.filter((m) => m.type === "GPU").reduce((s, m) => s + m.memory.workingSetSize, 0),
    allRss: metrics.reduce((s, m) => s + m.memory.workingSetSize, 0),
    processes: metrics.length,
  };
})()`;

/** Timer bookkeeping in the page: intervals and timeouts that are still pending (installed after load; growth is what counts). */
const TIMERS = `(() => {
  if (window.__audit) return 1;
  const live = { intervals: new Set(), timeouts: new Set(), frames: 0 };
  window.__audit = live;
  const si = window.setInterval, ci = window.clearInterval, st = window.setTimeout, ct = window.clearTimeout;
  window.setInterval = function (...a) { const id = si.apply(this, a); live.intervals.add(id); return id; };
  window.clearInterval = function (id) { live.intervals.delete(id); return ci.call(this, id); };
  window.setTimeout = function (fn, ...rest) { let id; const wrapped = typeof fn === "function" ? function (...x) { live.timeouts.delete(id); return fn.apply(this, x); } : fn; id = st.call(this, wrapped, ...rest); live.timeouts.add(id); return id; };
  window.clearTimeout = function (id) { live.timeouts.delete(id); return ct.call(this, id); };
  // Q377: canvases with a context and WebGL contexts that are still alive (weakly held), and object URLs not revoked.
  live.contexts = [];
  live.urls = new Set();
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    const ctx = gc.call(this, type, ...rest);
    if (ctx && !live.contexts.some((r) => r.ctx.deref() === ctx)) live.contexts.push({ ctx: new WeakRef(ctx), canvas: new WeakRef(this), gl: /webgl/.test(type) });
    return ctx;
  };
  const cu = URL.createObjectURL, ru = URL.revokeObjectURL;
  URL.createObjectURL = function (o) { const u = cu.call(URL, o); live.urls.add(u); return u; };
  URL.revokeObjectURL = function (u) { live.urls.delete(u); return ru.call(URL, u); };
  return 1;
})()`;

async function sample(): Promise<Record<string, number>> {
  await app.cdp("HeapProfiler.collectGarbage");
  await app.sleep(150);
  await app.cdp("HeapProfiler.collectGarbage");
  const heap = await app.cdp("Runtime.getHeapUsage");
  const dom = await app.cdp("Memory.getDOMCounters");
  // Nodes alive in memory but not in the document. Not DOM.getDetachedDomNodes per cycle: the DOM agent keeps every
  // node it reports alive, so asking each cycle made the leak it measured (+4,400 nodes per cycle); it runs once at the end.
  const page = await app.eval<{ live: number; intervals: number; timeouts: number; gl: number; glAttached: number; canvases: number; canvasMb: number; urls: number }>(`(() => {
    let live = 0;
    const count = (root) => { const it = document.createNodeIterator(root, NodeFilter.SHOW_ALL); for (let n = it.nextNode(); n; n = it.nextNode()) { live++; if (n.shadowRoot) count(n.shadowRoot); } };
    count(document);
    const a = window.__audit;
    a.contexts = a.contexts.filter((r) => r.ctx.deref());
    const gl = a.contexts.filter((r) => r.gl && !r.ctx.deref().isContextLost());
    const canvases = a.contexts.map((r) => r.canvas.deref()).filter(Boolean);
    return { live, intervals: a.intervals.size, timeouts: a.timeouts.size, gl: gl.length, glAttached: gl.filter((r) => r.canvas.deref()?.isConnected).length,
      canvases: canvases.length, canvasMb: canvases.reduce((n, c) => n + c.width * c.height * 4, 0) / 1048576, urls: a.urls.size };
  })()`);
  const detached = dom.nodes - page.live;
  const main = await app.mainEval<Record<string, number>>(MAIN_GC);
  const pid = await app.mainEval<number>("process.pid");
  const tree = processTree(pid);
  const kb = (n: number) => round(n / 1024, 0);
  return {
    renderer_heap_mb: round(heap.usedSize / 1048576),
    renderer_heap_committed_mb: round(heap.totalSize / 1048576),
    // ArrayBuffers (canvas pixels, image data) and Blink's own objects, outside the JS heap.
    renderer_backing_mb: round((heap.backingStorageSize ?? 0) / 1048576),
    renderer_embedder_mb: round((heap.embedderHeapUsedSize ?? 0) / 1048576),
    main_heap_mb: round(main.heap / 1048576),
    main_rss_mb: round(main.mainRss / 1024),
    renderer_rss_mb: round(main.rendererRss / 1024),
    renderer_private_mb: round(main.rendererPrivate / 1024),
    gpu_rss_mb: round(main.gpuRss / 1024),
    all_processes_mb: round(main.allRss / 1024),
    dom_nodes_n: dom.nodes,
    dom_live_nodes_n: page.live,
    documents_n: dom.documents,
    event_listeners_n: dom.jsEventListeners,
    detached_nodes_n: detached,
    intervals_n: page.intervals,
    timeouts_n: page.timeouts,
    webgl_contexts_n: page.gl,
    webgl_attached_n: page.glAttached,
    canvases_n: page.canvases,
    canvas_mb: round(page.canvasMb),
    object_urls_n: page.urls,
    main_active_handles_n: main.handles,
    main_ipc_listeners_n: main.ipcListeners,
    main_ipc_handlers_n: main.ipcHandlers,
    main_webcontents_listeners_n: main.wcListeners,
    webcontents_n: main.webContents,
    os_handles_n: tree.handles,
    os_threads_n: tree.threads,
    processes_n: tree.processes,
    cpu_s: tree.cpuS,
    io_write_mb: tree.writeMb,
    userdata_kb: kb(folderBytes(userData)),
    project_kb: kb(folderBytes(dir)),
    app_temp_kb: kb(folderBytes(appTemp)),
  };
}

/**
 * Q377: a detailed Chromium memory-infra dump (Tracing.requestMemoryDump) of the renderer and the GPU process, as MB per
 * allocator (two levels deep: malloc, partition_alloc/partitions, v8, blink_gc, skia, gpu, cc, web_cache, ...).
 */
async function memoryDump(): Promise<Record<string, Record<string, number>>> {
  const events: { ph: string; pid: number; args?: { dumps?: { allocators?: Record<string, { attrs?: { size?: { value: string } } }>; process_totals?: Record<string, string> } } }[] = [];
  const offData = app.onCdp("Tracing.dataCollected", (p: { value: typeof events }) => events.push(...p.value));
  const done = new Promise<void>((resolve) => { const off = app.onCdp("Tracing.tracingComplete", () => (off(), resolve())); });
  await app.cdp("Tracing.start", { traceConfig: { includedCategories: ["disabled-by-default-memory-infra"], excludedCategories: ["*"], memoryDumpConfig: { triggers: [] } }, transferMode: "ReportEvents" });
  await app.cdp("Tracing.requestMemoryDump", { levelOfDetail: "detailed" });
  await app.cdp("Tracing.end");
  await done;
  offData();
  const pids = await app.mainEval<{ renderer: number; gpu: number }>(`(() => { const { app, webContents } = (process.mainModule ? process.mainModule.require : require)("electron"); return { renderer: webContents.getAllWebContents()[0].getOSProcessId(), gpu: app.getAppMetrics().find((m) => m.type === "GPU")?.pid ?? 0 }; })()`);
  const out: Record<string, Record<string, number>> = {};
  for (const e of events) {
    const dumps = e.ph === "v" ? e.args?.dumps : undefined;
    const name = e.pid === pids.renderer ? "renderer" : e.pid === pids.gpu ? "gpu" : undefined;
    if (!dumps?.allocators || !name) continue;
    const per: Record<string, number> = (out[name] ??= {});
    for (const [path, d] of Object.entries(dumps.allocators)) {
      if (path.split("/").length > (path.startsWith("partition_alloc/") || path.startsWith("blink_gc/") ? 4 : 2) || !d.attrs?.size?.value) continue;
      per[path] = round(parseInt(d.attrs.size.value, 16) / 1048576);
    }
    for (const [k, v] of Object.entries(dumps.process_totals ?? {})) if (typeof v === "string" && /bytes/.test(k)) per[`totals/${k}`] = round(parseInt(v, 16) / 1048576);
  }
  return out;
}

async function idleCpuPct(seconds: number): Promise<number> {
  const pid = await app.mainEval<number>("process.pid");
  const a = processTree(pid).cpuS;
  await app.sleep(seconds * 1000);
  const b = processTree(pid).cpuS;
  return round(((b - a) / seconds) * 100, 1);
}

// ---------------------------------------------------------------------------------------------------------------
// the cycle
// ---------------------------------------------------------------------------------------------------------------
const home = async () => {
  await app.eval(`document.querySelector(".rail .rtab").click()`);
  await app.waitFor(`document.querySelector(".tiles .tile")`, 20000);
};
/** Searches the id and opens the first element tile (as perf-suite.ts does). */
const open = async (id: string, ready = `document.querySelector(".edhead")`) => {
  await app.setValue(".findbar input", id);
  await app.waitFor(`document.querySelector(".tile:not(.foldertile)")`, 15000);
  await app.eval(`document.querySelector(".tile:not(.foldertile)").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
  await app.waitFor(ready, 20000);
  await app.sleep(120);
};
const escape = async (times = 1) => {
  for (let i = 0; i < times; i++) await app.key("Escape");
  await app.sleep(150);
};

/** The build handler is replaced by one that streams a build's events (start, lines, done) the way a real one does. */
async function stubBuild(): Promise<void> {
  await app.mainEval(`(() => {
    const { ipcMain } = (process.mainModule ? process.mainModule.require : require)("electron");
    ipcMain.removeHandler("build:run");
    ipcMain.handle("build:run", async (event, _dir, engineIds) => {
      for (const engineId of engineIds) {
        event.sender.send("build:event", { type: "start", engineId });
        for (let i = 0; i < 400; i++) {
          event.sender.send("build:event", { type: "line", engineId, line: "> Task :compileJava " + i + " warning: [audit] a line of build output to fill the log" });
          if (i % 50 === 0) await new Promise((r) => setTimeout(r, 5));
        }
        event.sender.send("build:event", { type: "done", engineId, ok: true });
      }
    });
    return 1;
  })()`);
}

const rail = await app.eval<number>(`document.querySelectorAll(".rail .rtab").length`);
const guis = folderOf("guis");
const procedures = folderOf("procedures");
const cycleTimes: Record<string, number[]> = {};
/** Closes every open editor through the left menu's "Close all editors" (Q379 kept out of a --close-editors run). */
const closeEditors = async () => {
  if (!(await app.eval<boolean>(`!!document.querySelector("[data-testid=open-editors] .regtile")`))) return;
  await app.click("[data-testid=open-editors] .regtile", undefined, { button: "right" });
  await app.click(".ctx [role=menuitem]", "Close all editors");
  await app.waitFor(`!document.querySelector("[data-testid=open-editors]")`, 10000);
};
const time = async (name: string, body: () => Promise<unknown>) => {
  if (ONLY && !ONLY.includes(name)) return;
  const t = Date.now();
  try {
    await body();
    if (CLOSE_EDITORS) await closeEditors();
  } catch (error) {
    const message = `${name} failed: ${String(error).split("\n")[0].slice(0, 200)}`;
    console.error(message);
    if (!notes.includes(message)) notes.push(message);
    await escape(2).catch(() => {});
    await home().catch(() => {});
  }
  (cycleTimes[name] ??= []).push(Date.now() - t);
};
let switchIndex = 0;

async function cycle(n: number): Promise<void> {
  await time("sections", async () => {
    for (let i = 0; i < rail; i++) {
      await app.eval(`document.querySelectorAll(".rail .rtab")[${i}].click()`);
      await app.sleep(500);
    }
    await home();
  });
  await time("switch_elements", async () => {
    for (let i = 0; i < SWITCHES; i++) {
      await home();
      await open(elementIds[switchIndex++ % (POOL || elementIds.length)]);
    }
  });
  await time("gui_editor", async () => {
    await home();
    await open(guis[n % guis.length]);
    const pages = await app.eval<number>(`document.querySelectorAll(".pagetabs .ltab").length`);
    for (let p = 0; p < pages && !(await app.eval<boolean>(`!!document.querySelector(".guistage")`)); p++) {
      await app.eval(`document.querySelectorAll(".pagetabs .ltab")[${p}].click()`);
      await app.sleep(200);
    }
    await app.waitFor(`document.querySelector(".guistage")`, 20000);
    await app.sleep(400);
  });
  await time("procedure_editor", async () => {
    await home();
    await open(procedures[n % procedures.length], `document.querySelector(".blocklySvg, .blocklyWorkspace, .edhead")`);
    await app.sleep(600);
  });
  await time("texture_editor", async () => {
    await home();
    await app.click(".rtab", "Resources");
    // Q364: the texture folders start collapsed.
    await app.waitFor(`document.querySelector(".texcell, .gfold")`, 20000);
    await expandFolders(app);
    await app.waitFor(`document.querySelector(".texcell[data-path]")`, 20000);
    await app.eval(`document.querySelectorAll(".texcell[data-path]")[${n} % document.querySelectorAll(".texcell[data-path]").length].dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
    await app.waitFor(`document.querySelector(".paintcanvas")`, 20000);
    await app.sleep(300);
    await escape();
    await home();
  });
  await time("dialogs_menus", async () => {
    for (const [key, modifiers] of [[",", 2], ["n", 2], ["k", 2]] as const) {
      await app.key(key, modifiers);
      await app.sleep(400);
      await escape(2);
    }
    const menus = await app.eval<number>(`document.querySelectorAll(".menubar .menus .menu").length`);
    for (let m = 0; m < menus; m++) {
      await app.eval(`document.querySelectorAll(".menubar .menus .menu")[${m}].click()`);
      await app.sleep(150);
      await escape();
    }
    await app.eval(`document.querySelector("[data-testid=top-run-more]").click()`);
    await app.sleep(150);
    await escape();
  });
  await time("build_stub", async () => {
    await app.eval(`document.querySelector("[data-testid=top-run-more]").click()`);
    await app.waitFor(`document.querySelector("[data-testid=top-build]")`);
    await app.eval(`document.querySelector("[data-testid=top-build]").click()`);
    await app.sleep(500);
    await app.eval(`document.querySelector("[data-testid=top-run-more]").click()`);
    await app.waitFor(`document.querySelector("[data-testid=top-build]") && !document.querySelector("[data-testid=top-build]").disabled`, 30000);
    await escape();
  });
}

const samples: Record<string, number>[] = [];
const detachedRoots: { node: string; retained: number }[] = [];
let idleStart = 0;
let idleEnd = 0;
const dumps: { first?: Record<string, Record<string, number>>; last?: Record<string, Record<string, number>>; afterPressure?: Record<string, number> } = {};
try {
  await app.waitFor(`document.querySelector(".tiles .tile")`, 60000);
  await app.eval(TIMERS);
  await stubBuild();
  await app.sleep(3000);
  idleStart = await idleCpuPct(10);
  // Warm-up cycle (lazy chunks, Monaco, Blockly, three.js load once), then the measured ones.
  await cycle(0);
  samples.push(await sample());
  if (DUMPS) dumps.first = await memoryDump();
  for (let n = 1; n <= CYCLES; n++) {
    const t = Date.now();
    await cycle(n);
    const s = await sample();
    s.cycle_ms = Date.now() - t;
    samples.push(s);
    console.error(`cycle ${n}/${CYCLES}: ${JSON.stringify({ heap: s.renderer_heap_mb, rss: s.renderer_rss_mb, priv: s.renderer_private_mb, gpu: s.gpu_rss_mb, gl: s.webgl_contexts_n, canvases: s.canvases_n, urls: s.object_urls_n, main: s.main_heap_mb, nodes: s.dom_nodes_n, listeners: s.event_listeners_n, detached: s.detached_nodes_n, ms: s.cycle_ms })}`);
  }
  if (DUMPS) {
    dumps.last = await memoryDump();
    await app.cdp("Memory.simulatePressureNotification", { level: "critical" });
    await app.sleep(3000);
    const s = await sample();
    dumps.afterPressure = { renderer_rss_mb: s.renderer_rss_mb, renderer_private_mb: s.renderer_private_mb, gpu_rss_mb: s.gpu_rss_mb, renderer_heap_mb: s.renderer_heap_mb };
    for (const proc of Object.keys(dumps.last)) {
      const before = dumps.first?.[proc] ?? {};
      const deltas = Object.entries(dumps.last[proc]).map(([k, v]) => [k, round(v - (before[k] ?? 0))] as const).filter(([, d]) => Math.abs(d) >= 1).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 14);
      notes.push(`memory-infra ${proc}, last minus first (MB): ${deltas.map(([k, d]) => `${k} ${d > 0 ? "+" : ""}${d}`).join(", ") || "none >= 1 MB"}`);
    }
    notes.push(`after simulated critical memory pressure: ${JSON.stringify(dumps.afterPressure)}`);
  }
  await app.sleep(3000);
  idleEnd = await idleCpuPct(10);
  // The largest files in the app's TEMP at the end, so a step in app_temp_kb names its file.
  const temps = readdirSync(appTemp, { withFileTypes: true, recursive: true }).filter((e) => e.isFile())
    .map((e) => { const p = join(e.parentPath, e.name); return { p: p.slice(appTemp.length + 1), kb: Math.round(statSync(p).size / 1024) }; })
    .sort((a, b) => b.kb - a.kb).slice(0, 5);
  if (temps.length) notes.push(`largest files in app TEMP: ${temps.map((t) => `${t.p} ${t.kb} KB`).join(", ")}`);
  // Once, after the last sample: what the detached nodes are (top roots by tag), for a finding to start from.
  const roots = await app.cdp("DOM.getDetachedDomNodes").then((r: { detachedNodes: { treeNode: { nodeName: string; localName?: string; attributes?: string[] }; retainedNodeIds: number[] }[] }) =>
    r.detachedNodes.map((d) => ({ node: `${d.treeNode.nodeName}${d.treeNode.attributes?.length ? ` ${d.treeNode.attributes.slice(0, 4).join("=")}` : ""}`, retained: d.retainedNodeIds.length })).sort((a, b) => b.retained - a.retained).slice(0, 15)).catch(() => []);
  detachedRoots.push(...roots);
} finally {
  await app.close();
}

const baselineFile = join(import.meta.dirname, "../../docs/audit/baseline-app.json");
const baselineCycles = existsSync(baselineFile) ? (JSON.parse(readFileSync(baselineFile, "utf8")).options?.cycles as number | undefined) : undefined;
if (baselineCycles !== undefined && baselineCycles !== CYCLES) {
  const warning = `WARNING: this run has ${CYCLES} cycles, the baseline was recorded at ${baselineCycles}; slopes of a different length are not comparable (a one-off step weighs more in a short run)`;
  console.warn(warning);
  notes.push(warning);
}
const load = Math.max(loadBefore, machineCpuPct());
if (load > 50) notes.push(`machine CPU load was ${load}% around the run (other sessions' UI tests): times and CPU are noisy; memory and counts are not affected`);
const series: Record<string, number[]> = {};
for (const s of samples) for (const [k, v] of Object.entries(s)) (series[k] ??= []).push(v);
const perCycle = (values: number[]) => values.slice(1).map((v, i) => v - values[i]);
const last = samples[samples.length - 1];
const metrics: Record<string, number> = {
  ...startup,
  cycles_n: CYCLES,
  elements_switched_n: switchIndex,
  idle_cpu_start_pct: idleStart,
  idle_cpu_end_pct: idleEnd,
  cycle_median_ms: median(series.cycle_ms?.filter(Boolean) ?? []),
  cycle_cpu_median_s: round(median(perCycle(series.cpu_s)), 2),
  write_per_cycle_mb: round(median(perCycle(series.io_write_mb)), 2),
  ...Object.fromEntries(Object.entries(last).filter(([k]) => !["cpu_s", "io_write_mb", "cycle_ms"].includes(k)).map(([k, v]) => [`end_${k}`, v])),
  ...growth(Object.fromEntries(Object.entries(series).filter(([k]) => !["cpu_s", "io_write_mb", "cycle_ms"].includes(k))), 1),
  ...Object.fromEntries(Object.entries(cycleTimes).map(([k, v]) => [`step_${k}_median_ms`, median(v.slice(1))])),
};
const ok = writeReport({
  kind: "app",
  label,
  at: new Date().toISOString(),
  commit: gitCommit(),
  options: { cycles: CYCLES, switches: SWITCHES, project: SOURCE, elements: elementIds.length, ...(ONLY ? { only: ONLY.join(",") } : {}), ...(CLOSE_EDITORS ? { closeEditors: true } : {}), ...(POOL ? { pool: POOL } : {}) },
  groups: { app: metrics },
  detail: { samples, cycleTimes, detachedRoots, ...(DUMPS ? { dumps } : {}) },
  notes,
}, args.includes("--update-baseline"));
process.exit(ok ? 0 : 1);
