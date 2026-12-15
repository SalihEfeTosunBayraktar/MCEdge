import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { olderThan } from "../addons/manager.ts";
import { installedAddonsDir, loadBuiltinAddons, loadInstalledAddons, manifestProblem, withAddonFields } from "../elements/builtinAddons.ts";
import { addonInfo, projectAddonUses, type ProjectAddonDef, type ProjectAddonInfo } from "../elements/projectAddons.ts";
import { loadTypeRegistry, resetTypeRegistry, TYPES_DIR, typeRegistry } from "../elements/registry.ts";
import { ROOT } from "../paths.ts";
import { userDataDir } from "../userData.ts";
import { isProjectDir, loadProject } from "./storage.ts";

/**
 * The project add-on catalog (Q455, docs/addons.md "Catalog"): a JSON index of downloadable add-ons fetched from the URL
 * in config/project-addon-catalog.json (MCEDGE_PROJECT_ADDON_CATALOG replaces it, tests only) and cached in the user's
 * data. Install downloads an add-on's manifest, checks its SHA-256 against the catalog and puts it into
 * <userData>/project-addons/<id>/addon.json, the second source of loadProjectAddons(). Shared by the app's main process
 * and the MCP server; both pass the projects they have open, so removing an add-on one of them uses is refused.
 */

/** One add-on of the catalog index. */
export interface CatalogAddon {
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
  /** What it brings, one line each. */
  features: string[];
  /** Turkish texts. */
  tr?: { name?: string; description?: string; features?: string[] };
  /** Engine ids (loader and Minecraft version) it supports. */
  engines: string[];
  /** Oldest MCEdge it works with: ">=0.1.5". */
  mcedge?: string;
  /** The add-on's manifest (addon.json); https, or http on this computer only. */
  url: string;
  sha256: string;
}

/** An add-on as the catalog page and agents see it: from the catalog, built in, or installed. */
export interface CatalogListing {
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
  features: string[];
  engines: string[];
  mcedge?: string;
  /** Ships with MCEdge: nothing to install or remove. */
  builtin?: boolean;
  /** Installed version. */
  installed?: string;
  /** A newer version in the catalog. */
  update?: string;
  /** In the catalog index (an installed add-on the catalog dropped is not). */
  inCatalog: boolean;
  /** Needs a newer MCEdge. */
  tooOld?: boolean;
}

export interface CatalogState {
  /** Where the index comes from. */
  source: string;
  /** When the index was fetched (ISO), from the network or the cache. */
  fetchedAt?: string;
  /** Why the index could not be fetched (the cached copy, if any, is shown). */
  error?: string;
  /** Catalog entries that were left out, and why. */
  problems: string[];
  mcedge: string;
  addons: CatalogListing[];
}

const config = () => JSON.parse(readFileSync(join(ROOT, "config", "project-addon-catalog.json"), "utf8")) as { url: string; cacheMinutes: number };
export const catalogSource = (): string => process.env.MCEDGE_PROJECT_ADDON_CATALOG || config().url;
const cacheFile = () => join(userDataDir(), "project-addon-catalog.json");
const MAX_BYTES = 4 * 1024 * 1024;
const ID = /^[a-z][a-z0-9_]*$/;
const VERSION = /^\d+\.\d+\.\d+$/;

/** This MCEdge's version: set by the app and the bundled CLI (MCEDGE_VERSION), else the repository's package.json. */
export function mcedgeVersion(): string {
  if (process.env.MCEDGE_VERSION) return process.env.MCEDGE_VERSION;
  try {
    return (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }).version;
  } catch {
    return "0.0.0";
  }
}

/** https anywhere; plain http only on this computer (test servers), since the catalog carries the checksums. */
function checkedUrl(url: string): URL {
  const parsed = new URL(url);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) throw new Error(`only https addresses are allowed: ${url}`);
  return parsed;
}

