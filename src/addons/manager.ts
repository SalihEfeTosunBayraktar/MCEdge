import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { insidePath } from "../fsSafe.ts";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ROOT } from "../paths.ts";
import { AddonClient, type AddonStart, type HealthResult, type Progress } from "./protocol.ts";
import { checkSlotResult, SLOTS, slotProviders, type SlotCalls, type SlotId } from "./slots.ts";

/**
 * App add-ons (docs/MODULES.md 13): installed once per user into a folder the user picks, run as a separate local
 * process started on first use and stopped when idle. Shared by the app's main process (Settings > Add-ons, the slot
 * UI) and the MCP server (the slot tools); both read the per-user records in <userData>/addons.json.
 */
export interface AddonDownload { path: string; url: string; sha256: string; size: number }

/** `addon.json` (13.3). */
export interface AddonManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  protocol: number;
  /** Oldest MCEdge version it works with, ">=0.2.0". */
  mcedge?: string;
  slots: string[];
  /** "win32-x64"; absent means every platform. */
  platforms?: string[];
  start: AddonStart;
  downloads: AddonDownload[];
  /** Shown and accepted before the download starts. */
  licenses?: { name: string; text: string }[];
  needs?: { diskMb?: number; vramMb?: number; gpu?: string };
}

export interface InstalledAddon {
  version: string;
  folder: string;
  manifest: AddonManifest;
  /** False after a failed `health` check: its slots disappear until a check passes again. */
  healthy: boolean;
  message?: string;
}

interface Records {
  installed: Record<string, InstalledAddon>;
  /** Downloads that did not finish: where, and for which version, so Install resumes them. */
  partial: Record<string, { parent: string; version: string }>;
}

export interface AddonListing {
  id: string;
  name: string;
  description?: string;
  /** Version in the catalogue (or the installed one when the catalogue no longer has it). */
  version: string;
  downloadMb: number;
  diskMb: number;
  vramMb?: number;
  /** Oldest MCEdge version, "0.2.0". */
  mcedge?: string;
  /** Why it cannot be installed here (not first-party, older MCEdge, other platform), or undefined. */
  blocked?: "notFirstParty" | "appTooOld" | "platform" | "protocol";
  licenses: { name: string; text: string }[];
  installed?: { version: string; folder: string; healthy: boolean; message?: string };
  update?: string;
  running?: { pid: number };
  partial?: { parent: string; bytes: number };
}

export interface AddonsState { addons: AddonListing[]; slots: SlotId[]; defaultFolder: string }

export interface DownloadProgress { received: number; total: number }

interface Config { protocol: number; idleMs: number; allowed: string[]; catalog: AddonManifest[] }

/**
 * config/addons.json; MCEDGE_ADDON_CATALOG (tests only) names a catalogue file that replaces the empty one, allows the
 * test add-on ids and may shorten the idle time with MCEDGE_ADDON_IDLE_MS.
 */
function readConfig(): Config {
  const file = JSON.parse(readFileSync(join(ROOT, "config", "addons.json"), "utf8")) as { protocol: number; idleMinutes: number; firstParty: string[]; testFirstParty: string[]; catalog: AddonManifest[] };
  const test = process.env.MCEDGE_ADDON_CATALOG;
  if (!test) return { protocol: file.protocol, idleMs: file.idleMinutes * 60_000, allowed: file.firstParty, catalog: file.catalog };
  return {
    protocol: file.protocol, idleMs: Number(process.env.MCEDGE_ADDON_IDLE_MS) || file.idleMinutes * 60_000,
    allowed: [...file.firstParty, ...file.testFirstParty], catalog: JSON.parse(readFileSync(test, "utf8")),
  };
}

const MB = 1024 * 1024;
const PROGRESS_MS = 100;

/** Free space of the drive holding `folder` (or its nearest existing parent), in MB. */
export function freeSpaceMb(folder: string): number {
  let path = resolve(folder);
  while (!existsSync(path) && dirname(path) !== path) path = dirname(path);
  const stats = statfsSync(path);
  return Math.floor((stats.bavail * stats.bsize) / MB);
}

const minVersion = (range?: string) => range?.replace(/^>=\s*/, "");
export function olderThan(version: string, min: string): boolean {
  const a = version.split(/[.-]/).map(Number);
  const b = min.split(/[.-]/).map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0);
  return false;
}

interface Running { client: Promise<AddonClient>; ready?: AddonClient; timer?: NodeJS.Timeout; busy: number }

export class AddonManager {
  private procs = new Map<string, Running>();
  private readonly file: string;
  private readonly options: { userData: string; appVersion?: string; onChange?: () => void };

  constructor(options: { userData: string; appVersion?: string; onChange?: () => void }) {
    this.options = options;
    this.file = join(options.userData, "addons.json");
  }

