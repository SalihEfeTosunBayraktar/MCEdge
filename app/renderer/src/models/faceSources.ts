import type { FaceName } from "../../../../src/resources/blockModel.ts";

/**
 * Whose texture each face of a block draws, as the generator builds the block's model (src/generator/types/block.ts):
 * a normal cube draws each face with its own field (an empty one falls back to the main texture, the bottom); stairs,
 * slabs and the grass block a bottom, a top and the front texture on every side; a pane its top texture on the edges;
 * every other shape (single texture, cross, crop, potted plant, fence, wall ...) the main texture everywhere. A door
 * is shown as its bottom half with its top texture on top.
 */
export function faceSources(base: string, render: number): Record<FaceName, FaceName> {
  const pick = (up: FaceName, side: FaceName): Record<FaceName, FaceName> =>
    ({ down: "down", up, north: side, south: side, east: side, west: side });
  if (base === "Stairs" || base === "Slab" || (base === "" && render === 14)) return pick("up", "north");
  if (base === "Pane") return { ...pick("up", "down"), down: "up" };
  if (base === "Door") return pick("up", "down");
  if (base !== "" || [11, 110, 12, 120, 13, 15, 150].includes(render)) return pick("down", "down");
  return { down: "down", up: "up", north: "north", south: "south", east: "east", west: "west" };
}
