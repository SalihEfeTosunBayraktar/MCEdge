import type { TypeModule } from "../typeModule.ts";

/**
 * The world map (Q518) is one runtime (src/generator/worldMap.ts) written with the procedure runtime; the element only holds its
 * settings. Its texts are the mod's (config/world-map.json), written with the languages.
 */
export default {
  element: () => ({}),
} satisfies TypeModule;