  get recordsFile(): string {
    return this.file;
  }

  read(): Records {
    try {
      return { installed: {}, partial: {}, ...JSON.parse(readFileSync(this.file, "utf8")) };
    } catch {
      return { installed: {}, partial: {} };
    }
  }

  private write(records: Records): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(records, null, 2) + "\n");
    this.options.onChange?.();
  }

  /** Settings > Add-ons: the catalogue and the installed add-ons, with what is running. */
  state(): AddonsState {
    const config = readConfig();
    const records = this.read();
    const ids = [...new Set([...config.catalog.map((m) => m.id), ...Object.keys(records.installed)])];
    const addons = ids.map((id): AddonListing => {
      const installed = records.installed[id];
      const manifest = config.catalog.find((m) => m.id === id) ?? installed.manifest;
      const partial = records.partial[id];
      const downloadBytes = manifest.downloads.reduce((sum, d) => sum + d.size, 0);
      return {
        id, name: manifest.name, description: manifest.description, version: manifest.version,
        downloadMb: Math.max(1, Math.round(downloadBytes / MB)), diskMb: manifest.needs?.diskMb ?? Math.ceil(downloadBytes / MB), vramMb: manifest.needs?.vramMb,
        mcedge: minVersion(manifest.mcedge), blocked: this.blocked(manifest, config), licenses: manifest.licenses ?? [],
        ...(installed ? { installed: { version: installed.version, folder: installed.folder, healthy: installed.healthy, message: installed.message } } : {}),
        ...(installed && installed.version !== manifest.version ? { update: manifest.version } : {}),
        ...(this.procs.get(id)?.ready?.alive ? { running: { pid: this.procs.get(id)!.ready!.pid! } } : {}),
        ...(partial && !installed ? { partial: { parent: partial.parent, bytes: partBytes(join(partial.parent, `${id}.download`)) } } : {}),
      };
    });
    return { addons, slots: Object.keys(slotProviders(records.installed)) as SlotId[], defaultFolder: join(this.options.userData, "addons") };
  }

  private blocked(manifest: AddonManifest, config: Config): AddonListing["blocked"] {
    if (!config.allowed.includes(manifest.id)) return "notFirstParty";
    if (manifest.protocol !== config.protocol) return "protocol";
    const min = minVersion(manifest.mcedge);
    if (min && this.options.appVersion && olderThan(this.options.appVersion, min)) return "appTooOld";
    if (manifest.platforms && !manifest.platforms.includes(`${process.platform}-${process.arch}`)) return "platform";
    return undefined;
  }

  private catalogEntry(id: string): AddonManifest {
    const config = readConfig();
    const manifest = config.catalog.find((m) => m.id === id);
    if (!manifest) throw new Error(`no add-on ${id} in the catalogue`);
    const blocked = this.blocked(manifest, config);
    if (blocked) throw new Error(`${id} cannot be installed: ${blocked}`);
    for (const d of manifest.downloads) if (!/^[0-9a-f]{64}$/.test(d.sha256)) throw new Error(`${id}: download ${d.path} has no SHA-256`);
    return manifest;
  }

  /** Downloads into `<parent>/<id>`, checks every file's SHA-256 and the add-on's `health`, then records it. */
  async install(id: string, parent: string, onProgress?: (p: DownloadProgress) => void, signal?: AbortSignal): Promise<void> {
    const manifest = this.catalogEntry(id);
    const records = this.read();
    if (records.installed[id]) throw new Error(`${id} is already installed`);
    parent = resolve(parent);
    const target = join(parent, id);
    if (existsSync(target)) throw new Error(`the folder already exists: ${target}`);
    const old = records.partial[id];
    if (old && (old.parent !== parent || old.version !== manifest.version)) rmSync(join(old.parent, `${id}.download`), { recursive: true, force: true });
    const needMb = manifest.needs?.diskMb ?? Math.ceil(manifest.downloads.reduce((s, d) => s + d.size, 0) / MB);
    if (freeSpaceMb(parent) < needMb) throw new Error(`not enough free space in ${parent}: ${needMb} MB needed`);
    records.partial[id] = { parent, version: manifest.version };
    this.write(records);

    const staging = join(parent, `${id}.download`);
    await fetchAll(manifest.downloads, staging, onProgress, signal);
    const next = `${target}.next`;
    rmSync(next, { recursive: true, force: true });
    mkdirSync(next, { recursive: true });
    try {
      for (const d of manifest.downloads) place(d, staging, next);
      await this.healthCheck(manifest, next);
    } catch (error) {
      rmSync(next, { recursive: true, force: true });
      throw error;
    }
    renameSync(next, target);
    rmSync(staging, { recursive: true, force: true });
    const done = this.read();
    delete done.partial[id];
    done.installed[id] = { version: manifest.version, folder: target, manifest, healthy: true };
    this.write(done);
  }

  /**
   * Downloads only the parts whose SHA-256 changed into a copy of the add-on, and keeps the installed version until the
   * new one answered `health`.
   */
  async update(id: string, onProgress?: (p: DownloadProgress) => void, signal?: AbortSignal): Promise<void> {
    const installed = this.read().installed[id];
    if (!installed) throw new Error(`${id} is not installed`);
    const manifest = this.catalogEntry(id);
    if (manifest.version === installed.version) throw new Error(`${id} is up to date`);
    const same = (d: AddonDownload) => installed.manifest.downloads.some((o) => o.path === d.path && o.sha256 === d.sha256);
    const changed = manifest.downloads.filter((d) => !same(d));
    const parent = dirname(installed.folder);
    const staging = join(parent, `${id}.download`);
    await fetchAll(changed, staging, onProgress, signal);
    const next = `${installed.folder}.next`;
    rmSync(next, { recursive: true, force: true });
    cpSync(installed.folder, next, { recursive: true });
    try {
      for (const o of installed.manifest.downloads) if (!same(o)) rmSync(inside(next, o.path), { recursive: true, force: true });
      for (const d of changed) place(d, staging, next);
      await this.healthCheck(manifest, next);
    } catch (error) {
      rmSync(next, { recursive: true, force: true });
      throw error;
    }
    await this.stop(id);
    rmSync(installed.folder, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    renameSync(next, installed.folder);
    rmSync(staging, { recursive: true, force: true });
    const records = this.read();
    records.installed[id] = { version: manifest.version, folder: installed.folder, manifest, healthy: true };
    this.write(records);
  }

  /** Stops the add-on and deletes its folder only (and its unfinished download); its slots disappear. */
  async uninstall(id: string): Promise<void> {
    await this.stop(id);
    const records = this.read();
    const installed = records.installed[id];
    const partial = records.partial[id];
    if (installed) {
      // The folder was made by install as <parent>/<id>; never anything else.
      if (basename(installed.folder) !== id) throw new Error(`unexpected add-on folder: ${installed.folder}`);
      for (const path of [installed.folder, `${installed.folder}.next`, `${installed.folder}.download`]) rmSync(path, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    }
    if (partial) rmSync(join(partial.parent, `${id}.download`), { recursive: true, force: true });
    delete records.installed[id];
    delete records.partial[id];
    this.write(records);
  }

  /** Starts the add-on if needed and asks for `health`; a failure hides its slots, a pass shows them again. */
  async check(id: string): Promise<HealthResult> {
    const client = await this.use(id);
    try {
      const health = await client.health();
      this.setHealth(id, true);
      return health;
    } catch (error) {
      this.setHealth(id, false, message(error));
      throw error;
    }
  }

  /** Calls a slot on the add-on providing it, started on first use; the idle timer starts again after the call. */
  async call<S extends SlotId>(slot: S, params: SlotCalls[S]["params"], onProgress?: (p: Progress) => void): Promise<SlotCalls[S]["result"]> {
    const id = slotProviders(this.read().installed)[slot];
    if (!id) throw new Error(`no installed add-on provides ${slot}`);
    const client = await this.use(id);
    const running = this.procs.get(id)!;
    running.busy++;
    try {
      return checkSlotResult(slot, await client.request(SLOTS[slot].method, params, { onProgress }));
    } finally {
      running.busy--;
      this.touch(id);
    }
  }

  /** Stops an add-on's process (idle, update, uninstall). */
  async stop(id: string): Promise<void> {
    const running = this.procs.get(id);
    if (!running) return;
    this.procs.delete(id);
    clearTimeout(running.timer);
    await (await running.client.catch(() => undefined))?.stop();
    this.options.onChange?.();
  }

  /** App quit: ends every add-on process at once. */
  stopAll(): void {
    for (const [id, running] of this.procs) {
      clearTimeout(running.timer);
      running.ready?.kill();
      void running.client.then((c) => c.kill(), () => {});
      this.procs.delete(id);
    }
  }

  private async use(id: string): Promise<AddonClient> {
    const known = this.procs.get(id);
    if (known) {
      const client = await known.client;
      if (client.alive) return (this.touch(id), client);
    }
    const installed = this.read().installed[id];
    if (!installed) throw new Error(`${id} is not installed`);
    const running: Running = { client: this.launch(id, installed), busy: 0 };
    this.procs.set(id, running);
    try {
      running.ready = await running.client;
    } catch (error) {
      if (this.procs.get(id) === running) this.procs.delete(id);
      throw error;
    }
    this.touch(id);
    this.options.onChange?.();
    return running.ready;
  }

  private async launch(id: string, installed: InstalledAddon): Promise<AddonClient> {
    const client: AddonClient = AddonClient.start(installed.folder, installed.manifest.start, () => {
      const running = this.procs.get(id);
      if (running?.ready !== client) return;
      clearTimeout(running.timer);
      this.procs.delete(id);
      this.options.onChange?.();
    });
    try {
      const health = await client.health();
      if (health?.protocol !== readConfig().protocol) throw new Error(`the add-on speaks protocol ${health?.protocol}, MCEdge ${readConfig().protocol}`);
    } catch (error) {
      client.kill();
      this.setHealth(id, false, message(error));
      throw error;
    }
    this.setHealth(id, true);
    return client;
  }

  /** Stops the process after the idle time; a call in progress keeps it. */
  private touch(id: string): void {
    const running = this.procs.get(id);
    if (!running) return;
    clearTimeout(running.timer);
    running.timer = setTimeout(() => (running.busy ? this.touch(id) : void this.stop(id)), readConfig().idleMs);
    running.timer.unref();
  }

  /** Starts a new or updated add-on from `folder`, asks for `health` and stops it again. */
  private async healthCheck(manifest: AddonManifest, folder: string): Promise<void> {
    const client = AddonClient.start(folder, manifest.start);
    try {
      const health = await client.health();
      if (health?.protocol !== readConfig().protocol) throw new Error(`the add-on speaks protocol ${health?.protocol}, MCEdge ${readConfig().protocol}`);
    } finally {
      await client.stop();
    }
  }

  private setHealth(id: string, healthy: boolean, text?: string): void {
    const records = this.read();
    const installed = records.installed[id];
    if (!installed || (installed.healthy === healthy && installed.message === text)) return;
    installed.healthy = healthy;
    if (text) installed.message = text;
    else delete installed.message;
    this.write(records);
  }
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** `path` inside `folder`; a manifest cannot point outside it. */
function inside(folder: string, path: string): string {
  return insidePath(folder, path, `download path outside the add-on: ${path}`, false);
}

/** A download's file in the staging folder, named by its hash so a new version never resumes an old file. */
const partFile = (staging: string, d: AddonDownload) => join(staging, `${d.sha256.slice(0, 16)}.part`);

function partBytes(staging: string): number {
  if (!existsSync(staging)) return 0;
  return readdirSync(staging).reduce((sum, name) => sum + statSync(join(staging, name)).size, 0);
}

/**
 * Downloads each file into the staging folder, resuming a part file with an HTTP Range request, and checks its SHA-256.
 * A cancel (abort) keeps the part files for the next attempt; a hash mismatch deletes that file.
 */
async function fetchAll(downloads: AddonDownload[], staging: string, onProgress?: (p: DownloadProgress) => void, signal?: AbortSignal): Promise<void> {
  mkdirSync(staging, { recursive: true });
  const total = downloads.reduce((sum, d) => sum + d.size, 0);
  let done = 0;
  let last = 0;
  const report = (received: number, force = false) => {
    if (!force && Date.now() - last < PROGRESS_MS) return;
    last = Date.now();
    onProgress?.({ received: done + received, total });
  };
  for (const d of downloads) {
    const file = partFile(staging, d);
    let have = existsSync(file) ? statSync(file).size : 0;
    if (have > d.size) (rmSync(file), (have = 0));
    if (have < d.size) {
      const response = await fetch(d.url, { headers: have ? { Range: `bytes=${have}-` } : undefined, signal, redirect: "follow" });
      if (!response.ok || !response.body) throw new Error(`download failed (${response.status}): ${d.url}`);
      // A server without Range support sends the whole file again.
      const append = have > 0 && response.status === 206;
      let received = append ? have : 0;
      report(received, true);
      const counted = Readable.fromWeb(response.body as never).on("data", (chunk: Buffer) => report((received += chunk.length)));
      await pipeline(counted, createWriteStream(file, { flags: append ? "a" : "w" }), { signal });
    }
    const digest = await sha256(file);
    if (digest !== d.sha256) {
      rmSync(file, { force: true });
      throw new Error(`checksum mismatch for ${d.path} (got ${digest})`);
    }
    done += d.size;
    report(0, true);
  }
}

async function sha256(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/** Puts a checked download at its path: an archive is extracted into it, any other file is moved there. */
function place(d: AddonDownload, staging: string, folder: string): void {
  const target = inside(folder, d.path);
  const file = partFile(staging, d);
  if (/\.(zip|tar\.gz|tgz)$/i.test(new URL(d.url).pathname)) {
    mkdirSync(target, { recursive: true });
    const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
    const result = spawnSync(tar, ["-xf", file, "-C", target], { encoding: "utf8", windowsHide: true });
    if (result.status !== 0) throw new Error(`extracting ${d.path} failed: ${result.stderr}`);
  } else {
    mkdirSync(dirname(target), { recursive: true });
    cpSync(file, target);
  }
}
