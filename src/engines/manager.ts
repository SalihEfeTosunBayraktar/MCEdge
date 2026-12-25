import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import CONFIG from "../../config/engines.json" with { type: "json" };
import { writeFileAtomic } from "../fsAtomic.ts";
import { ROOT } from "../paths.ts";
import { userDataDir } from "../userData.ts";
import { UserError } from "../userError.ts";
import { engineAbout, isBuiltinEngine as builtin, type EngineAbout } from "./about.ts";
import { listEngines, toolchainNeeds, type Engine } from "./registry.ts";
import { findToolchain, JDTLS_JDK, processAlive, renameInto, toolchainMb, toolchainsDir, type ToolchainKind } from "./toolchains.ts";

/**
 * Which engines this computer uses. The engine code ships with MCEdge; an active engine is offered as a target and its
 * large files (JDKs, Gradle, Minecraft and loader libraries) are downloaded. docs/engines.md has the rules.
 *
 * The state is <toolchains>/engines.json, beside the files it describes, so the app, the CLI and the MCP server share it.
 * $MCEDGE_ACTIVE_ENGINES ("all" or ids with commas) replaces it for tests and CI; nothing is written then.
 */
interface EngineEntry {
  active: boolean;
  /**
   * "own": the engine's Gradle home is <toolchains>/gradle-home/<id> and belongs to it alone. "user": it uses the user's
   * Gradle home, as every engine did before engines were managed; other programs use that folder too, so it is never removed.
   */
  gradleHome: "own" | "user";
  /** Minecraft, its game files and the loader are in the own Gradle home: a Gradle build that fetched them has finished. */
  prepared?: boolean;
}
interface EngineStateFile { version: 1; engines: Record<string, EngineEntry> }

export interface EngineStatus extends EngineAbout {
  id: string;
  name: string;
  loader: string;
  minecraft: string;
  active: boolean;
  /** Everything a build and a run need is on this computer. */
  downloaded: boolean;
  /** About how many bytes on disk a download adds; 0 when it is downloaded or not known (an engine the user added). */
  downloadSize: number;
  /** Has files or a state to remove. */
  removable: boolean;
  /** Bytes that Remove frees now. */
  size: number;
  /** Bytes of JDKs and Gradle versions that something else needs too, and what that is. */
  sharedSize: number;
  sharedWith: string[];
  /** Minecraft and the loader are in the user's own Gradle folder, which MCEdge does not size or delete. */
  userGradleHome: boolean;
}

/** Name of the Java language server in `sharedWith`: the code editor runs it on one of the JDKs. */
export const JAVA_EDITOR = "java-editor";
const HOMES = "gradle-home";
const TRASH = ".trash-";
const stateFile = () => join(toolchainsDir(), "engines.json");
const ownHome = (id: string) => join(toolchainsDir(), HOMES, id);
const hasToolchains = (engine: Engine) => toolchainNeeds(engine).every((n) => findToolchain(n.kind, n.version));

function forced(): Set<string> | undefined {
  const value = process.env.MCEDGE_ACTIVE_ENGINES;
  if (!value) return undefined;
  return new Set(value === "all" ? listEngines().map((e) => e.id) : value.split(",").map((id) => id.trim()));
}

/** Engines that the recently opened projects target or were built for. */
function recentlyUsed(): Set<string> {
  const used = new Set<string>();
  const json = (file: string) => {
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch {
      return undefined;
    }
  };
  const recent = json(join(userDataDir(), "app-state.json"))?.recent;
  for (const { dir } of Array.isArray(recent) ? (recent as { dir?: unknown }[]) : []) {
    if (typeof dir !== "string") continue;
    const named = json(join(dir, "mcedge.json"))?.mod?.engines;
    const out = join(dir, "out");
    for (const id of Array.isArray(named) && named.length ? named : existsSync(out) ? readdirSync(out) : []) used.add(String(id));
  }
  return used;
}

