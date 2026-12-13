import { useState } from "react";
import { ANY, CONTROLLER, MAX_SIDE, patternSize, readPattern, resizePattern, type LegendEntry, type StructurePattern } from "../../../../src/elements/structurePattern.ts";
import type { ProjectSnapshot } from "../../../shared/api.ts";
import { t } from "../strings.ts";
import { MiniBar } from "./ElementFields.tsx";
import { Icon } from "./Icon.tsx";
import { RegistryPicker } from "./RegistryPicker.tsx";

type Kind = "block" | typeof CONTROLLER | typeof ANY;
const kindOf = (block: string): Kind => (block === CONTROLLER || block === ANY ? block : "block");
/** Characters offered for a new legend entry, in order; the first one the legend lacks is used. */
const KEYS = "abcdefghijklmnopqrstuvwxyzABDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/**
 * Pattern of a multiblock structure (Q441): one layer at a time as a grid seen from above (north up), with a legend of
 * the characters it uses. A click on a cell paints the selected legend character; a space is any block.
 */
export function StructurePatternInput({ value, set, snapshot, minecraft }: {
  value: unknown;
  set: (value: StructurePattern) => void;
  snapshot: ProjectSnapshot;
  minecraft?: string;
}) {
  const pattern = readPattern(value);
  const { width, depth, height } = patternSize(pattern);
  const [layer, setLayer] = useState(0);
  const [brush, setBrush] = useState(pattern.legend[0]?.key ?? " ");
  const shown = Math.min(layer, Math.max(0, height - 1));
  const rows = pattern.layers[shown] ?? [];

  const resize = (w: number, d: number, h: number) => {
    const clamp = (n: number) => Math.max(1, Math.min(MAX_SIDE, Math.round(n) || 1));
    set(resizePattern(pattern, clamp(w), clamp(d), clamp(h)));
  };
  const paint = (x: number, z: number) => {
    const layers = pattern.layers.map((l, y) => (y !== shown ? l : l.map((row, r) => (r !== z ? row : row.slice(0, x) + brush + row.slice(x + 1)))));
    set({ ...pattern, layers });
  };
  const setLegend = (legend: LegendEntry[]) => set({ ...pattern, legend });
  const editEntry = (i: number, entry: LegendEntry) => setLegend(pattern.legend.map((e, j) => (j === i ? entry : e)));
  const addEntry = () => {
    const key = [...KEYS].find((k) => !pattern.legend.some((e) => e.key === k));
    if (key) setLegend([...pattern.legend, { key, block: "" }]);
  };

  return (
    <div className="spattern">
      <div className="spattern-size">
        {([["width", width, (n: number) => resize(n, depth, height)], ["depth", depth, (n: number) => resize(width, n, height)], ["height", height, (n: number) => resize(width, depth, n)]] as const)
          .map(([key, n, change]) => (
            <label key={key}>{t(`pattern.${key}`)}
              <input type="number" min={1} max={MAX_SIDE} value={n} onChange={(e) => change(Number(e.target.value))} />
            </label>
          ))}
      </div>
      <div className="spattern-layers" role="tablist" aria-label={t("pattern.layers")}>
        {pattern.layers.map((_, y) => (
          <button key={y} type="button" role="tab" aria-selected={y === shown} className={`mbtn ${y === shown ? "on" : ""}`} onClick={() => setLayer(y)}>
            {t("pattern.layer", { n: y + 1 })}
          </button>
        ))}
        <span className="fmeta">{t("pattern.view")}</span>
      </div>
      <div className="spattern-grid" style={{ gridTemplateColumns: `repeat(${width}, 24px)` }}>
        {rows.flatMap((row, z) => [...row.padEnd(width, " ")].map((ch, x) => (
          <button key={`${x},${z}`} type="button" className={`spattern-cell k-${kindOf(pattern.legend.find((e) => e.key === ch)?.block ?? (ch === " " ? ANY : ""))}`}
            title={t("pattern.cell", { x: x + 1, z: z + 1 })} onClick={() => paint(x, z)}>{ch === " " ? "" : ch}</button>
        )))}
      </div>
      <MiniBar actions={[{ icon: "plus", label: t("pattern.addKey"), onClick: addEntry }]} meta={t("pattern.brush", { key: brush === " " ? t("pattern.space") : brush })} />
      <div className="spattern-legend">
        <button type="button" className={`spattern-key ${brush === " " ? "on" : ""}`} onClick={() => setBrush(" ")} title={t("pattern.paint")}>&nbsp;</button>
        <span className="spattern-any">{t("pattern.kind.any")}</span>
        <span />
        {pattern.legend.map((entry, i) => {
          const kind = kindOf(entry.block);
          return [
            <button key={`k${i}`} type="button" className={`spattern-key ${brush === entry.key ? "on" : ""}`} onClick={() => setBrush(entry.key)} title={t("pattern.paint")}>{entry.key}</button>,
            <div key={`v${i}`} className="fpair">
              <select value={kind} aria-label={t("pattern.kind")} onChange={(e) => editEntry(i, { ...entry, block: e.target.value === "block" ? "" : e.target.value })}>
                {(["block", CONTROLLER, ANY] as const).map((k) => <option key={k} value={k}>{t(`pattern.kind.${k}`)}</option>)}
              </select>
              {kind === "block" && (
                <RegistryPicker kind="block" value={entry.block} allowTags snapshot={snapshot} minecraft={minecraft} onChange={(block) => editEntry(i, { ...entry, block })} />
              )}
            </div>,
            <button key={`d${i}`} type="button" className="mbtn danger" title={t("pattern.removeKey")} onClick={() => setLegend(pattern.legend.filter((_, j) => j !== i))}><Icon name="trash" size={12} /></button>,
          ];
        })}
      </div>
    </div>
  );
}
