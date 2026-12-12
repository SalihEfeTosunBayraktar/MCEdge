import { useRef } from "react";
import type { Element, ProjectSnapshot } from "../../../shared/api.ts";
import { elementName } from "../model.ts";

/** Snapshot parts a form row cannot read: they change with every save and would re-render every row (Q335). */
const NOT_READ = new Set(["rev", "issues", "ignoredIssues", "merged", "needsMigration"]);

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => k in y && same(x[k], y[k]));
}

/**
 * Whether two snapshots look the same to the field rows. The edited element itself counts by id and shown name only
 * (a picker of its own type lists it): its fields are the form's draft, which rows get as their value.
 */
export function sameForRows(a: ProjectSnapshot, b: ProjectSnapshot, edited: { typeId: string; id: string }): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (NOT_READ.has(key)) continue;
    if (key !== "project") {
      if (!same((a as unknown as Record<string, unknown>)[key], (b as unknown as Record<string, unknown>)[key])) return false;
      continue;
    }
    if (!same({ ...a.project, elements: 0 }, { ...b.project, elements: 0 })) return false;
    const typeIds = new Set([...Object.keys(a.project.elements), ...Object.keys(b.project.elements)]);
    for (const typeId of typeIds) {
      const x = a.project.elements[typeId] ?? [], y = b.project.elements[typeId] ?? [];
      if (typeId !== edited.typeId) {
        if (!same(x, y)) return false;
        continue;
      }
      const label = (e: Element) => (e.id === edited.id ? [e.id, elementName(typeId, e)] : e);
      if (x.length !== y.length || !x.every((e, i) => same(label(e), label(y[i])))) return false;
    }
  }
  return true;
}

/** The snapshot as the form rows see it: the same object until something they read changes. */
export function useRowSnapshot(snapshot: ProjectSnapshot, edited: { typeId: string; id: string }): ProjectSnapshot {
  const kept = useRef(snapshot);
  if (kept.current !== snapshot && !sameForRows(kept.current, snapshot, edited)) kept.current = snapshot;
  return kept.current;
}
