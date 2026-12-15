// Q468: real latency of opening an element from the grid (double click to the editor header drawn), measured inside the page
// so the test's own sleeps and typing do not count. 12 elements of the ETR copy, items and others.
// usage: node tools/perf/q468/switch.ts
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { copyProject, launchApp } from "../../ui-test/cdp.ts";
const dir = copyProject(process.env.ETR_DIR ?? "C:/MyProjects/AI-Assisted/ETREconomy-MCEdge", "q468sw");
const names = readdirSync(join(dir, "elements", "items")).map((f) => f.replace(/\.json$/, "")).slice(0, 12);
const app = await launchApp({ project: dir });
await app.waitFor(`document.querySelector(".tiles .tile")`, 90000);
const times: number[] = [];
for (const n of names) {
  await app.click(".rail .rtab");
  await app.waitFor(`document.querySelector(".tiles .tile")`);
  await app.setValue(".findbar input", n);
  await app.waitFor(`document.querySelector(".tile:not(.foldertile)")`, 15000);
  const ms = await app.eval<number>(`new Promise((resolve) => { const t = performance.now(); document.querySelector(".tile:not(.foldertile)").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const tick = () => { if (document.querySelector(".edhead")) requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - t))); else requestAnimationFrame(tick); }; tick(); })`);
  times.push(Math.round(ms));
}
console.log(`open element (dblclick -> editor painted): ${times.join(", ")} ms; median ${[...times].sort((a, b) => a - b)[6]} ms`);
await app.close();
