import { useSyncExternalStore } from "react";

/**
 * Output of builds and runs, kept out of the App root state (Q335): one Gradle or game line used to re-render the
 * whole app and copy an unbounded array. Lines are batched (one flush per FLUSH_MS), capped, and only the components
 * that show a log subscribe.
 */

/** Lines kept per run; older ones drop out and a first line says how many (the MCP `Run` class keeps the same). */
export const LOG_LINES_KEPT = 4000;
/** How long lines of a burst wait before they reach the screen. */
const FLUSH_MS = 50;

interface Log {
  lines: string[];
  trimmed: number;
  /** What the views see: the kept lines, led by the trimmed marker once any dropped. Rebuilt only on a flush. */
  shown: string[];
}

const EMPTY: string[] = [];
const logs = new Map<string, Log>();
const pending = new Map<string, string[]>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

const notify = () => listeners.forEach((l) => l());

/** Shows the waiting lines now. A run that ends calls it, so its status never shows ahead of its last lines. */
export function flushBuildLog() {
  clearTimeout(timer);
  timer = undefined;
  if (!pending.size) return;
  for (const [key, batch] of pending) {
    const log = logs.get(key) ?? { lines: [], trimmed: 0, shown: EMPTY };
    let lines = log.lines.length ? log.lines.concat(batch) : batch;
    let trimmed = log.trimmed;
    if (lines.length > LOG_LINES_KEPT) (trimmed += lines.length - LOG_LINES_KEPT, lines = lines.slice(-LOG_LINES_KEPT));
    logs.set(key, { lines, trimmed, shown: trimmed ? [`[... ${trimmed} earlier lines trimmed]`, ...lines] : lines });
  }
  pending.clear();
  notify();
}

/** One output line of a run; shown with the next flush. */
export function appendBuildLine(key: string, line: string) {
  const batch = pending.get(key);
  if (batch) batch.push(line);
  else pending.set(key, [line]);
  timer ??= setTimeout(flushBuildLog, FLUSH_MS);
}

/** A new run of `key` starts with an empty log. */
export function resetBuildLog(key: string) {
  pending.delete(key);
  if (logs.delete(key)) notify();
}

/** The lines of a run now (pending ones included), for a one-off read such as the bug report. */
export function getBuildLines(key: string): string[] {
  if (pending.has(key)) flushBuildLog();
  return logs.get(key)?.shown ?? EMPTY;
}

/** The lines of a run; the component re-renders once per flush that touched it, and not for other runs' lines. */
export function useBuildLines(key: string | undefined): string[] {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => (key ? logs.get(key)?.shown ?? EMPTY : EMPTY),
  );
}
