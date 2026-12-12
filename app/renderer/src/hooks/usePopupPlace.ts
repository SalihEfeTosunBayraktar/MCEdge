import { useLayoutEffect, useState } from "react";

/**
 * Where a picker's pop-up goes when it opens over the whole window (through a portal, not inside a narrow side panel):
 * under the field, or above it when there is more room there, kept inside the window. Above the field it hangs from
 * `bottom`, so it stays against the field however tall its content turns out (a search with two hits is short, and a
 * `top` worked out from the full height would leave a gap). It follows the field when the window or any panel behind it
 * scrolls or resizes.
 */
export function usePopupPlace(open: boolean, field: React.RefObject<HTMLElement | null>, size: { width: number; height: number }): React.CSSProperties | undefined {
  const [place, setPlace] = useState<React.CSSProperties>();
  useLayoutEffect(() => {
    if (!open) return setPlace(undefined);
    const fit = () => {
      const rect = field.current?.getBoundingClientRect();
      if (!rect) return;
      const margin = 12;
      const width = Math.min(size.width, window.innerWidth - 2 * margin);
      const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
      const below = window.innerHeight - rect.bottom - margin;
      const above = rect.top - margin;
      const under = below >= Math.min(320, size.height) || below >= above;
      const maxHeight = Math.max(120, Math.min(size.height, under ? below : above));
      const next: React.CSSProperties = under ? { left, top: rect.bottom + 2, width, maxHeight } : { left, bottom: window.innerHeight - rect.top + 2, width, maxHeight };
      setPlace((was) => (was && JSON.stringify(was) === JSON.stringify(next) ? was : next));
    };
    fit();
    const observer = new ResizeObserver(fit);
    if (field.current) observer.observe(field.current);
    window.addEventListener("resize", fit);
    document.addEventListener("scroll", fit, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
      document.removeEventListener("scroll", fit, true);
    };
  }, [open, field, size.width, size.height]);
  return place;
}