/** The first state: engines this computer already used stay active; a fresh install starts with the default engine. */
function firstState(): EngineStateFile {
  const used = recentlyUsed();
  const engines: EngineStateFile["engines"] = {};
  for (const engine of listEngines()) {
    if (CONFIG.legacy.includes(engine.id) && (hasToolchains(engine) || used.has(engine.id))) engines[engine.id] = { active: true, gradleHome: "user" };
  }
  if (!Object.keys(engines).length) for (const id of CONFIG.default) engines[id] = { active: true, gradleHome: "own" };
  return { version: 1, engines };
}

function readState(): EngineStateFile {
  const file = stateFile();
  if (existsSync(file)) {
    try {
      const state = JSON.parse(readFileSync(file, "utf8")) as EngineStateFile;
      if (state.version === 1 && state.engines && typeof state.engines === "object") return state;
    } catch {
      // Unreadable: worked out again below.
    }
  }
  const state = firstState();
  // Written at once: the downloads of the first build would otherwise look like engines that were used before.
  try {
    writeState(state);
  } catch {
    // A read-only folder: the state is worked out again next time.
  }
  return state;
}

function writeState(state: EngineStateFile): void {
  writeFileAtomic(stateFile(), `${JSON.stringify(state, null, 2)}\n`);
}

/** The state of one engine; an engine folder the user added themself is active until they turn it off. */
function entryOf(state: EngineStateFile, engine: Engine): EngineEntry | undefined {
  return state.engines[engine.id] ?? (builtin(engine) ? undefined : { active: true, gradleHome: "user" });
}

function engineOf(id: string): Engine {
  const engines = listEngines();
  const engine = engines.find((e) => e.id === id);
  if (!engine) throw new UserError("error.engine.unknown", { engine: id, known: engines.map((e) => e.id).join(", ") });
  return engine;
}

export function activeEngines(): Engine[] {
  const only = forced();
  if (only) return listEngines().filter((e) => only.has(e.id));
  const state = readState();
  return listEngines().filter((e) => entryOf(state, e)?.active);
}

/** The engines a project builds for here: those it names (all when it names none), as far as they are active. */
export function projectEngines(named: string[] | undefined): Engine[] {
  return activeEngines().filter((e) => !named?.length || named.includes(e.id));
}

/** Throws when an engine is not active: building with it would start downloads the user did not ask for. */
export function requireActive(id: string): void {
  engineOf(id);
  if (!activeEngines().some((e) => e.id === id)) throw new UserError("error.engine.inactive", { engine: id });
}

/** The Gradle home of an engine's builds; undefined for the user's own. */
export function engineGradleHome(engine: Engine): string | undefined {
  if (forced()) return undefined;
  if (entryOf(readState(), engine)?.gradleHome !== "own") return undefined;
  const home = ownHome(engine.id);
  mkdirSync(home, { recursive: true });
  copyProxySettings(home);
  return home;
}

/** A proxy set in the user's Gradle folder is needed for downloads; nothing else is taken from there (it may hold secrets). */
function copyProxySettings(home: string): void {
  const source = join(userGradleHome(), "gradle.properties");
  if (!existsSync(source)) return;
  const lines = readFileSync(source, "utf8").split(/\r?\n/).filter((l) => /^\s*systemProp\.(https?\.(proxyHost|proxyPort|nonProxyHosts)|java\.net\.useSystemProxies)\s*[=:]/.test(l));
  const target = join(home, "gradle.properties");
  const text = lines.length ? `${lines.join("\n")}\n` : "";
  if (text !== (existsSync(target) ? readFileSync(target, "utf8") : "")) writeFileSync(target, text);
}

export const userGradleHome = () => process.env.GRADLE_USER_HOME ?? join(homedir(), ".gradle");

