/**
 * Item references with a potion type (Q347): a recipe ingredient "minecraft:potion" matches every potion, so an
 * ingredient field that allows it (`potionData`) may store "minecraft:potion{potion:minecraft:water}". The suffix names
 * a potion registry id: vanilla, another mod's ("ns:id") or this mod's potion element (a bare id). Plain ids are unchanged.
 */

/** Items whose stack carries a potion type. */
export const POTION_ITEMS = ["minecraft:potion", "minecraft:splash_potion", "minecraft:lingering_potion", "minecraft:tipped_arrow"] as const;

/** Vanilla potion registry ids of 1.21.5 and 26.3 (net.minecraft.world.item.alchemy.Potions in both game jars). */
export const VANILLA_POTIONS = [
  "water", "mundane", "thick", "awkward", "night_vision", "long_night_vision", "invisibility", "long_invisibility",
  "leaping", "long_leaping", "strong_leaping", "fire_resistance", "long_fire_resistance", "swiftness", "long_swiftness",
  "strong_swiftness", "slowness", "long_slowness", "strong_slowness", "turtle_master", "long_turtle_master",
  "strong_turtle_master", "water_breathing", "long_water_breathing", "healing", "strong_healing", "harming",
  "strong_harming", "poison", "long_poison", "strong_poison", "regeneration", "long_regeneration", "strong_regeneration",
  "strength", "long_strength", "strong_strength", "weakness", "long_weakness", "luck", "slow_falling", "long_slow_falling",
  "wind_charged", "weaving", "oozing", "infested",
].map((id) => `minecraft:${id}`);

/** Potions 1.21 added; the 1.16.5 registry (net.minecraft.potion.Potions) has none of them. */
export const POTIONS_SINCE_1_21 = ["wind_charged", "weaving", "oozing", "infested"].map((id) => `minecraft:${id}`);

export interface ItemRef {
  item: string;
  potion?: string;
}

const WITH_POTION = /^([^{}]+)\{potion:([^{}]*)\}$/;

/** Splits "item{potion:id}" into its item and potion; any other string is a plain item. */
export function parseItemRef(ref: string): ItemRef {
  const match = WITH_POTION.exec(ref);
  return match ? { item: match[1], potion: match[2] } : { item: ref };
}

export function formatItemRef(item: string, potion?: string): string {
  return potion ? `${item}{potion:${potion}}` : item;
}

export const isPotionItem = (item: string) => (POTION_ITEMS as readonly string[]).includes(item);
