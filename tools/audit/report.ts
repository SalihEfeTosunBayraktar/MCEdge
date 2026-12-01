/**
 * Q376: the shared half of the resource audits (app: tools/ui-test/resource-audit.ts, engines:
 * tools/codegen-test/resource-audit.ts). Growth per cycle is the Theil-Sen slope over the cycles; each audit's
 * numbers are checked against docs/audit/thresholds.json and compared with its baseline (docs/audit/baseline-<kind>.json),
 * and a dated report (docs/audit/<date>-<kind>.md + .json) is written. A threshold that is exceeded fails the run.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const AUDIT_DIR = resolve(import.meta.dirname, "..", "..", "docs", "audit");

/** One metric's limits: `max` for the value itself, `slopeMax` for its growth per cycle, `baselinePct` for the rise over the baseline. */
export interface Limit {
  max?: number;
  slopeMax?: number;
  baselinePct?: number;
  /** A rise over the baseline smaller than this (same unit as the metric) never fails, so small numbers do not trip the percentage. */
  baselineSlack?: number;
}
/** Metric name -> limit; a key `*_suffix` applies to every metric that ends with the suffix and has no own entry. */
export type Limits = Record<string, Limit>;

/**
 * Growth per cycle: the Theil-Sen slope (median of the slopes between every pair of cycles). A one-off step (a cache
 * filled once, a single busy sample) does not count as growth; a steady rise does.
 */
export function slope(values: number[]): number {
  const slopes: number[] = [];
  for (let i = 0; i < values.length; i++) for (let j = i + 1; j < values.length; j++) slopes.push((values[j] - values[i]) / (j - i));
  return slopes.length ? median(slopes) : 0;
}

export const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;
export const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0);

/** Per-cycle series -> `<name>_slope` metrics (growth per cycle), plus first and last values. */
export function growth(series: Record<string, number[]>, skipFirst = 1): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [name, values] of Object.entries(series)) {
    // The first cycles warm caches (JIT, lazy chunks, React lazy imports); the slope is taken over the rest.
    const tail = values.length > skipFirst + 2 ? values.slice(skipFirst) : values;
    out[`${name}_slope`] = round(slope(tail), 3);
    out[`${name}_first`] = round(values[0] ?? 0);
    out[`${name}_last`] = round(values[values.length - 1] ?? 0);
  }
  return out;
}

export function readLimits(kind: string): Limits {
  const all = JSON.parse(readFileSync(join(AUDIT_DIR, "thresholds.json"), "utf8")) as Record<string, Limits>;
  return all[kind] ?? {};
}

function limitOf(limits: Limits, name: string): Limit | undefined {
  if (limits[name]) return limits[name];
  const key = Object.keys(limits).filter((k) => k.startsWith("*") && name.endsWith(k.slice(1))).sort((a, b) => b.length - a.length)[0];
  return key ? limits[key] : undefined;
}

export interface Check {
  metric: string;
  value: number;
  baseline?: number;
  limit: string;
  ok: boolean;
}

/** Checks every metric of a group (an engine, or the app) against the limits and the baseline group. */
export function check(metrics: Record<string, number>, limits: Limits, baseline?: Record<string, number>): Check[] {
  const out: Check[] = [];
  for (const [metric, value] of Object.entries(metrics)) {
    const limit = limitOf(limits, metric);
    if (!limit) continue;
    const base = baseline?.[metric];
    const rules: string[] = [];
    let ok = true;
    if (limit.max !== undefined) {
      rules.push(`<= ${limit.max}`);
      if (value > limit.max) ok = false;
    }
    if (limit.slopeMax !== undefined && metric.endsWith("_slope")) {
      rules.push(`slope <= ${limit.slopeMax}`);
      if (value > limit.slopeMax) ok = false;
    }
    if (limit.baselinePct !== undefined && base !== undefined && base > 0) {
      rules.push(`<= baseline +${limit.baselinePct}%`);
      if (value > base * (1 + limit.baselinePct / 100) && value - base > (limit.baselineSlack ?? 0)) ok = false;
    }
    out.push({ metric, value, baseline: base, limit: rules.join(", "), ok });
  }
  return out;
}

export interface AuditRun {
  kind: "app" | "engines";
  label: string;
  at: string;
  commit: string;
  options: Record<string, unknown>;
  /** Group (engine id, or "app") -> metric -> value. */
  groups: Record<string, Record<string, number>>;
  /** Raw per-cycle samples and anything else worth keeping (not checked). */
  detail: Record<string, unknown>;
  /** Free-text notes, e.g. CPU contention seen during the run. */
  notes: string[];
}

/**
 * Writes the dated report and returns whether every check passed. `--update-baseline` makes this run the baseline
 * (after a reviewed change); otherwise the committed baseline is only read.
 */
