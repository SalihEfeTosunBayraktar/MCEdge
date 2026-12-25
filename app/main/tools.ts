import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { app, BrowserWindow, dialog, ipcMain, shell, type WebContents } from "electron";
import { engineSetup, logPath, runGradle, type GradleRun } from "../../src/build/gradle.ts";
import { clientTasks, DEBUG_PORT, DEBUG_SERVER_PORT, muteClient, serverTasks } from "../../src/build/runs.ts";
import { enableRcon, type RconConfig } from "../../src/build/rcon.ts";
import type { ProbeOptions } from "../../src/generator/typeModule.ts";
import { listEngines, toolchainNeeds } from "../../src/engines/registry.ts";
import { requireActive } from "../../src/engines/manager.ts";
import { ensureToolchains } from "../../src/engines/toolchains.ts";
import { resolveModDependencies } from "../../src/build/modDependencies.ts";
import { loadModInfo, loadProject } from "../../src/ir/storage.ts";
import { generateInChild } from "./generatorProcess.ts";
import { engineBusyText, engineRunStarted } from "./engineRuns.ts";
import { ROOT } from "../../src/paths.ts";
import { clearGradleCaches, deleteResource, exportWorkspace, importResources, resourceExtensions } from "../../src/resources/files.ts";
import { deleteSoundEvent, saveSoundEvent, type SoundEventChange } from "../../src/resources/soundEvents.ts";
import { saveFontSettings } from "../../src/resources/fonts.ts";
import type { FontSettings } from "../../src/resources/fontTypes.ts";
import { createPack, previewPack, type PackOptions } from "../../src/ir/packs.ts";
import { ISSUES_NEW, runKey, type AppInfo, type McpCommand, type BuildEvent, type GradleMode, type ResourceImport, type ResourceKind } from "../shared/api.ts";
import { buildRunning, cancelBuild, insideProject, snapshot } from "./ipc.ts";
import { checkForUpdatesNow, installUpdate, updateState } from "./updater.ts";
import { UserError } from "../../src/userError.ts";

/** Running Gradle tasks by build-event key ("fabric-1.21.5 server"), so Stop can end them. */
const runs = new Map<string, GradleRun>();
/** Runs the user stopped: their end is "stopped", not a crash (KUYRUK 154). */
const stopping = new Set<string>();
/** Keys whose run is being prepared or runs (a build before Gradle starts counts), so a second start is refused. */
const active = new Set<string>();
/** What a dedicated server run of the app left: its RCON (Reload data, Q241), the lines of the last run and its end. */
interface ServerRunState { rcon?: RconConfig; lines: string[]; logFile?: string; exitCode?: number }
const serverRuns = new Map<string, ServerRunState>();

/** True while the run of this key is being prepared or running. */
export const runActive = (key: string): boolean => active.has(key);
export const serverRun = (key: string) => serverRuns.get(key);
/** Gradle pids of the running servers and debug clients by key, for the profiler (Q384). */
export const runPids = (): [string, number][] => [...runs].flatMap(([key, run]) => (/ (server|client)$/.test(key) && run.pid ? [[key, run.pid] as [string, number]] : []));
/** Starts the engine's dedicated server like Build & run > Run server; `probe` builds it with the scenario probe. Resolves when it ended. */
export const startServer = (sender: WebContents, dir: string, engineId: string, probe?: ProbeOptions): Promise<void> => gradle(sender, dir, engineId, "server", [], probe);
/** Stops the run of this key and waits (bounded) until it is over. */
export async function stopRun(key: string, waitMs = 30_000): Promise<void> {
  const run = runs.get(key);
  if (run) (stopping.add(key), run.stop());
  for (const end = Date.now() + waitMs; active.has(key) && Date.now() < end;) await new Promise((r) => setTimeout(r, 200));
}

const FILTER_NAMES: Record<ResourceKind, string> = { sound: "Ogg Vorbis", model: "Blockbench, JSON, Java or OBJ model", structure: "Structure template", font: "TrueType, OpenType or bitmap font" };

/** The command that starts this app's MCP server (Connect an AI agent shows it; the AI panel runs it, Q239). */
export const mcpCommand = (): McpCommand => ({
  command: app.getPath("exe"), args: [join(app.getAppPath(), "out", "cli", "index.js")], env: { ELECTRON_RUN_AS_NODE: "1" },
  portable: !!process.env.PORTABLE_EXECUTABLE_FILE,
});

