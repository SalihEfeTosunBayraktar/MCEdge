import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

/**
 * Q460: a generation writes into out/<engine> incrementally instead of wiping out/src. A file is written only when its
 * bytes change and a copied file only when its source's size or modification time changed (a copy keeps the source's
 * mtime), so unchanged sources keep their mtime for Gradle. `pruneOutput` then removes what the generation no longer
 * writes under out/src, so the folder ends up as a fresh generation would leave it.
 *
 * Reading a file back to compare costs about as much as writing it on Windows (the virus scanner opens it), so the
 * hash, size and mtime of every written file are kept in MANIFEST: a file whose new bytes hash the same and whose size
 * and mtime on disk are still the recorded ones is left alone after a single stat.
 */
export const MANIFEST = ".mcedge-output.json";

/** Size, mtime and SHA-1 (base64) of a written file, by path relative to the out folder. */
type Manifest = Record<string, [number, number, string]>;

interface Session {
  out: string;
  /** out/src (lower case), the folder whose content the generation owns. */
  src: string;
  /** Files and folders under src before the generation: lower-case absolute path (names are case-insensitive) -> real path. */
  files: Map<string, string>;
  dirs: Map<string, string>;
  /** Lower-case absolute paths of the files this generation wrote or kept. */
  written: Set<string>;
  /** Folders known to exist (lower case). */
  made: Set<string>;
  before: Manifest;
  after: Manifest;
}

let session: Session | undefined;

const key = (path: string) => resolve(path).toLowerCase();
const inSrc = (s: Session, k: string) => k.startsWith(s.src + sep);

function list(dir: string, files: Map<string, string>, dirs: Map<string, string>): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      dirs.set(key(path), path);
      list(path, files, dirs);
    } else files.set(key(path), path);
  }
}

/** Runs a generation into outDir with incremental writes; a nested one (a fresh generation into a temp folder) has its own. */
export function withOutput<T>(outDir: string, run: () => T): T {
  const out = resolve(outDir), src = join(out, "src");
  const files = new Map<string, string>(), dirs = new Map<string, string>();
  if (existsSync(src)) list(src, files, dirs);
  let text = "", before: Manifest = {};
  try {
    text = readFileSync(join(out, MANIFEST), "utf8");
    before = JSON.parse(text) as Manifest;
  } catch { /* first generation or an unreadable manifest: files are compared by their bytes */ }
  const outer = session;
  session = { out, src: key(src), files, dirs, written: new Set(), made: new Set(dirs.keys()), before, after: {} };
  try {
    const result = run();
    const after = JSON.stringify(session.after);
    if (after !== text) writeFileSync(join(out, MANIFEST), after);
    return result;
  } finally {
    session = outer;
  }
}

/** Makes the file's folder and returns the existing file to compare with, if any. */
function prepare(s: Session, path: string): string | undefined {
  const k = key(path), dir = dirname(k);
  if (!s.made.has(dir)) {
    mkdirSync(dirname(path), { recursive: true });
    for (let d = dir; !s.made.has(d) && dirname(d) !== d; d = dirname(d)) s.made.add(d);
  }
  const existing = s.written.has(k) ? path : !inSrc(s, k) ? (existsSync(path) ? path : undefined) : s.files.get(k);
  s.written.add(k);
  // The same name in another case: drop it so the file gets the new name, as a fresh generation would write it.
  if (existing && existing !== path && existing !== resolve(path)) {
    unlinkSync(existing);
    s.files.delete(k);
    return undefined;
  }
  return existing;
}

/** Writes a generated file unless it already holds these bytes. */
export function writeOutput(path: string, data: string | Uint8Array): void {
  const bytes = typeof data === "string" ? Buffer.from(data) : data;
  const s = session;
  if (!s) {
    mkdirSync(dirname(path), { recursive: true });
    return writeFileSync(path, bytes);
  }
  const existing = prepare(s, path);
  const rel = relative(s.out, resolve(path)).replaceAll("\\", "/");
  const hash = createHash("sha1").update(bytes).digest("base64");
  const was = s.after[rel] ?? s.before[rel];
  if (existing) {
    const { size, mtimeMs } = statSync(existing);
    const same = was ? was[0] === size && was[1] === mtimeMs && was[2] === hash : size === bytes.length && readFileSync(existing).equals(bytes);
    if (same) {
      s.after[rel] = [size, mtimeMs, hash];
      return;
    }
  }
  writeFileSync(path, bytes);
  const { size, mtimeMs } = statSync(path);
  s.after[rel] = [size, mtimeMs, hash];
}

/** Copies a file unless the copy already has the source's size and modification time. */
export function copyOutput(from: string, to: string): void {
  const s = session;
  if (!s) {
    mkdirSync(dirname(to), { recursive: true });
    return copyFileSync(from, to);
  }
  const existing = prepare(s, to);
  if (existing) {
    const a = statSync(from), b = statSync(existing);
    if (a.size === b.size && a.mtimeMs === b.mtimeMs) return;
  }
  copyFileSync(from, to);
}

/** Whether a generated file exists: under out/src only if this generation wrote it, since the rest is about to go. */
export function outputExists(path: string): boolean {
  const s = session, k = key(path);
  return s && inSrc(s, k) ? s.written.has(k) : existsSync(path);
}

/** Removes the files and folders under out/src this generation did not write. */
export function pruneOutput(): void {
  const s = session;
  if (!s) return;
  for (const [k, path] of s.files) if (!s.written.has(k)) unlinkSync(path);
  const live = new Set<string>();
  for (const k of s.written) for (let d = dirname(k); inSrc(s, d) && !live.has(d); d = dirname(d)) live.add(d);
  // Deepest first: a folder is empty once its stale files and folders are gone.
  for (const [k, path] of [...s.dirs].sort(([a], [b]) => b.length - a.length)) if (!live.has(k)) rmdirSync(path);
  s.files = new Map([...s.files].filter(([k]) => s.written.has(k)));
  s.dirs = new Map([...s.dirs].filter(([k]) => live.has(k)));
}
