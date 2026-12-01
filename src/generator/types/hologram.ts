import { hologramLayout, hologramLineKey } from "../../elements/hologramLayout.ts";
import type { TypeModule } from "../typeModule.ts";

/**
 * Hologram elements (Q288) are data: src/generator/holograms.ts writes them into assets/<modid>/holograms.json and one
 * renderer draws them all. Each element adds the lang entries of its text lines, so they can be translated.
 */
export default {
  element: (element, env) => ({
    lang: Object.fromEntries(hologramLayout(element).lines.flatMap((line, index) => (line.kind === "text" && line.text ? [[hologramLineKey(env.modId, element.id, index), line.text]] : []))),
  }),
} satisfies TypeModule;
