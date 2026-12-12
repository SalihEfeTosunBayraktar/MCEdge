import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { isAbsolute, relative, resolve } from "node:path";
import { z } from "zod";
import EXECUTION from "../../config/agent-execution.json" with { type: "json" };
import { isInside } from "../fsSafe.ts";
import { isProjectDir, loadProject } from "../ir/storage.ts";
import { isGradleModProject, loadGradleModProject } from "../projects/gradleMod.ts";

type Text = { content: { type: "text"; text: string }[]; isError?: boolean };
type Guard = (fn: () => Promise<Text> | Text) => Promise<Text>;
type Register = McpServer["registerTool"];

const TOOL = "open_project";

export type ProjectKind = "mcedge" | "gradle";
export function projectKind(root: string): ProjectKind {
  const kind = isProjectDir(root) ? "mcedge" : isGradleModProject(root) ? "gradle" : undefined;
  if (!kind) throw new Error(`not an MCEdge project or Gradle mod: ${root}`);
  return kind;
}

/** A project whose tools are registered: what of it still runs (a game, a Gradle task), in words. */
export interface OpenProject { running(): string[] }

/**
 * The project an MCP server has open, and the switch to another one (Q314). The tools of a project are closed over its
 * folder, so a switch removes all of them and registers the new project's: no tool is left that writes to the old one.
 */
export class ProjectHost {
  root: string;
  private open?: OpenProject;
  private tools: { remove(): void }[] = [];
  /** Counts the switches. The SDK waits (input validation) between finding a tool and calling it: a switch may come between. */
  private turn = 0;
  /** Tool calls that have not answered yet; they work on the open project until they do. */
  private calls: string[] = [];
  private server: McpServer;
  private allowed: string[];
  private registerTools: (root: string) => OpenProject;
  private plain: Register;

  constructor(server: McpServer, root: string, allowed: string[], registerTools: (root: string) => OpenProject) {
    this.server = server;
    this.root = resolve(root);
    // The project the server was started on can always be opened again.
    this.allowed = [this.root, ...allowed.map((dir) => resolve(dir))];
    this.registerTools = registerTools;
    this.plain = server.registerTool.bind(server) as Register;
  }

  /** Registers the tools of a project, counting their calls around the wrappers the tools get (timeline, presence). */
  start(root = this.root): void {
    const added: { remove(): void }[] = [];
    const turn = ++this.turn;
    this.server.registerTool = ((name: string, config: unknown, handler: (...args: unknown[]) => unknown) => {
      const tool = this.plain(name, config as never, (async (...args: unknown[]) => {
        if (turn !== this.turn) return { content: [{ type: "text", text: `${name} was not run: ${TOOL} opened ${this.root} meanwhile; call it again.` }], isError: true };
        this.calls.push(name);
        try {
          return await handler(...args);
        } finally {
          this.calls.splice(this.calls.indexOf(name), 1);
        }
      }) as never);
      added.push(tool);
      return tool;
    }) as unknown as Register;
    try {
      this.open = this.registerTools(root);
    } catch (error) {
      added.forEach((tool) => tool.remove());
      throw error;
    }
    this.tools = added;
    this.root = root;
  }

  private refusal(dir: string): string | undefined {
    if (!isAbsolute(dir)) return `dir must be an absolute path: ${dir}`;
    if (!this.allowed.some((folder) => isInside(folder, dir))) {
      return `not allowed: ${dir}. This server opens projects in ${this.allowed.join(", ")}. `
        + `The user can allow a folder by restarting it with ${EXECUTION.projectsFlag} <folder> (a project, or a folder with projects in it).`;
    }
    const others = [...this.calls];
    others.splice(others.indexOf(TOOL), 1);
    if (others.length) return `${others.join(", ")} still runs on the open project; wait for it, then call ${TOOL} again.`;
    const running = this.open?.running() ?? [];
    if (running.length) return `${running.join(", ")} of the open project is still running; stop it, then call ${TOOL} again.`;
    return undefined;
  }

  /** Nothing in here waits, so no other call comes between the check and the switch. */
  switchTo(dir: string): { dir: string; kind: ProjectKind; name: string } {
    const refusal = this.refusal(dir);
    if (refusal) throw new Error(refusal);
    const root = resolve(dir);
    const kind = projectKind(root);
    // A project that does not load is found out before the open one is let go.
    const name = kind === "mcedge" ? loadProject(root).mod.name : loadGradleModProject(root).name;
    if (relative(this.root, root) !== "") {
      const before = this.root;
      this.tools.forEach((tool) => tool.remove());
      try {
        this.start(root);
      } catch (error) {
        this.start(before);
        throw error;
      }
    }
    return { dir: this.root, kind, name };
  }
}

export function registerOpenProjectTool(server: McpServer, host: ProjectHost, guard: Guard): void {
  server.registerTool(
    TOOL,
    {
      description: "Work on another project from now on: every tool then reads and writes that project, and the tool list follows its kind (MCEdge project or Gradle mod). "
        + `Only projects in folders the user allowed when starting this server (${EXECUTION.projectsFlag}); also one made by create_project or import_workspace_zip there. `
        + "Refused while another call, a game or a Gradle task of the open project runs. project_info says which project is open.",
      inputSchema: { dir: z.string().describe("Absolute folder of the project") },
    },
    ({ dir }) => guard(() => ({ content: [{ type: "text", text: JSON.stringify(host.switchTo(dir), null, 2) }] })),
  );
}
