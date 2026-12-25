import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { prepareEngine } from "../build/prepareEngine.ts";
import { stopGradleDaemons } from "../build/gradle.ts";
import { activateEngine, deactivateEngine, engineStatuses, removeEngine } from "../engines/manager.ts";

type Text = { content: { type: "text"; text: string }[]; isError?: boolean };
type Guard = (fn: () => Promise<Text> | Text) => Promise<Text>;
const json = (value: unknown): Text => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });
const idArg = { id: z.string().describe("Engine id from list_engines") };

/** The Engines page for agents (docs/engines.md). `busy` throws while something of the engine (without one: of any engine) runs in this server. */
export function registerEngineTools(server: McpServer, guard: Guard, busy: (engineId?: string) => void): void {
  const status = async (id: string) => (await engineStatuses()).find((e) => e.id === id);

  server.registerTool("list_engines", {
    description: "Every engine (loader and Minecraft version) MCEdge has, for this computer: `description`, `features`, `author` (who provides the MCEdge engine), `project` (the mod loader it builds for: name, website, licence), `loaderVersion`, `java`, `logo`, `builtin` (comes with MCEdge), `active` (offered as a target; only active engines build), `downloaded` (nothing left to download), `downloadSize` (about how many bytes a download adds), "
      + "`size` (bytes remove_engine frees), `sharedSize` and `sharedWith` (JDKs and Gradle that other engines or the Java editor need too, so they stay), and `userGradleHome` "
      + "(Minecraft and the loader are in the user's own Gradle folder, which MCEdge neither sizes nor deletes).",
    inputSchema: { language: z.enum(["en", "tr"]).default("en") },
  }, ({ language }) => guard(async () => json(await engineStatuses(language))));

  server.registerTool("activate_engine", {
    description: "Turn an engine on for this computer. `download` (default) also downloads the JDKs, Gradle, Minecraft with its game files and the loader now, which can take ten minutes and over two gigabytes; "
      + "without it they come with the first build.",
    inputSchema: { ...idArg, download: z.boolean().default(true) },
  }, ({ id, download }) => guard(async () => {
    if (download) await prepareEngine(id);
    else activateEngine(id);
    return json(await status(id));
  }));

  server.registerTool("deactivate_engine", {
    description: "Turn an engine off for this computer: it is no longer offered and does not build. Its files stay (remove_engine deletes them) and projects that target it are not changed. "
      + "The last active engine cannot be turned off.",
    inputSchema: idArg,
  }, ({ id }) => guard(async () => {
    busy(id);
    deactivateEngine(id);
    return json(await status(id));
  }));

  server.registerTool("remove_engine", {
    description: "Turn an engine off and delete what MCEdge downloaded only for it. `kept` lists the JDKs and Gradle versions something else still needs; the user's own Gradle folder is never touched, "
      + "and projects are not changed. Refused while files are in use, and for the last active engine.",
    inputSchema: idArg,
  }, ({ id }) => guard(async () => {
    busy();
    // Idle Gradle processes of this server keep the engine's files open.
    await stopGradleDaemons();
    return json(await removeEngine(id));
  }));
}
