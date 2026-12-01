/**
 * Q302: the generator's entry in an Electron utility process (started by generatorProcess.ts), so the 5-6 s of a
 * generation never block the main process. One job per process: the project is read from disk here, the reply is the
 * job's plain result or its error message. Plain Node: no Electron module is used; MCEDGE_ROOT comes in the env.
 */
import { listEngines } from "../../src/engines/registry.ts";
import { generateTarget } from "../../src/generator/generate.ts";
import { lockElementCode, unlockElementCode } from "../../src/generator/lockedCode.ts";
import type { ProbeOptions } from "../../src/generator/typeModule.ts";
import { loadProject } from "../../src/ir/storage.ts";

const engineOf = (id: string) => {
  const engine = listEngines().find((e) => e.id === id);
  if (!engine) throw new Error(`unknown engine ${id}`);
  return engine;
};

export const jobs = {
  generate: (dir: string, engineId: string, outDir: string, options: { probe?: ProbeOptions } = {}) => generateTarget(loadProject(dir), dir, engineOf(engineId), outDir, options),
  lock: (dir: string, type: string, id: string) => lockElementCode(loadProject(dir), dir, type, id),
  unlock: (dir: string, type: string, id: string, force: boolean) => unlockElementCode(loadProject(dir), dir, type, id, force),
};
export type GeneratorJobs = typeof jobs;
export type GeneratorReply = { ok: true; value: unknown } | { ok: false; message: string };

process.parentPort?.once("message", ({ data }: { data: { kind: keyof GeneratorJobs; args: unknown[] } }) => {
  let reply: GeneratorReply;
  try {
    reply = { ok: true, value: (jobs[data.kind] as (...a: unknown[]) => unknown)(...data.args) };
  } catch (error) {
    reply = { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  process.parentPort.postMessage(reply);
});
