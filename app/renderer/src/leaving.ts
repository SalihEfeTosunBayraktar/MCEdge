/**
 * Leaving a project or closing the window (Q333): what editors hold and has not reached the disk yet. A text being
 * typed (a Localization cell) is committed into its draft first, then every waiting autosave and draft is written;
 * an editor whose changes only the user can save (code project mode) asks whether to save, discard or stay.
 */
const commits = new Set<() => void>();
const flushes = new Set<() => unknown>();
const guards = new Set<() => Promise<boolean>>();

const register = <T>(set: Set<T>, item: T) => (set.add(item), () => void set.delete(item));
/** A text field whose value only reaches its draft on Enter or blur: commit it now. */
export const onCommit = (commit: () => void) => register(commits, commit);
/** Writes what is waiting (an autosave's debounce, a texture draft). */
export const onFlush = (flush: () => unknown) => register(flushes, flush);
/** Resolves false when the user chose to stay. */
export const onLeave = (guard: () => Promise<boolean>) => register(guards, guard);

/** Commits and writes everything waiting; gives up after `timeoutMs` so a hung save cannot keep the window open. */
export async function flushAll(timeoutMs = 2000): Promise<void> {
  for (const commit of commits) {
    try {
      commit();
    } catch {
      // One editor failing must not keep the others from saving.
    }
  }
  const all = Promise.allSettled([...flushes].map(async (flush) => flush()));
  await Promise.race([all, new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
}

/** Flushes, then asks every editor with changes it cannot save on its own; false when the user chose to stay. */
export async function mayLeave(): Promise<boolean> {
  await flushAll();
  for (const guard of guards) if (!(await guard())) return false;
  return true;
}
