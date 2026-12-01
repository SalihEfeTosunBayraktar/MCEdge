/** Q339: cold open-to-grid of the ETR copy, N launches, plus the renderer chunks fetched and when. */
import { REPO, copyProject, launchApp } from "./cdp.ts";
const runs = Number(process.argv[2] ?? 6);
const dir = copyProject(process.env.PERF_PROJECT ?? "C:/MyProjects/AI-Assisted/ETREconomy-MCEdge", "etr");
const tiles: number[] = [], welcome: number[] = [];
let res = "";
for (let i = 0; i < runs; i++) {
  const app = await launchApp({ project: dir });
  const t = Date.now();
  await app.waitFor(`document.querySelector(".tiles .tile")`, 60000);
  tiles.push(app.timings.openMs + (Date.now() - t));
  welcome.push(app.timings.welcomeMs);
  if (i === runs - 1) res = await app.eval<string>(`JSON.stringify(performance.getEntriesByType("resource").map(e=>[e.name.split("/").pop(),Math.round(e.startTime),Math.round(e.duration)]))`);
  await app.close();
}
const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
console.log("welcome", welcome.join(","), "median", med(welcome));
console.log("open-to-grid", tiles.join(","), "median(excl first)", med(tiles.slice(1)));
console.log(res);
void REPO;
