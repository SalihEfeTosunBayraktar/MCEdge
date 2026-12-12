import { ipcMain } from "electron";
import { loadProject } from "../../src/ir/storage.ts";
import { projectHints } from "../../src/profile/hints.ts";
import { compareReports, inspectThreads, listReports, measure, readReport } from "../../src/profile/measure.ts";
import { clientRunPlayer, type ProfileTarget } from "../shared/api.ts";
import { clientRunPids } from "./ipc.ts";
import { runPids, serverRun } from "./tools.ts";

/** Clients and servers of this app that run now, by build-event key: the debug client and server (tools.ts) and the clients (ipc.ts). */
function targets(): (ProfileTarget & { pid: number })[] {
  return [...runPids(), ...clientRunPids()].map(([key, pid]) => {
    const player = clientRunPlayer(key);
    return { key, pid, engine: key.slice(0, key.indexOf(" ")), side: player ? "client" : "server", ...(player ? { player } : {}) };
  });
}

function target(key: string) {
  const found = targets().find((t) => t.key === key);
  if (!found) throw new Error(`${key} is not running`);
  return found;
}

/** Profiler panel (Q384): measure a running client or server, a thread dump, the saved reports, their comparison, the project's hints. */
export function registerProfile(): void {
  ipcMain.handle("profile:targets", () => targets().map(({ pid: _pid, ...t }) => t));
  ipcMain.handle("profile:measure", (_e, dir: string, key: string, seconds: number) => {
    const t = target(key);
    if (t.side === "server" && !serverRun(key)?.lines.some((l) => /Done \(\d/.test(l))) throw new Error("serverNotReady");
    return measure({ root: dir, engine: t.engine, side: t.side, gradlePid: t.pid, seconds, rcon: t.side === "server" ? serverRun(key)?.rcon : undefined, player: t.player });
  });
  ipcMain.handle("profile:threads", (_e, dir: string, key: string) => {
    const t = target(key);
    return inspectThreads(dir, t.engine, t.side, t.pid);
  });
  ipcMain.handle("profile:reports", (_e, dir: string) => listReports(dir));
  ipcMain.handle("profile:read", (_e, dir: string, file: string) => readReport(dir, file));
  ipcMain.handle("profile:compare", (_e, dir: string, before: string, after: string) => compareReports(dir, before, after));
  ipcMain.handle("profile:hints", (_e, dir: string) => projectHints(loadProject(dir), dir));
}
