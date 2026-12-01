import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

export interface PageTab {
  id: string;
  title: string;
  /** Problems on the page. */
  count?: number;
}

/**
 * Scrolls `root` (and nothing above it: `scrollIntoView` would also move the clipped parents of the app) so `el` sits at the
 * top, or in the middle, of it.
 */
export function scrollWithin(root: HTMLElement, el: HTMLElement, where: "start" | "center" = "start"): void {
  const rect = el.getBoundingClientRect();
  const view = root.getBoundingClientRect();
  const delta = where === "start" ? rect.top - view.top : rect.top + rect.height / 2 - (view.top + view.height / 2);
  root.scrollTop += delta;
}

/**
 * The page index of an element editor (Q352 phase 4): the pages of a type are sections of one scroll and this list jumps to
 * them. It follows the scroll (the page at the top of the view is marked) and stays at the left of the form; where the form
 * is narrow it becomes a row above it (styles.css). `onJump` mounts the page first (sections mount lazily), then the view
 * scrolls to its heading.
 */
export function PageIndex({ pages, initial, label, scroller, onJump, onActive }: {
  pages: PageTab[];
  /** The page shown when the editor opens: the last one shown for the type, or the first. */
  initial: string;
  label: string;
  /** The scrolling element that holds the page sections (`.pgsec`, `data-page`). */
  scroller: RefObject<HTMLElement | null>;
  onJump: (id: string) => void;
  onActive: (id: string) => void;
}) {
  const [active, setActive] = useState(initial);
  const shown = useRef(initial);
  const latest = useRef({ onActive });
  latest.current = { onActive };
  /** The page a click jumped to: it stays marked while the view cannot scroll it to the top (the last, short page). */
  const jumped = useRef<string | undefined>(undefined);
  const show = (id: string) => {
    if (shown.current === id) return;
    shown.current = id;
    setActive(id);
    latest.current.onActive(id);
  };
  const section = (id: string) => scroller.current?.querySelector<HTMLElement>(`.pgsec[data-page="${CSS.escape(id)}"]`);

  // A remembered page other than the first is brought to the top before the first paint.
  useLayoutEffect(() => {
    const target = section(initial);
    if (initial !== pages[0]?.id && target && scroller.current) scrollWithin(scroller.current, target);
    // Runs once, when the editor opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    let frame = 0;
    const follow = () => {
      frame = 0;
      const sections = [...root.querySelectorAll<HTMLElement>(".pgsec")];
      if (!sections.length) return;
      const top = root.getBoundingClientRect().top;
      let id = sections[0].dataset.page!;
      for (const s of sections) {
        if (s.getBoundingClientRect().top - top > 48) break;
        id = s.dataset.page!;
      }
      const atEnd = root.scrollTop + root.clientHeight >= root.scrollHeight - 2;
      if (atEnd) id = jumped.current ?? sections[sections.length - 1].dataset.page!;
      else jumped.current = undefined;
      show(id);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(follow); };
    root.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      root.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
    // The refs and the setter are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const go = (id: string) => {
    jumped.current = id;
    show(id);
    onJump(id);
    const target = section(id);
    if (target && scroller.current) scrollWithin(scroller.current, target);
  };
  return (
    <nav className="pageindex" aria-label={label}>
      {pages.map((p) => (
        <button key={p.id} type="button" className={`pgi${p.id === active ? " on" : ""}`} data-page={p.id} aria-current={p.id === active ? "location" : undefined} onClick={() => go(p.id)}>
          <span className="pgit">{p.title}</span>{!!p.count && <span className="pcount">{p.count}</span>}
        </button>
      ))}
    </nav>
  );
}
