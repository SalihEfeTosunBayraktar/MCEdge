import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { catalogState, installCatalogAddon, removeCatalogAddon, updateCatalogAddon } from "../ir/addonCatalog.ts";

type Text = { content: { type: "text"; text: string }[]; isError?: boolean };
type Guard = (fn: () => Promise<Text> | Text) => Promise<Text>;
const json = (value: unknown): Text => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });

/**
 * The project add-on catalog for agents (Q455, docs/addons.md "Catalog"): browse, install, update and remove the add-ons
 * of this computer. Installing makes an add-on available to every project; a project still turns it on with
 * set_project_addon. Removing is refused while this server's project has it on or uses it.
 */
export function registerAddonCatalogTools(server: McpServer, root: string, guard: Guard): void {
  server.registerTool("list_addon_catalog", {
    description: "The project add-on catalog (docs/addons.md): every add-on with name, author, version, description, features, supported engine ids "
      + "(loader and Minecraft version), oldest MCEdge (`mcedge`), `homepage`, `license`, `updated`, `logo` (address, or MCEdge's own file), `downloadSize` and `diskSize` (bytes), `builtin` (ships with MCEdge), `installed` (version), `update` (newer catalog version) "
      + "and `tooOld` (needs a newer MCEdge). `error` says why the index could not be fetched (a cached copy is then listed). "
      + "Turning an installed add-on on for this project is set_project_addon.",
    inputSchema: {
      refresh: z.boolean().default(false).describe("Fetch the index again instead of using the copy cached for up to an hour"),
      language: z.enum(["en", "tr"]).default("en"),
    },
  }, ({ refresh, language }) => guard(async () => json(await catalogState(language, refresh))));

  server.registerTool("install_addon", {
    description: "Download a project add-on from the catalog and install it on this computer. Refused when its SHA-256 differs from the catalog's, "
      + "it needs a newer MCEdge, or its manifest does not fit. Afterwards turn it on with set_project_addon.",
    inputSchema: { id: z.string().describe("Add-on id from list_addon_catalog") },
  }, ({ id }) => guard(async () => json({ installed: await installCatalogAddon(id) })));

  server.registerTool("update_addon", {
    description: "Install the catalog's newer version of an installed project add-on (list_addon_catalog shows `update`). Same checks as install_addon.",
    inputSchema: { id: z.string() },
  }, ({ id }) => guard(async () => json({ updated: await updateCatalogAddon(id) })));

  server.registerTool("remove_addon", {
    description: "Remove an installed project add-on from this computer. Refused while this project has it turned on or has elements that use it "
      + "(turn it off with set_project_addon first). Built-in add-ons cannot be removed.",
    inputSchema: { id: z.string() },
  }, ({ id }) => guard(() => {
    removeCatalogAddon(id, [root]);
    return json({ removed: id });
  }));
}
