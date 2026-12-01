import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BuildEvent } from "../shared/api.ts";
import { blocksBuild, classify } from "../../src/ir/problems.ts";
import { loadProblemSettings, loadProject } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { ROOT } from "../../src/paths.ts";
import { fillText, fsUserError, UserError } from "../../src/userError.ts";
import { readAppState } from "./appState.ts";

function strings(language: string): Record<string, string> {
  try {
    return JSON.parse(readFileSync(join(ROOT, "config", "ui-strings", `${language}.json`), "utf8"));
  } catch {
    return {};
  }
}

/** A build panel text in the UI language (English when missing). */
export const buildText = (key: string): string =>
  strings(readAppState().preferences?.language ?? "en")[key] ?? strings("en")[key] ?? key;

/** An error as the panels show it: a UserError or a file system failure in the UI language (Q337), anything else raw. */
export const errorMessage = (error: unknown): string => {
  const user = error instanceof UserError ? error : fsUserError(error);
  return user ? fillText(buildText(user.key), user.values) : error instanceof Error ? error.message : String(error);
};

/**
 * The validation the CLI runs before a build (Q321): errors stop the build, warnings and info go to the panel and the
 * build goes on, ignored problems stay quiet. True when the build may go on.
 */
export function checkProject(dir: string, line: (text: string) => void): boolean {
  const { shown } = classify(validateProject(loadProject(dir), dir), loadProblemSettings(dir));
  if (!shown.length) return true;
  const blocked = blocksBuild(shown);
  line(`[mcedge] ${buildText(blocked ? "build.invalidProject" : "build.projectWarnings")}`);
  shown.forEach((issue) => line(`  ${issue.severity ?? "error"}: ${issue.path}: ${issue.message}`));
  return !blocked;
}

/**
 * The build events of a batch of engines (Q321): every engine that got a start, or was asked for, ends with exactly one
 * done, whatever fails (the renderer waits for it; without it Build, Run and Export stay disabled). `close` is the single
 * exit of a build, export or regenerate: it ends the engines still open as failed, with the error in the panel.
 */
export function buildEvents(sender: { send(channel: string, event: BuildEvent): void }, engineIds: string[], cancelled: () => boolean) {
  const open = new Set(engineIds);
  const send = (event: BuildEvent) => {
    if (event.type === "done") open.delete(event.engineId);
    sender.send("build:event", event);
  };
  return {
    send,
    close(error?: unknown) {
      for (const engineId of [...open]) {
        if (error !== undefined) send({ type: "line", engineId, line: `[mcedge] ${buildText("build.error")}: ${errorMessage(error)}` });
        send({ type: "done", engineId, ok: false, ...(cancelled() ? { stopped: true } : {}) });
      }
    },
  };
}
