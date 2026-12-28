import type { Gen } from "./javaNames.ts";

/** The game's attributes on 1.21.1, by the prefix their ids have there (later versions dropped it). */
const ATTRIBUTES_1211: Record<string, string> = Object.fromEntries(Object.entries({
  generic: ["armor", "armor_toughness", "attack_damage", "attack_knockback", "attack_speed", "burning_time", "explosion_knockback_resistance", "fall_damage_multiplier", "flying_speed", "follow_range", "gravity",
    "jump_strength", "knockback_resistance", "luck", "max_absorption", "max_health", "movement_efficiency", "movement_speed", "oxygen_bonus", "safe_fall_distance", "scale", "step_height", "water_movement_efficiency"],
  player: ["block_break_speed", "block_interaction_range", "entity_interaction_range", "mining_efficiency", "sneaking_speed", "submerged_mining_speed", "sweeping_damage_ratio"],
  zombie: ["spawn_reinforcements"],
}).flatMap(([prefix, names]) => names.map((name) => [name, `minecraft:${prefix}.${name}`])));

/** Names the game's attributes have on 1.16.5; attributes of later versions do not exist there. */
const ATTRIBUTES_1165: Record<string, string> = {
  ...Object.fromEntries(["armor", "armor_toughness", "attack_damage", "attack_knockback", "attack_speed", "flying_speed", "follow_range", "knockback_resistance", "luck", "max_health", "movement_speed"].map((name) => [name, `generic.${name}`])),
  jump_strength: "horse.jump_strength", spawn_reinforcements: "zombie.spawn_reinforcements",
};

/** The id an engine knows an attribute by (elements use the names of 1.21.2 and later); undefined for one of the game's it does not have. */
export function attributeName(gen: Gen, id: string): string | undefined {
  const name = id.startsWith("minecraft:") ? id.slice("minecraft:".length) : "";
  if (!name || name.includes(".")) return id;
  if (gen === "1.21.1") return ATTRIBUTES_1211[name];
  return gen === "1.16.5" ? ATTRIBUTES_1165[name] && `minecraft:${ATTRIBUTES_1165[name]}` : id;
}
