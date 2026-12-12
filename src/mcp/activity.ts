import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { appendActivity, writeRunning, type ActivityEntry, type RunningCall } from "../live/activity.ts";
import { appRunning, approvalTimeoutMs, askApproval, EXECUTION_CONFIG, isHeavyTool } from "../live/approval.ts";
import { ackNote, readNotes } from "../live/notes.ts";
import { currentTask, listTasks } from "../live/tasks.ts";
import { FileTracker, storeChanges } from "../live/timeline.ts";
import { READ_ONLY, targetOf } from "./live.ts";

type Text = { content: { type: "text"; text: string }[]; isError?: boolean };

/** Calls that run for minutes or touch only build output: logged, but not compared before and after. */
const NOT_COMPARED = /^(build|export_jar|publish_mod|run_client|run_server|stop_client|stop_server|debug_client|stop_debug_client|gradle_task|server_command|observe_run|git_push|begin_step|ack_note|open_project)$/;
/** Timeline tools whose `id` names a note or a task, not a procedure: they have no target. */
const NO_TARGET = /^(begin_step|read_notes|ack_note|list_tasks|claim_task|update_task|complete_task)$/;
/** One MCP server run is one agent session; its calls and the tasks it claims carry this id. */
export const SESSION = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** Calls, steps and the named model go on when the server opens another project (Q314): ids stay unique within the session. */
let calls = 0;
let steps = 0;
/** The model the agent named in begin_step (KUYRUK 195): MCP's clientInfo names the client, not the model. */
let model: string | undefined;
/** Without an explicit step, a pause this long starts a new one. */
const STEP_GAP_MS = 30_000;
/** An explicit step (begin_step) ends after this long without calls. */
const NAMED_STEP_GAP_MS = 5 * 60_000;

/**
 * The agent timeline (KUYRUK 144): every MCP call is logged to .mcedge/live/activity.jsonl with its session, step,
 * target and a field-level diff of the files it changed; the before/after goes to changes.jsonl so the user can undo
 * a step or the whole session in the app. Steps start with begin_step, or on their own when the agent moves from a
 * change to another target or pauses. Every result mentions notes the user left that the agent has not seen yet.
 * Must run before the tools are registered.
 */
