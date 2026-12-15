/**
 * Q302: the generator's entry in an Electron utility process (started by generatorProcess.ts), so the 5-6 s of a
 * generation never block the main process. One job per process: the project is read from disk here, the reply is the
 * job's plain result or its error message. Plain Node: no Electron module is used; MCEDGE_ROOT comes in the env.
 */
import { listEngines } from "../../src/engines/registry.ts";
import { generateTarget } from "../../src/generator/generate.ts";
import { codeEditView, saveFileEdits, writeCodeEdits, type CodeEdit } from "../../src/generator/codeEdits.ts";
import { lockElementCode, unlockElementCode } from "../../src/generator/lockedCode.ts";
import type { ProbeOptions } from "../../src/generator/typeModule.ts";
import { enableProjectCache, loadProject } from "../../src/ir/storage.ts";
import { openPngCache } from "../../src/generator/png.ts";

const engineOf = (id: string) => {
  const engine = listEngines().find((e) => e.id === id);
  if (!engine) throw new Error(`unknown engine ${id}`);
  return engine;
};

export const jobs = {
  generate: (dir: string, engineId: string, outDir: string, options: { probe?: ProbeOptions } = {}) => generateTarget(loadProject(dir), dir, engineOf(engineId), outDir, options),
  lock: (dir: string, type: string, id: string) => lockElementCode(loadProject(dir), dir, type, id),
  unlock: (dir: string, type: string, id: string, force: boolean) => unlockElementCode(loadProject(dir), dir, type, id, force),
  // Code edits (Q411): the dialog's view of one element on one engine, saving an edited file, replacing the list.
  codeEdits: (dir: string, type: string, id: string, engineId?: string) => codeEditView(loadProject(dir), dir, type, id, engineId),
  saveCodeEdits: (dir: string, type: string, id: string, engineId: string, file: string, text: string) => {
    saveFileEdits(loadProject(dir), dir, type, id, engineId, file, text);
    return codeEditView(loadProject(dir), dir, type, id, engineId);
  },
  setCodeEdits: (dir: string, type: string, id: string, edits: CodeEdit[], engineId?: string) => {
    writeCodeEdits(loadProject(dir), dir, type, id, edits);
    return codeEditView(loadProject(dir), dir, type, id, engineId);
  },
};
export type GeneratorJobs = typeof jobs;
export type GeneratorReply = { id?: number; ok: true; value: unknown } | { id?: number; ok: false; message: string };
export interface GeneratorMessage { kind: keyof GeneratorJobs; args: unknown[]; id?: number; session?: boolean }

let session = false;
process.parentPort?.on("message", ({ data }: { data: GeneratorMessage }) => {
  // Q466: a build's process generates engine after engine; the project is read once (then only the files that changed)
  // and decoded PNGs are kept for the next engine. Only generate jobs run in a session.
  if (data.session && !session) {
    session = true;
    enableProjectCache();
    openPngCache();
  }
  let reply: GeneratorReply;
  try {
    reply = { id: data.id, ok: true, value: (jobs[data.kind] as (...a: unknown[]) => unknown)(...data.args) };
  } catch (error) {
    reply = { id: data.id, ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  process.parentPort.postMessage(reply);
});