export function registerTools(): void {
  ipcMain.handle("resource:import", async (event, dir: string, kind: ResourceKind, entity?: boolean): Promise<ResourceImport | null> => {
    const window = BrowserWindow.fromWebContents(event.sender);
    // An entity model (Q408) is a Blockbench project kept as it is.
    const filter = entity ? { name: "Blockbench entity model", extensions: ["bbmodel"] } : { name: FILTER_NAMES[kind], extensions: resourceExtensions(kind) };
    const result = await dialog.showOpenDialog(window!, { properties: ["openFile", "multiSelections"], filters: [filter] });
    if (result.canceled || !result.filePaths.length) return null;
    return importResult(dir, kind, result.filePaths, entity);
  });
  ipcMain.handle("resource:delete", (_e, dir: string, path: string) => (deleteResource(dir, path), snapshot(dir)));
  ipcMain.handle("font:settings", (_e, dir: string, name: string, settings: Partial<FontSettings>) => (saveFontSettings(dir, name, settings), snapshot(dir)));
  ipcMain.handle("sound-event:save", (_e, dir: string, change: SoundEventChange, previous?: string) => (saveSoundEvent(dir, change, previous), snapshot(dir)));
  ipcMain.handle("pack:preview", (_e, dir: string, options: PackOptions) => previewPack(dir, options));
  ipcMain.handle("pack:create", (_e, dir: string, options: PackOptions) => (createPack(dir, options), snapshot(dir)));
  ipcMain.handle("sound-event:delete", (_e, dir: string, name: string) => (deleteSoundEvent(dir, name), snapshot(dir)));
  ipcMain.handle("resource:read", (_e, dir: string, path: string) =>
    `data:audio/ogg;base64,${readFileSync(insideProject(dir, path)).toString("base64")}`);
  // Q318: a structure template's bytes for the 3D preview (read in a worker, not here).
  ipcMain.handle("resource:readBytes", (_e, dir: string, path: string) => new Uint8Array(readFileSync(insideProject(dir, path))));

  ipcMain.handle("gradle:run", (event, dir: string, engineId: string, mode: GradleMode, args: string[] = []) => gradle(event.sender, dir, engineId, mode, args));
  ipcMain.handle("gradle:stop", (_e, key: string) => {
    const run = runs.get(key);
    if (run) (stopping.add(key), run.stop());
  });
  // Build & run > Cancel task (KUYRUK 135): the running build or export, and Gradle console / reload runs. The game client
  // and the server keep their own Stop.
  ipcMain.handle("gradle:cancel", () => {
    let cancelled = cancelBuild();
    for (const [key, run] of runs) if (key.endsWith(" gradle")) (stopping.add(key), run.stop(), (cancelled = true));
    return cancelled;
  });
  // Build & run > Clear Gradle caches: refused while Gradle runs in this app.
  ipcMain.handle("gradle:clearCaches", (_e, dir: string) => {
    if (runs.size || buildRunning()) throw new UserError("error.tools.gradleRunning");
    return clearGradleCaches(dir);
  });

  ipcMain.handle("workspace:export", async (event, dir: string) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const result = await dialog.showSaveDialog(window!, {
      defaultPath: join(app.getPath("documents"), `${loadProject(dir).mod.id}-workspace.zip`),
      filters: [{ name: "Zip", extensions: ["zip"] }],
    });
    if (result.canceled || !result.filePath) return null;
    return { file: result.filePath, count: exportWorkspace(dir, result.filePath) };
  });

  ipcMain.handle("app:info", (): AppInfo => ({
    version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node,
    platform: `${process.platform} ${process.arch}`,
  }));
  // The app's exe run as Node on the CLI bundled at out/cli (vite.cli.config.ts); app.asar when installed, the
  // repository (after a build) in development.
  ipcMain.handle("app:mcpCommand", mcpCommand);
  ipcMain.handle("shell:external", (_e, url: string) => {
    if (!/^https:\/\//.test(url)) throw new Error("only https links");
    return shell.openExternal(url);
  });
  // Help > Report a bug (Q208): the home folder and user name the report masks, and the one URL the dialog may open.
  ipcMain.handle("bug:context", () => ({ home: homedir(), user: userInfo().username }));
  ipcMain.handle("bug:open", (_e, url: string) => {
    if (!url.startsWith(ISSUES_NEW)) throw new Error("only this repository's new-issue page");
    return shell.openExternal(url);
  });
  // Help > User guide (KUYRUK 128): docs/guide/<language>/*.md in file order; English where a language has no guide.
  const guideFolder = (language: string) => {
    const folder = join(ROOT, "docs", "guide", /^[a-z]{2}$/.test(language) ? language : "en");
    return existsSync(folder) ? folder : join(ROOT, "docs", "guide", "en");
  };
  ipcMain.handle("docs:list", (_e, language = "en") => {
    const folder = guideFolder(language);
    if (!existsSync(folder)) return [];
    return readdirSync(folder).filter((f) => f.endsWith(".md")).sort().map((file) => {
      const heading = /^#\s+(.+)$/m.exec(readFileSync(join(folder, file), "utf8"));
      return { file, title: heading?.[1] ?? file };
    });
  });
  ipcMain.handle("docs:read", (_e, language: string, file: string) => {
    if (!/^[A-Za-z0-9_.-]+\.md$/.test(file)) throw new Error("bad doc name");
    return readFileSync(join(guideFolder(language), file), "utf8");
  });
  ipcMain.handle("updates:check", () => checkForUpdatesNow());
  ipcMain.handle("updates:state", () => updateState());
  ipcMain.handle("updates:install", () => installUpdate());
  app.on("before-quit", () => runs.forEach((run) => run.stop()));
}

