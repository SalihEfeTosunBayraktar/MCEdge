// Q463: app start time. Cold (fresh user data) and warm (same user data, second launch) to the first paint of the window
// and to the element grid, with a tiny project and with a COPY of the real ETREconomy-MCEdge project (hidden window).
// usage: node tools/perf/q463/startup.ts   (needs npm run build:app first)
import { exampleProject, copyProject, launchApp } from "../../ui-test/cdp.ts";
import { makeTempDir } from "../../test-temp.ts";

const ETR = process.env.ETR_DIR ?? "C:/MyProjects/AI-Assisted/ETREconomy-MCEdge";
const projects: [string, string][] = [["example (tiny)", exampleProject()], ["ETR copy (1088 elements)", copyProject(ETR, "q463etr")]];
for (const [label, project] of projects) {
  const userData = makeTempDir("q463-ud-");
  for (const run of ["cold", "warm", "warm"]) {
    const t0 = performance.now();
    const app = await launchApp({ project, userData });
    const launched = performance.now() - t0;
    await app.waitFor(`document.querySelector(".tiles .tile")`, 90000);
    const grid = performance.now() - t0;
    const nav = await app.eval<string>(`JSON.stringify(performance.getEntriesByType("navigation")[0]?.toJSON?.() ?? {})`);
    const n = JSON.parse(nav);
    console.log(`${label.padEnd(26)} ${run.padEnd(5)} launchApp ${launched.toFixed(0)} ms | grid ${grid.toFixed(0)} ms | renderer domContentLoaded ${Math.round(n.domContentLoadedEventEnd ?? 0)} ms load ${Math.round(n.loadEventEnd ?? 0)} ms`);
    await app.close();
  }
}
