/**
 * Q286: what one element save costs on a big project: the renderer's round trip, the main process's handler time and
 * the bytes the handler returns over IPC. Runs on a copy of ETREconomy in the hidden window (never UI_TEST_VISIBLE).
 *
 *   npm run build:app
 *   node tools/ui-test/save-roundtrip.ts [runs]
 */
import { REPO, assert, copyProject, launchApp } from "./cdp.ts";

const SOURCE = process.env.PERF_PROJECT ?? "C:/MyProjects/AI-Assisted/ETREconomy-MCEdge";
const runs = Number(process.argv[2] ?? 15);
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const dir = copyProject(SOURCE, "etr");
const app = await launchApp({ project: dir });
try {
  await app.waitFor(`document.querySelector(".tile, .grid tbody tr")`, 30000);
  await app.mainEval(`(() => {
    const { ipcMain } = (process.mainModule ? process.mainModule.require : require)("electron");
    globalThis.__save = { ms: [], bytes: [] };
    const fn = ipcMain._invokeHandlers.get("element:save");
    ipcMain._invokeHandlers.set("element:save", async (...a) => {
      const t = performance.now(); const r = await fn(...a);
      globalThis.__save.ms.push(performance.now() - t); globalThis.__save.bytes.push(JSON.stringify(r).length); return r;
    });
    return 1;
  })()`);
  const round = await app.eval<number[]>(`(async () => {
    const dir = ${JSON.stringify(dir)};
    const snap = await window.mcedge.reloadProject(dir);
    const element = structuredClone(snap.project.elements.item.find((e) => e.id === "anahtar"));
    const out = [];
    for (let i = 0; i < ${runs}; i++) {
      element.stackSize = 1 + (i % 60);
      const s = performance.now();
      await window.mcedge.saveElement(dir, "item", element);
      out.push(performance.now() - s);
    }
    return out;
  })()`);
  const main = await app.mainEval<{ ms: number[]; bytes: number[] }>(`JSON.parse(JSON.stringify(globalThis.__save))`);
  assert(main.ms.length === runs, "every save went through the wrapped handler");
  const warm = (xs: number[]) => xs.slice(1); // the first save has no cached snapshot yet
  console.log(JSON.stringify({
    repo: REPO, runs,
    roundtrip_ms_median: Math.round(median(warm(round))), handler_ms_median: Math.round(median(warm(main.ms)) * 10) / 10,
    payload_kb: Math.round(median(warm(main.bytes)) / 102.4) / 10,
  }));
} finally {
  await app.close();
}
