import { useEffect, useRef, useState } from "react";
import { TOAST_LINE, toastBox, toastLines, toastStyle } from "../../../../src/elements/toastLayout.ts";
import type { Element, ProjectSnapshot } from "../../../shared/api.ts";
import { t } from "../strings.ts";
import { drawPart, sheetTick, useSheet } from "./BubblePreview.tsx";
import { useTransitionTimeline } from "./TransitionTimeline.tsx";
import { useFontSource, useTextFont } from "../fonts/textFont.ts";

/**
 * Live preview of a toast element (Q289), drawn like the game's HUD renderer draws it (src/generator/toasts.ts, same
 * box rule from src/elements/toastLayout.ts): its corner of the screen in GUI pixels, the box with its background,
 * border, animated icon, title and text rows, and the shared show / hide timeline (Q228).
 */

const CANVAS = { width: 296, height: 200 };
const TICK_MS = 50;
/** Width of a string in GUI pixels: the game's font is about 6 pixels a character (5 and a space). */
const measure = (s: string) => s.length * 6;
const rgba = (argb: number) => `rgba(${(argb >>> 16) & 255},${(argb >>> 8) & 255},${argb & 255},${((argb >>> 24) & 255) / 255})`;
const hex = (rgb: number) => `#${(rgb & 0xffffff).toString(16).padStart(6, "0")}`;
const triple = (rgb: number): [number, number, number] => [(rgb >>> 16) & 255, (rgb >>> 8) & 255, rgb & 255];

export function ToastPreview({ snapshot, draft }: { snapshot: ProjectSnapshot; draft: Element }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [openedAt] = useState(() => performance.now());
  const style = toastStyle(draft);
  const lines = toastLines(style.text);
  // Q359: the title and text in the toast's font, measured by it as the game does.
  const font = useTextFont(useFontSource(snapshot), draft.font);
  const box = toastBox(style, style.title, lines, font ? font.width : measure);
  const timeline = useTransitionTimeline(style.timing, "toast");
  const { age, now } = timeline;
  const icon = useSheet(snapshot.dir, style.icon);

  useEffect(() => {
    const g = canvas.current?.getContext("2d");
    if (!g) return;
    const css = getComputedStyle(g.canvas);
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, CANVAS.width, CANVAS.height);
    g.fillStyle = css.getPropertyValue("--slot") || "#15100c";
    g.fillRect(0, 0, CANVAS.width, CANVAS.height);
    // The canvas is the toast's corner of the screen, zoomed so the box and its margin fit.
    const zoom = Math.min(2, (CANVAS.width - 16) / (box.width + style.margin), (CANVAS.height - 16) / (box.height + style.margin));
    const right = style.corner.endsWith("right"), bottom = style.corner.startsWith("bottom");
    const x = right ? CANVAS.width - (style.margin + box.width) * zoom : style.margin * zoom;
    const y = bottom ? CANVAS.height - (style.margin + box.height) * zoom : style.margin * zoom;
    // The transition, as the game plays it (shared rule): alpha, size about the middle and a slide (a fraction of the height, up).
    const { alpha, scale: size, offset } = timeline.state;
    const k = zoom * size;
    const left = x + (box.width * zoom) / 2 - (box.width * k) / 2;
    const top = y + (box.height * zoom) / 2 - (box.height * k) / 2 - offset * box.height * zoom;
    g.canvas.dataset.box = JSON.stringify({ ...box, x: (x / zoom), y: (y / zoom), zoom });
    g.canvas.dataset.state = JSON.stringify({ ...timeline.state, phase: timeline.phase });
    if (size <= 0 || alpha <= 0) return;
    g.globalAlpha = alpha;
    g.fillStyle = rgba(style.background);
    g.fillRect(left, top, box.width * k, box.height * k);
    g.strokeStyle = rgba(style.border);
    g.lineWidth = k;
    g.strokeRect(left + k / 2, top + k / 2, box.width * k - k, box.height * k - k);
    const clock = Math.floor(now / TICK_MS), since = age ?? (now - openedAt) / TICK_MS;
    if (icon && style.icon) drawPart(g, icon, sheetTick(icon, clock, since), 0, 0, icon.width, icon.frameHeight, left + box.iconX * k, top + box.iconY * k, style.iconSize * k, style.iconSize * k);
    g.font = `${Math.max(6, Math.round(10 * k))}px monospace`;
    g.textAlign = "left";
    g.textBaseline = "top";
    let row = box.textY;
    if (font) {
      for (const [text, color] of [...(style.title ? [[style.title, style.titleColor] as const] : []), ...lines.map((l) => [l, style.textColor] as const)]) {
        font.draw(g, text, left / k + box.textX, top / k + row, k, triple(color));
        row += TOAST_LINE;
      }
      g.globalAlpha = 1;
      return;
    }
    if (style.title) {
      g.fillStyle = hex(style.titleColor);
      g.fillText(style.title, left + box.textX * k, top + row * k);
      row += TOAST_LINE;
    }
    g.fillStyle = hex(style.textColor);
    for (const line of lines) {
      g.fillText(line, left + box.textX * k, top + row * k);
      row += TOAST_LINE;
    }
    g.globalAlpha = 1;
  });

  return (
    <aside className="formpreview bubblepreview" aria-label={t("preview.title")}>
      <div className="pvtitle">{t("preview.title")}</div>
      <canvas ref={canvas} className="pixel bubblecanvas" width={CANVAS.width} height={CANVAS.height} data-testid="toast-preview" data-style={JSON.stringify(style)} />
      <p className="fhelp">{t("toast.previewHint")}</p>
      {timeline.view}
    </aside>
  );
}
