// Q469: CPU profile of the Electron MAIN process during one autosave (typing in a field of an ETR element, then the save), summarised
// by self time per function. usage: node tools/perf/q469/save-profile.ts  (needs npm run build:app)
import { writeFileSync } from "node:fs";
import { copyProject, launchApp } from "../../ui-test/cdp.ts";
const dir = copyProject(process.env.ETR_DIR ?? "C:/MyProjects/AI-Assisted/ETREconomy-MCEdge", "q469prof");
const app = await launchApp({ project: dir });
await app.waitFor(`document.querySelector(".tiles .tile")`, 90000);
await app.setValue(".findbar input", "adminkey");
await app.waitFor(`document.querySelector(".tile:not(.foldertile)")`, 15000);
await app.eval(`document.querySelector(".tile:not(.foldertile)").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
await app.waitFor(`document.querySelector(".edhead")`, 15000);
await app.sleep(1500);
await app.mainEval(`(() => { const { Session } = process.getBuiltinModule("node:inspector"); const s = new Session(); s.connect(); globalThis.__s = s; s.post("Profiler.enable"); s.post("Profiler.setSamplingInterval", { interval: 200 }); s.post("Profiler.start"); return 1; })()`);
await app.eval(`(() => { const i = document.querySelector(".frow input:not([type=checkbox]):not([type=number])"); i.focus(); i.select(); })()`);
for (const ch of "abc") await app.type(ch);
await app.sleep(3000);
const profile = await app.mainEval<string>(`new Promise((resolve) => globalThis.__s.post("Profiler.stop", (err, r) => resolve(JSON.stringify(r.profile))))`);
const p = JSON.parse(profile) as { nodes: { id: number; callFrame: { functionName: string; url: string; lineNumber: number } }[]; samples: number[]; timeDeltas: number[] };
const byId = new Map(p.nodes.map((n) => [n.id, n]));
const self = new Map<string, number>();
p.samples.forEach((id, i) => { const c = byId.get(id)!.callFrame; const k = `${c.functionName || "(anon)"} ${c.url.split("/").slice(-2).join("/")}:${c.lineNumber}`; self.set(k, (self.get(k) ?? 0) + p.timeDeltas[i] / 1000); });
for (const [k, v] of [...self].filter(([k]) => !k.startsWith("(idle)") && !k.startsWith("(program)")).sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(v.toFixed(0).padStart(6), "ms", k);
writeFileSync(process.env.PROFILE_OUT ?? "main-save.cpuprofile", profile);
await app.close();
