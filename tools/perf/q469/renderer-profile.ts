// Q469: CPU profile of the RENDERER during one autosave (typing 3 characters in an ETR element, then the save and the problems patch),
// self time per function. usage: node tools/perf/q469/renderer-profile.ts  (needs npm run build:app; MCEDGE_PERF_BUILD=1 keeps names)
import { copyProject, launchApp } from "../../ui-test/cdp.ts";
const dir = copyProject(process.env.ETR_DIR ?? "C:/MyProjects/AI-Assisted/ETREconomy-MCEdge", "q469rprof");
const app = await launchApp({ project: dir });
await app.waitFor(`document.querySelector(".tiles .tile")`, 90000);
await app.setValue(".findbar input", "adminkey");
await app.waitFor(`document.querySelector(".tile:not(.foldertile)")`, 15000);
await app.eval(`document.querySelector(".tile:not(.foldertile)").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
await app.waitFor(`document.querySelector(".edhead")`, 15000);
await app.sleep(1500);
await app.cdp("Profiler.enable");
await app.cdp("Profiler.setSamplingInterval", { interval: 200 });
await app.cdp("Profiler.start");
await app.eval(`(() => { const i = document.querySelector(".frow input:not([type=checkbox]):not([type=number])"); i.focus(); i.select(); })()`);
for (const ch of "abc") await app.type(ch);
await app.sleep(3000);
const { profile } = await app.cdp("Profiler.stop");
const byId = new Map<number, any>(profile.nodes.map((n: any) => [n.id, n]));
const self = new Map<string, number>();
profile.samples.forEach((id: number, i: number) => { const c = byId.get(id).callFrame; const k = `${c.functionName || "(anon)"} ${String(c.url).split("/").slice(-1)[0]}:${c.lineNumber}`; self.set(k, (self.get(k) ?? 0) + profile.timeDeltas[i] / 1000); });
for (const [k, v] of [...self].filter(([k]) => !/^\((idle|program)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(v.toFixed(0).padStart(6), "ms", k);
// Inclusive time of the callers of the heaviest self-time nodes: who spends it.
const parent = new Map<number, number>();
for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const incl = new Map<string, number>();
profile.samples.forEach((id: number, i: number) => { const seen = new Set<string>(); for (let n: number | undefined = id; n !== undefined; n = parent.get(n)) { const c = byId.get(n).callFrame; const k = `${c.functionName || "(anon)"} ${String(c.url).split("/").slice(-1)[0]}:${c.lineNumber}`; if (!seen.has(k)) { seen.add(k); incl.set(k, (incl.get(k) ?? 0) + profile.timeDeltas[i] / 1000); } } });
console.log("-- inclusive");
for (const [k, v] of [...incl].filter(([k]) => !/^\((idle|program|root)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 16)) console.log(v.toFixed(0).padStart(6), "ms", k);
await app.close();