async function download(url: string): Promise<Buffer> {
  const response = await fetch(checkedUrl(url), { redirect: "follow", signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`download failed (${response.status}): ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error(`${url} is larger than ${MAX_BYTES / 1024 / 1024} MB`);
  return bytes;
}

/** Entries that are complete and safe to use; the rest are problems. */
function parseIndex(text: string): { addons: CatalogAddon[]; problems: string[] } {
  const index = JSON.parse(text) as { format?: number; addons?: CatalogAddon[] };
  if (index.format !== 1 || !Array.isArray(index.addons)) throw new Error("not a catalog index (format 1 with an addons list)");
  const addons: CatalogAddon[] = [];
  const problems: string[] = [];
  for (const entry of index.addons) {
    const problem = !ID.test(entry?.id ?? "") ? "id must be snake_case"
      : !entry.name || !entry.author || !entry.description ? "name, author and description are required"
      : !VERSION.test(entry.version ?? "") ? "version must be x.y.z"
      : !Array.isArray(entry.engines) || !Array.isArray(entry.features) ? "engines and features must be lists"
      : !/^[0-9a-f]{64}$/.test(entry.sha256 ?? "") ? "sha256 must be 64 hex digits"
      : entry.mcedge !== undefined && !/^>=\s*\d+\.\d+\.\d+$/.test(entry.mcedge) ? "mcedge must read \">=x.y.z\""
      : !entry.url ? "url is required" : undefined;
    if (problem) problems.push(`catalog entry ${entry?.id ?? "?"}: ${problem}`);
    else if (addons.some((a) => a.id === entry.id)) problems.push(`catalog entry ${entry.id}: listed twice`);
    else addons.push(entry);
  }
  return { addons, problems };
}

/**
 * The catalog index: the cached copy while it is younger than cacheMinutes (and from the same source), else fetched.
 * A failed fetch falls back to the cache and says why.
 */
export async function loadCatalog(refresh = false): Promise<{ addons: CatalogAddon[]; problems: string[]; fetchedAt?: string; error?: string }> {
  const source = catalogSource();
  const cached = existsSync(cacheFile()) ? JSON.parse(readFileSync(cacheFile(), "utf8")) as { source: string; fetchedAt: string; text: string } : undefined;
  const usable = cached?.source === source ? cached : undefined;
  if (usable && !refresh && Date.now() - Date.parse(usable.fetchedAt) < config().cacheMinutes * 60_000) return { ...parseIndex(usable.text), fetchedAt: usable.fetchedAt };
  try {
    const text = (await download(source)).toString("utf8");
    const parsed = parseIndex(text);
    const fetchedAt = new Date().toISOString();
    mkdirSync(userDataDir(), { recursive: true });
    writeFileSync(cacheFile(), JSON.stringify({ source, fetchedAt, text }));
    return { ...parsed, fetchedAt };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return usable ? { ...parseIndex(usable.text), fetchedAt: usable.fetchedAt, error: message } : { addons: [], problems: [], error: message };
  }
}

const tooOld = (mcedge?: string) => !!mcedge && olderThan(mcedgeVersion(), mcedge.replace(/^>=\s*/, ""));
const newer = (a: string, b: string) => olderThan(b, a);

/** Built-in add-ons first, then the catalog's, then installed add-ons the catalog no longer lists. */
export async function catalogState(language = "en", refresh = false): Promise<CatalogState> {
  const catalog = await loadCatalog(refresh);
  const tr = language.startsWith("tr");
  const builtin = loadBuiltinAddons().addons;
  const installed = new Map(loadInstalledAddons().addons.map((a) => [a.id, a]));
  const fromManifest = (def: ProjectAddonDef, extra: Partial<CatalogListing>): CatalogListing => {
    const info = addonInfo(def, language);
    return { id: info.id, name: info.name, author: info.author, version: info.version, description: info.description, features: [], engines: info.engines, inCatalog: false, ...extra };
  };
  const listings: CatalogListing[] = builtin.map((def) => fromManifest(def, { builtin: true }));
  for (const entry of catalog.addons) {
    if (builtin.some((b) => b.id === entry.id)) continue;
    const have = installed.get(entry.id)?.version;
    listings.push({
      id: entry.id, name: (tr && entry.tr?.name) || entry.name, author: entry.author, version: entry.version,
      description: (tr && entry.tr?.description) || entry.description, features: (tr && entry.tr?.features) || entry.features,
      engines: entry.engines, mcedge: entry.mcedge, inCatalog: true, ...(tooOld(entry.mcedge) ? { tooOld: true } : {}),
      ...(have ? { installed: have, ...(newer(entry.version, have) ? { update: entry.version } : {}) } : {}),
    });
  }
  for (const def of installed.values()) if (!catalog.addons.some((e) => e.id === def.id)) listings.push(fromManifest(def, { installed: def.version }));
  return { source: catalogSource(), fetchedAt: catalog.fetchedAt, error: catalog.error, problems: catalog.problems, mcedge: mcedgeVersion(), addons: listings };
}

/**
 * Downloads the catalog's version of an add-on and installs it, replacing an installed one. Refused when the catalog does
 * not list it, a built-in add-on has its id, it needs a newer MCEdge, the download's SHA-256 differs from the catalog's,
 * or the manifest does not match the entry or does not fit this MCEdge's element types.
 */
export async function installCatalogAddon(id: string): Promise<ProjectAddonInfo> {
  if (loadBuiltinAddons().addons.some((a) => a.id === id)) throw new Error(`the ${id} add-on is built into MCEdge`);
  const { addons, error } = await loadCatalog(true);
  const entry = addons.find((a) => a.id === id);
  if (!entry) throw new Error(`no add-on "${id}" in the catalog${error ? ` (${error})` : ""}; see list_addon_catalog`);
  if (tooOld(entry.mcedge)) throw new Error(`the ${entry.name} add-on needs MCEdge ${entry.mcedge!.replace(/^>=\s*/, "")} or newer; this is ${mcedgeVersion()}`);
  const bytes = await download(entry.url);
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== entry.sha256) throw new Error(`refused: the download of ${entry.name} does not match the catalog's SHA-256 (expected ${entry.sha256}, got ${digest})`);
  const def = JSON.parse(bytes.toString("utf8")) as ProjectAddonDef;
  const problem = manifestProblem(def, id) ?? (def.version !== entry.version ? `version ${def.version} is not the catalog's ${entry.version}` : undefined)
    // v0 downloads are a manifest only: element types and procedure blocks need generator code (the reserved "layers").
    ?? (def.types?.length || def.blocks?.length ? "a catalog add-on cannot own element types or procedure blocks yet" : undefined)
    ?? withAddonFields(loadTypeRegistry(TYPES_DIR).types, [def]).problems[0];
  if (problem) throw new Error(`refused: the ${entry.name} manifest: ${problem}`);
  const folder = join(installedAddonsDir(), id);
  const next = `${folder}.next`;
  rmSync(next, { recursive: true, force: true });
  mkdirSync(next, { recursive: true });
  writeFileSync(join(next, "addon.json"), bytes);
  rmSync(folder, { recursive: true, force: true });
  renameSync(next, folder);
  resetTypeRegistry();
  return addonInfo(def);
}

/** Installs the catalog's newer version of an installed add-on. */
export async function updateCatalogAddon(id: string): Promise<ProjectAddonInfo> {
  const have = loadInstalledAddons().addons.find((a) => a.id === id);
  if (!have) throw new Error(`the ${id} add-on is not installed`);
  const entry = (await loadCatalog(true)).addons.find((a) => a.id === id);
  if (!entry || !newer(entry.version, have.version)) throw new Error(`${have.name} ${have.version} is up to date`);
  return installCatalogAddon(id);
}

/**
 * Removes an installed add-on. Refused while one of the open projects has it turned on or has elements that use it
 * (projectAddonUses, as turning it off in Workspace settings is refused while it is used).
 */
export function removeCatalogAddon(id: string, openProjects: readonly string[]): void {
  const def = loadInstalledAddons().addons.find((a) => a.id === id);
  if (!def) throw new Error(loadBuiltinAddons().addons.some((a) => a.id === id) ? `the ${id} add-on is built into MCEdge` : `the ${id} add-on is not installed`);
  const info = addonInfo(def);
  const registry = typeRegistry();
  const users: string[] = [];
  for (const dir of openProjects.filter(isProjectDir)) {
    const project = loadProject(dir);
    const uses = projectAddonUses(project.elements, (t) => registry.byId.get(t), [info]).map((u) => u.path);
    if ((project.mod.addons ?? []).includes(id) || uses.length) users.push(`${project.mod.name} (${uses.length ? uses.slice(0, 5).join(", ") : "turned on"})`);
  }
  if (users.length) throw new Error(`the ${info.name} add-on is used by open projects, so it stays installed: ${users.join("; ")}. Turn it off there first.`);
  rmSync(join(installedAddonsDir(), id), { recursive: true, force: true });
  resetTypeRegistry();
}
