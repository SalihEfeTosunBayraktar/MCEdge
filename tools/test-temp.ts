/**
 * Temp folders for test harnesses (Q295). Every folder made here is removed when the process exits, also after an uncaught
 * error, process.exit() and Ctrl+C / SIGTERM; removeTempDir() removes one earlier, e.g. once its app has closed.
 * A process that is killed hard (taskkill /F) cannot clean up: tools/ui-test/run-all.ts gives each test a private TEMP
 * folder and deletes that instead.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const made = new Set<string>();

/** Removes a folder, retrying while Windows still holds a lock on a file of it; never throws. */
export function removeTempDir(dir: string): void {
  made.delete(dir);
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  } catch { /* still locked: the next exit or the runner's private TEMP removes it */ }
}

/** Creates `<tmpdir>/<prefix>XXXXXX` and removes it on exit. */
export function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  made.add(dir);
  return dir;
}

process.on("exit", () => { for (const dir of [...made]) removeTempDir(dir); });
// A signal handler replaces the default exit, so it exits itself (which runs the "exit" handler above).
for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]] as const) process.on(signal, () => process.exit(code));
