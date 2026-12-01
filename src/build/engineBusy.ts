import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../paths.ts";

/**
 * The one "engine busy" check (Q328): generating into out/<engine> deletes and rewrites src/, so it must not happen
 * while a game, a server or a Gradle task runs from that folder. The app (app/main/engineRuns.ts) and the MCP server
 * (src/mcp/server.ts) each keep the list of their own runs and ask here before any generation.
 */
export type EngineRunKind = "client" | "server" | "debug" | "gradle" | "build";
export interface EngineRun {
  engine: string;
  kind: EngineRunKind;
  /** Player of a client run. */
  player?: string;
}

const GAMES: EngineRunKind[] = ["client", "server", "debug"];
export const isGame = (run: EngineRun) => GAMES.includes(run.kind);

/** English text of a UI string, for the MCP server and the CLI. */
export function englishText(key: string): string {
  try {
    return JSON.parse(readFileSync(join(ROOT, "config", "ui-strings", "en.json"), "utf8"))[key] ?? key;
  } catch {
    return key;
  }
}

/**
 * Why the engine's project cannot be touched now, naming the run in the way; undefined when it is free. Builds and Gradle
 * tasks always block. Games (client, server, debug client) block only when `generating`: a client may start from the
 * project as it was generated last, so a second client or a client joining a running server is not in the way.
 */
export function engineBusyMessage(engineId: string, runs: Iterable<EngineRun>, text: (key: string) => string, options: { generating?: boolean } = {}): string | undefined {
  const generating = options.generating ?? true;
  const blocking = [...runs].find((run) => run.engine === engineId && (generating || !isGame(run)));
  if (!blocking) return undefined;
  const what = text(`engine.busy.${blocking.kind}`).replace("{player}", blocking.player ?? "");
  return text("engine.busy").replace("{engine}", engineId).replace("{what}", what);
}

/** Notes a build or export of the engine and gives the function that ends it; throws the busy message when it cannot start. */
export type ClaimEngine = (engineId: string) => () => void;
