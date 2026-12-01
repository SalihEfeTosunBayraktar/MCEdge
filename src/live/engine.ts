import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LIVE_DIR, liveDir } from "./activity.ts";

/**
 * The target engine the user last selected in the app (Q366) and last ran, kept in .mcedge/live/engine.json: per user and
 * project, never versioned (the folder ignores itself, so it makes no git diff and collaborators keep their own), and next to
 * the other live state so the MCP server can read it (project_info, Q367).
 */
export interface EngineChoice {
  engineId: string;
  /** ISO time of the selection. */
  selectedAt: string;
  /** ISO time of the last run (client, server or Gradle task) from the app on this engine. */
  ranAt?: string;
}

const engineFile = (dir: string) => join(dir, LIVE_DIR, "engine.json");

export function readEngineChoice(dir: string): EngineChoice | undefined {
  try {
    const raw = existsSync(engineFile(dir)) ? (JSON.parse(readFileSync(engineFile(dir), "utf8")) as Partial<EngineChoice>) : undefined;
    return raw && typeof raw.engineId === "string" && raw.engineId ? { engineId: raw.engineId, selectedAt: String(raw.selectedAt ?? ""), ...(raw.ranAt ? { ranAt: String(raw.ranAt) } : {}) } : undefined;
  } catch {
    return undefined;
  }
}

/** Remembers `engineId` as the selection; `ran` also stamps a run. Choosing the same engine again keeps its earlier times. */
export function writeEngineChoice(dir: string, engineId: string, ran = false): EngineChoice {
  const now = new Date().toISOString();
  const before = readEngineChoice(dir);
  const same = before?.engineId === engineId;
  const choice: EngineChoice = { engineId, selectedAt: same ? before.selectedAt : now, ...(ran ? { ranAt: now } : same && before.ranAt ? { ranAt: before.ranAt } : {}) };
  liveDir(dir);
  writeFileSync(engineFile(dir), JSON.stringify(choice) + "\n");
  return choice;
}