/** Imports, then snapshots the project so the new files are listed. */
function importResult(dir: string, kind: ResourceKind, files: string[], entity?: boolean): ResourceImport {
  const result = importResources(dir, kind, files, { entity });
  return { snapshot: snapshot(dir), ...result };
}

/**
 * Gradle work on an engine's generated project, streamed as build events:
 *   console  - any tasks the user types (Tools > Gradle console)
 *   reload   - regenerate, then let Gradle configure the project again (Tools > Reload Gradle project)
 *   debug    - the client with a JDWP agent for an IDE debugger (Build & run > Debug client)
 *   server   - a dedicated server with the mod (Build & run > Run server)
 *   debugServer - the server with a JDWP agent for an IDE debugger (Build & run > Debug server, Q384)
 * Servers start with the profiler's JVM flags (Q384), so the Profiler panel names the exact methods.
 */
async function gradle(sender: WebContents, dir: string, engineId: string, mode: GradleMode, args: string[], probe?: ProbeOptions): Promise<void> {
  const engine = listEngines().find((e) => e.id === engineId);
  const server = mode === "server" || mode === "debugServer";
  const key = runKey(engineId, mode === "debug" ? "client" : server ? "server" : "gradle");
  if (!engine || active.has(key)) return;
  const send = (event: BuildEvent) => sender.send("build:event", event);
  // Generating into out/<engine> under a running client, server or task is refused with the reason in the panel (Q328).
  const outDir = join(dir, "out", engine.id);
  const generates = mode !== "console" || !existsSync(join(outDir, "build.gradle"));
  const busy = generates ? engineBusyText(engine.id) : undefined;
  if (busy) {
    send({ type: "start", engineId: key });
    send({ type: "line", engineId: key, line: `[mcedge] ${busy}` });
    send({ type: "done", engineId: key, ok: false });
    return;
  }
  active.add(key);
  const release = engineRunStarted({ engine: engine.id, kind: server ? "server" : mode === "debug" ? "debug" : "gradle" });
  const state = server ? { lines: [] } as ServerRunState : undefined;
  if (state) serverRuns.set(key, state);
  const line = (text: string) => {
    state?.lines.push(text);
    if (state && state.lines.length > 4000) state.lines.shift();
    send({ type: "line", engineId: key, line: text });
  };
  send({ type: "start", engineId: key });
  try {
    requireActive(engine.id);
    await ensureToolchains(toolchainNeeds(engine), (p) => line(`[mcedge] downloading ${p.kind} ${p.version}: ${Math.round(p.received / 1e6)} MB`));
    if (mode !== "console") await resolveModDependencies(loadModInfo(dir).dependencies, engine, { onLine: line });
    if (mode !== "console" || !existsSync(join(outDir, "build.gradle"))) {
      const { warnings } = await generateInChild(dir, engine.id, outDir, { probe }).done;
      warnings.forEach((w) => line(`[mcedge] not generated: ${w}`));
    }
    const setup = engineSetup(engine, outDir);
    // UI tests start the app with MCEDGE_MUTE_CLIENTS=1; the user's own debug client keeps its sound.
    if (mode === "debug" && process.env.MCEDGE_MUTE_CLIENTS === "1") muteClient(outDir);
    const tasks = mode === "console" ? (args.length ? args : ["tasks"])
      : mode === "reload" ? ["help"]
      : mode === "debug" ? clientTasks(setup, engine.minecraft, { debug: true })
      : serverTasks(setup, { debug: mode === "debugServer", profile: true });
    if (mode === "debug") line(`[mcedge] debug client: attach a Java debugger to localhost:${DEBUG_PORT}`);
    if (mode === "debugServer") line(`[mcedge] debug server: attach a Java debugger to localhost:${DEBUG_SERVER_PORT}`);
    // RCON on a fresh port, so Reload data can reach this server.
    if (state) state.rcon = await enableRcon(outDir);
    line(`[mcedge] gradle ${tasks.join(" ")}`);
    const logFile = logPath(setup, `mcedge-${mode}.log`);
    if (state) state.logFile = logFile;
    const run = runGradle(setup, tasks, logFile, line);
    runs.set(key, run);
    const code = await run.done;
    runs.delete(key);
    if (state) state.exitCode = code;
    active.delete(key);
    release();
    send({ type: "done", engineId: key, ok: code === 0, stopped: stopping.delete(key) });
  } catch (error) {
    runs.delete(key);
    active.delete(key);
    release();
    line(`[mcedge] ${error instanceof Error ? error.message : String(error)}`);
    send({ type: "done", engineId: key, ok: false, stopped: stopping.delete(key) });
  }
}
