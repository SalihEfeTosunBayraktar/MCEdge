import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { createProject, PROJECT_TEMPLATES, suggestPackage } from "../ir/createProject.ts";
import { loadProject } from "../ir/storage.ts";
import { importWorkspace } from "../resources/files.ts";
import { importMcreatorWorkspace } from "../import/mcreator.ts";
import { localizeTypes, typeLabels, typeRegistry } from "../elements/registry.ts";
import { isAbsolute } from "node:path";

/** File > New project for agents (KUYRUK 126). */

type Text = { content: { type: "text"; text: string }[]; isError?: boolean };
type Guard = (fn: () => Promise<Text> | Text) => Promise<Text>;
const json = (value: unknown): Text => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });

export function registerCreateProjectTool(server: McpServer, guard: Guard): void {
  server.registerTool(
    "create_project",
    {
      description: "Create a new MCEdge project folder (File > New project): <parent>/<folder or modId> with the mod id, name, package and target engines. Template \"empty\" has no "
        + "elements; \"example\" starts from the bundled example (item, block, tool, recipes, creative tab) renamed to the new mod id and package. The folder must not exist or be empty. "
        + "This server stays on its own project; open_project moves it to the new one when the user allowed the folder, else start `mcedge mcp <new folder>`.",
      inputSchema: {
        parent: z.string().describe("Absolute folder the project folder is made in"),
        name: z.string().min(1),
        modId: z.string(),
        package: z.string().optional().describe("Java package; com.<author or example>.<modId> when left out"),
        engines: z.array(z.string()).optional().describe("Engine ids the project targets, active ones only (list_engines); all when left out"),
        template: z.enum(PROJECT_TEMPLATES).default("empty"),
        starter: z.object({ id: z.string(), params: z.record(z.string(), z.string().min(1)) }).optional().describe("A starter of the gallery (list_starters) added to the new project; the template is ignored then"),
        folder: z.string().optional(),
        author: z.string().optional(),
      },
    },
    (input) => guard(() => {
      const dir = createProject({ ...input, package: input.package ?? suggestPackage(input.modId, input.author) });
      const project = loadProject(dir);
      return json({ dir, mod: project.mod, elements: Object.fromEntries(Object.entries(project.elements).map(([t, list]) => [t, list.map((e) => e.id)])) });
    }),
  );
  server.registerTool(
    "import_workspace_zip",
    {
      description: "File > Import project from ZIP (KUYRUK 135): extract a workspace export (File > Export workspace / export_workspace) into a new folder under parent, "
        + "named like the project folder in the zip. An existing folder is never replaced. This server stays on its own project (open_project moves it).",
      inputSchema: { zip: z.string().describe("Absolute path of the .zip"), parent: z.string().describe("Absolute folder the project folder is made in") },
    },
    ({ zip, parent }) => guard(async () => {
      if (!isAbsolute(zip) || !isAbsolute(parent)) throw new Error("zip and parent must be absolute paths");
      const dir = await importWorkspace(zip, parent);
      return json({ dir, mod: loadProject(dir).mod });
    }),
  );
  server.registerTool(
    "import_mcreator_workspace",
    {
      description: "File > Import MCreator workspace (Q313, Q390): the items, blocks, recipes, tools, armor, plants, fluids and loot tables of an MCreator workspace (its .mcreator file), "
        + "with its tags, sounds and global variables, as a new MCEdge project in <parent>/<mod id>, with their textures, references and translations. Procedures are not imported; "
        + "their names are in the report. Returns the report the app shows: the project folder, the elements, tags, sounds and variables imported per type, the textures copied, "
        + "the procedure names, what was left out per workspace element, and the report file name (mcreator-import.md, written in the new project). The workspace is only read. "
        + "This server stays on its own project (open_project moves it).",
      inputSchema: {
        file: z.string().describe("Absolute path of the workspace's .mcreator file"),
        parent: z.string().describe("Absolute folder the project folder is made in"),
        language: z.string().default("en").describe("Language of the report (en, tr)"),
      },
    },
    ({ file, parent, language }) => guard(() => {
      if (!isAbsolute(file) || !isAbsolute(parent)) throw new Error("file and parent must be absolute paths");
      return json(importMcreatorWorkspace(file, parent, language, localizeTypes(typeRegistry().types, typeLabels(language))));
    }),
  );
}
