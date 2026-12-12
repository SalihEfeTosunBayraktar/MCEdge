import { spawn, type ChildProcess } from "node:child_process";
import { resolve } from "node:path";
import { isInside } from "../fsSafe.ts";
import { createInterface } from "node:readline";

/**
 * Client of the add-on protocol (docs/MODULES.md 13.5): JSON-RPC 2.0 over the add-on's stdio, one message per line.
 * Requests get an answer by id; `progress` notifications carry the id of the request they belong to.
 */
export interface AddonStart {
  /** Program inside the add-on folder, or "{node}": the Node runtime MCEdge itself runs on. */
  command: string;
  args?: string[];
}

export interface HealthResult {
  protocol: number;
  version?: string;
  device?: string;
  vramFreeMb?: number;
}

export interface Progress { step: number; steps: number }

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  onProgress?: (progress: Progress) => void;
  timer?: NodeJS.Timeout;
}

/** Lines of the add-on's stderr kept for the message of a failure. */
const STDERR_LINES = 20;

export class AddonClient {
  private next = 1;
  private pending = new Map<number, Pending>();
  private stderr: string[] = [];
  private exited = false;
  private readonly child: ChildProcess;

  private constructor(child: ChildProcess, onExit: (code: number | null) => void) {
    this.child = child;
    createInterface({ input: child.stdout! }).on("line", (line) => this.receive(line));
    createInterface({ input: child.stderr! }).on("line", (line) => {
      this.stderr.push(line);
      if (this.stderr.length > STDERR_LINES) this.stderr.shift();
    });
    const end = (error: Error) => {
      if (this.exited) return;
      this.exited = true;
      for (const p of this.pending.values()) (clearTimeout(p.timer), p.reject(error));
      this.pending.clear();
    };
    child.on("error", (error) => (end(error), onExit(null)));
    child.on("exit", (code) => (end(new Error(`add-on process ended (code ${code})${this.stderr.length ? `: ${this.stderr.slice(-3).join(" | ")}` : ""}`)), onExit(code)));
  }

  /** Starts the add-on's process in its folder; `onExit` is called once when it ends for any reason. */
  static start(folder: string, start: AddonStart, onExit: (code: number | null) => void = () => {}): AddonClient {
    const node = start.command === "{node}";
    const command = node ? process.execPath : resolve(folder, start.command);
    if (!node && !isInside(folder, command, false)) throw new Error(`add-on command outside its folder: ${start.command}`);
    const child = spawn(command, start.args ?? [], {
      cwd: folder, windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
      // MCEdge's own runtime is Electron in the app; ELECTRON_RUN_AS_NODE makes it plain Node for the add-on.
      env: { ...process.env, ...(node ? { ELECTRON_RUN_AS_NODE: "1" } : {}) },
    });
    return new AddonClient(child, onExit);
  }

  get pid(): number | undefined {
    return this.child.pid;
  }

  get alive(): boolean {
    return !this.exited;
  }

  request<T>(method: string, params?: unknown, options: { onProgress?: (progress: Progress) => void; timeoutMs?: number } = {}): Promise<T> {
    if (this.exited) return Promise.reject(new Error("add-on process is not running"));
    const id = this.next++;
    return new Promise<T>((resolvePromise, reject) => {
      const pending: Pending = { resolve: resolvePromise as (v: unknown) => void, reject, onProgress: options.onProgress };
      if (options.timeoutMs) pending.timer = setTimeout(() => (this.pending.delete(id), reject(new Error(`add-on did not answer ${method} in ${options.timeoutMs} ms`))), options.timeoutMs);
      this.pending.set(id, pending);
      this.child.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) }) + "\n");
    });
  }

  health(timeoutMs = 15_000): Promise<HealthResult> {
    return this.request<HealthResult>("health", undefined, { timeoutMs });
  }

  /** Closes stdin (the add-on's cue to exit) and kills the process if it is still there after `graceMs`. */
  async stop(graceMs = 2000): Promise<void> {
    if (this.exited) return;
    const ended = new Promise<void>((r) => this.child.once("exit", () => r()));
    this.child.stdin!.end();
    const timer = setTimeout(() => this.child.kill(), graceMs);
    await ended;
    clearTimeout(timer);
  }

  /** Ends the process at once (app quit). */
  kill(): void {
    if (!this.exited) this.child.kill();
  }

  private receive(line: string): void {
    let message: { id?: number; method?: string; params?: { id?: number } & Progress; result?: unknown; error?: { message?: string } };
    try {
      message = JSON.parse(line);
    } catch {
      return; // Not a protocol line (a stray print of the add-on).
    }
    if (message.method === "progress" && typeof message.params?.id === "number") {
      this.pending.get(message.params.id)?.onProgress?.({ step: message.params.step, steps: message.params.steps });
      return;
    }
    if (typeof message.id !== "number") return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    this.pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.error) pending.reject(new Error(message.error.message ?? "add-on error"));
    else pending.resolve(message.result);
  }
}
