import "./env.ts";
import { startExitLog } from "./exitLog.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { app, BrowserWindow, ipcMain, Menu } from "electron";
import { readAppState } from "./appState.ts";
import { setCurseforgeKeyReader } from "../../src/build/modDependencies.ts";
import { setPublishTokenReader } from "../../src/build/publish.ts";
import { registerIpc } from "./ipc.ts";
import { carryUserErrors } from "./userErrors.ts";
import { registerCodeProject } from "./codeProject.ts";
import { registerJavaServer } from "./javaServer.ts";
import { registerGit } from "./git.ts";
import { registerBlockbench } from "./blockbench.ts";
import { registerAiPanel } from "./aiPanel.ts";
import { registerLive } from "./live.ts";
import { registerGradleNotes } from "./gradleNotes.ts";
import { ownGradleDaemons, stopGradleDaemons } from "../../src/build/gradle.ts";
import { registerTools } from "./tools.ts";
import { registerScenarios } from "./scenarios.ts";
import { registerProfile } from "./profile.ts";
import { registerAddons } from "./addons.ts";
import { startUpdater } from "./updater.ts";

/** Height of the app's own menu bar; the native window buttons are drawn over its right end. */
const TITLE_BAR_HEIGHT = 34;
const TITLE_BAR_THEMES = {
  dark: { color: "#1f1813", symbolColor: "#f4e8d6" },
  light: { color: "#e8dcc6", symbolColor: "#231a10" },
  // The modern look (Q429): the colour of its menu bar (--plank in modern.css).
  "modern-dark": { color: "#181b20", symbolColor: "#e7e9ee" },
  "modern-light": { color: "#eceef2", symbolColor: "#1a1e26" },
} as const;

/** In development the window would show Electron's icon; packaged builds take the icon from the exe. */
function devIcon(): string | undefined {
  const icon = join(app.getAppPath(), "build-resources", "icon.png");
  return !app.isPackaged && existsSync(icon) ? icon : undefined;
}

const TEST_HIDDEN = process.env.MCEDGE_TEST_HIDDEN === "1";
/** How long a closing window waits for the page to say it is alive before it closes anyway (a hung or crashed page). */
const CLOSE_ACK_MS = 1500;

/**
 * Closing the window first asks the page (Q333): it writes waiting autosaves, the open Localization cell and texture
 * drafts, and asks about unsaved code files; it answers whether to close. Quitting closes the windows, so it asks too.
 */
function askBeforeClose(window: BrowserWindow): void {
  let mayClose = false;
  let asking = false;
  let fallback: ReturnType<typeof setTimeout> | undefined;
  const close = () => ((mayClose = true), window.isDestroyed() || window.close());
  window.on("close", (event) => {
    if (mayClose || window.webContents.isCrashed()) return;
    event.preventDefault();
    if (asking) return;
    asking = true;
    fallback = setTimeout(close, CLOSE_ACK_MS);
    window.webContents.send("window:close-request");
  });
  const fromThis = (event: Electron.IpcMainEvent) => event.sender === window.webContents;
  const ack = (event: Electron.IpcMainEvent) => fromThis(event) && clearTimeout(fallback);
  const answer = (event: Electron.IpcMainEvent, ok: boolean) => {
    if (!fromThis(event) || !asking) return;
    clearTimeout(fallback);
    asking = false;
    if (ok) close();
  };
  ipcMain.on("window:close-ack", ack);
  ipcMain.on("window:close-answer", answer);
  window.on("closed", () => (ipcMain.removeListener("window:close-ack", ack), ipcMain.removeListener("window:close-answer", answer)));
}

function createWindow(): void {
  const window = new BrowserWindow({
    icon: devIcon(),
    // No native title bar: the renderer's menu bar is the drag area and the system buttons overlay it.
    titleBarStyle: "hidden",
    titleBarOverlay: { ...TITLE_BAR_THEMES.dark, height: TITLE_BAR_HEIGHT },
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: "#1f1813",
    // Never shown: with auto-hide, a lone Alt would bring up the hidden native Edit/View menu instead of the app's own menu bar (Q248).
    autoHideMenuBar: false,
    // UI tests (tools/ui-test/cdp.ts) set MCEDGE_TEST_HIDDEN=1: the window opens transparent, off screen, without focus
    // or a taskbar button. A hidden window would not paint, and CDP screenshots wait for a painted frame.
    ...(TEST_HIDDEN ? { show: false, x: -20000, y: -20000, opacity: 0, skipTaskbar: true, focusable: false } : {}),
    webPreferences: {
      preload: join(__dirname, "../preload/index.cjs"),
      contextIsolation: true,
      sandbox: true,
    },
  });
  window.setMenuBarVisibility(false);
  askBeforeClose(window);
  if (TEST_HIDDEN) window.once("ready-to-show", () => window.showInactive());
  // Chromium resets the zoom when a page finishes loading, so the saved text size is applied after that.
  window.webContents.on("did-finish-load", () => window.webContents.setZoomFactor(readAppState().preferences?.fontScale ?? 1));
  if (process.env.ELECTRON_RENDERER_URL) window.loadURL(process.env.ELECTRON_RENDERER_URL);
  else window.loadFile(join(__dirname, "../renderer/index.html"));
}

app.setAppUserModelId("dev.mcedge.app");
startExitLog();

// Dependency jars from CurseForge use the key in this computer's Preferences (KUYRUK 173), read when they resolve.
setCurseforgeKeyReader(() => readAppState().preferences?.curseforgeKey);
// Publishing (Q238) uses the tokens in the same Preferences.
setPublishTokenReader(() => readAppState().preferences);

app.whenReady().then(() => {
  // The menu bar is drawn by the app; the hidden native menu keeps only editing and view keys. Electron's default
  // Window menu would close the window on Ctrl+W, which closes the open editor (KUYRUK 128).
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: "editMenu" }, { role: "viewMenu" }]));
  carryUserErrors();
  registerIpc();
  registerGradleNotes();
  // Builds and runs reuse Gradle daemons of this app (Q467); quitting stops them, after the before-quit handlers ended
  // the runs and builds.
  ownGradleDaemons("app");
  app.on("will-quit", () => void stopGradleDaemons({ detached: true }));
  registerTools();
  registerScenarios();
  registerProfile();
  registerCodeProject();
  registerJavaServer();
  registerGit();
  registerBlockbench();
  registerLive();
  registerAiPanel();
  registerAddons();
  ipcMain.handle("window:theme", (event, theme: keyof typeof TITLE_BAR_THEMES) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    window?.setTitleBarOverlay({ ...TITLE_BAR_THEMES[theme], height: TITLE_BAR_HEIGHT });
  });
  createWindow();
  startUpdater();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
