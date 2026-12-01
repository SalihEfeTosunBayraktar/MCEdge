/**
 * Q302: how long the main process is blocked while a build starts. Build & run > Regenerate code runs the same
 * generation every build, export and run starts with (without Gradle), so it is the measured step. An event loop delay
 * histogram (`perf_hooks.monitorEventLoopDelay`) runs in the main process around it; the build panel must still show
 * the result line. Before Q302 the generation ran on the main thread (Q280: 5.4-6.2 s on ETREconomy); after it runs in
 * a utility process and the longest stall should stay under 100 ms. Hidden window, a copy of the project.
 *   node tools/ui-test/generation-stall.ts [project dir, default examples/hello] [--assert]
 * Needs `npm run build:app`. Prints one JSON line: wall ms and the main process max / p99 / mean delay in ms.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, copyProject, exampleProject, REPO, run } from "./cdp.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; UI tests must not start");
const source = process.argv.slice(2).find((a) => !a.startsWith("--"));
const strict = process.argv.includes("--assert");
const project = source ? copyProject(source) : exampleProject();
const MAX_STALL_MS = 100;
const s = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", "en.json"), "utf8")) as Record<string, string>;

await run(async (app) => {
  await app.waitFor(`!!document.querySelector(".tile")`, 120_000);
  const engineId = await app.eval<string>(`window.mcedge.listEngines().then((e) => e[0].id)`);
  const req = `(process.mainModule ? process.mainModule.require : require)`;
  const samples: { via: string; wallMs: number; maxMs: number; p99Ms: number; meanMs: number }[] = [];
  const measure = async (via: string, body: () => Promise<unknown>) => {
    await app.mainEval(`(() => { const h = ${req}("node:perf_hooks").monitorEventLoopDelay({ resolution: 5 }); globalThis.__q302 = h; h.enable(); return 1; })()`);
    const start = Date.now();
    await body();
    const wallMs = Date.now() - start;
    const h = await app.mainEval<{ max: number; p99: number; mean: number }>(`(() => { const h = globalThis.__q302; h.disable(); return { max: h.max / 1e6, p99: h.percentile(99) / 1e6, mean: h.mean / 1e6 }; })()`);
    samples.push({ via, wallMs, maxMs: Math.round(h.max), p99Ms: Math.round(h.p99), meanMs: Math.round(h.mean * 10) / 10 });
  };
  // Through the menu: the build panel shows the run as before (start, lines, done).
  await measure("menu", async () => {
    await app.click(".menu", s["menu.buildRun"]);
    await app.click(".menulist button", s["menu.regenerate"]);
    await app.waitFor(`(document.querySelector(".bottom-panel pre.log")?.textContent ?? "").includes("regenerated out/")`, 300_000);
  });
  // Twice more through the IPC call itself (resolves after the done event).
  for (let i = 0; i < 2; i++) await measure("ipc", () => app.eval(`window.mcedge.regenerate(${JSON.stringify(project)}, [${JSON.stringify(engineId)}]).then(() => 1)`));
  console.log(JSON.stringify({ project: source ?? "examples/hello", engineId, samples }));
  if (strict) for (const x of samples) assert(x.maxMs < MAX_STALL_MS, `main process stall ${x.maxMs} ms via ${x.via} (limit ${MAX_STALL_MS})`);
}, { project });
