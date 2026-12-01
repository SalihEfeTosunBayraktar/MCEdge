import { useCallback, useLayoutEffect, useState, type RefObject } from "react";
import { defaultRangeExtractor, useVirtualizer, type VirtualItem } from "@tanstack/react-virtual";
import PERFORMANCE from "../../../../config/performance.json" with { type: "json" };

/** Q285: a list with more rows than `minRows` draws only the rows in view plus `overscanRows` on each side (config/performance.json). */
export const { minRows: VIRTUAL_MIN_ROWS, overscanRows: VIRTUAL_OVERSCAN } = PERFORMANCE.virtualLists;

/** The nearest ancestor that scrolls vertically (the lists sit in different scrolling panes). */
function scrollParent(el: HTMLElement): HTMLElement {
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;
    if (overflow === "auto" || overflow === "scroll") return parent;
  }
  return document.documentElement;
}

export interface VirtualRows {
  /** false while the list is short: the caller draws every row and ignores the rest. */
  enabled: boolean;
  /** The rows to draw. */
  items: VirtualItem[];
  /** Heights of the spacers above the first and below the last drawn row. */
  before: number;
  after: number;
  /** Ref callback of a drawn row (it carries data-index); the row's real height replaces the estimate. */
  measure: (node: Element | null) => void;
  /** Scrolls the row into view (nothing moves when it is shown already). */
  scrollTo: (index: number) => void;
}

/**
 * Windowing of one list with @tanstack/react-virtual. `list` is the element that holds the rows (its top is where row 0
 * starts); the scrolling pane is `scroller`, or the nearest scrolling ancestor of `list`. Rows are sized by `estimate`
 * until drawn, then measured. `header` is the height of a sticky header the scrolled-to row must stay below.
 * `stripes` starts the drawn rows on an odd index (or at 0), so a table with a spacer row above them keeps its :nth-child
 * zebra stripes on the same rows while scrolling, and the same rows as the plain table.
 */
export function useVirtualRows({ count, list, scroller, estimate, header = 0, stripes = false, windowed }: {
  count: number;
  list: RefObject<HTMLElement | null>;
  scroller?: RefObject<HTMLElement | null>;
  estimate: number;
  header?: number;
  stripes?: boolean;
  /** Overrides the row count test: a grid decides by its cells, not by its rows. */
  windowed?: boolean;
}): VirtualRows {
  const enabled = windowed ?? count > VIRTUAL_MIN_ROWS;
  const [pane, setPane] = useState<{ el: HTMLElement | null; margin: number }>({ el: null, margin: 0 });
  // Where the rows start inside the scrolling pane's content; re-read after every render and when the pane resizes.
  const place = useCallback(() => {
    const rows = list.current;
    if (!rows) return;
    const el = scroller?.current ?? scrollParent(rows);
    const margin = rows === el ? 0 : Math.round(rows.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - el.clientTop);
    setPane((p) => (p.el === el && p.margin === margin ? p : { el, margin }));
  }, [list, scroller]);
  useLayoutEffect(() => {
    if (enabled) place();
  });
  useLayoutEffect(() => {
    if (!enabled || !pane.el) return;
    const resize = new ResizeObserver(place);
    resize.observe(pane.el);
    return () => resize.disconnect();
  }, [enabled, pane.el, place]);
  const virtual = useVirtualizer({
    count: enabled ? count : 0,
    enabled,
    getScrollElement: () => pane.el,
    estimateSize: () => estimate,
    overscan: VIRTUAL_OVERSCAN,
    scrollMargin: pane.margin,
    scrollPaddingStart: header,
    // The hidden test window can report no size before its first layout.
    initialRect: { width: 0, height: 900 },
    rangeExtractor: (range) => {
      const drawn = defaultRangeExtractor(range);
      return stripes && drawn.length && drawn[0] > 0 && drawn[0] % 2 === 0 ? [drawn[0] - 1, ...drawn] : drawn;
    },
  });
  const items = enabled ? virtual.getVirtualItems() : [];
  const last = items[items.length - 1];
  return {
    enabled,
    items,
    before: items.length ? items[0].start - pane.margin : 0,
    after: last ? virtual.getTotalSize() - (last.end - pane.margin) : 0,
    measure: virtual.measureElement,
    scrollTo: (index) => virtual.scrollToIndex(index, { align: "auto" }),
  };
}

/** How many columns fit a grid of `min`-wide cells with `gap` between them (the way CSS auto-fill counts them). */
export function useColumns(ref: RefObject<HTMLElement | null>, min: number, gap: number, active: boolean): number {
  const [columns, setColumns] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    const update = () => setColumns(Math.max(1, Math.floor((el.clientWidth + gap) / (min + gap))));
    update();
    const resize = new ResizeObserver(update);
    resize.observe(el);
    return () => resize.disconnect();
  }, [ref, min, gap, active]);
  return columns;
}
