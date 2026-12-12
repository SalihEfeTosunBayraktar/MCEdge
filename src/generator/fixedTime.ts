import DAY from "./data/day-timeline-26.3.json" with { type: "json" };

/**
 * A fixed time of day on 26.x (Q319), where the day is a timeline moving environment attributes (sun, sky, light, what
 * mobs do): a dimension with a fixed time gets a timeline with the tracks of the game's day timeline (data/
 * day-timeline-26.3.json, copied from the game's data), each held at its value of that time. A track with one keyframe has
 * that value whatever its clock says.
 */
type Value = number | boolean | string;
interface Keyframe { ticks: number; value: Value }
interface Track { keyframes: Keyframe[]; ease?: string | { cubic_bezier: number[] }; modifier?: string }
const PERIOD = DAY.period_ticks;

/** Progress of a CSS-like cubic bezier curve (0,0)-(x1,y1)-(x2,y2)-(1,1) at x. */
function bezier([x1, y1, x2, y2]: number[], x: number): number {
  const at = (a: number, b: number, t: number) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;
  let low = 0, high = 1;
  for (let i = 0; i < 40; i++) {
    const t = (low + high) / 2;
    if (at(x1, x2, t) < x) low = t;
    else high = t;
  }
  return at(y1, y2, (low + high) / 2);
}

function mix(from: Value, to: Value, t: number): Value {
  if (typeof from === "number" && typeof to === "number") return Math.round((from + (to - from) * t) * 1e4) / 1e4;
  if (typeof from === "string" && typeof to === "string" && from.startsWith("#")) {
    const parts = (color: string) => (color.slice(1).match(/../g) ?? []).map((p) => parseInt(p, 16));
    const [a, b] = [parts(from), parts(to)];
    return `#${a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join("")}`;
  }
  return from;
}

/** A track's value at a time of day. */
function valueAt(track: Track, time: number): Value {
  const frames = track.keyframes;
  // Between the last keyframe not after the time and the next one; the day wraps around.
  let i = frames.length - 1;
  while (i >= 0 && frames[i].ticks > time) i--;
  const from = frames[i < 0 ? frames.length - 1 : i];
  const to = frames[(i + 1) % frames.length];
  const start = i < 0 ? from.ticks - PERIOD : from.ticks;
  const end = to.ticks > time ? to.ticks : to.ticks + PERIOD;
  if (track.ease === "constant" || end === start) return from.value;
  const t = (time - start) / (end - start);
  return mix(from.value, to.value, typeof track.ease === "object" ? bezier(track.ease.cubic_bezier, t) : t);
}

/** The timeline of a dimension whose time of day stands still. */
export function fixedTimeline(time: number): Record<string, unknown> {
  const at = ((Math.round(time) % PERIOD) + PERIOD) % PERIOD;
  const tracks = Object.entries(DAY.tracks as unknown as Record<string, Track>).map(([attribute, track]) =>
    [attribute, { keyframes: [{ ticks: 0, value: valueAt(track, at) }], ...(track.modifier ? { modifier: track.modifier } : {}) }]);
  return { clock: DAY.clock, tracks: Object.fromEntries(tracks) };
}
