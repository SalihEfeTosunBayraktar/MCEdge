import type { Preferences } from "../../shared/api.ts";

/**
 * Layout presets (Q429), defined once. The look of each is CSS (`:root[data-layout="..."]` in styles.css: row sizes, paddings);
 * what CSS cannot do is listed here and read by App.
 *  - default: the Workbench proportions.
 *  - compact: denser rows, controls and tiles (smaller --row-h, --tile-h, ...).
 *  - focus: choosing it closes the bottom and Agents panels; both still open on demand.
 */
export const LAYOUTS = {
  default: { closePanels: false },
  compact: { closePanels: false },
  focus: { closePanels: true },
} as const;

export type LayoutId = keyof typeof LAYOUTS;
export const LAYOUT_IDS = Object.keys(LAYOUTS) as LayoutId[];
export const layoutOf = (preferences?: Pick<Preferences, "layout">): LayoutId => preferences?.layout && preferences.layout in LAYOUTS ? preferences.layout : "default";
