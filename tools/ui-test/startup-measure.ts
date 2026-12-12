// Q404: startup timings only (welcome list, project open, idle CPU at start), the same way resource-audit.ts takes them.
import { copyProject, launchApp } from "./cdp.ts";
import { makeTempDir } from "../test-temp.ts";
import { machineCpuPct, processTree, round, stopIfInGame } from "../audit/report.ts";

stopIfInGame();
const runs = Number(process.argv[2] ?? 3);
const out: unknown[] = [];
for (let i = 0; i < runs; i++) {
  const dir = copyProject(process.env.PERF_PROJECT ?? "C:/MyProjects/AI-Assisted/ETREconomy-MCEdge", "etr");
  const userData = makeTempDir("mcedge-audit-data-");
  const load = machineCpuPct();
  const app = await launchApp({ project: dir, userData, noNetworkBuffer: true });
  try {
    await app.waitFor(`document.querySelector(".tiles .tile")`, 60000);
    await app.sleep(3000);
    const pid = await app.mainEval<number>("process.pid");
    const a = processTree(pid).cpuS;
    await app.sleep(10000);
    const idle = round(((processTree(pid).cpuS - a) / 10) * 100, 1);
    const row = { run: i + 1, welcome_ms: app.timings.welcomeMs, open_ms: app.timings.openMs, idle_cpu_pct: idle, cpu_before: load, cpu_after: machineCpuPct() };
    console.log(JSON.stringify(row));
    out.push(row);
  } finally {
    await app.close();
  }
}
