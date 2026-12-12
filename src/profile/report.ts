import { readSourceMap, type SourceMap } from "../generator/sourceMap.ts";
import type { Frame, Recording } from "./recording.ts";
import type { Hint } from "./hints.ts";

/** Where a class of the mod comes from: the element, and for a procedure the block its line is in. */
export interface Origin { element: string; block?: string }
export type Side = "client" | "server";
export interface Share { pct: number }
export interface ProfileReport {
  engine: string;
  side: Side;
  at: string;
  seconds: number;
  /** Samples of the game's main thread; the percentages below are shares of them (of its working time, not of wall time). */
  samples: number;
  mainThread: string;
  /** Who the main thread was working for: the mod (any frame of it on the stack), else the game. */
  modPct: number;
  elements: (Share & { element: string; selfPct: number })[];
  blocks: (Share & { element: string; block: string })[];
  /** The mod's methods, by the samples that have them on the stack. */
  methods: (Share & { method: string; element?: string })[];
  /** The deepest game or library methods under the mod's own: what the mod's time is spent on. */
  calls: (Share & { method: string; from: string })[];
  /** The main thread's busiest methods of any owner. */
  hot: (Share & { method: string })[];
  threads: (Share & { thread: string; samples: number })[];
  gc: { count: number; pauseMs: number; longestMs: number };
  /** Most heap in use around the collections of the recording (none when no collection ran), and in use after a full collection. */
  heapMb: { max?: number; afterGc?: number };
  allocation: { mbPerSecond: number; elements: { element: string; mbPerSecond: number }[]; classes: { cls: string; mbPerSecond: number }[] };
  cpu: { jvmPct: number; machinePct: number };
  waits: { count: number; ms: number };
  ticks?: TickTimes;
  frames?: FrameTimes;
  hints: Hint[];
}
/** Server tick times in ms over the measured seconds; `p95` and `p99` where the game's `tick query` gives them. */
export interface TickTimes { mspt: number; tps: number; worst: number; p95?: number; p99?: number }
/** Frame times of the client's window, from the profile build's own counter. */
export interface FrameTimes {
  frames: number;
  fps: number;
  avgMs: number;
  p99Ms: number;
  /** FPS over the slowest 1 % of the frames. */
  low1Fps: number;
  worstMs: number;
  /** Frames longer than 50 ms. */
  stutters: number;
}

