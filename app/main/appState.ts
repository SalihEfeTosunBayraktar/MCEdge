import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { app, safeStorage } from "electron";
import { writeFileAtomic } from "../../src/fsAtomic.ts";
import { dpapiVault } from "../../src/dpapi.ts";
import { openSecrets, sealSecrets, type SecretVault } from "../../src/secrets.ts";
import type { Preferences, RecentProject } from "../shared/api.ts";

/**
 * Small per-user state of the app (not of a project), kept as JSON in the user data folder. A missing or
 * unreadable file means "nothing remembered yet".
 */
export interface AppState {
  /** Last export folder per project folder. */
  exportFolders: Record<string, string>;
  /** Language columns the Localization screen hides, per project folder. */
  hiddenLanguages?: Record<string, string[]>;
  /** Remembered view settings: the element list's view mode, the open editor tabs per project (KUYRUK 129, 130). */
  ui?: Record<string, unknown>;
  /** Unset until the user changes a preference for the first time. */
  preferences?: Preferences;
  /** Most recently opened first. */
  recent: RecentProject[];
}

const DEFAULTS: AppState = { exportFolders: {}, recent: [] };
const MAX_RECENT = 10;

const file = () => join(app.getPath("userData"), "app-state.json");

/** Legacy (Q324): values sealed by Electron safeStorage ("enc:v1:") are still opened here, and re-sealed with DPAPI on the next write. */
const legacyVault: SecretVault = {
  isAvailable: () => safeStorage.isEncryptionAvailable(),
  encrypt: (text) => safeStorage.encryptString(text),
  decrypt: (data) => safeStorage.decryptString(Buffer.from(data)),
};

function parseFile(path: string): Partial<AppState> | undefined {
  const parsed = JSON.parse(readFileSync(path, "utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not a JSON object");
  return parsed;
}

/** The file as stored; a corrupt or cut-short one falls back to app-state.json.bak (Q324), else to nothing remembered. */
function readStored(): Partial<AppState> {
  const path = file();
  const failures: string[] = [];
  for (const candidate of [path, `${path}.bak`]) {
    if (!existsSync(candidate)) continue;
    try {
      const parsed = parseFile(candidate);
      if (failures.length) console.warn(`app-state: ${failures.join("; ")}; restored from ${candidate}`);
      return parsed!;
    } catch (error) {
      failures.push(`${candidate} is unreadable (${(error as Error).message})`);
    }
  }
  if (failures.length) console.warn(`app-state: ${failures.join("; ")}; starting with defaults`);
  return {};
}

export function readAppState(): AppState {
  const stored = readStored();
  // Q341: secrets are sealed with Windows DPAPI ("enc:dpapi:", also readable by the CLI and MCP servers); plain elsewhere.
  const state = { ...structuredClone(DEFAULTS), ...stored } as AppState;
  const probe = structuredClone(state.preferences);
  const needsSeal = sealSecrets(probe, dpapiVault) || JSON.stringify(state.preferences ?? {}).includes('"enc:v1:');
  const dropped = openSecrets(state.preferences, [dpapiVault, legacyVault]);
  if (dropped.length) console.warn(`app-state: could not decrypt ${dropped.join(", ")}; enter them again in Preferences`);
  if (needsSeal && dpapiVault.isAvailable()) {
    try {
      writeState(state); // first read of plain (or safeStorage) secrets: seal them on disk
    } catch (error) {
      console.warn(`app-state: could not seal secrets (${(error as Error).message})`);
    }
  }
  return state;
}

function writeState(state: AppState): void {
  const out = structuredClone(state);
  sealSecrets(out.preferences, dpapiVault);
  writeFileAtomic(file(), JSON.stringify(out, null, 2) + "\n", { backup: true });
}

export function updateAppState(change: (state: AppState) => void): AppState {
  const state = readAppState();
  change(state);
  writeState(state);
  return state;
}

/** Moves a project to the top of the recent list, keeping the last ten. */
export function rememberProject(dir: string, name: string, kind?: "code"): void {
  updateAppState((state) => {
    const entry: RecentProject = { dir, name, openedAt: new Date().toISOString(), ...(kind ? { kind } : {}) };
    state.recent = [entry, ...state.recent.filter((r) => r.dir !== dir)].slice(0, MAX_RECENT);
  });
}

/** Unsaved texture drafts live in their own file: they hold pixel data, which does not belong in app-state.json. */
type DraftStore = Record<string, Record<string, string>>;
const draftFile = () => join(app.getPath("userData"), "texture-drafts.json");

function readDrafts(): DraftStore {
  try {
    return JSON.parse(readFileSync(draftFile(), "utf8"));
  } catch {
    return {};
  }
}

export const listDrafts = (dir: string): Record<string, string> => readDrafts()[dir] ?? {};

export function saveDraft(dir: string, path: string, text: string | undefined): void {
  const store = readDrafts();
  const mine = { ...store[dir] };
  if (text === undefined) delete mine[path];
  else mine[path] = text;
  if (Object.keys(mine).length) store[dir] = mine;
  else delete store[dir];
  writeFileAtomic(draftFile(), JSON.stringify(store));
}
