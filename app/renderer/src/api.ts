import { applyPatches, enablePatches, setAutoFreeze, type Patch } from "immer";
import type { McedgeApi, ProjectSnapshot } from "../../shared/api.ts";
import type { SnapshotReply } from "../../shared/snapshotPatch.ts";

type IssuesChange = { dir: string; base: number; rev: number; patches: Patch[] };
declare global {
  interface Window {
    mcedge: McedgeApi;
    /** The preload's unwrapped calls (Q470): the replies of saves as patches. */
    mcedgeRaw: {
      call(name: string, ...args: unknown[]): Promise<unknown>;
      reload(dir: string): Promise<ProjectSnapshot>;
      onIssues(listener: (change: IssuesChange) => void): () => void;
    };
  }
}

enablePatches();
setAutoFreeze(false);

/** The saves whose reply is a SnapshotReply (the same list as app/preload/index.ts). */
const PATCHED = new Set(["saveElement", "saveModInfo", "saveTags", "saveVariables", "updateProblems", "saveFolders", "saveTextureFolders", "saveLocalization", "reloadProject", "importTextures", "writeTexture", "deleteTexture"]);

/**
 * The snapshot of each open project as this window holds it. Saves answer with patches that are applied here, so a new
 * snapshot shares every untouched object with the last one (the preload used to hand over a full copy each time, which no
 * memo or equality shortcut could recognise).
 */
const held = new Map<string, ProjectSnapshot>();

const isSnapshot = (value: unknown): value is ProjectSnapshot =>
  typeof value === "object" && value !== null && typeof (value as ProjectSnapshot).rev === "number" && typeof (value as ProjectSnapshot).dir === "string";

/** Remembers any snapshot a call returns, bare or inside an object (`{ snapshot }`, `{ kind, snapshot }`). */
function remember<T>(result: T): T {
  const found = isSnapshot(result) ? result : isSnapshot((result as { snapshot?: unknown } | null)?.snapshot) ? (result as { snapshot: ProjectSnapshot }).snapshot : undefined;
  if (found) {
    const { merged: _, ...plain } = found;
    held.set(found.dir, plain as ProjectSnapshot);
  }
  return result;
}

async function resolveReply(dir: string, reply: SnapshotReply): Promise<ProjectSnapshot> {
  if ("snapshot" in reply) return reply.snapshot;
  const base = held.get(dir);
  if (base?.rev !== reply.patch.base) return window.mcedgeRaw.reload(dir);
  return applyPatches(base, reply.patch.patches);
}

function build(): McedgeApi {
  const legacy = window.mcedge, raw = window.mcedgeRaw;
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(legacy)) {
    if (typeof value !== "function") { out[name] = value; continue; }
    if (name === "onIssues") {
      out[name] = (listener: (snapshot: ProjectSnapshot) => void) => raw.onIssues((change) => {
        const base = held.get(change.dir);
        // Not the revision the patch starts from (a save went in between): the next reply carries the problems anyway.
        if (base?.rev !== change.base) return;
        const next = applyPatches(base, change.patches);
        held.set(change.dir, next);
        listener(next);
      });
    } else if (PATCHED.has(name)) {
      out[name] = async (...args: unknown[]) => {
        const { merged, ...reply } = (await raw.call(name, ...args)) as SnapshotReply & { merged?: ProjectSnapshot["merged"] };
        const snapshot = remember(await resolveReply(args[0] as string, reply as SnapshotReply));
        return merged ? { ...snapshot, merged } : snapshot;
      };
    } else {
      out[name] = (...args: unknown[]) => {
        const result = (value as (...a: unknown[]) => unknown)(...args);
        return result instanceof Promise ? result.then(remember) : result;
      };
    }
  }
  return out as unknown as McedgeApi;
}

export const api: McedgeApi = build();
