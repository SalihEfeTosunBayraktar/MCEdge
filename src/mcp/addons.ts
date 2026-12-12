import { existsSync, unwatchFile, watchFile } from "node:fs";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { AddonManager } from "../addons/manager.ts";
import { TEXTURE_SIZES, type SlotId } from "../addons/slots.ts";
import { readPng } from "../generator/png.ts";
import { userDataDir } from "../userData.ts";
import { textureStore } from "./textures.ts";

type Text = { content: { type: "text"; text: string }[]; isError?: boolean };
type Guard = (fn: () => Promise<Text> | Text) => Promise<Text>;
const json = (value: unknown): Text => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });

/**
 * App add-ons for agents (docs/MODULES.md 13): `list_addons` always, and each slot's tool only while an installed,
 * healthy add-on provides the slot. The add-ons are installed in the app (Settings > Add-ons); this server starts its
 * own add-on process on first use and stops it when idle. The records file is watched, so a slot appears or goes while
 * the agent is connected (tools/list_changed).
 */
export function registerAddonTools(server: McpServer, root: string, guard: Guard): void {
  const manager = new AddonManager({ userData: userDataDir() });
  const { file, save } = textureStore(root);

  server.registerTool("list_addons", {
    description: "App add-ons of this computer (installed in the MCEdge app, Settings > Add-ons): version, whether it is healthy, the slots it provides and whether its process runs. A slot's tool (generate_texture for texture.generate) exists only while a healthy add-on provides it.",
  }, () => guard(() => {
    const state = manager.state();
    return json({ slots: state.slots, addons: state.addons.map(({ id, name, version, installed, running, update }) => ({ id, name, available: version, installed, running, update })) });
  }));

  const tools: Partial<Record<SlotId, { enable(): void; disable(): void; enabled: boolean }>> = {
    "texture.generate": server.registerTool("generate_texture", {
      description: "Generate pixel-art textures from a description with the installed AI texture add-on and save them as project PNGs. "
        + "count > 1 saves the others as <name>_2.png, <name>_3.png ... Refuses to overwrite.",
      inputSchema: {
        prompt: z.string().min(1).describe("What to draw, in English or Turkish"),
        language: z.enum(["en", "tr"]).default("en"),
        size: z.union(TEXTURE_SIZES.map((s) => z.literal(s)) as unknown as [z.ZodLiteral<8>, z.ZodLiteral<16>, z.ZodLiteral<32>, z.ZodLiteral<64>]).default(16),
        count: z.number().int().min(1).max(4).default(1),
        seed: z.number().int().min(0).optional(),
        path: z.string().regex(/^textures\/[a-z0-9_./-]+\.png$/).describe("Project path of the first image, e.g. textures/item/ruby.png"),
      },
    }, ({ prompt, language, size, count, seed, path }) => guard(async () => {
      const paths = Array.from({ length: count }, (_, i) => (i ? path.replace(/\.png$/, `_${i + 1}.png`) : path));
      for (const p of paths) if (existsSync(file(p))) throw new Error(`${p} exists`);
      const result = await manager.call("texture.generate", { prompt, language, size, count, ...(seed === undefined ? {} : { seed }) });
      if (result.images.length < count) throw new Error(`the add-on returned ${result.images.length} of ${count} images`);
      paths.forEach((p, i) => {
        const image = readPng(Buffer.from(result.images[i], "base64"));
        if (image.width !== size || image.height !== size) throw new Error(`the add-on returned a ${image.width}x${image.height} image, not ${size}x${size}`);
        save(p, image);
      });
      return json({ paths, seeds: result.seeds.slice(0, count), ms: result.ms });
    })),
  };

  const refresh = () => {
    let slots: SlotId[] = [];
    try {
      slots = manager.state().slots;
    } catch {
      // An unreadable catalogue or records file: no slots.
    }
    for (const [slot, tool] of Object.entries(tools) as [SlotId, NonNullable<(typeof tools)[SlotId]>][]) {
      const on = slots.includes(slot);
      if (on !== tool.enabled) (on ? tool.enable() : tool.disable());
    }
  };
  refresh();
  watchFile(manager.recordsFile, { interval: 500 }, refresh).unref();
  const stop = () => (unwatchFile(manager.recordsFile), manager.stopAll());
  process.stdin.once("close", stop);
  process.once("exit", stop);
}