/** Every Gradle home that may hold downloaded game files: the user's, then those of the engines. */
export function gradleHomes(): string[] {
  const own = join(toolchainsDir(), HOMES);
  return [userGradleHome(), ...(existsSync(own) ? readdirSync(own).map((id) => join(own, id)) : [])];
}

/** The engine downloads into its own Gradle home and no build has filled that yet. */
export function gameFilesMissing(engine: Engine): boolean {
  if (forced()) return false;
  const entry = entryOf(readState(), engine);
  return entry?.gradleHome === "own" && !entry.prepared;
}

/** Notes that a build of the engine finished, so its libraries and the game's files are there. */
export function markPrepared(engine: Engine): void {
  if (forced()) return;
  const state = readState();
  const entry = state.engines[engine.id];
  if (!entry || entry.gradleHome !== "own" || entry.prepared) return;
  entry.prepared = true;
  writeState(state);
}

export function activateEngine(id: string): void {
  const engine = engineOf(id);
  const state = readState();
  state.engines[id] = { ...(entryOf(state, engine) ?? { gradleHome: "own" }), active: true };
  writeState(state);
}

/** Turns an engine off; its files stay, so turning it on again downloads nothing. */
export function deactivateEngine(id: string): void {
  const engine = engineOf(id);
  const state = readState();
  const entry = entryOf(state, engine);
  if (!entry?.active) return;
  refuseLast(id);
  state.engines[id] = { ...entry, active: false };
  writeState(state);
}

function refuseLast(id: string): void {
  if (activeEngines().every((e) => e.id === id)) throw new UserError("error.engine.last", { engine: id });
}

const key = (need: { kind: ToolchainKind; version: string | number }) => `${need.kind} ${need.version}`;
const uniqueNeeds = (engine: Engine) => [...new Map(toolchainNeeds(engine).map((n) => [key(n), n])).values()];

/** Folders of an engine: what only it uses, and what something else needs too (with who). */
function foldersOf(engine: Engine, state: EngineStateFile): { own: string[]; shared: string[]; sharedWith: string[] } {
  const own: string[] = [];
  const shared: string[] = [];
  const holders = new Set<string>();
  const others = listEngines().filter((e) => e.id !== engine.id && entryOf(state, e));
  const editor = existsSync(toolchainsDir()) && readdirSync(toolchainsDir()).some((name) => name.startsWith("jdtls-"));
  for (const need of uniqueNeeds(engine)) {
    const folder = findToolchain(need.kind, need.version);
    // A link points at files MCEdge did not put here.
    if (!folder || lstatSync(folder).isSymbolicLink()) continue;
    const by = [...others.filter((o) => toolchainNeeds(o).some((n) => key(n) === key(need))).map((o) => o.id),
      ...(editor && need.kind === "jdk" && Number(need.version) === JDTLS_JDK ? [JAVA_EDITOR] : [])];
    by.forEach((id) => holders.add(id));
    (by.length ? shared : own).push(folder);
  }
  const home = ownHome(engine.id);
  if (existsSync(home) && !lstatSync(home).isSymbolicLink()) own.push(home);
  return { own, shared, sharedWith: [...holders] };
}

/** Bytes of a folder; links are not followed. */
async function folderSize(dir: string): Promise<number> {
  let total = 0;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const files = entries.filter((e) => e.isFile());
  for (let i = 0; i < files.length; i += 64) {
    const sizes = await Promise.all(files.slice(i, i + 64).map((f) => lstat(join(dir, f.name)).then((s) => s.size, () => 0)));
    for (const size of sizes) total += size;
  }
  for (const entry of entries) if (entry.isDirectory()) total += await folderSize(join(dir, entry.name));
  return total;
}

