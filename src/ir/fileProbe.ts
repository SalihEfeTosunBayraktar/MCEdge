import { existsSync, readdirSync } from "node:fs";
import { basename, dirname } from "node:path";

/**
 * An existsSync for one validation run (Q464). A project names the same few hundred files thousands of times and a probe costs
 * ~0.1 ms on Windows, so each answer is kept, and a folder is listed once: a name found in the listing exists. A name that is not
 * in the listing still goes to existsSync (case-insensitive file systems, odd paths), so the answers are those of existsSync.
 */
export function fileProbe(): (path: string) => boolean {
  const answers = new Map<string, boolean>();
  const listings = new Map<string, Set<string> | undefined>();
  return (path) => {
    let found = answers.get(path);
    if (found !== undefined) return found;
    const dir = dirname(path);
    if (!listings.has(dir)) {
      try {
        listings.set(dir, new Set(readdirSync(dir)));
      } catch {
        listings.set(dir, undefined);
      }
    }
    found = listings.get(dir)?.has(basename(path)) === true || existsSync(path);
    answers.set(path, found);
    return found;
  };
}
