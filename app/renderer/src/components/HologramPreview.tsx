import { useEffect, useRef, useState } from "react";
import { bubbleColor } from "../../../../src/elements/bubbleLayout.ts";
import { HOLOGRAM_PIXEL_BLOCKS, hologramLayout } from "../../../../src/elements/hologramLayout.ts";
import type { Element, ProjectSnapshot } from "../../../shared/api.ts";
import { api } from "../api.ts";
import { loadPreviewTexture } from "../textures/animatedTexture.ts";
import { t } from "../strings.ts";
import { drawPart, sheetOf, sheetTick, type Sheet } from "./BubblePreview.tsx";
import { useTransitionTimeline } from "./TransitionTimeline.tsx";
import { useFontSource, useTextFont } from "../fonts/textFont.ts";

/**
 * Live preview of a hologram element (Q288), drawn like the game's renderer draws it (src/generator/holograms.ts, same
 * layout from src/elements/hologramLayout.ts): the lines over a block, or over a player's head, seen from the front,
 * with its text colour, shadow and dim background, animated icons on the game clock and item icons, and the shared
 * show / hide timeline (Q228).
 */

const CANVAS = { width: 296, height: 280 };
/** Hologram pixels of one block. */
const BLOCK = 1 / HOLOGRAM_PIXEL_BLOCKS;
const TICK_MS = 50;

/** Sheets of the icon images, by project path. */
function useSheets(dir: string, paths: string[]): Map<string, Sheet> {
  const [sheets, setSheets] = useState(new Map<string, Sheet>());
  const key = paths.join("|");
  useEffect(() => {
    let alive = true;
    Promise.all(paths.map((path) => loadPreviewTexture(dir, path).then(({ image, mcmeta }) => [path, sheetOf(image, mcmeta)] as const, () => undefined)))
      .then((loaded) => alive && setSheets(new Map(loaded.filter((e): e is readonly [string, Sheet] => e !== undefined))));
    return () => void (alive = false);
  }, [dir, key]);
  return sheets;
}

/** Icons of vanilla items, by id (the game draws the item's model; the preview shows its inventory icon). */
function useItemIcons(ids: string[]): Map<string, HTMLImageElement> {
  const [icons, setIcons] = useState(new Map<string, HTMLImageElement>());
  const key = ids.join("|");
  useEffect(() => {
    let alive = true;
    if (!ids.length) return void setIcons(new Map());
    api.vanillaIcons("item", ids).then((found) => {
      const next = new Map<string, HTMLImageElement>();
      let waiting = 0;
      for (const [id, url] of Object.entries(found)) {
        if (!url) continue;
        const image = new Image();
        waiting++;
        image.onload = image.onerror = () => {
          if (image.naturalWidth) next.set(id, image);
          if (--waiting === 0 && alive) setIcons(next);
        };
        image.src = url;
      }
      if (!waiting && alive) setIcons(next);
    }, () => {});
    return () => void (alive = false);
  }, [key]);
  return icons;
}

/** A grass block placeholder, `size` pixels square. */
function drawBlock(g: CanvasRenderingContext2D, x: number, y: number, size: number) {
  g.fillStyle = "#7a5534";
  g.fillRect(x, y, size, size);
  g.fillStyle = "#5d9b3a";
  g.fillRect(x, y, size, size * 0.25);
  g.strokeStyle = "rgba(0,0,0,.35)";
  g.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
}

/** A player head placeholder, `size` pixels square. */
function drawHead(g: CanvasRenderingContext2D, x: number, y: number, size: number) {
  g.fillStyle = "#c99d7a";
  g.fillRect(x, y, size, size);
  g.fillStyle = "#3b2a1a";
  g.fillRect(x, y, size, size * 0.25);
  g.fillStyle = "#3d3dad";
  g.fillRect(x + size * 0.25, y + size * 0.5, size / 8, size / 8);
  g.fillRect(x + size * 0.625, y + size * 0.5, size / 8, size / 8);
}

