import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";

/**
 * The one "is this path inside that folder" check (Q323). `path.relative(base, p).startsWith("..")` alone lets through
 * another drive or a UNC share on Windows (relative then returns an absolute path), so every place that joins an
 * untrusted name (zip entry, IPC or MCP argument, manifest field) into a folder uses this instead.
 */
const WIN = process.platform === "win32";
const fold = (s: string) => (WIN ? s.toLowerCase() : s);

/** Device and long-path prefixes (`\\?\`, `\\.\`), never a project path. */
const DEVICE = /^[\\/]{2}[?.][\\/]/;

function lexicallyInside(base: string, full: string): boolean {
  const rel = relative(base, full);
  if (isAbsolute(rel) || rel === ".." || rel.startsWith(`..${sep}`) || rel.startsWith("../")) return false;
  // Second opinion on the plain strings: same root, and `full` is `base` or starts with `base` + separator.
  const b = fold(base.endsWith(sep) ? base : base + sep), f = fold(full + sep);
  return f.startsWith(b);
}

/** The real path of `p`, or of its nearest existing parent with the rest appended; undefined when nothing exists. */
function realish(p: string): string | undefined {
  let at = p;
  const rest: string[] = [];
  while (!existsSync(at)) {
    const up = dirname(at);
    if (up === at) return undefined;
    rest.unshift(basename(at));
    at = up;
  }
  try {
    return resolve(realpathSync.native(at), ...rest);
  } catch {
    return undefined;
  }
}

/**
 * Whether `path` (relative to `base`, or absolute) lies in `base` or below. Rejects other drives, UNC shares and device
 * prefixes outside `base`, `..` escapes, and a symlink or junction inside `base` that leads out of it. Case-insensitive
 * on Windows. `base` itself counts as inside unless `allowBase` is false.
 */
export function isInside(base: string, path: string, allowBase = true): boolean {
  if (path.includes("\0") || (WIN && DEVICE.test(path))) return false;
  const root = resolve(base), full = resolve(root, path);
  if (!lexicallyInside(root, full)) return false;
  if (!allowBase && fold(full) === fold(root)) return false;
  const realRoot = realish(root);
  if (!realRoot) return true;
  const realFull = realish(full);
  return realFull !== undefined && lexicallyInside(realRoot, realFull) && (allowBase || fold(realFull) !== fold(realRoot));
}

/** `path` resolved against `base`; throws `message` when it is not inside `base` (see isInside). */
export function insidePath(base: string, path: string, message = `path outside the folder: ${path}`, allowBase = true): string {
  if (!isInside(base, path, allowBase)) throw new Error(message);
  return resolve(base, path);
}
