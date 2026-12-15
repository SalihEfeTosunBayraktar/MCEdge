import { existsSync, readdirSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

/**
 * Q466: a generation asks thousands of times whether a project file exists (a texture's .mcmeta, a GUI image, a model);
 * on Windows each existsSync costs about as much as reading the folder. Inside `withProjectFiles` a folder is read once
 * and later questions about it are answered from that listing. Only for project files: the generation does not change
 * them, while out/ (which it writes) must keep using existsSync.
 */
let listings: Map<string, Set<string>> | undefined;

/** Names compare as the file system does: case-insensitive on Windows. */
const fold = process.platform === "win32" ? (name: string) => name.toLowerCase() : (name: string) => name;

export function withProjectFiles<T>(run: () => T): T {
  const outer = listings;
  listings = new Map();
  try {
    return run();
  } finally {
    listings = outer;
  }
}

/** existsSync for a file or folder of the project, from a folder listing taken once per generation. */
export function projectFileExists(path: string): boolean {
  if (!listings) return existsSync(path);
  const full = resolve(path);
  const dir = fold(dirname(full));
  let names = listings.get(dir);
  if (!names) {
    names = new Set();
    try {
      for (const name of readdirSync(dirname(full))) names.add(fold(name));
    } catch { /* no such folder: nothing in it exists */ }
    listings.set(dir, names);
  }
  return names.has(fold(basename(full)));
}
