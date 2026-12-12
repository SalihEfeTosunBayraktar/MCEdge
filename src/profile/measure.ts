import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { RconConfig } from "../build/rcon.ts";
import { loadProject } from "../ir/storage.ts";
import LIMITS from "../../config/profile.json" with { type: "json" };
import { readFrameTimes } from "./frames.ts";
import { projectHints, runHints } from "./hints.ts";
import { findGameJvm, heapAfterGc, jcmd, printRecording, startRecording, stopRecording } from "./jvm.ts";
import { RECORDED_EVENTS, RecordingReader } from "./recording.ts";
import { buildReport, originFinder, type Origin, type ProfileReport, type Side } from "./report.ts";
import { parseThreadDump, type DumpThread } from "./threads.ts";
import { sampleTicks } from "./ticks.ts";
import { readSourceMap } from "../generator/sourceMap.ts";

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export interface MeasureInput {
  /** Project folder. */
  root: string;
  engine: string;
  side: Side;
  /** Pid of the Gradle run the game belongs to. */
  gradlePid: number;
  seconds: number;
  /** RCON of a dedicated server, for its tick times. */
  rcon?: RconConfig;
  /** Player of a client run (frame times of its own file). */
  player?: string;
  /** Also keeps the raw recording next to the report, for JDK Mission Control. */
  keepRecording?: boolean;
}

