import PERFORMANCE from "../../../config/performance.json" with { type: "json" };

/** Q379: the most editors kept open in the left menu (config/performance.json); past it the least recently used clean one closes. */
export const MAX_OPEN_EDITORS: number = PERFORMANCE.openEditors.max;

/**
 * The editors to close so no more than `max` stay open: the least recently used first. `recent` lists keys from the
 * least to the most recently shown (a key missing from it counts as older, in `tabs` order). The shown editor and a
 * dirty one (unsaved texture strokes or a draft) are never picked, so fewer than the excess may come back.
 */
export function editorsToClose(tabs: string[], recent: string[], active: string | undefined, isDirty: (key: string) => boolean, max = MAX_OPEN_EDITORS): { close: string[]; overCap: boolean } {
  const excess = tabs.length - max;
  if (excess <= 0) return { close: [], overCap: false };
  const rank = (key: string) => recent.indexOf(key);
  const oldest = tabs.map((key, i) => ({ key, i })).sort((a, b) => rank(a.key) - rank(b.key) || a.i - b.i);
  const close = oldest.filter(({ key }) => key !== active && !isDirty(key)).slice(0, excess).map(({ key }) => key);
  return { close, overCap: close.length < excess };
}
