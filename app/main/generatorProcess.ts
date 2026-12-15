import { existsSync } from "node:fs";
import { join } from "node:path";
import { utilityProcess, type UtilityProcess } from "electron";
import type { GeneratorJobs, GeneratorMessage, GeneratorReply } from "./generatorWorker.ts";

/**
 * Q302: generation (build, export, Regenerate code, runs, locked code) runs in a utility process, one per job, so the
 * main process keeps serving IPC (autosave, element switch, console lines) while about 1,400 files are written.
 * `stop` kills the job (Cancel task); `done` rejects with the generator's own error message, as the in-process call threw.
 */
export interface GeneratorRun<T> {
  done: Promise<T>;
  stop(): void;
}

/** The worker bundle (vite.generator.config.ts, built by `npm run build:app`): out/generator next to out/main, in app.asar when installed. */
const WORKER = join(__dirname, "..", "generator", "index.js");

/** Jobs run one after another, as they did on the main thread, so two never write the same out folder at once. */
let queue: Promise<unknown> = Promise.resolve();

export function generator<K extends keyof GeneratorJobs>(kind: K, ...args: Parameters<GeneratorJobs[K]>): GeneratorRun<ReturnType<GeneratorJobs[K]>> {
  let stopped = false;
  let kill = () => {};
  const done = queue.then(() => new Promise<ReturnType<GeneratorJobs[K]>>((resolve, reject) => {
    if (stopped) return reject(new Error("cancelled"));
    if (!existsSync(WORKER)) return reject(new Error(`generator bundle missing: ${WORKER} (npm run build:app)`));
    const child = utilityProcess.fork(WORKER, [], { serviceName: "MCEdge generator" });
    let replied = false;
    kill = () => child.kill();
    child.once("spawn", () => child.postMessage({ kind, args }));
    child.once("message", (reply: GeneratorReply) => {
      replied = true;
      child.kill();
      if (reply.ok) resolve(reply.value as ReturnType<GeneratorJobs[K]>);
      else reject(new Error(reply.message));
    });
    child.once("exit", (code) => {
      if (!replied) reject(new Error(stopped ? "cancelled" : `generator process exited with code ${code}`));
    });
  }));
  queue = done.catch(() => {});
  return { done, stop: () => ((stopped = true), kill()) };
}

/** A generation of one engine's project into outDir; resolves to `{ skipped, warnings }`. */
export const generateInChild = (dir: string, engineId: string, outDir: string, options?: Parameters<GeneratorJobs["generate"]>[3]) =>
  generator("generate", dir, engineId, outDir, options ?? {});

type GenerateResult = ReturnType<GeneratorJobs["generate"]>;

/** Generations of several engines in one process: what build, export and Regenerate code use for their engines. */
export interface GeneratorSession {
  generate(dir: string, engineId: string, outDir: string, options?: Parameters<GeneratorJobs["generate"]>[3]): GeneratorRun<GenerateResult>;
  /** Ends the process; call when the engines are done. */
  close(): void;
}

/**
 * Q466: one utility process serves the engines of a build one after another, so the project is loaded once (later engines
 * re-read only the files that changed) and decoded PNGs are shared. Jobs still take turns with every other generator job;
 * `stop` kills the process (Cancel task) and a later generate starts a new one.
 */
export function generatorSession(): GeneratorSession {
  let child: UtilityProcess | undefined;
  let spawned: Promise<void> | undefined;
  let next = 0;
  const pending = new Map<number, { resolve: (value: GenerateResult) => void; reject: (error: Error) => void; stopped: () => boolean }>();
  const start = (): UtilityProcess => {
    const proc = utilityProcess.fork(WORKER, [], { serviceName: "MCEdge generator" });
    spawned = new Promise((resolve) => proc.once("spawn", () => resolve()));
    proc.on("message", (reply: GeneratorReply) => {
      const job = reply.id === undefined ? undefined : pending.get(reply.id);
      if (!job) return;
      pending.delete(reply.id!);
      if (reply.ok) job.resolve(reply.value as GenerateResult);
      else job.reject(new Error(reply.message));
    });
    proc.once("exit", (code) => {
      if (child === proc) child = undefined;
      for (const [id, job] of pending) {
        pending.delete(id);
        job.reject(new Error(job.stopped() ? "cancelled" : `generator process exited with code ${code}`));
      }
    });
    return proc;
  };
  return {
    generate(dir, engineId, outDir, options = {}) {
      let stopped = false;
      let kill = () => {};
      const done = queue.then(() => new Promise<GenerateResult>((resolve, reject) => {
        if (stopped) return reject(new Error("cancelled"));
        if (!existsSync(WORKER)) return reject(new Error(`generator bundle missing: ${WORKER} (npm run build:app)`));
        const proc = (child ??= start());
        const id = next++;
        pending.set(id, { resolve, reject, stopped: () => stopped });
        kill = () => proc.kill();
        void spawned!.then(() => proc.postMessage({ kind: "generate", args: [dir, engineId, outDir, options], id, session: true } satisfies GeneratorMessage));
      }));
      queue = done.catch(() => {});
      return { done, stop: () => ((stopped = true), kill()) };
    },
    close() {
      child?.kill();
      child = undefined;
    },
  };
}