/** `language` is that of the descriptions. */
export async function engineStatuses(language = "en"): Promise<EngineStatus[]> {
  const only = forced();
  const state: EngineStateFile = only ? { version: 1, engines: Object.fromEntries([...only].map((id) => [id, { active: true, gradleHome: "user" }])) } : readState();
  // Engines share JDKs: each folder is measured once.
  const sizes = new Map<string, Promise<number>>();
  const sum = async (dirs: string[]) => {
    let total = 0;
    for (const dir of dirs) {
      if (!sizes.has(dir)) sizes.set(dir, folderSize(dir));
      total += await sizes.get(dir)!;
    }
    return total;
  };
  const out: EngineStatus[] = [];
  for (const engine of listEngines()) {
    const entry = entryOf(state, engine);
    const folders = entry ? foldersOf(engine, state) : { own: [], shared: [], sharedWith: [] };
    const downloaded = !!entry && hasToolchains(engine) && (entry.gradleHome === "user" || !!entry.prepared);
    const missing = uniqueNeeds(engine).filter((n) => !findToolchain(n.kind, n.version)).reduce((mb, n) => mb + toolchainMb(n.kind, n.version), 0);
    const homeMb = (CONFIG.homeMb as Record<string, number>)[engine.id] ?? 0;
    const home = entry?.gradleHome === "user" || !homeMb ? 0 : Math.max(0, homeMb * 1e6 - await sum([ownHome(engine.id)]));
    out.push({
      id: engine.id, name: engine.name, loader: engine.loader, minecraft: engine.minecraft,
      active: entry?.active ?? false,
      downloaded, downloadSize: downloaded ? 0 : missing * 1e6 + home,
      removable: !only && !!state.engines[engine.id] && builtin(engine),
      size: await sum(folders.own), sharedSize: await sum(folders.shared), sharedWith: folders.sharedWith,
      userGradleHome: entry?.gradleHome === "user",
      ...engineAbout(engine, language),
    });
  }
  return out;
}

/**
 * Removes what MCEdge downloaded for one engine and forgets it. Files something else needs stay, and so does the user's
 * Gradle home. Every folder is renamed first: when a program still uses one, all of them are put back and nothing is lost.
 */
export async function removeEngine(id: string): Promise<{ removed: string[]; freed: number; kept: string[] }> {
  const engine = engineOf(id);
  if (forced()) throw new UserError("error.engine.forced");
  const state = readState();
  if (!state.engines[id]) return { removed: [], freed: 0, kept: [] };
  if (state.engines[id].active) refuseLast(id);
  const { own, shared } = foldersOf(engine, state);
  let freed = 0;
  for (const dir of own) freed += await folderSize(dir);
  const moved: { from: string; to: string }[] = [];
  try {
    for (const from of own) {
      const to = join(toolchainsDir(), `${TRASH}${process.pid}-${Date.now()}-${basename(from)}`);
      await renameInto(from, to, 8);
      moved.push({ from, to });
    }
  } catch {
    for (const { from, to } of moved.reverse()) await renameInto(to, from);
    throw new UserError("error.engine.inUse", { engine: engine.name });
  }
  delete state.engines[id];
  // An engine folder the user added stays listed; only its "off" is remembered.
  if (!builtin(engine)) state.engines[id] = { active: false, gradleHome: "user" };
  writeState(state);
  emptyTrash();
  return { removed: moved.map((m) => basename(m.from)), freed, kept: shared.map((dir) => basename(dir)) };
}

/** Deletes removed folders, also those an earlier run could not finish; another running MCEdge may still put its own back. */
function emptyTrash(): void {
  for (const name of readdirSync(toolchainsDir())) {
    if (!name.startsWith(TRASH)) continue;
    const pid = Number(name.slice(TRASH.length).split("-")[0]);
    if (pid !== process.pid && processAlive(pid)) continue;
    try {
      rmSync(join(toolchainsDir(), name), { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // Tried again at the next removal.
    }
  }
}

/** The engines a project targets, active or not; the active ones when it names none. For checks, not for builds. */
export function targetEngines(named: readonly string[] | undefined): Engine[] {
  return named?.length ? listEngines().filter((e) => named.includes(e.id)) : activeEngines();
}