/** Measures a running client or server and saves the report in the project (out/profiles). */
export async function measure(input: MeasureInput): Promise<ProfileReport & { file: string }> {
  const { root, engine, side, seconds } = input;
  const outDir = join(root, "out", engine);
  const project = loadProject(root);
  const jvm = await findGameJvm(input.gradlePid);
  const work = mkdtempSync(join(tmpdir(), "mcedge-jfr-"));
  const jfr = join(work, "run.jfr");
  try {
    await startRecording(jvm);
    const from = Date.now();
    const until = from + seconds * 1000;
    // A server that cannot answer (RCON closed, still loading) is still measured, without its tick times.
    const ticks = input.rcon && side === "server" ? await sampleTicks(input.rcon, until).catch(() => undefined) : undefined;
    await sleep(Math.max(0, until - Date.now()));
    const to = Date.now();
    await stopRecording(jvm, jfr);
    const reader = new RecordingReader();
    await printRecording(jvm, jfr, RECORDED_EVENTS, (line) => reader.line(line));
    const report = buildReport({
      engine, side, outDir, pkg: project.mod.package, seconds: (to - from) / 1000, recording: reader.result, ticks,
      frames: side === "client" ? readFrameTimes(outDir, input.player, from, to) : undefined,
      // The collection this asks for comes after the recording, so it is not part of it.
      heapAfterGcMb: await heapAfterGc(jvm).catch(() => undefined),
    });
    report.seconds = Math.round(report.seconds * 10) / 10;
    report.hints = [...runHints(report), ...projectHints(project, root)];
    const file = saveReport(root, report);
    if (input.keepRecording) writeFileSync(join(profilesDir(root), file.replace(/\.json$/, ".jfr")), readFileSync(jfr));
    return { ...report, file };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const profilesDir = (root: string) => join(root, "out", "profiles");
const REPORT_NAME = /^[\w.-]+\.json$/;

function saveReport(root: string, report: ProfileReport): string {
  const dir = profilesDir(root);
  mkdirSync(dir, { recursive: true });
  const name = `${report.at.replace(/[:.]/g, "-")}-${report.engine}-${report.side}.json`;
  writeFileSync(join(dir, name), JSON.stringify(report, null, 1) + "\n");
  // The oldest reports go, with their recordings.
  for (const old of reportFiles(root).slice(LIMITS.keptReports)) for (const path of [old, old.replace(/\.json$/, ".jfr")]) rmSync(join(dir, path), { force: true });
  return name;
}

function reportFiles(root: string): string[] {
  const dir = profilesDir(root);
  return existsSync(dir) ? readdirSync(dir).filter((f) => REPORT_NAME.test(f)).sort().reverse() : [];
}

/** Saved reports, newest first. */
export interface ReportEntry { file: string; engine: string; side: Side; at: string; seconds: number }
export function listReports(root: string): ReportEntry[] {
  return reportFiles(root).flatMap((file) => {
    try {
      const { engine, side, at, seconds } = readReport(root, file);
      return [{ file, engine, side, at, seconds }];
    } catch {
      return [];
    }
  });
}
export function readReport(root: string, file: string): ProfileReport {
  if (!REPORT_NAME.test(file) || basename(file) !== file) throw new Error(`bad report name "${file}"`);
  return JSON.parse(readFileSync(join(profilesDir(root), file), "utf8")) as ProfileReport;
}

/** What changed between two reports: the numbers of both and each element's share in both. */
export interface Comparison {
  before: ReportEntry;
  after: ReportEntry;
  numbers: { id: string; before: number; after: number }[];
  elements: { element: string; before: number; after: number }[];
}
export function compareReports(root: string, beforeFile: string, afterFile: string): Comparison {
  const before = readReport(root, beforeFile), after = readReport(root, afterFile);
  const numbers = NUMBERS.flatMap(({ id, of }) => {
    const b = of(before), a = of(after);
    return b === undefined || a === undefined ? [] : [{ id, before: b, after: a }];
  });
  const share = (r: ProfileReport, element: string) => r.elements.find((e) => e.element === element)?.pct ?? 0;
  const elements = [...new Set([...before.elements, ...after.elements].map((e) => e.element))]
    .map((element) => ({ element, before: share(before, element), after: share(after, element) }))
    .sort((x, y) => Math.abs(y.after - y.before) - Math.abs(x.after - x.before));
  const entry = (file: string, r: ProfileReport): ReportEntry => ({ file, engine: r.engine, side: r.side, at: r.at, seconds: r.seconds });
  return { before: entry(beforeFile, before), after: entry(afterFile, after), numbers, elements };
}
/** The numbers two reports are compared by (text: profile.number.<id>). */
const NUMBERS: { id: string; of: (r: ProfileReport) => number | undefined }[] = [
  { id: "mspt", of: (r) => r.ticks?.mspt },
  { id: "p99", of: (r) => r.ticks?.p99 },
  { id: "fps", of: (r) => r.frames?.fps },
  { id: "low1Fps", of: (r) => r.frames?.low1Fps },
  { id: "frameP99", of: (r) => r.frames?.p99Ms },
  { id: "modPct", of: (r) => r.modPct },
  { id: "allocation", of: (r) => r.allocation.mbPerSecond },
  { id: "gcPause", of: (r) => r.gc.pauseMs },
  { id: "heap", of: (r) => r.heapMb.afterGc },
  { id: "cpu", of: (r) => r.cpu.jvmPct },
];

/** What a running game does this moment: a deadlock, its main thread and every thread inside the mod, frames pointed at their element. */
export interface StuckReport {
  deadlock?: string[];
  main?: DumpThread & { origin?: Origin };
  modThreads: (DumpThread & { origin?: Origin })[];
  threads: number;
}
const FRAMES_SHOWN = 25;
export async function inspectThreads(root: string, engine: string, side: Side, gradlePid: number): Promise<StuckReport> {
  const pkg = loadProject(root).mod.package;
  const dump = parseThreadDump(await jcmd(await findGameJvm(gradlePid), "Thread.print"));
  const origin = originFinder(pkg, readSourceMap(join(root, "out", engine)));
  const shown = (t: DumpThread) => {
    const at = t.frames.map(origin).find(Boolean);
    return { ...t, frames: t.frames.slice(0, FRAMES_SHOWN), ...(at ? { origin: at } : {}) };
  };
  const main = dump.threads.find((t) => t.name === (side === "server" ? "Server thread" : "Render thread"));
  const modThreads = dump.threads.filter((t) => t !== main && t.frames.some((f) => f.cls.startsWith(`${pkg}.`)));
  return { ...(dump.deadlock ? { deadlock: dump.deadlock } : {}), ...(main ? { main: shown(main) } : {}), modThreads: modThreads.map(shown), threads: dump.threads.length };
}
