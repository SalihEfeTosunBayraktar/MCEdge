/**
 * Capability slots the core declares (docs/MODULES.md 13.2). The core owns each slot: where its UI goes, the MCP tool
 * and what it accepts; an add-on only answers the slot's protocol method. A slot exists only while an installed add-on
 * that provides it has not failed its `health` check.
 */
export const SLOTS = {
  /** Texture editor: generate a texture from a description; MCP `generate_texture`. */
  "texture.generate": { method: "generate" },
} as const;

export type SlotId = keyof typeof SLOTS;

export const TEXTURE_SIZES = [8, 16, 32, 64] as const;

export interface TextureGenerateParams {
  prompt: string;
  language: "tr" | "en";
  size: (typeof TEXTURE_SIZES)[number];
  count: number;
  seed?: number;
}

/** `images` are base64 PNGs, one per seed. */
export interface TextureGenerateResult {
  images: string[];
  seeds: number[];
  ms: number;
}

export interface SlotCalls {
  "texture.generate": { params: TextureGenerateParams; result: TextureGenerateResult };
}

export const isSlot = (slot: string): slot is SlotId => Object.hasOwn(SLOTS, slot);

/** The add-on providing each slot: the first installed, healthy one that declares it. */
export function slotProviders(installed: Record<string, { healthy: boolean; manifest: { slots: string[] } }>): Partial<Record<SlotId, string>> {
  const providers: Partial<Record<SlotId, string>> = {};
  for (const [id, addon] of Object.entries(installed)) {
    if (!addon.healthy) continue;
    for (const slot of addon.manifest.slots) if (isSlot(slot) && !providers[slot]) providers[slot] = id;
  }
  return providers;
}

/** Checks what an add-on answered for a slot, so the core never works on a malformed result. */
export function checkSlotResult<S extends SlotId>(slot: S, result: unknown): SlotCalls[S]["result"] {
  const r = result as TextureGenerateResult;
  if (slot === "texture.generate" && (!Array.isArray(r?.images) || !r.images.every((i) => typeof i === "string") || !Array.isArray(r.seeds))) {
    throw new Error("the add-on's answer has no images");
  }
  return r;
}
