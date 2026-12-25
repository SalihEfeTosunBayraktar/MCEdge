import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ROOT } from "../paths.ts";

/**
 * JDKs and Gradle distributions MCEdge builds with, and the Java language server of the code editor. They are not
 * shipped with the app: each one is downloaded once, on first need, into the toolchains folder ($MCEDGE_TOOLCHAINS,
 * else <root>/.toolchains).
 */
export type ToolchainKind = "jdk" | "gradle" | "jdtls";

/** jdtls 1.6x is built on an Eclipse platform that needs Java 25 to run. */
export const JDTLS_JDK = 25;

interface ToolchainEntry {
  /** Extracted folder name; a trailing "*" matches the single folder with that prefix. */
  folder: string;
  /** Archive URL; {os} and {arch} are filled with Adoptium's platform names, {release} with `release`. */
  download: string;
  /** The pinned JDK release. */
  release?: string;
  /** Expected SHA-256 of the archive (per "<os>-<arch>" for the JDKs); another archive fails the download. */
  sha256: string | Record<string, string>;
  /** Megabytes on disk, about; shown before the download. */
  mb?: number;
  /** The archive has no top folder: it is extracted into `folder`. */
  flat?: boolean;
}

export type ProgressListener = (message: { kind: ToolchainKind; version: string; received: number; total?: number }) => void;

const config: Record<ToolchainKind, Record<string, ToolchainEntry>> = JSON.parse(
  readFileSync(process.env.MCEDGE_TOOLCHAINS_CONFIG ?? join(ROOT, "config/toolchains.json"), "utf8"),
);

export function toolchainsDir(): string {
  return process.env.MCEDGE_TOOLCHAINS ?? join(ROOT, ".toolchains");
}

/** Installed folder of a toolchain, or undefined when it still has to be downloaded. */
export function findToolchain(kind: ToolchainKind, version: string | number): string | undefined {
  const entry = entryFor(kind, version);
  const base = toolchainsDir();
  if (!existsSync(base)) return undefined;
  const match = entry.folder.endsWith("*")
    ? readdirSync(base).find((name) => name.startsWith(entry.folder.slice(0, -1)))
    : readdirSync(base).find((name) => name === entry.folder);
  return match && join(base, match);
}

/** About how many megabytes the toolchain takes on disk. */
export const toolchainMb = (kind: ToolchainKind, version: string | number): number => entryFor(kind, version).mb ?? 0;

/** Like findToolchain, but fails with a clear message instead of returning undefined. */
export function toolchainPath(kind: ToolchainKind, version: string | number): string {
  const path = findToolchain(kind, version);
  if (!path) throw new Error(`${kind} ${version} is not installed in ${toolchainsDir()}; run ensureToolchain first`);
  return path;
}

const LOCK_STALE_MS = 60 * 60 * 1000;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Runs `work` while holding a lock shared by every process (and every call) that installs the same toolchain: a lock
 * folder created with mkdir, which only one caller can do. A lock whose owner process is gone, or that is older than an
 * hour, is broken, so a crashed install never blocks the next one (Q415).
 */
async function withInstallLock<T>(name: string, work: () => Promise<T>): Promise<T> {
  const locks = join(toolchainsDir(), ".locks");
  mkdirSync(locks, { recursive: true });
  const lock = join(locks, name);
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    try {
      const pid = Number(readFileSync(join(lock, "owner"), "utf8"));
      if (!processAlive(pid) || Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) rmSync(lock, { recursive: true, force: true });
    } catch {
      // The owner file is not written yet, or the lock was just released: look again.
      try {
        if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) rmSync(lock, { recursive: true, force: true });
      } catch {
        // Released in between.
      }
    }
    await sleep(200);
  }
  try {
    writeFileSync(join(lock, "owner"), String(process.pid));
    return await work();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

/** A rename into place can fail for a moment on Windows while a scanner holds the folder: retry briefly. */
export async function renameInto(from: string, to: string, attempts = 20): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= attempts || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) throw error;
      await sleep(250);
    }
  }
}

