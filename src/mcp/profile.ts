import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadProject } from "../ir/storage.ts";
import { projectHints } from "../profile/hints.ts";
import { compareReports, inspectThreads, listReports, measure, readReport } from "../profile/measure.ts";
import { DEFAULT_PLAYER } from "../build/players.ts";
import { playerArg, type Run, type Runs } from "./runs.ts";

type Text = { content: { type: "text"; text: string }[]; isError?: boolean };
type Guard = (fn: () => Promise<Text> | Text) => Promise<Text>;
const json = (value: unknown): Text => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });

/**
 * Profiler and debugging of running games for agents (Q384): Flight Recorder measurements of a client or server MCEdge
 * started, pointed at elements and procedure blocks, saved reports and their comparison, thread dumps of a stuck game,
 * and hints from the project's files. docs/MCP.md.
 */
export function registerProfileTools(server: McpServer, root: string, runs: Runs, guard: Guard): void {
  const sideArg = z.enum(["client", "server"]);
  /** The running game of a side: the server, or the client of a player (the debug client when Dev has none). */
  const runOf = (side: "client" | "server", player?: string): Run => {
    const run = side === "server" ? runs.server : runs.client(player).run || player ? runs.client(player) : runs.debug;
    if (!run.run?.pid || !run.engine) throw new Error(side === "server" ? "no server started by run_server is running" : `no client of ${player ?? DEFAULT_PLAYER} started by run_client is running`);
    return run;
  };

  server.registerTool(
    "profile_run",
    {
      description: "Measure the running client or server (started by run_client / run_server, best with profile: true) for N seconds with Java Flight Recorder: "
        + "which elements and procedure blocks the game's main thread spends its time in (share of its samples, `elements`, `blocks`, `methods`, and `calls`: the game methods the mod calls into), "
        + "server tick times (mspt, tps, p95/p99) over RCON, client frame times (fps, 1 % low, p99, stutters; only with run_client profile: true), garbage collection, heap after a collection, "
        + "allocation per second by element, CPU, lock waits, and `hints`: what is worth a look, with the element to open. Nothing is added to the mod except the frame counter. "
        + "The report is saved in out/profiles (profile_reports lists them, compare_profiles compares two).",
      inputSchema: {
        side: sideArg,
        seconds: z.number().int().min(5).max(300).optional().describe("Measured seconds; default 30"),
        username: playerArg.describe(`Client only: the player's client; default ${DEFAULT_PLAYER}`),
        keepRecording: z.boolean().optional().describe("Also keep the raw .jfr next to the report (JDK Mission Control opens it)"),
      },
    },
    ({ side, seconds, username, keepRecording }) => guard(async () => {
      const run = runOf(side, username);
      if (side === "server" && !run.ready.has("server")) throw new Error("the server is not ready yet; wait for \"Done (\" in server_log");
      return json(await measure({ root, engine: run.engine!, side, gradlePid: run.run!.pid!, seconds: seconds ?? 30, rcon: side === "server" ? run.rcon : undefined, player: username ?? DEFAULT_PLAYER, keepRecording }));
    }),
  );

  server.registerTool(
    "thread_dump",
    {
      description: "What a running client or server is doing right now, for a game that hangs or stutters: a deadlock if there is one, the main thread's stack "
        + "(Server thread / Render thread) and every thread inside the mod's code, each pointed at its element and procedure block (`origin`).",
      inputSchema: { side: sideArg, username: playerArg.describe(`Client only; default ${DEFAULT_PLAYER}`) },
    },
    ({ side, username }) => guard(async () => {
      const run = runOf(side, username);
      return json(await inspectThreads(root, run.engine!, side, run.run!.pid!));
    }),
  );

  server.registerTool("profile_reports", { description: "Saved profile_run reports of the project (out/profiles), newest first." }, () => guard(() => json(listReports(root))));
  server.registerTool(
    "read_profile",
    { description: "A saved profile_run report in full.", inputSchema: { file: z.string().describe("File name from profile_reports") } },
    ({ file }) => guard(() => json(readReport(root, file))),
  );
  server.registerTool(
    "compare_profiles",
    {
      description: "Compare two saved reports (before and after a change): tick and frame times, the mod's share, allocation, GC, heap and CPU in both, and each element's share in both, biggest change first.",
      inputSchema: { before: z.string(), after: z.string() },
    },
    ({ before, after }) => guard(() => json(compareReports(root, before, after))),
  );
  server.registerTool(
    "optimization_hints",
    {
      description: "Hints from the project's files alone, no run needed: procedures that search for entities or run commands every tick or every frame (with the trigger that runs them and the block), "
        + "very large tick procedures, oversized textures and the textures' memory. Each hint has an id, a level, the element (target) and block to open, and its values.",
    },
    () => guard(() => json(projectHints(loadProject(root), root))),
  );
}
