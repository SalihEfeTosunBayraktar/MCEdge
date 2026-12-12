import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { FrameTimes } from "./report.ts";

/** Folder in the engine's run folder where the frame counter of a profile client writes (src/generator/frameProbe.ts). */
export const FRAMES_DIR = "mcedge-probe";

/**
 * The frame times a profile client wrote between `from` and `to` (epoch ms): one line a second, "<epoch ms> <microseconds>
 * <microseconds> ...". Undefined when the client has no frame counter (a normal run).
 */
export function readFrameTimes(engineDir: string, player: string | undefined, from: number, to: number): FrameTimes | undefined {
  const file = join(engineDir, "run", FRAMES_DIR, `frames-${player ?? "Dev"}.txt`);
  return existsSync(file) ? frameTimes(readFileSync(file, "utf8"), from, to) : undefined;
}

export function frameTimes(text: string, from: number, to: number): FrameTimes | undefined {
  const times: number[] = [];
  for (const line of text.split("\n")) {
    const [at, ...frames] = line.trim().split(" ").map(Number);
    if (at > from && at <= to) times.push(...frames.filter((f) => f > 0));
  }
  if (!times.length) return undefined;
  const sorted = [...times].sort((a, b) => a - b);
  const sum = times.reduce((total, t) => total + t, 0);
  const slowest = sorted.slice(-Math.max(1, Math.ceil(sorted.length / 100)));
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    frames: times.length,
    fps: round((times.length * 1e6) / sum),
    avgMs: round(sum / times.length / 1000),
    p99Ms: round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))] / 1000),
    low1Fps: round((slowest.length * 1e6) / slowest.reduce((total, t) => total + t, 0)),
    worstMs: round(sorted[sorted.length - 1] / 1000),
    stutters: times.filter((t) => t > 50_000).length,
  };
}