export function HologramPreview({ snapshot, draft }: { snapshot: ProjectSnapshot; draft: Element }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [onEntity, setOnEntity] = useState(false);
  const [openedAt] = useState(() => performance.now());
  const layout = hologramLayout(draft);
  // Q359: the text lines in the hologram's font.
  const font = useTextFont(useFontSource(snapshot), draft.font);
  const timeline = useTransitionTimeline(layout.timing, "hologram");
  const { age, now } = timeline;
  const icons = useSheets(snapshot.dir, [...new Set(layout.lines.filter((l) => l.kind === "icon" && l.icon).map((l) => l.icon))]);
  const items = useItemIcons([...new Set(layout.lines.filter((l) => l.kind === "item").map((l) => l.item))]);

  useEffect(() => {
    const g = canvas.current?.getContext("2d");
    if (!g) return;
    const css = getComputedStyle(g.canvas);
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, CANVAS.width, CANVAS.height);
    g.fillStyle = css.getPropertyValue("--slot") || "#15100c";
    g.fillRect(0, 0, CANVAS.width, CANVAS.height);
    // Fit the scene: the block (or head), the lift and the lines, at a whole zoom where possible.
    const base = onEntity ? BLOCK / 2 : BLOCK;
    const lift = layout.offset * BLOCK;
    const sceneHeight = base * 1.2 + Math.max(0, lift) + layout.height * layout.scale + 8;
    const widest = Math.max(BLOCK, ...layout.lines.map((l) => (l.kind === "text" ? l.text.length * 6 : l.height))) * layout.scale;
    const zoom = Math.min(3, CANVAS.width / (widest + 16), CANVAS.height / sceneHeight);
    const baseTop = CANVAS.height - base * 1.1 * zoom;
    const cx = CANVAS.width / 2;
    (onEntity ? drawHead : drawBlock)(g, cx - (base * zoom) / 2, baseTop, base * zoom);
    // The transition, as the game plays it (shared rule): alpha, size and a slide as a fraction of the height.
    const { alpha, scale: size, offset } = timeline.state;
    const k = zoom * layout.scale * size;
    const bottom = baseTop - lift * zoom - offset * layout.height * layout.scale * zoom;
    const top = bottom - layout.height * k;
    g.canvas.dataset.boxes = JSON.stringify({ top, bottom, baseTop, liftBlocks: (baseTop - bottom - offset * layout.height * layout.scale * zoom) / zoom / BLOCK });
    g.canvas.dataset.state = JSON.stringify({ ...timeline.state, phase: timeline.phase });
    if (size <= 0) return;
    g.globalAlpha = alpha;
    const clock = Math.floor(now / TICK_MS), since = age ?? (now - openedAt) / TICK_MS;
    const colour = `#${bubbleColor(draft.textColor).toString(16).padStart(6, "0")}`;
    for (const line of layout.lines) {
      const y = top + line.top * k;
      if (line.kind === "text") {
        if (!line.text) continue;
        g.font = `${Math.max(6, Math.round(8 * k))}px monospace`;
        g.textAlign = "center";
        g.textBaseline = "top";
        const width = font ? font.width(line.text) * k : g.measureText(line.text).width;
        if (draft.textBackground !== false) {
          g.fillStyle = "rgba(0,0,0,.25)";
          g.fillRect(cx - width / 2 - k, y, width + 2 * k, 10 * k);
        }
        if (font) {
          const rgb = bubbleColor(draft.textColor);
          if (draft.textShadow === true) font.draw(g, line.text, (cx - width / 2) / k + 1, y / k + 2, k, [0x3f, 0x3f, 0x3f]);
          font.draw(g, line.text, (cx - width / 2) / k, y / k + 1, k, [(rgb >>> 16) & 255, (rgb >>> 8) & 255, rgb & 255]);
          continue;
        }
        if (draft.textShadow === true) {
          g.fillStyle = "#3f3f3f";
          g.fillText(line.text, cx + k, y + 2 * k);
        }
        g.fillStyle = colour;
        g.fillText(line.text, cx, y + k);
      } else if (line.kind === "icon") {
        const sheet = icons.get(line.icon);
        if (sheet) drawPart(g, sheet, sheetTick(sheet, clock, since), 0, 0, sheet.width, sheet.frameHeight, cx - (line.height / 2) * k, y, line.height * k, line.height * k);
      } else if (alpha > 0.5) {
        // Items do not fade in the game: they show while the hologram is more than half visible.
        const icon = items.get(line.item);
        const s = line.height * k;
        if (icon) g.drawImage(icon, cx - s / 2, y, s, s);
        else {
          g.strokeStyle = colour;
          g.strokeRect(cx - s / 2 + 0.5, y + 0.5, s - 1, s - 1);
          g.font = `${Math.max(6, Math.round(s / 4))}px monospace`;
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.fillStyle = colour;
          g.fillText(line.item.replace(/^.*:/, "").slice(0, 6), cx, y + s / 2);
        }
      }
    }
    g.globalAlpha = 1;
  });

  return (
    <aside className="formpreview bubblepreview" aria-label={t("preview.title")}>
      <div className="pvtitle">{t("preview.title")}</div>
      <canvas ref={canvas} className="pixel bubblecanvas" width={CANVAS.width} height={CANVAS.height} data-testid="hologram-preview" data-layout={JSON.stringify(layout)} />
      <p className="fhelp">{t("hologram.previewHint")}</p>
      <label className="check"><input type="checkbox" data-testid="hologram-on-entity" checked={onEntity} onChange={(e) => setOnEntity(e.target.checked)} />{t("hologram.onEntity")}</label>
      {timeline.view}
    </aside>
  );
}
