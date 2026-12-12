/**
 * Q384: the Profiler panel without a game. With nothing running it offers no target and shows the project's hints; two
 * saved reports (written into out/profiles as profile_run saves them) are listed, one opens with its numbers, hints and
 * elements, an element opens its editor, and the two compare. Screenshots (en/tr, dark/light) go to design/384/.
 *   node tools/ui-test/profiler-view.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, launchApp, evidence } from "./cdp.ts";
import type { ProfileReport } from "../../src/profile/report.ts";

const OUT = evidence("design/384");
const project = exampleProject();
const report = (at: string, mspt: number, pct: number): ProfileReport => ({
  engine: "neoforge-1.21.5", side: "server", at, seconds: 30, samples: 2400, mainThread: "Server thread", modPct: pct + 4,
  elements: [{ element: "item/ruby", pct, selfPct: pct / 2 }, { element: "block/ruby_block", pct: 2, selfPct: 1 }],
  blocks: [{ element: "item/ruby", block: "Loop > Search entities", pct: pct - 1 }],
  methods: [], calls: [], hot: [{ method: "ServerLevel.tick", pct: 31 }, { method: "RubyItem.inventoryTick", pct }],
  threads: [{ thread: "Server thread", samples: 2400, pct: 80 }],
  gc: { count: 3, pauseMs: 40, longestMs: 18 }, heapMb: { afterGc: 310 },
  allocation: { mbPerSecond: 140, elements: [{ element: "item/ruby", mbPerSecond: 24 }], classes: [] },
  cpu: { jvmPct: 12, machinePct: 30 }, waits: { count: 0, ms: 0 },
  ticks: { mspt, tps: 20, worst: mspt * 2, p95: Math.round(mspt * 14) / 10, p99: Math.round(mspt * 18) / 10 },
  hints: [
    { id: "elementShare", level: "high", from: "run", target: "item/ruby", block: "Loop > Search entities", values: { element: "item/ruby", pct } },
    { id: "elementAllocation", level: "medium", from: "run", target: "item/ruby", values: { element: "item/ruby", mb: 24 } },
  ],
});
const dir = join(project, "out", "profiles");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "2026-12-02T01-00-00-000Z-neoforge-1.21.5-server.json"), JSON.stringify(report("2026-12-02T01:00:00.000Z", 62, 22)));
writeFileSync(join(dir, "2026-12-02T01-10-00-000Z-neoforge-1.21.5-server.json"), JSON.stringify(report("2026-12-02T01:10:00.000Z", 21, 6)));

for (const language of ["en", "tr"] as const) {
  const app = await launchApp({ project, language, theme: "dark" });
  try {
    await app.click(".sitem.gradle");
    await app.click("[data-testid=tab-profiler]");
    await app.waitFor(`document.querySelectorAll("[data-testid=prof-report]").length === 2`);
    assert(await app.eval<boolean>(`document.querySelector("[data-testid=prof-target]").disabled`), `${language}: nothing runs, so there is no target`);
    assert(await app.eval<boolean>(`document.querySelector("[data-testid=prof-measure]").disabled`), `${language}: Measure waits for a game`);
    await app.shot(`${OUT}/profiler-start-${language}-dark.png`);

    await app.click("[data-testid=prof-report]");
    await app.waitFor(`document.querySelector("[data-testid=prof-summary]")`);
    const shown = await app.eval<string>(`document.querySelector("[data-testid=profiler]").innerText`);
    console.log(language, shown.replace(/\s+/g, " ").slice(0, 400));
    assert(shown.includes("21") && shown.includes("item/ruby"), `${language}: the newest report shows its ticks and elements`);
    assert(await app.eval<number>(`document.querySelectorAll("[data-testid=prof-hint]").length`) === 2, `${language}: both hints are shown`);
    assert(!shown.includes("profile.hint."), `${language}: every hint has its text`);
    await app.shot(`${OUT}/profiler-report-${language}-dark.png`);
    await app.setTheme("light");
    await app.shot(`${OUT}/profiler-report-${language}-light.png`);
    await app.setTheme("dark");

    await app.eval(`document.querySelectorAll(".prof-report input").forEach((c) => c.click())`);
    await app.click("[data-testid=prof-compare-btn]");
    await app.waitFor(`document.querySelector("[data-testid=prof-compare]")`);
    const compared = await app.eval<string>(`document.querySelector("[data-testid=prof-compare]").innerText`);
    assert(compared.includes("62") && compared.includes("21") && compared.includes("-66 %"), `${language}: the comparison shows the tick time before and after: ${compared.slice(0, 200)}`);
    await app.shot(`${OUT}/profiler-compare-${language}-dark.png`);

    if (language === "en") {
      await app.click("[data-testid=prof-compare] .linkbtn", "item/ruby");
      await app.waitFor(`[...document.querySelectorAll(".etname")].some((e) => e.textContent === "Ruby")`);
    }
  } finally {
    await app.close();
  }
}
console.log("PASS profiler-view");
