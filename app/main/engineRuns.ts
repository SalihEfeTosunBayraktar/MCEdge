import { engineBusyMessage, isGame, type EngineRun } from "../../src/build/engineBusy.ts";
import { buildText } from "./buildGuard.ts";

/** What runs from out/<engine> in this app now: builds, exports, clients, servers, Gradle tasks (Q328). */
const running = new Set<EngineRun>();

/** Notes a run of an engine; the returned function ends it. */
export function engineRunStarted(run: EngineRun): () => void {
  running.add(run);
  return () => void running.delete(run);
}

/**
 * Why the engine cannot be generated into now (UI language), undefined when it is free. `generating: false` is for a start
 * that uses the project as it was generated last: only a build or Gradle task is in its way, not a running game.
 */
export const engineBusyText = (engineId: string, generating = true): string | undefined =>
  engineBusyMessage(engineId, running, buildText, { generating });

/** Why no Gradle process of this app can be stopped now: the first engine that is busy; undefined when all are free. */
export const anyEngineBusyText = (): string | undefined => {
  const [first] = running;
  return first && engineBusyText(first.engine);
};

/** True while a client, server or debug client of the engine runs here. */
export const engineGameRunning = (engineId: string): boolean => [...running].some((run) => run.engine === engineId && isGame(run));
