// Q468: is the slow "cold" open the project (files just copied, first read) or the fresh user data? Launches the app on the SAME
// project copy twice with a fresh user data folder each time, then once with the first folder again.
// usage: node tools/perf/q468/cold-split.ts
import { copyProject, launchApp } from "../../ui-test/cdp.ts";
import { makeTempDir } from "../../test-temp.ts";
const project = copyProject(process.env.ETR_DIR ?? "C:/MyProjects/AI-Assisted/ETREconomy-MCEdge", "q468etr");
const ud1 = makeTempDir("q468-ud-"), ud2 = makeTempDir("q468-ud-");
for (const [label, ud] of [["fresh user data #1", ud1], ["fresh user data #2", ud2], ["user data #1 again", ud1]] as const) {
  const t = performance.now();
  const app = await launchApp({ project, userData: ud });
  await app.waitFor(`document.querySelector(".tiles .tile")`, 90000);
  console.log(`${label.padEnd(22)} ${(performance.now() - t).toFixed(0)} ms`);
  await app.close();
}
