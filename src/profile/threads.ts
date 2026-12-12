import type { Frame } from "./recording.ts";

/** One thread of a thread dump, and what it waits for. */
export interface DumpThread { name: string; state: string; frames: Frame[]; waitingFor?: string }
export interface ThreadDump { threads: DumpThread[]; deadlock?: string[] }

const HEADER = /^"(.+?)"(?: #\d+)?.*\b(?:tid|nid)=/;
const STATE = /^\s+java\.lang\.Thread\.State: (\w+)/;
/** "at pkg.Class.method(Class.java:42)", with the module in front on newer Java ("at TRANSFORMER/mymod@1.0/pkg..."). */
const FRAME = /^\s+at (?:[^\s(]*\/)?([\w.$]+)\.([\w$<>]+)\((?:[\w$.-]+\.java:(\d+))?/;
const LOCK = /^\s+- (?:waiting to lock|waiting on|parking to wait for)\s+(<\w+>(?: \(a [^)]+\))?)/;

/** Reads `jcmd Thread.print`. */
export function parseThreadDump(text: string): ThreadDump {
  const threads: DumpThread[] = [];
  const deadlock: string[] = [];
  let current: DumpThread | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (deadlock.length || /^Found .*deadlock/i.test(line)) {
      if (line.trim()) deadlock.push(line.trim());
      continue;
    }
    const header = HEADER.exec(line);
    if (header) {
      threads.push((current = { name: header[1], state: "", frames: [] }));
      continue;
    }
    if (!current) continue;
    const state = STATE.exec(line);
    if (state) current.state = state[1];
    const frame = FRAME.exec(line);
    if (frame) current.frames.push({ cls: frame[1], method: frame[2], ...(frame[3] ? { line: Number(frame[3]) } : {}) });
    const lock = LOCK.exec(line);
    if (lock) current.waitingFor ??= lock[1];
  }
  return { threads, ...(deadlock.length ? { deadlock } : {}) };
}
