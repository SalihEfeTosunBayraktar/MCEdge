import type { Patch } from "immer";
import type { ProjectSnapshot } from "./api.ts";

/** What changed from the snapshot the window holds (`base`, its `rev`) to the one the save produced (`rev`), as immer patches. */
export interface SnapshotPatch {
  base: number;
  rev: number;
  patches: Patch[];
}

/** The reply of a save over IPC: the changes, or the whole snapshot when the main process has none to compare with. */
export type SnapshotReply = { snapshot: ProjectSnapshot } | { patch: SnapshotPatch };

type Path = (string | number)[];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The immer patches that turn `prev` into `next`. Parts both sides share (the same object) are skipped without a look,
 * so a save that changed one element costs about the element's list; a freshly loaded snapshot is compared deeply.
 * Objects go key by key, arrays of the same length index by index, anything else is replaced as a whole.
 */
export function diffPatches(prev: unknown, next: unknown, path: Path = [], out: Patch[] = []): Patch[] {
  if (Object.is(prev, next)) return out;
  if (isObject(prev) && isObject(next)) {
    for (const key of Object.keys(prev)) if (!(key in next)) out.push({ op: "remove", path: [...path, key] });
    for (const key of Object.keys(next)) {
      if (key in prev) diffPatches(prev[key], next[key], [...path, key], out);
      else out.push({ op: "add", path: [...path, key], value: next[key] });
    }
  } else if (Array.isArray(prev) && Array.isArray(next) && prev.length === next.length) {
    next.forEach((item, index) => diffPatches(prev[index], item, [...path, index], out));
  } else {
    out.push({ op: "replace", path, value: next });
  }
  return out;
}
