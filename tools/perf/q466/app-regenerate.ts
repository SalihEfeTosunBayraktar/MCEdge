/**
 * Q466: generation of every engine through the app (Build & run > Regenerate code, the generator utility process that
 * Build and Export use too), on a copy of a project: wall time of a cold run (no out/) and two warm runs, and the main
 * process event loop delay around each (the UI must stay responsive). Hidden window; needs `npm run build:app`.
 *   node tools/perf/q466/app-regenerate.ts [project dir, default examples/hello] [--keep <dir>: copy out/ there to compare]
 */
import { cpSync, existsSync } from "node:fs";
import { join } from "node:path";
import { copyProject, exampleProject, run } from "../../ui-test/cdp.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; UI tests must not start");
const keepAt = process.argv.indexOf("--keep");
const keep = keepAt > 0 ? process.argv[keepAt + 1] : undefined;
const source = process.argv.slice(2).find((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--keep");
const project = source ? copyProject(source) : exampleProject();

await run(async (app) => {
  await app.waitFor(`!!document.querySelector(".tile")`, 120_000);
  const engines = await app.eval<string[]>(`window.mcedge.listEngines().then((e) => e.map((x) => x.id))`);
  const req = `(process.mainModule ? process.mainModule.require : require)`;
  const samples: { run: string; wallMs: number; maxStallMs: number; p99StallMs: number }[] = [];
  for (const name of ["cold", "warm", "warm"]) {
    await app.mainEval(`(() => { const h = ${req}("node:perf_hooks").monitorEventLoopDelay({ resolution: 5 }); globalThis.__q466 = h; h.enable(); return 1; })()`);
    const start = Date.now();
    await app.eval(`window.mcedge.regenerate(${JSON.stringify(project)}, ${JSON.stringify(engines)}).then(() => 1)`);
    const wallMs = Date.now() - start;
    const h = await app.mainEval<{ max: number; p99: number }>(`(() => { const h = globalThis.__q466; h.disable(); return { max: h.max / 1e6, p99: h.percentile(99) / 1e6 }; })()`);
    samples.push({ run: name, wallMs, maxStallMs: Math.round(h.max), p99StallMs: Math.round(h.p99) });
  }
  if (keep) cpSync(join(project, "out"), keep, { recursive: true });
  console.log(JSON.stringify({ project: source ?? "examples/hello", engines: engines.length, samples }));
}, { project });
