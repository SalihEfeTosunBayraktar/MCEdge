import { app, BrowserWindow, ipcMain } from "electron";
import { AddonManager, freeSpaceMb, type DownloadProgress } from "../../src/addons/manager.ts";
import { isSlot, type SlotCalls, type SlotId } from "../../src/addons/slots.ts";
import type { AddonEvent, AddonResult } from "../shared/api.ts";

/**
 * Settings > Add-ons and the core slots (docs/MODULES.md 13): install, update, uninstall and health checks of the
 * per-user add-ons, and slot calls from the UI. The add-on runs as its own process, started on first use and stopped
 * when idle or when the app quits. Every change goes to the windows as "addons:event".
 */
export function registerAddons(): void {
  const broadcast = (event: AddonEvent) => BrowserWindow.getAllWindows().forEach((w) => w.webContents.send("addons:event", event));
  const manager = new AddonManager({ userData: app.getPath("userData"), appVersion: app.getVersion(), onChange: () => broadcast({ type: "changed" }) });
  /** Running installs and updates by add-on id, so Cancel can abort them. */
  const jobs = new Map<string, AbortController>();
  const job = async (id: string, work: (progress: (p: DownloadProgress) => void, signal: AbortSignal) => Promise<void>): Promise<AddonResult> => {
    if (jobs.has(id)) return { ok: false, error: "busy" };
    const controller = new AbortController();
    jobs.set(id, controller);
    try {
      await work((p) => broadcast({ type: "progress", id, ...p }), controller.signal);
      return { ok: true };
    } catch (error) {
      return controller.signal.aborted ? { ok: false, cancelled: true } : { ok: false, error: error instanceof Error ? error.message : String(error) };
    } finally {
      jobs.delete(id);
      broadcast({ type: "changed" });
    }
  };
  const result = async <T>(work: () => Promise<T>): Promise<AddonResult<T>> => {
    try {
      return { ok: true, value: await work() };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };

  ipcMain.handle("addons:state", () => manager.state());
  ipcMain.handle("addons:freeSpace", (_e, folder: string) => freeSpaceMb(folder));
  ipcMain.handle("addons:install", (_e, id: string, parent: string) => job(id, (progress, signal) => manager.install(id, parent, progress, signal)));
  ipcMain.handle("addons:update", (_e, id: string) => job(id, (progress, signal) => manager.update(id, progress, signal)));
  ipcMain.handle("addons:cancel", (_e, id: string) => jobs.get(id)?.abort());
  ipcMain.handle("addons:uninstall", (_e, id: string) => result(() => manager.uninstall(id)));
  ipcMain.handle("addons:check", (_e, id: string) => result(() => manager.check(id)));
  ipcMain.handle("addons:call", (_e, slot: SlotId, params: SlotCalls[SlotId]["params"]) => result(async () => {
    if (!isSlot(slot)) throw new Error(`unknown slot ${slot}`);
    return manager.call(slot, params);
  }));
  app.on("before-quit", () => {
    jobs.forEach((c) => c.abort());
    manager.stopAll();
  });
}
