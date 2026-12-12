import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { app, crashReporter } from "electron";

/** The log is rotated once it passes this size; one older copy is kept. */
const MAX_BYTES = 1024 * 1024;

const folder = () => join(app.getPath("userData"), "logs");
export const exitLogFile = () => join(folder(), "main.log");

/** Appends one line synchronously, so the line is on disk even when the process ends right after. */
function write(event: string, detail = ""): void {
  try {
    if (!existsSync(folder())) mkdirSync(folder(), { recursive: true });
    const file = exitLogFile();
    if (existsSync(file) && statSync(file).size > MAX_BYTES) renameSync(file, join(folder(), "main.old.log"));
    appendFileSync(file, `${new Date().toISOString()} pid=${process.pid} ${event}${detail ? ` ${detail}` : ""}\n`);
  } catch {
    // Logging must never be the reason the app fails.
  }
}

const describe = (error: unknown) => (error instanceof Error ? error.stack ?? error.message : String(error)).replace(/\s*\n\s*/g, " | ");

/**
 * Q296: the app once closed right after opening and left no trace. Every way the main process can end, or lose a
 * window or helper process, is written to <userData>/logs/main.log; native crashes leave a minidump in
 * <userData>/Crashpad (never uploaded).
 */
export function startExitLog(): void {
  crashReporter.start({ uploadToServer: false });
  write("start", `version=${app.getVersion()} packaged=${app.isPackaged} electron=${process.versions.electron}`);
  // The monitor event only observes: Electron's own handling of an uncaught error is unchanged.
  process.on("uncaughtExceptionMonitor", (error, origin) => write("uncaught-exception", `${origin} ${describe(error)}`));
  process.on("unhandledRejection", (reason) => write("unhandled-rejection", describe(reason)));
  app.on("render-process-gone", (_event, contents, details) =>
    write("renderer-gone", `reason=${details.reason} exitCode=${details.exitCode} url=${contents.getURL().split("?")[0]}`));
  app.on("child-process-gone", (_event, details) =>
    write("child-process-gone", `type=${details.type} reason=${details.reason} exitCode=${details.exitCode}${details.name ? ` name=${details.name}` : ""}`));
  app.on("browser-window-created", (_event, window) => {
    window.on("unresponsive", () => write("window-unresponsive"));
    window.on("responsive", () => write("window-responsive"));
    window.on("closed", () => write("window-closed"));
  });
  app.on("window-all-closed", () => write("all-windows-closed"));
  app.on("before-quit", () => write("before-quit"));
  app.on("quit", (_event, exitCode) => write("quit", `exitCode=${exitCode}`));
  process.on("exit", (code) => write("exit", `code=${code}`));
}
