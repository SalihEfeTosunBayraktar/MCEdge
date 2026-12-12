/**
 * Toast elements (Q289): a small notification in a corner of the screen with a title, text lines and an icon, shown to
 * players by a procedure. Sizes are GUI pixels. The box rule below is repeated by the Java renderer
 * (src/generator/toasts.ts, <Mod>ToastRender.box) and drawn by the editor preview, so both place everything the same way:
 * the icon on the left, the title and the text lines beside it, both centred in the box's height, the box at least
 * `width` wide and wider when a line needs it.
 *
 * Text passed by the "Show toast" block fills the designed title or text (fillToastText).
 */

import { bubbleColor } from "./bubbleLayout.ts";
import { timingOf, type Timing } from "./transitions.ts";

/** Padding inside the box, and between the icon and the text. */
export const TOAST_PAD = 6;
/** Height of a text row (the font's 9 plus one). */
export const TOAST_LINE = 10;
/** Pixels between two toasts in the same corner. */
export const TOAST_GAP = 2;

export type ToastCorner = "top_left" | "top_right" | "bottom_left" | "bottom_right";
export const TOAST_CORNERS: readonly ToastCorner[] = ["top_left", "top_right", "bottom_left", "bottom_right"];

export interface ToastStyle {
  title: string;
  text: string;
  /** Project texture path of the icon, "" none. */
  icon: string;
  iconSize: number;
  /** Least width of the box. */
  width: number;
  corner: ToastCorner;
  /** Distance from the screen's edges. */
  margin: number;
  /** RGB. */
  titleColor: number;
  textColor: number;
  /** ARGB. */
  background: number;
  border: number;
  /** Show / hide timing (Q228); `active` is how long it stays (`duration`). */
  timing: Timing;
  sound: string;
}

export interface ToastBox {
  width: number;
  height: number;
  iconX: number;
  iconY: number;
  textX: number;
  /** Top of the first text row (the title when there is one). */
  textY: number;
}

type Values = object;
const raw = (o: Values, key: string): unknown => (o as Record<string, unknown>)[key];
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
function number(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  return Math.round(clamp(Number.isFinite(n) && value !== "" && value !== null ? n : fallback, min, max));
}
const text = (value: unknown) => (typeof value === "string" ? value : "");

/** The look of a toast element; out of range values are clamped, an unknown corner is the top right. */
export function toastStyle(toast: Values): ToastStyle {
  const corner = raw(toast, "corner");
  const opacity = number(raw(toast, "backgroundOpacity"), 90, 0, 100);
  return {
    title: text(raw(toast, "title")),
    text: text(raw(toast, "text")),
    icon: text(raw(toast, "icon")),
    iconSize: number(raw(toast, "iconSize"), 16, 8, 64),
    width: number(raw(toast, "width"), 160, 40, 400),
    corner: TOAST_CORNERS.includes(corner as ToastCorner) ? (corner as ToastCorner) : "top_right",
    margin: number(raw(toast, "margin"), 4, 0, 64),
    titleColor: bubbleColor(raw(toast, "titleColor") ?? "#ffff55"),
    textColor: bubbleColor(raw(toast, "textColor")),
    background: ((Math.round((opacity * 255) / 100) << 24) | bubbleColor(raw(toast, "backgroundColor") ?? "#101018")) >>> 0,
    border: (0xff000000 | bubbleColor(raw(toast, "borderColor") ?? "#5a5a8c")) >>> 0,
    timing: timingOf(toast, "duration", { appear: { effects: ["fade", "slide_down"], ticks: 8, easing: "ease_out" }, disappear: { effects: ["fade"], ticks: 10, easing: "ease_out" } }),
    sound: text(raw(toast, "sound")),
  };
}

/**
 * The text a toast shows: `passed` (from the block) fills `{placeholder}` in the designed text, or replaces the designed
 * text when it has none; an empty `passed` keeps the designed text (an unfilled placeholder shows nothing).
 */
export function fillToastText(designed: string, passed: string, placeholder: string): string {
  const mark = `{${placeholder}}`;
  if (designed.includes(mark)) return designed.split(mark).join(passed);
  return passed === "" ? designed : passed;
}

/** Text lines of a toast's text: one per line break, none when empty. */
export const toastLines = (value: string): string[] => (value === "" ? [] : value.split("\n"));

/** Where everything of a toast goes; `measure` is the width of a string in GUI pixels. */
export function toastBox(style: ToastStyle, title: string, lines: string[], measure: (s: string) => number): ToastBox {
  const icon = style.icon ? style.iconSize : 0;
  const textX = TOAST_PAD + (icon ? icon + TOAST_PAD : 0);
  const rows = (title ? 1 : 0) + lines.length;
  const textHeight = rows ? rows * TOAST_LINE - 1 : 0;
  const content = Math.max(icon, textHeight);
  const widest = Math.max(0, ...[title, ...lines].map(measure));
  return {
    width: Math.max(style.width, textX + widest + TOAST_PAD),
    height: content + 2 * TOAST_PAD,
    iconX: TOAST_PAD,
    iconY: TOAST_PAD + Math.floor((content - icon) / 2),
    textX,
    textY: TOAST_PAD + Math.floor((content - textHeight) / 2),
  };
}

/** Lang keys of a toast's designed title and text. */
export const toastTitleKey = (modId: string, id: string) => `toast.${modId}.${id}.title`;
export const toastTextKey = (modId: string, id: string) => `toast.${modId}.${id}.text`;
