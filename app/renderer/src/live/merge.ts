/**
 * Three-way merge of JSON values for live co-editing: `base` is what this editor last loaded or saved, `mine` its
 * current draft, `theirs` what is on disk now (written by an AI agent over MCP, or another program). Objects merge
 * key by key, recursively; arrays and scalars are whole values. A key only one side changed takes that side; a key
 * both sides changed to different values keeps mine (the user is editing it right now) and is reported.
 */
export interface MergeResult<T> {
  value: T;
  /** Paths both sides changed differently; mine was kept. */
  conflicts: string[];
  /** Paths taken from theirs. */
  taken: string[];
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** A key set to undefined equals a missing one: the file on disk never has it, so the editor's own save is no outside change (Q382). */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((x, i) => same(x, (b as unknown[])[i]));
  const keys = (v: object) => Object.keys(v).filter((k) => (v as Record<string, unknown>)[k] !== undefined);
  const ka = keys(a as object), kb = keys(b as object);
  return ka.length === kb.length && ka.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

export function merge3<T>(base: T, mine: T, theirs: T, path = ""): MergeResult<T> {
  if (same(mine, theirs)) return { value: mine, conflicts: [], taken: [] };
  if (same(mine, base)) return { value: theirs, conflicts: [], taken: [path || "."] };
  if (same(theirs, base)) return { value: mine, conflicts: [], taken: [] };
  if (isObject(base) && isObject(mine) && isObject(theirs)) {
    const out: Record<string, unknown> = {};
    const conflicts: string[] = [];
    const taken: string[] = [];
    for (const key of new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)])) {
      const r = merge3(base[key], mine[key], theirs[key], path ? `${path}.${key}` : key);
      if (r.value !== undefined) out[key] = r.value;
      conflicts.push(...r.conflicts);
      taken.push(...r.taken);
    }
    return { value: out as T, conflicts, taken };
  }
  return { value: mine, conflicts: [path || "."], taken: [] };
}

/**
 * Three-way merge of a list whose items have a key (variables by name, tags by type and id): items merge as objects
 * by key, so an item only one side added, removed or changed takes that side. The order is mine, then theirs' new
 * items. A key that repeats (two new rows not named yet) is told apart by its position among its namesakes.
 */
export function mergeKeyed<T>(base: T[], mine: T[], theirs: T[], keyOf: (item: T) => string): MergeResult<T[]> {
  const keys = (list: T[]) => {
    const seen = new Map<string, number>();
    return list.map((item) => {
      const key = keyOf(item);
      const n = seen.get(key) ?? 0;
      seen.set(key, n + 1);
      return `${key}#${n}`;
    });
  };
  const byKey = (list: T[]) => {
    const k = keys(list);
    return Object.fromEntries(list.map((item, i) => [k[i], item])) as Record<string, T>;
  };
  const result = merge3(byKey(base), byKey(mine), byKey(theirs));
  const order = [...new Set([...keys(mine), ...keys(theirs)])].filter((k) => k in result.value);
  return { value: order.map((k) => result.value[k]), conflicts: result.conflicts, taken: result.taken };
}
