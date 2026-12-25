import { ipcMain } from "electron";
import { writesDone } from "./pendingWrite.ts";
import { encodeUserError, fsUserError, UserError } from "../../src/userError.ts";

/** What the window receives for a failed call: a UserError (or a file system failure a person causes) as key and values. */
function carried(error: unknown): unknown {
  const user = error instanceof UserError ? error : fsUserError(error);
  return user ? new Error(encodeUserError(user.key, user.values, user.message)) : error;
}

/**
 * Makes every IPC handler registered after this call send its UserErrors as key and values (Q337); the window shows
 * them in the UI language and any other error as the raw message. Electron carries only an error's message text.
 * Each one also waits for an element save that is still being written (Q506).
 */
export function carryUserErrors(): void {
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, listener) =>
    handle(channel, async (event, ...args) => {
      try {
        await writesDone();
        return await listener(event, ...args);
      } catch (error) {
        throw carried(error);
      }
    });
}
