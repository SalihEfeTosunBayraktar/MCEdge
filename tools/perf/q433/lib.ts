// Shared helpers for the Q433 Rust-candidate measurements. Everything is read-only on real projects; output goes to temp folders.
import { cpSync, existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "../../test-temp.ts";
import { spawnSync } from "node:child_process";

export const ROOT = join(import.meta.dirname, "../../..");
/** The real large project (1088 elements, 689 textures); override with ETR_DIR. */
export const ETR_DIR = process.env.ETR_DIR ?? "C:/MyProjects/AI-Assisted/ETREconomy-MCEdge";

export interface Sample { wall: number; cpu: number }
/** Runs fn `reps` times (after one warm-up unless warm is false) and returns the per-run wall and CPU (user+system) in ms. */
export async function time<T>(fn: () => T | Promise<T>, reps = 5, warm = true): Promise<{ median: Sample; min: Sample; first: Sample; result: T }> {
  const runs: Sample[] = [];
  let result!: T;
  for (let i = 0; i < reps + (warm ? 1 : 0); i++) {
    const c0 = process.cpuUsage(), t0 = performance.now();
    result = await fn();
    const wall = performance.now() - t0, c = process.cpuUsage(c0);
    runs.push({ wall, cpu: (c.user + c.system) / 1000 });
  }
  const first = runs[0];
  const rest = (warm ? runs.slice(1) : runs).sort((a, b) => a.wall - b.wall);
  return { median: rest[Math.floor(rest.length / 2)], min: rest[0], first, result };
}
export const f = (n: number) => n.toFixed(n < 10 ? 2 : n < 100 ? 1 : 0);
export const row = (label: string, t: { median: Sample; first: Sample }, extra = "") =>
  console.log(`${label.padEnd(46)} first ${f(t.first.wall).padStart(7)} ms | warm median wall ${f(t.median.wall).padStart(7)} ms cpu ${f(t.median.cpu).padStart(7)} ms ${extra}`);

export function treeStats(dir: string): { files: number; bytes: number } {
  let files = 0, bytes = 0;
  const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else { files++; bytes += statSync(p).size; } } };
  if (existsSync(dir)) walk(dir);
  return { files, bytes };
}

/** The codegen test project (every element type, tools/codegen-test/spec.ts) written to a temp dir. */
export function makeCodegenProject(): string {
  const dir = makeTempDir("q433-codegen-");
  const src = join(ROOT, "tools/codegen-test/project");
  for (const d of ["models", "textures"]) if (existsSync(join(src, d))) cpSync(join(src, d), join(dir, d), { recursive: true });
  const r = spawnSync(process.execPath, [join(ROOT, "tools/codegen-test/make.ts"), dir], { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`make.ts failed: ${r.stderr}`);
  return dir;
}
