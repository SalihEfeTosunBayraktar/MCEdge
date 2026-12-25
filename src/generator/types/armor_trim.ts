import type { Element } from "../../elements/model.ts";
import { ingredientJson, qualify, str } from "../java.ts";
import type { ElementContext, GenEnv, ResourceFile, TypeModule } from "../typeModule.ts";

/**
 * Armor trims (1.21.1+): the trim pattern, the smithing recipe applying it with the template item, and the trim
 * texture for the outer and leggings layers. 1.21.1 and 1.21.5 add the textures to the armor trim atlas, which colors them
 * per material; 26.x reads the palette from the texture's .mcmeta instead.
 * On 1.21.1 the pattern names its template item, and the recipe does not name the pattern.
 */

/** Trim materials of the vanilla armor trim atlas (1.21.5). */
const MATERIALS = ["quartz", "iron", "gold", "diamond", "netherite", "redstone", "copper", "emerald", "lapis", "amethyst", "resin",
  "iron_darker", "gold_darker", "diamond_darker", "netherite_darker"];
const LAYERS = ["humanoid", "humanoid_leggings"];
/** Texture of a trim layer, without the namespace. */
const layerTexture = (env: GenEnv, layer: string, id: string) => (env.mc === "1.21.1" ? `trims/models/armor/${id}${layer === "humanoid" ? "" : "_leggings"}` : `trims/entity/${layer}/${id}`);

function element(trim: Element, env: GenEnv): ElementContext {
  const id = qualify(env, trim.id);
  const json = (value: unknown) => JSON.stringify(value, null, 2);
  const old = env.mc === "1.21.1";
  const files: ResourceFile[] = [
    { path: `data/${env.modId}/trim_pattern/${trim.id}.json`, json: json({ asset_id: id, ...(old ? { template_item: qualify(env, str(trim.item)) } : {}), description: { translate: `trim_pattern.${env.modId}.${trim.id}` }, decal: false }) },
    { path: `data/${env.modId}/recipe/${trim.id}_smithing_trim.json`, json: json({
      type: "minecraft:smithing_trim",
      template: ingredientJson(env, str(trim.item)),
      base: ingredientJson(env, "#minecraft:trimmable_armor"),
      addition: ingredientJson(env, "#minecraft:trim_materials"),
      ...(old ? {} : { pattern: id }),
    }) },
  ];
  if (env.mc === "26.3") {
    files.push(...LAYERS.map((layer) => ({ path: `assets/${env.modId}/textures/trims/entity/${layer}/${trim.id}.png.mcmeta`, json: json({ palette: { base_palette: "trim_base" } }) })));
  }
  return {
    files,
    textures: LAYERS.map((layer) => ({ from: str(trim.armorTextureFile), to: layerTexture(env, layer, trim.id) })),
  };
}

export default {
  element,
  files: (trims: ElementContext[], env: GenEnv): ResourceFile[] => {
    if (!env.mc.startsWith("1.21") || !trims.length) return [];
    const source = {
      type: "minecraft:paletted_permutations",
      textures: trims.flatMap((trim) => LAYERS.map((layer) => `${env.modId}:${layerTexture(env, layer, String(trim.id))}`)),
      palette_key: "minecraft:trims/color_palettes/trim_palette",
      permutations: Object.fromEntries(MATERIALS.filter((m) => m !== "resin" || env.mc !== "1.21.1").map((m) => [m, `minecraft:trims/color_palettes/${m}`])),
    };
    return [{ path: "assets/minecraft/atlases/armor_trims.json", json: JSON.stringify({ sources: [source] }, null, 2) }];
  },
} satisfies TypeModule;