export function registerActivityTools(server: McpServer, root: string, options: { allowHeadless?: boolean } = {}): void {
  const session = SESSION;
  const allowHeadless = options.allowHeadless || process.env[EXECUTION_CONFIG.headlessEnv] === "1";
  /** The user chose "Allow for this agent session" in the app: this server run (one session) runs without asking again. */
  let sessionAllowed = false;
  const client = () => server.server.getClientVersion()?.name;
  const clientVersion = () => server.server.getClientVersion()?.version;
  const tracker = new FileTracker(root);
  const step = { n: 0, title: undefined as string | undefined, named: false, lastAt: 0, lastTarget: undefined as string | undefined, lastChanged: false };
  const told = new Set<string>();
  /** Calls of this session that have started and not returned (Q428); the app shows them as working. */
  const running = new Map<string, RunningCall>();
  const publishRunning = () => void safe(() => writeRunning(root, session, [...running.values()]));
  /** Compared calls run one at a time, so each one's before/after is its own. */
  let queue: Promise<unknown> = Promise.resolve();

  const stepFor = (target: string | undefined, now: number) => {
    const gap = now - step.lastAt;
    const fresh = step.n === 0 || (step.named ? gap > NAMED_STEP_GAP_MS : gap > STEP_GAP_MS || (step.lastChanged && target !== step.lastTarget));
    if (fresh) Object.assign(step, { n: ++steps, title: undefined, named: false });
    step.lastAt = now;
    step.lastTarget = target;
  };

  /**
   * Heavy tools (config/agent-execution.json) never run behind the user's back (Q255): the app must have the project
   * open, and unless its policy is Allow the user confirms in the app. Returns the refusal, or nothing to go ahead.
   */
  const gate = async (tool: string, args: Record<string, unknown> | undefined): Promise<Text | undefined> => {
    if (!isHeavyTool(tool)) return undefined;
    const refuse = (message: string): Text => ({ content: [{ type: "text", text: `[MCEdge] ${tool} was not run. ${message}` }], isError: true });
    const app = appRunning(root);
    if (!app) {
      return allowHeadless ? undefined : refuse(`The MCEdge app is not open with this project, and nothing may start in the background without the user knowing. `
        + `Ask the user to open MCEdge with this project, then call ${tool} again. For unattended runs the user can restart this MCP server with ${EXECUTION_CONFIG.headlessFlag} (or ${EXECUTION_CONFIG.headlessEnv}=1).`);
    }
    if (app.agentRuns === "allow" || sessionAllowed) return undefined;
    const summary = JSON.stringify(args ?? {});
    const answer = await askApproval(root, { tool, summary: summary.length > 200 ? `${summary.slice(0, 200)}...` : summary, client: client(), session });
    if (answer === "session") sessionAllowed = true;
    if (answer === "once" || answer === "session") return undefined;
    return refuse(answer === "deny" ? "The user denied it in the MCEdge app. Do not retry; ask the user what to do instead."
      : `The user did not answer in the MCEdge app within ${Math.round(approvalTimeoutMs() / 1000)} seconds. Ask the user to look at the MCEdge window, then call ${tool} again.`);
  };

  const original = server.registerTool.bind(server) as (...args: unknown[]) => unknown;
  (server as unknown as { registerTool: (...args: unknown[]) => unknown }).registerTool = (name: unknown, config: unknown, handler: unknown) => {
    const tool = String(name);
    const hasArgs = !!(config as { inputSchema?: unknown })?.inputSchema;
    const run = handler as (...a: unknown[]) => Promise<Text> | Text;
    const wrapped = async (...params: unknown[]) => {
      const args = (hasArgs ? params[0] : {}) as Record<string, unknown>;
      const read = READ_ONLY.test(tool);
      const compared = !read && !NOT_COMPARED.test(tool);
      const target = NO_TARGET.test(tool) ? undefined : targetOf(args ?? {});
      const id = `${session}.${++calls}`;
      running.set(id, { call: id, session, client: client(), tool, ...(target ? { target } : {}), at: new Date().toISOString() });
      publishRunning();
      const call = async (): Promise<[Text, ActivityEntry]> => {
        const refusal = await gate(tool, args);
        if (compared && !refusal) safe(() => tracker.before());
        const result = refusal ?? await run(...params);
        const entry: ActivityEntry = { at: new Date().toISOString(), actor: "agent", client: client(), session, call: id, tool, target };
        const version = clientVersion();
        if (version) entry.clientVersion = version;
        if (model) entry.model = model;
        if (read) entry.read = true;
        if (result.isError) entry.error = true;
        const task = safe(() => currentTask(root, session));
        if (task) entry.task = task;
        if (compared && !refusal) {
          safe(() => {
            const diff = tracker.after();
            if (!diff.changes.length) return;
            entry.changes = diff.changes;
            entry.undoable = !!diff.stored;
            if (diff.stored) storeChanges(root, id, diff.stored);
          });
        }
        const fields = isRecord(args?.values) ? Object.keys(args.values) : entry.changes?.flatMap((c) => c.fields?.map((f) => f.key) ?? []).filter((k) => k !== "$schema");
        if (fields?.length) entry.fields = [...new Set(fields)];
        return [result, entry];
      };
      let finished: [Text, ActivityEntry];
      try {
        finished = await (compared ? (queue = queue.then(call, call)) as Promise<[Text, ActivityEntry]> : call());
      } finally {
        running.delete(id);
        publishRunning();
      }
      const [result, entry] = finished;
      if (tool !== "begin_step") stepFor(target, Date.now());
      entry.step = step.n;
      if (step.title) entry.stepTitle = step.title;
      step.lastChanged = !!entry.changes?.length;
      safe(() => appendActivity(root, entry));
      return withNotes(result, tool);
    };
    // The agent reads the rule where it picks the tool.
    const described = isHeavyTool(tool) && config ? { ...(config as object), description: `${(config as { description?: string }).description ?? ""} Needs the MCEdge app open with this project; the user may be asked to confirm (Q255).`.trim() } : config;
    return original(name, described, wrapped);
  };

  /** Tells the agent about notes and open tasks it has not been told of yet, after the tool's own result. */
  const withNotes = (result: Text, tool: string): Text => {
    const notes = safe(() => readNotes(root).filter((n) => !n.ack && !told.has(n.id))) ?? [];
    const tasks = safe(() => listTasks(root).filter((t) => t.status === "open" && !told.has(`${t.id}@${t.updated}`))) ?? [];
    notes.forEach((n) => told.add(n.id));
    tasks.forEach((t) => told.add(`${t.id}@${t.updated}`));
    // list_tasks already shows the tasks.
    if (tool === "list_tasks") tasks.length = 0;
    if (!notes.length && !tasks.length) return result;
    const lines = [
      ...(notes.length ? [`[MCEdge] The user left ${notes.length} note(s) for you in the app:`, ...notes.map((n) => `- ${n.id}${n.target ? ` (${n.target})` : ""}: ${n.text}`), "Acknowledge each with ack_note when handled."] : []),
      ...(tasks.length ? [`[MCEdge] ${tasks.length} open task(s) from the user:`, ...tasks.map((t) => `- ${t.id}${t.source.target ? ` (${t.source.target}${t.source.field ? `#${t.source.field}` : ""})` : ""}: ${t.title}`), "See list_tasks; claim_task before working on one."] : []),
    ];
    return { ...result, content: [...result.content, { type: "text", text: lines.join("\n") }] };
  };

  server.registerTool("begin_step", {
    description: "Start a named step of your work (\"Add ruby armor set\"). The user sees your calls grouped under it in the app's agent timeline "
      + "and can undo the whole step in one click. Without it, steps start on their own when you move to another target or pause.",
    inputSchema: {
      title: z.string().min(1).describe("What this step does, in a few words"),
      model: z.string().optional().describe("The model you run on (\"claude-opus-4-5\", \"gpt-5-codex\", \"gemini-2.5-pro\", \"deepseek-chat\"); "
        + "the app files your session under it. Given once, it holds for the rest of the session."),
    },
  }, ({ title, model: named }) => {
    if (named?.trim()) model = named.trim();
    Object.assign(step, { n: ++steps, title, named: true, lastAt: Date.now(), lastChanged: false });
    return { content: [{ type: "text" as const, text: `step ${step.n}: ${title}` }] };
  });

  server.registerTool("read_notes", {
    description: "Notes the user left for you in the MCEdge app (Agents panel), each with its id, time, text and what it is about "
      + "(\"item/ruby\" or \"item/ruby#stackSize\"). Unacknowledged ones by default. Acknowledge each with ack_note once handled.",
    inputSchema: { all: z.boolean().optional().describe("Also the ones already acknowledged") },
  }, ({ all }) => {
    const notes = readNotes(root).filter((n) => all || !n.ack);
    notes.forEach((n) => told.add(n.id));
    return { content: [{ type: "text" as const, text: JSON.stringify(notes, null, 2) }] };
  });

  server.registerTool("ack_note", {
    description: "Acknowledge a note of the user (read_notes), optionally with a short reply the app shows under it.",
    inputSchema: { id: z.string(), reply: z.string().optional() },
  }, ({ id, reply }) => {
    try {
      return { content: [{ type: "text" as const, text: JSON.stringify(ackNote(root, id, reply, client()), null, 2) }] };
    } catch (error) {
      return { content: [{ type: "text" as const, text: error instanceof Error ? error.message : String(error) }], isError: true };
    }
  });
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The timeline is a courtesy: a read-only folder or a file in use must not fail the tool. */
function safe<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}
