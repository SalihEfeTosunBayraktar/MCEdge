/**
 * Secrets in app-state.json (publish tokens, CurseForge key, AI key) are sealed per OS user. Q341: on Windows with
 * DPAPI as "enc:dpapi:<base64>" (src/dpapi.ts, usable from plain node, so the CLI and MCP servers open it too);
 * "enc:v1:<base64>" is the older Electron safeStorage form, which only the app can open. This file only walks the
 * preferences through a vault, so it runs under plain node in tests.
 */
import { dpapiVault } from "./dpapi.ts";

export interface SecretVault {
  isAvailable(): boolean;
  encrypt(text: string): Uint8Array;
  decrypt(data: Uint8Array): string;
  /** Marks values this vault sealed; default "enc:v1:". */
  prefix?: string;
}

const V1 = "enc:v1:";
const prefixOf = (vault: SecretVault) => vault.prefix ?? V1;
const PREFIXES = [V1, "enc:dpapi:"];
const FLAT = ["curseforgeKey", "modrinthToken", "curseforgeToken"] as const;

export const isSealed = (value: unknown): value is string => typeof value === "string" && PREFIXES.some((p) => value.startsWith(p));

/** Opens one value with the first vault whose prefix matches; undefined when none can (sealed by safeStorage, another user, garbage). */
export function openSecret(value: string | undefined, vaults: SecretVault[]): string | undefined {
  if (!isSealed(value)) return value;
  const vault = vaults.find((v) => value.startsWith(prefixOf(v)));
  if (!vault) return undefined;
  try {
    if (!vault.isAvailable()) return undefined;
    return vault.decrypt(Buffer.from(value.slice(prefixOf(vault).length), "base64"));
  } catch {
    return undefined;
  }
}

/** A secret as a process without Electron can use it: DPAPI values are opened, safeStorage ones give undefined. */
export const plainSecret = (value: string | undefined): string | undefined => openSecret(value, [dpapiVault]);

type Prefs = object;
type Slot = [Record<string, unknown>, string];

function slots(preferences: Prefs | undefined): Slot[] {
  if (!preferences) return [];
  const prefs = preferences as Record<string, unknown>;
  const found: Slot[] = FLAT.map((key): Slot => [prefs, key]);
  if (prefs.ai && typeof prefs.ai === "object") found.push([prefs.ai as Record<string, unknown>, "apiKey"]);
  return found;
}

/** Seals every plain non-empty secret in place; returns whether anything changed. */
export function sealSecrets(prefs: Prefs | undefined, vault: SecretVault): boolean {
  if (!vault.isAvailable()) return false;
  let changed = false;
  for (const [holder, key] of slots(prefs)) {
    const value = holder[key];
    if (typeof value !== "string" || !value || isSealed(value)) continue;
    try {
      holder[key] = prefixOf(vault) + Buffer.from(vault.encrypt(value)).toString("base64");
      changed = true;
    } catch {
      // the store failed: the value stays plain rather than being lost
    }
  }
  return changed;
}

/** Opens every sealed secret in place; one that cannot be opened (another user or machine, garbage) is dropped. Returns the dropped keys. */
export function openSecrets(prefs: Prefs | undefined, vaults: SecretVault | SecretVault[]): string[] {
  const list = Array.isArray(vaults) ? vaults : [vaults];
  const dropped: string[] = [];
  for (const [holder, key] of slots(prefs)) {
    const value = holder[key];
    if (!isSealed(value)) continue;
    const opened = openSecret(value, list);
    if (opened === undefined) {
      delete holder[key];
      dropped.push(key);
    } else holder[key] = opened;
  }
  return dropped;
}
