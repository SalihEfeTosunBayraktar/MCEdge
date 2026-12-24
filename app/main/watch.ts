import { createHash } from "node:crypto";
import { readFileSync, statSync, watch, type FSWatcher } from "node:fs";
import { relative, resolve } from "node:path";
import type { WebContents } from "electron";

/** Folders whose changes never matter to the editor: build output, caches, version control internals. */
// The temp file of an atomic write (writeFileAtomic: <file>.<pid>.tmp) is not a change: its rename is, and that is the app's own write (Q469).
const IGNORED = /\.\d+\.tmp$|^(out|build|run|\.gradle|\.git|node_modules|\.idea|\.toolchains|dist|schemas)(\/|$)|^\.mcedge\/live\/(presence-app\.json|engine\.json|\.gitignore)$/;
const DEBOUNCE_MS = 120;
/** How often, and how many times, a file another program holds open is read again before it is reported anyway. */
const BUSY_RETRY_MS = 250;
const BUSY_RETRIES = 40;

interface Watch {
  dir: string;
  watcher: FSWatcher;
  timer?: ReturnType<typeof setTimeout>;
  changed: Set<string>;
  /** Reads of a locked file that failed in a row, per path. */
  busy: Map<string, number>;
}

const watches = new Map<number, Watch>();
/** What this app last wrote per file (absolute, lower case): its fingerprint, or "gone" after a delete. */
const ownWrites = new Map<string, string>();

/**
 * What a file holds: a content hash (project files are small), so an outside write is told apart from the app's own
 * even when it lands within the file system's timestamp resolution and keeps the size. Undefined while the file cannot
 * be read (another program holds it open: EBUSY, EPERM, EACCES on Windows).
 */
const fingerprint = (file: string): string | undefined => {
  try {
    const s = statSync(file);
    if (s.isDirectory()) return "dir";
    if (s.size > 8_000_000) return `${s.size}:${s.mtimeMs}`;
    return createHash("sha1").update(readFileSync(file)).digest("hex");
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "gone" : undefined;
  }
};

function remember(file: string): void {
  const key = resolve(file).toLowerCase();
  const state = fingerprint(file);
  if (state === undefined) ownWrites.delete(key);
  else ownWrites.set(key, state);
}

/**
 * Runs a write of the app itself and remembers the file's resulting state, so the watcher does not report it back
 * as an outside change. A later outside write changes the content and is reported, however soon it comes.
 */
export function ownWrite<T>(file: string, write: () => T): T {
  const result = write();
  remember(file);
  return result;
}

/** Remembers files the app has just written (without wrapping the write), so their change events are not echoed. */
export function markOwn(files: string[]): void {
  for (const file of files) remember(file);
}

/** What the editor's last save left in a file it edits (absolute, lower case). */
const editorSaves = new Map<string, string>();

/** Remembers what a save of an editor view wrote: the file's own write, and the state its next save may start over. */
export function markEditorSave(file: string): void {
  markOwn([file]);
  const state = fingerprint(file);
  if (state !== undefined) editorSaves.set(resolve(file).toLowerCase(), state);
}

/**
 * Whether a file still holds exactly what an editor view last saved. A save that left before that one's reply carries
 * an older base, which must not turn the app's own write into an outside change to merge (Q498).
 */
export const isEditorSave = (file: string): boolean => {
  const state = editorSaves.get(resolve(file).toLowerCase());
  return state !== undefined && state === fingerprint(file);
};

/**
 * Watches one project folder for the window: changes from outside the app (an AI agent over MCP, a text
 * editor, git) arrive as "fs:changed" with project-relative paths, batched. One watch per window.
 */
export function watchProject(sender: WebContents, dir: string): void {
  unwatch(sender.id);
  const report = () => {
    const paths = [...entry.changed].filter((p) => {
      const file = resolve(dir, p);
      const now = fingerprint(file);
      if (now === undefined) {
        const tries = (entry.busy.get(p) ?? 0) + 1;
        entry.busy.set(p, tries);
        if (tries <= BUSY_RETRIES) return false;
      }
      entry.changed.delete(p);
      entry.busy.delete(p);
      // Windows also reports folders whose files were read or written; only file changes matter.
      if (now === "dir") return false;
      const own = ownWrites.get(file.toLowerCase());
      return own === undefined || own !== now;
    });
    if (entry.changed.size) entry.timer = setTimeout(report, BUSY_RETRY_MS);
    if (paths.length && !sender.isDestroyed()) sender.send("fs:changed", { dir, paths });
  };
  const entry: Watch = {
    dir,
    changed: new Set(),
    busy: new Map(),
    watcher: watch(dir, { recursive: true }, (_event, name) => {
      if (!name) return;
      const path = name.toString().replaceAll("\\", "/");
      if (IGNORED.test(path)) return;
      entry.changed.add(path);
      clearTimeout(entry.timer);
      entry.timer = setTimeout(report, DEBOUNCE_MS);
    }),
  };
  entry.watcher.on("error", () => unwatch(sender.id));
  watches.set(sender.id, entry);
  sender.once("destroyed", () => unwatch(sender.id));
}

/** The project folder this window opened last (what its file watch covers), if any. */
export const watchedDir = (id: number) => watches.get(id)?.dir;

/** Every project folder a window has open. */
export const watchedDirs = (): string[] => [...watches.values()].map((w) => w.dir);

export function unwatch(id: number): void {
  const entry = watches.get(id);
  if (!entry) return;
  clearTimeout(entry.timer);
  entry.watcher.close();
  watches.delete(id);
}

export const projectRelative = (dir: string, file: string) => relative(dir, file).replaceAll("\\", "/");