const MAIN_THREADS: Record<Side, string[]> = { server: ["Server thread"], client: ["Render thread", "Client thread", "main"] };
const round = (n: number, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;
const pct = (n: number, of: number) => (of ? round((n / of) * 100) : 0);
const label = (f: Frame) => `${f.cls.slice(f.cls.lastIndexOf(".") + 1)}.${f.method}`;

/** Finds the element and block of a mod frame through the engine folder's source map. */
export function originFinder(pkg: string, map: SourceMap | undefined): (frame: Frame) => Origin | undefined {
  const cache = new Map<string, Origin | undefined>();
  return (frame) => {
    if (!frame.cls.startsWith(`${pkg}.`)) return undefined;
    const key = `${frame.cls}:${frame.line ?? 0}`;
    if (cache.has(key)) return cache.get(key);
    const entry = map?.files[`src/main/java/${frame.cls.replace(/\$.*$/, "").replaceAll(".", "/")}.java`];
    const range = frame.line === undefined ? undefined
      : entry?.blocks?.filter(([from, to]) => frame.line! >= from && frame.line! <= to).sort((a, b) => (a[1] - a[0]) - (b[1] - b[0]))[0];
    const origin = entry && { element: entry.element, ...(range ? { block: range[2] } : {}) };
    cache.set(key, origin);
    return origin;
  };
}

function count<T>(list: T[], keysOf: (item: T) => Iterable<string>, weight: (item: T) => number = () => 1): Map<string, number> {
  const out = new Map<string, number>();
  for (const item of list) for (const key of new Set(keysOf(item))) out.set(key, (out.get(key) ?? 0) + weight(item));
  return out;
}
const top = (map: Map<string, number>, limit: number): [string, number][] => [...map].sort((a, b) => b[1] - a[1]).slice(0, limit);

export interface ReportInput {
  engine: string;
  side: Side;
  seconds: number;
  /** The mod's Java package, its root class prefix. */
  pkg: string;
  outDir: string;
  recording: Recording;
  heapAfterGcMb?: number;
  ticks?: TickTimes;
  frames?: FrameTimes;
}

export function buildReport(input: ReportInput): ProfileReport {
  const { recording, pkg } = input;
  const origin = originFinder(pkg, readSourceMap(input.outDir));
  const isMod = (f: Frame) => f.cls.startsWith(`${pkg}.`) && !f.cls.startsWith(`${pkg}.probe.`);
  const byThread = count(recording.samples, (s) => [s.thread]);
  const mainThread = MAIN_THREADS[input.side].find((name) => byThread.has(name)) ?? MAIN_THREADS[input.side][0];
  const main = recording.samples.filter((s) => s.thread === mainThread);
  const n = main.length;
  const elementsOf = (frames: Frame[]) => frames.filter(isMod).flatMap((f) => origin(f)?.element ?? []);
  const total = count(main, (s) => elementsOf(s.frames));
  const self = count(main, (s) => elementsOf(s.frames).slice(0, 1));
  const blocks = count(main, (s) => s.frames.filter(isMod).flatMap((f) => {
    const o = origin(f);
    return o?.block ? [`${o.element}|${o.block}`] : [];
  }));
  const methods = count(main, (s) => s.frames.filter(isMod).map((f) => `${label(f)}|${origin(f)?.element ?? ""}`));
  const calls = count(main, (s) => {
    const at = s.frames.findIndex(isMod);
    return at > 0 ? [`${label(s.frames[at - 1])}|${label(s.frames[at])}`] : [];
  });
  const allocated = recording.allocations.reduce((sum, a) => sum + a.bytes, 0);
  const mb = (bytes: number) => round(bytes / 1024 ** 2 / input.seconds, 2);
  const allocElements = count(recording.allocations, (a) => elementsOf(a.frames).slice(0, 1), (a) => a.bytes);
  const allocClasses = count(recording.allocations, (a) => [a.cls], (a) => a.bytes);
  const average = (list: number[]) => (list.length ? list.reduce((sum, v) => sum + v, 0) / list.length : 0);
  const mainWaits = recording.waits.filter((w) => w.thread === mainThread);
  return {
    engine: input.engine,
    side: input.side,
    at: new Date().toISOString(),
    seconds: input.seconds,
    samples: n,
    mainThread,
    modPct: pct(main.filter((s) => s.frames.some(isMod)).length, n),
    elements: top(total, 20).map(([element, c]) => ({ element, pct: pct(c, n), selfPct: pct(self.get(element) ?? 0, n) })),
    blocks: top(blocks, 20).map(([key, c]) => ({ element: key.slice(0, key.indexOf("|")), block: key.slice(key.indexOf("|") + 1), pct: pct(c, n) })),
    methods: top(methods, 20).map(([key, c]) => {
      const [method, element] = key.split("|");
      return { method, ...(element ? { element } : {}), pct: pct(c, n) };
    }),
    calls: top(calls, 15).map(([key, c]) => ({ method: key.split("|")[0], from: key.split("|")[1], pct: pct(c, n) })),
    hot: top(count(main, (s) => s.frames.slice(0, 1).map(label)), 15).map(([method, c]) => ({ method, pct: pct(c, n) })),
    threads: top(byThread, 8).map(([thread, c]) => ({ thread, samples: c, pct: pct(c, recording.samples.length) })),
    gc: { count: recording.gc.count, pauseMs: round(recording.gc.pauseMs), longestMs: round(recording.gc.longestMs) },
    heapMb: {
      ...(recording.heap.before.length + recording.heap.after.length ? { max: round(Math.max(...recording.heap.before, ...recording.heap.after)) } : {}),
      ...(input.heapAfterGcMb !== undefined ? { afterGc: input.heapAfterGcMb } : {}),
    },
    allocation: {
      mbPerSecond: mb(allocated),
      elements: top(allocElements, 10).map(([element, bytes]) => ({ element, mbPerSecond: mb(bytes) })),
      classes: top(allocClasses, 8).map(([cls, bytes]) => ({ cls, mbPerSecond: mb(bytes) })),
    },
    cpu: { jvmPct: round(average(recording.cpu.jvm) * 100), machinePct: round(average(recording.cpu.machine) * 100) },
    waits: { count: mainWaits.length, ms: round(mainWaits.reduce((sum, w) => sum + w.ms, 0)) },
    ...(input.ticks ? { ticks: input.ticks } : {}),
    ...(input.frames ? { frames: input.frames } : {}),
    hints: [],
  };
}
