import { forwardRef, useImperativeHandle, useRef } from "react";
import { useColumns, useVirtualRows, VIRTUAL_MIN_ROWS } from "../hooks/useVirtualRows.ts";

export interface VirtualGridHandle {
  /** Columns per row while the grid is windowed (1 otherwise: the browser lays the cells out). */
  columns: number;
  /** Whether only the rows in view are drawn. */
  windowed: boolean;
  /** Scrolls the cell into view so it is drawn. */
  scrollTo: (index: number) => void;
}

/**
 * A grid of equal cells (`auto-fill`, `min` px wide) that draws only the rows in view once it holds more than a few
 * dozen cells (Q285). Every cell is wrapped in `display: contents` with its index in `data-cell`, so keyboard code can
 * find it. A short grid is the plain CSS grid `className` describes.
 */
export const VirtualGrid = forwardRef<VirtualGridHandle, {
  children: React.ReactNode[];
  className: string;
  min: number;
  gap: number;
  /** Height of one row of cells, gap included. */
  rowHeight: number;
  /** The grid scrolls itself (it has its own height); otherwise the nearest scrolling ancestor does. */
  scrolls?: boolean;
} & Omit<React.HTMLAttributes<HTMLDivElement>, "children">>(function VirtualGrid({ children, className, min, gap, rowHeight, scrolls, ...rest }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const windowed = children.length > VIRTUAL_MIN_ROWS;
  const columns = useColumns(box, min, gap, windowed);
  const rowCount = Math.ceil(children.length / columns);
  const virtual = useVirtualRows({ count: windowed ? rowCount : 0, windowed, list: box, scroller: scrolls ? box : undefined, estimate: rowHeight });
  useImperativeHandle(ref, () => ({
    columns: windowed ? columns : 1,
    windowed,
    scrollTo: (index) => virtual.scrollTo(Math.floor(index / columns)),
  }));
  if (!windowed) return <div ref={box} className={className} {...rest}>{children.map((child, i) => <div key={i} className="vcell" data-cell={i}>{child}</div>)}</div>;
  return (
    <div ref={box} className={className} style={scrolls ? { display: "block" } : { display: "block", paddingTop: virtual.before, paddingBottom: virtual.after }} {...rest}>
      {/* A grid that scrolls itself sizes its spacers as elements: as padding they set a floor under its own height (border-box),
          so flex could not shrink it to its pop-up and its rows spilled out (Q362). */}
      {scrolls && <div aria-hidden="true" style={{ height: virtual.before }} />}
      {virtual.items.map((row) => (
        <div key={row.index} ref={virtual.measure} data-index={row.index} className="vrow"
          style={{ display: "grid", gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap, paddingBottom: gap }}>
          {children.slice(row.index * columns, (row.index + 1) * columns).map((child, i) => <div key={i} className="vcell" data-cell={row.index * columns + i}>{child}</div>)}
        </div>
      ))}
      {scrolls && <div aria-hidden="true" style={{ height: virtual.after }} />}
    </div>
  );
});
