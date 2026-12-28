/**
 * Reads what `jfr print` writes for a Flight Recorder recording (Q384). The text form is read line by line: the JSON
 * form of a minute of a client is hundreds of megabytes.
 */
export interface Frame { cls: string; method: string; line?: number }
export interface Sample { thread: string; frames: Frame[] }
export interface Allocation { thread: string; cls: string; bytes: number; frames: Frame[] }
export interface Recording {
  samples: Sample[];
  allocations: Allocation[];
  gc: { count: number; pauseMs: number; longestMs: number };
  /** Heap used around each collection, in MB. */
  heap: { before: number[]; after: number[] };
  /** Fractions of the whole machine, one per second. */
  cpu: { jvm: number[]; machine: number[] };
  /** Time threads waited for a lock another thread held. */
  waits: { thread: string; ms: number; frames: Frame[] }[];
}

export const RECORDED_EVENTS = [
  "jdk.ExecutionSample", "jdk.ObjectAllocationSample", "jdk.ObjectAllocationInNewTLAB", "jdk.ObjectAllocationOutsideTLAB",
  "jdk.GarbageCollection", "jdk.GCHeapSummary", "jdk.CPULoad", "jdk.JavaMonitorEnter",
];

/** "1.5 MB" / "97.7 kB" / "24 bytes" in bytes. */
export function bytesOf(text: string): number {
  const m = /^([\d.,]+)\s*(bytes?|[kMGT]B)$/.exec(text.trim());
  if (!m) return 0;
  const unit = { b: 1, k: 1024, M: 1024 ** 2, G: 1024 ** 3, T: 1024 ** 4 }[m[2][0] as "b" | "k" | "M" | "G" | "T"] ?? 1;
  return Number(m[1].replace(/,/g, "")) * unit;
}

/** "1.959 ms" / "12 us" / "1.2 s" / "1 m 5 s" in milliseconds. */
export function msOf(text: string): number {
  const units: Record<string, number> = { ns: 1e-6, us: 1e-3, "μs": 1e-3, "µs": 1e-3, ms: 1, s: 1000, m: 60_000, h: 3_600_000 };
  return [...text.matchAll(/([\d.,]+)\s*(ns|us|\u03bcs|\u00b5s|ms|s|m|h)\b/g)].reduce((sum, m) => sum + Number(m[1].replace(/,/g, "")) * units[m[2]], 0);
}

const percentOf = (text: string) => Number(text.replace("%", "").replace(/,/g, "")) / 100;
/** "pkg.Class.method(args) line: 42"; newer Java may put a module or loader name in front. */
const FRAME = /^\s+(?:[^\s(]*\/)?([\w.$/]+)\.([\w$<>]+)\([^)]*\)(?:\s+line: (-?\d+))?/;

/** Feed it every line of the print; `result` has the recording at the end. */
export class RecordingReader {
  readonly result: Recording = { samples: [], allocations: [], gc: { count: 0, pauseMs: 0, longestMs: 0 }, heap: { before: [], after: [] }, cpu: { jvm: [], machine: [] }, waits: [] };
  private event?: string;
  private fields: Record<string, string> = {};
  private frames: Frame[] = [];
  private inStack = false;

  line(line: string): void {
    const start = /^(\w+(?:\.\w+)+) \{$/.exec(line);
    if (start) {
      this.event = start[1];
      this.fields = {};
      this.frames = [];
      this.inStack = false;
      return;
    }
    if (!this.event) return;
    if (line === "}") {
      this.end();
      this.event = undefined;
      return;
    }
    if (this.inStack) {
      if (/^\s+\]$/.test(line)) return void (this.inStack = false);
      const frame = FRAME.exec(line);
      if (frame) this.frames.push({ cls: frame[1].replaceAll("/", "."), method: frame[2], ...(frame[3] && Number(frame[3]) > 0 ? { line: Number(frame[3]) } : {}) });
      return;
    }
    const field = /^ {2}(\w+) = (.*)$/.exec(line);
    if (!field) return;
    if (field[1] === "stackTrace" && field[2].startsWith("[")) this.inStack = true;
    else this.fields[field[1]] = field[2];
  }

  private thread(key: string): string {
    return /^"([^"]*)"/.exec(this.fields[key] ?? "")?.[1] ?? "";
  }

  private end(): void {
    const { result: r, fields: f, frames } = this;
    switch (this.event) {
      case "jdk.ExecutionSample":
        r.samples.push({ thread: this.thread("sampledThread"), frames });
        break;
      case "jdk.ObjectAllocationSample":
      case "jdk.ObjectAllocationInNewTLAB":
      case "jdk.ObjectAllocationOutsideTLAB":
        // A new TLAB stands for everything allocated since the last one, so its whole size counts (the sample's weight does that itself).
        r.allocations.push({ thread: this.thread("eventThread"), cls: (f.objectClass ?? "").replace(/ \(.*$/, ""), bytes: bytesOf(f.weight ?? f.tlabSize ?? f.allocationSize ?? ""), frames });
        break;
      case "jdk.GarbageCollection": {
        const pause = msOf(f.sumOfPauses ?? "");
        r.gc.count++;
        r.gc.pauseMs += pause;
        r.gc.longestMs = Math.max(r.gc.longestMs, msOf(f.longestPause ?? ""));
        break;
      }
      case "jdk.GCHeapSummary":
        r.heap[/Before/.test(f.when ?? "") ? "before" : "after"].push(bytesOf(f.heapUsed ?? "") / 1024 ** 2);
        break;
      case "jdk.CPULoad":
        r.cpu.jvm.push(percentOf(f.jvmUser ?? "0%") + percentOf(f.jvmSystem ?? "0%"));
        r.cpu.machine.push(percentOf(f.machineTotal ?? "0%"));
        break;
      case "jdk.JavaMonitorEnter":
        r.waits.push({ thread: this.thread("eventThread"), ms: msOf(f.duration ?? ""), frames });
        break;
    }
  }
}