/** Downloads and extracts a toolchain if it is missing; returns its folder. Safe to call from several processes at once. */
export async function ensureToolchain(kind: ToolchainKind, version: string | number, onProgress?: ProgressListener, signal?: AbortSignal): Promise<string> {
  const existing = findToolchain(kind, version);
  if (existing) return existing;
  entryFor(kind, version);
  mkdirSync(toolchainsDir(), { recursive: true });
  return withInstallLock(`${kind}-${version}`, async () => {
    // Another process may have finished the install while this one waited for the lock.
    return findToolchain(kind, version) ?? (await install(kind, version, onProgress, signal));
  });
}

async function install(kind: ToolchainKind, version: string | number, onProgress?: ProgressListener, signal?: AbortSignal): Promise<string> {
  const entry = entryFor(kind, version);
  const platform = `${adoptiumOs()}-${adoptiumArch()}`;
  const expected = typeof entry.sha256 === "string" ? entry.sha256 : entry.sha256[platform];
  if (!expected) throw new Error(`${kind} ${version} is not published for ${platform}`);
  const url = entry.download.replace("{os}", adoptiumOs()).replace("{arch}", adoptiumArch()).replace("{release}", encodeURIComponent(entry.release ?? ""));
  const response = await fetch(url, { redirect: "follow", signal });
  if (!response.ok || !response.body) throw new Error(`download failed (${response.status}): ${url}`);

  const total = Number(response.headers.get("content-length")) || undefined;
  const work = mkdtempSync(join(tmpdir(), "mcedge-toolchain-"));
  const archive = join(work, process.platform === "win32" ? "archive.zip" : "archive.tar.gz");
  try {
    let received = 0;
    const hash = createHash("sha256");
    const counted = Readable.fromWeb(response.body as never).on("data", (chunk: Buffer) => {
      received += chunk.length;
      hash.update(chunk);
      onProgress?.({ kind, version: String(version), received, total });
    });
    await pipeline(counted, createWriteStream(archive));
    const digest = hash.digest("hex");
    if (digest !== expected) throw new Error(`${kind} ${version}: checksum mismatch (got ${digest}): ${url}`);
    // The archive is extracted into a private staging folder next to the final one and renamed in whole, so a failed or
    // interrupted extraction never leaves a half folder that findToolchain would accept (Q415).
    const staging = join(toolchainsDir(), `.staging-${process.pid}-${Date.now()}`);
    rmSync(staging, { recursive: true, force: true });
    mkdirSync(staging, { recursive: true });
    try {
      const result = spawnSync(tarCommand(), ["-xf", archive, "-C", staging], { encoding: "utf8", windowsHide: true });
      if (result.status !== 0) throw new Error(`extracting ${kind} ${version} failed: ${result.stderr}`);
      if (entry.flat) {
        await renameInto(staging, join(toolchainsDir(), entry.folder));
      } else {
        for (const name of readdirSync(staging)) await renameInto(join(staging, name), join(toolchainsDir(), name));
      }
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return toolchainPath(kind, version);
}

/** Every toolchain a build needs, downloaded in sequence; `signal` stops a download and leaves nothing half done. */
export async function ensureToolchains(needs: { kind: ToolchainKind; version: string | number }[], onProgress?: ProgressListener, signal?: AbortSignal): Promise<void> {
  for (const need of needs) {
    signal?.throwIfAborted();
    await ensureToolchain(need.kind, need.version, onProgress, signal);
  }
}

function entryFor(kind: ToolchainKind, version: string | number): ToolchainEntry {
  const entry = config[kind][String(version)];
  if (!entry) throw new Error(`no ${kind} ${version} toolchain is configured in config/toolchains.json`);
  return entry;
}

/**
 * bsdtar extracts both zip and tar.gz and ships with Windows 10+. Use the system copy explicitly: a GNU tar
 * earlier on PATH (Git Bash) cannot read zip and treats "C:" in paths as a remote host.
 */
function tarCommand(): string {
  return process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
}

function adoptiumOs(): string {
  return { win32: "windows", darwin: "mac", linux: "linux" }[process.platform as string] ?? process.platform;
}

function adoptiumArch(): string {
  return { x64: "x64", arm64: "aarch64" }[process.arch as string] ?? process.arch;
}
