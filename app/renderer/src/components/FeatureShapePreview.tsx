import { useEffect, useRef, useState } from "react";
import { blob, crater, craterEnd, outline, reach, shapeSettings, spike } from "../../../../src/elements/featureShape.ts";
import type { Element } from "../../../shared/api.ts";
import { t } from "../strings.ts";

/**
 * A terrain shape cut through the middle (Q522), with the curves the game generates it by (src/elements/featureShape.ts):
 * one of the sizes the settings allow, another one on request. A player stands beside it for scale.
 */
const CANVAS = { width: 296, height: 280 };
const COLOURS = { ground: "#7a5534", top: "#5d9b3a", shape: "#8b8b93", rim: "#a08a72", floor: "#5b4a3c", player: "#d9b38c" };

/** Same numbers for the same seed. */
function numbers(seed: number) {
  let s = (seed * 0x9e3779b1) | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let v = Math.imul(s ^ (s >>> 15), 1 | s);
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v;
    return ((v ^ (v >>> 14)) >>> 0) / 2 ** 32;
  };
}

export function FeatureShapePreview({ draft }: { draft: Element }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [seed, setSeed] = useState(1);
  const s = shapeSettings(draft);

  useEffect(() => {
    const g = canvas.current?.getContext("2d");
    if (!g || !s) return;
    const random = numbers(seed);
    const radius = s.radius[0] + random() * (s.radius[1] - s.radius[0]);
    const height = Math.round(s.height[0] + random() * (s.height[1] - s.height[0]));
    const phases = [random(), random(), random()].map((v) => v * Math.PI * 2);
    const size = radius / s.radius[1], depth = Math.max(1, s.depth * size), half = Math.max(0.5, radius * s.flat);
    const middle = s.where === "underground" ? -half - 3 : 0.5 + half * (1 - 2 * s.sink);
    // Blocks beside the middle, and the shape's blocks of a column (from, to); the ground's top block is 0.
    const wide = Math.ceil(reach(s)) + 4;
    const columns = new Map<number, { ground: number; from: number; to: number; colour: string }>();
    for (let x = -wide; x <= wide; x++) {
      const d = Math.abs(x) / outline(x < 0 ? Math.PI : 0, s.rough, phases);
      const column = { ground: 0, from: 1, to: 0, colour: COLOURS.shape };
      if (s.kind === "crater" && d < craterEnd(radius)) {
        column.ground = Math.round(crater(d, radius, depth, s.rim * size));
        if (column.ground > 0 && s.rimBlock) Object.assign(column, { from: 0, to: column.ground, colour: COLOURS.rim });
        if (d <= radius && column.ground <= 0 && s.floorBlock) Object.assign(column, { from: column.ground, to: column.ground, colour: COLOURS.floor });
      } else if (s.kind === "spike" && d <= radius) column.to = Math.round(spike(d, radius, height, s.pointed, random()));
      else if (s.kind === "blob" && d <= radius) {
        const thick = blob(d, radius, half);
        Object.assign(column, { from: Math.ceil(middle - thick), to: Math.floor(middle + thick) });
      }
      columns.set(x, column);
    }
    if (s.kind === "scatter") for (let i = 0; i < s.pieces; i++) {
      const x = Math.round(Math.cos(random() * Math.PI * 2) * Math.sqrt(random()) * radius);
      const column = columns.get(x)!;
      column.to = Math.max(column.to, Math.round(s.height[0] + random() * (s.height[1] - s.height[0])));
    }
    const all = [...columns.values()];
    const high = Math.max(4, ...all.map((c) => Math.max(c.ground, c.to))) + 2;
    const low = Math.min(-3, ...all.map((c) => Math.min(c.ground, c.from))) - 3;
    const px = Math.min(CANVAS.width / (2 * wide + 1), CANVAS.height / (high - low + 1), 14);
    const left = (x: number) => CANVAS.width / 2 + (x - 0.5) * px, top = (y: number) => CANVAS.height - (y - low + 1) * px;
    const fill = (x: number, from: number, to: number, colour: string) => {
      if (to < from) return;
      g.fillStyle = colour;
      const x0 = Math.round(left(x)), y0 = Math.round(top(to));
      g.fillRect(x0, y0, Math.round(left(x + 1)) - x0, Math.round(top(from - 1)) - y0);
    };
    g.fillStyle = getComputedStyle(g.canvas).getPropertyValue("--slot") || "#15100c";
    g.fillRect(0, 0, CANVAS.width, CANVAS.height);
    const edge = Math.ceil(CANVAS.width / px / 2);
    for (let x = -edge; x <= edge; x++) {
      const c = columns.get(x) ?? { ground: 0, from: 1, to: 0, colour: "" };
      fill(x, low, c.ground - 1, COLOURS.ground);
      fill(x, c.ground, c.ground, COLOURS.top);
      fill(x, c.from, c.to, c.colour);
    }
    fill(-wide + 1, 1, 2, COLOURS.player);
    g.canvas.dataset.shape = JSON.stringify({ kind: s.kind, radius, low: Math.min(...all.map((c) => c.ground)), high: Math.max(...all.map((c) => Math.max(c.ground, c.to))) });
  });

  if (!s) return null;
  return (
    <aside className="formpreview bubblepreview" aria-label={t("preview.title")}>
      <div className="pvtitle">{t("preview.title")}</div>
      <canvas ref={canvas} className="pixel bubblecanvas" width={CANVAS.width} height={CANVAS.height} data-testid="shape-preview" />
      <p className="fhelp">{t("shape.previewHint")}</p>
      <button type="button" className="abtn" data-testid="shape-another" onClick={() => setSeed(seed + 1)}>{t("shape.another")}</button>
    </aside>
  );
}
