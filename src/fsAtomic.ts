import { closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * Q324: the one way project and app-state files are written. The text goes to a temp file in the same folder, is
 * flushed to disk, and only then renamed over the target, so a crash or power loss leaves either the old file or the
 * new one, never a cut-off mix. `backup` keeps the previous content in `<path>.bak` first, but only when that content
 * is valid JSON (a corrupt file must not replace the last good copy).
 */
export function writeFileAtomic(path: string, data: string | Uint8Array, options: { backup?: boolean } = {}): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  const fd = openSync(tmp, "w");
  try {
    writeFileSync(fd, data);
    fsyncSync(fd);
  } catch (error) {
    closeSync(fd);
    rmSync(tmp, { force: true });
    throw error;
  }
  closeSync(fd);
  replace(tmp, path, options);
}

/**
 * writeFileAtomic without holding this process while the drive flushes, which takes 40 ms to seconds on a USB disk (Q506).
 * The file has its new content when the promise ends; until then it has the old one.
 */
export async function writeFileAtomicAsync(path: string, data: string | Uint8Array): Promise<void> {
  mkdirSync(dirname(path), { recursive: true });
  // Not the name writeFileAtomic uses: that one could write the same file meanwhile.
  const tmp = `${path}.flush.${process.pid}.tmp`;
  const file = await open(tmp, "w");
  try {
    await file.writeFile(data);
    await file.sync();
  } catch (error) {
    await file.close();
    rmSync(tmp, { force: true });
    throw error;
  }
  await file.close();
  replace(tmp, path);
}

function replace(tmp: string, path: string, options: { backup?: boolean } = {}): void {
  try {
    if (options.backup && existsSync(path) && isJson(path)) copyFileSync(path, `${path}.bak`);
    renameWithRetry(tmp, path);
  } catch (error) {
    rmSync(tmp, { force: true });
    throw error;
  }
}

/** Windows refuses a rename while a virus scanner or indexer holds the target for a moment. */
function renameWithRetry(from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= 5 || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) throw error;
      const until = Date.now() + 20 * (attempt + 1);
      while (Date.now() < until) { /* short synchronous wait */ }
    }
  }
}

function isJson(path: string): boolean {
  try {
    JSON.parse(readFileSync(path, "utf8"));
    return true;
  } catch {
    return false;
  }
}