export function writeReport(run: AuditRun, updateBaseline: boolean): boolean {
  mkdirSync(AUDIT_DIR, { recursive: true });
  const limits = readLimits(run.kind);
  const baselineFile = join(AUDIT_DIR, `baseline-${run.kind}.json`);
  const baseline = existsSync(baselineFile) ? (JSON.parse(readFileSync(baselineFile, "utf8")) as AuditRun) : undefined;
  const checks = Object.fromEntries(Object.entries(run.groups).map(([group, metrics]) => [group, check(metrics, limits, baseline?.groups[group])]));
  const failed = Object.entries(checks).flatMap(([group, list]) => list.filter((c) => !c.ok).map((c) => ({ group, ...c })));
  const date = new Date(run.at).toLocaleDateString("sv-SE");
  const name = `${date}-${run.kind}${run.label && run.label !== "run" ? `-${run.label}` : ""}`;
  writeFileSync(join(AUDIT_DIR, `${name}.json`), JSON.stringify({ ...run, checks, passed: failed.length === 0 }, null, 2) + "\n");
  const md: string[] = [
    `# Resource audit: ${run.kind}, ${date}`,
    "",
    `Commit \`${run.commit}\` · label \`${run.label}\` · ${failed.length ? `**FAILED** (${failed.length} checks)` : "passed"} · baseline: ${baseline ? `\`${baseline.commit}\` (${baseline.at.slice(0, 10)})` : "none"}`,
    "",
    `Options: \`${JSON.stringify(run.options)}\`. Raw samples: [${name}.json](${name}.json).`,
    "",
  ];
  if (run.notes.length) md.push("## Notes", "", ...run.notes.map((n) => `- ${n}`), "");
  if (failed.length) {
    md.push("## Failed checks", "", "| Group | Metric | Value | Baseline | Limit |", "| --- | --- | ---: | ---: | --- |");
    for (const f of failed) md.push(`| ${f.group} | ${f.metric} | ${f.value} | ${f.baseline ?? "-"} | ${f.limit} |`);
    md.push("");
  }
  for (const [group, metrics] of Object.entries(run.groups)) {
    md.push(`## ${group}`, "", "| Metric | Value | Baseline | Limit | |", "| --- | ---: | ---: | --- | --- |");
    const byMetric = new Map(checks[group].map((c) => [c.metric, c]));
    for (const [metric, value] of Object.entries(metrics)) {
      const c = byMetric.get(metric);
      const base = baseline?.groups[group]?.[metric];
      md.push(`| ${metric} | ${value} | ${base ?? "-"} | ${c?.limit ?? ""} | ${c ? (c.ok ? "ok" : "FAIL") : ""} |`);
    }
    md.push("");
  }
  writeFileSync(join(AUDIT_DIR, `${name}.md`), md.join("\n"));
  if (updateBaseline) writeFileSync(baselineFile, JSON.stringify({ ...run, detail: {} }, null, 2) + "\n");
  console.log(`report docs/audit/${name}.md${updateBaseline ? `, baseline docs/audit/baseline-${run.kind}.json` : ""}`);
  for (const f of failed) console.log(`FAIL ${f.group} ${f.metric} = ${f.value} (${f.limit}${f.baseline !== undefined ? `, baseline ${f.baseline}` : ""})`);
  return failed.length === 0;
}

/** Working set, CPU seconds, threads, handles and bytes written of a process and its descendants (Windows). */
export function processTree(rootPid: number, filter?: (commandLine: string) => boolean): { mb: number; cpuS: number; threads: number; handles: number; writeMb: number; processes: number; pids: number[] } {
  const script = `$all = Get-CimInstance Win32_Process; $ids = @(${rootPid}); $n = 0
    do { $n = $ids.Count; $ids = @($ids + ($all | Where-Object { $ids -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }) | Select-Object -Unique) } while ($ids.Count -gt $n)
    $all | Where-Object { $ids -contains $_.ProcessId } | ForEach-Object { "$($_.ProcessId)|$($_.WorkingSetSize)|$($_.KernelModeTime + $_.UserModeTime)|$($_.ThreadCount)|$($_.HandleCount)|$($_.WriteTransferCount)|$($_.CommandLine)" }`;
  const rows = spawnSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8", windowsHide: true }).stdout.trim().split(/\r?\n/).filter(Boolean)
    .map((line) => { const [pid, ws, cpu, threads, handles, written, ...cmd] = line.split("|"); return { pid: Number(pid), ws: Number(ws), cpu: Number(cpu), threads: Number(threads), handles: Number(handles), written: Number(written), cmd: cmd.join("|") }; })
    .filter((r) => !filter || filter(r.cmd));
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0);
  return { mb: round(sum((r) => r.ws) / 1048576, 1), cpuS: round(sum((r) => r.cpu) / 1e7, 2), threads: sum((r) => r.threads), handles: sum((r) => r.handles), writeMb: round(sum((r) => r.written) / 1048576, 2), processes: rows.length, pids: rows.map((r) => r.pid) };
}

/** Total size (bytes) of a folder, 0 when it does not exist. */
export function folderBytes(dir: string): number {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile()) continue;
    try {
      total += statSync(join(e.parentPath, e.name)).size;
    } catch { /* removed meanwhile */ }
  }
  return total;
}

/** CPU load of the whole machine now (percent), to note contention from other sessions next to the numbers. */
export function machineCpuPct(): number {
  const out = spawnSync("powershell", ["-NoProfile", "-Command", "(Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average"], { encoding: "utf8", windowsHide: true }).stdout.trim();
  return Number(out) || 0;
}

export function gitCommit(): string {
  return spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: resolve(import.meta.dirname, "..", ".."), encoding: "utf8" }).stdout.trim();
}

/** Stops the run when game mode is on (C:/BrainOS/.ingame): nothing heavy may start while the user plays. */
export function stopIfInGame(): void {
  if (existsSync("C:/BrainOS/.ingame")) {
    console.log("SKIP game mode is on (C:/BrainOS/.ingame); no audit runs");
    process.exit(9);
  }
}
