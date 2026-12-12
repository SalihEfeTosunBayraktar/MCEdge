import type { Element } from "../../elements/model.ts";
import { list, qualify, str } from "../java.ts";
import type { ElementContext, GenEnv, TypeModule } from "../typeModule.ts";

/**
 * Advancements: one advancement file per element. The `trigger` select picks the vanilla trigger of its one criterion
 * and the `trigger*` fields fill its conditions; "custom" is the impossible criterion that only commands and
 * procedures grant. Condition formats differ by version: 1.16.5 puts item and block ids straight into the conditions
 * and entity and location checks into loot conditions or plain predicates, 1.21.5 uses `items` and `predicate` loot
 * conditions, 26.x a single loot condition object whose predicate keys are namespaced.
 */

const ROOT = "No parent: root";
type Row = Record<string, unknown>;

/** Item reference of a condition: an id or "#tag" of this mod or vanilla, optionally with a minimum stack size. */
function itemPredicate(env: GenEnv, ref: string, min = 1): Row {
  const tag = ref.startsWith("#");
  const id = qualify(env, ref);
  const predicate: Row = env.mc === "1.16.5" ? (tag ? { tag: id.slice(1) } : { item: id }) : { items: id };
  if (min > 1) predicate.count = { min };
  return predicate;
}

/** An entity check on the player or the other entity (type or "#tag"; location biome) as the version writes it. */
function entityCheck(env: GenEnv, predicate: { type?: string; biome?: string }): unknown {
  if (env.mc === "26.3") {
    const body: Row = {};
    if (predicate.type) body["minecraft:entity_type"] = qualify(env, predicate.type);
    if (predicate.biome) body["minecraft:location"] = { biomes: qualify(env, predicate.biome) };
    return { type: "minecraft:entity_properties", entity: "this", predicate: body };
  }
  const body: Row = {};
  if (predicate.type) body.type = qualify(env, predicate.type);
  if (predicate.biome) body.location = { biomes: qualify(env, predicate.biome) };
  return [{ condition: "minecraft:entity_properties", entity: "this", predicate: body }];
}

/** The criterion of the chosen trigger; empty parameters leave their condition out (any item, any entity, ...). */
function criterion(adv: Element, env: GenEnv): Row {
  const trigger = str(adv.trigger) || "custom";
  const legacy = env.mc === "1.16.5";
  const item = str(adv.triggerItem);
  const entity = str(adv.triggerEntity);
  const biome = str(adv.triggerBiome);
  const dimension = str(adv.triggerDimension);
  const block = str(adv.triggerBlock);
  const conditions: Row = {};
  switch (trigger) {
    case "inventory_changed":
      if (item) conditions.items = [itemPredicate(env, item, Number(adv.triggerCount))];
      break;
    case "consume_item":
    case "enchanted_item":
      if (item) conditions.item = itemPredicate(env, item);
      break;
    case "player_killed_entity":
    case "summoned_entity":
      if (entity) conditions.entity = entityCheck(env, { type: entity });
      break;
    case "location":
      if (biome) {
        if (legacy) conditions.location = { biome: qualify(env, biome) };
        else conditions.player = entityCheck(env, { biome });
      }
      break;
    case "changed_dimension":
      if (dimension) conditions.to = qualify(env, dimension);
      break;
    case "placed_block":
      if (block) {
        const id = qualify(env, block);
        if (legacy) conditions.block = id;
        else if (env.mc === "26.3") conditions.location = { type: "minecraft:match_block", blocks: id };
        else conditions.location = [{ condition: "minecraft:block_state_property", block: id }];
      }
      break;
    case "tick":
    case "slept_in_bed":
    case "bred_animals":
    case "tame_animal":
    case "brewed_potion":
      break;
    default:
      return { trigger: "minecraft:impossible" };
  }
  return { trigger: `minecraft:${trigger}`, ...(Object.keys(conditions).length ? { conditions } : {}) };
}

/** Resource id of a namespaced element of this mod (function, loot table, recipe): "<ns>:<name>". */
export function elementResource(env: GenEnv, typeId: string, id: string): string {
  const element = env.project.elements[typeId]?.find((e) => e.id === id);
  if (!element) return qualify(env, id);
  const ns = element.namespace === "minecraft" ? "minecraft" : env.modId;
  return `${ns}:${str(element.name) || element.id}`;
}

function element(adv: Element, env: GenEnv): ElementContext {
  const legacy = env.mc === "1.16.5";
  const parentRef = str(adv.parent);
  const ownIds = new Set((env.project.elements.advancement ?? []).map((e) => e.id));
  const parent = !parentRef || parentRef === ROOT ? "" : ownIds.has(parentRef) ? `${env.modId}:${parentRef}` : parentRef.includes(":") ? parentRef : `minecraft:${parentRef}`;
  const key = `advancements.${env.modId}.${adv.id}`;
  const textures: ElementContext["textures"] = [];

  let display: Record<string, unknown> | undefined;
  if (adv.disableDisplay !== true) {
    const icon = qualify(env, str(adv.achievementIcon));
    display = {
      icon: legacy ? { item: icon } : { id: icon },
      title: { translate: key },
      description: { translate: `${key}.descr` },
      frame: str(adv.achievementType),
      show_toast: adv.showPopup === true,
      announce_to_chat: adv.announceToChat === true,
      hidden: adv.hideIfNotCompleted === true,
    };
    // A shown root advancement opens a tab and needs a background; others must not have one.
    if (!parent) {
      const background = str(adv.background);
      if (background && background !== "Default") {
        textures.push({ from: background, to: `screen/${adv.id}_background` });
        display.background = legacy ? `${env.modId}:textures/screen/${adv.id}_background.png` : `${env.modId}:screen/${adv.id}_background`;
      } else display.background = legacy ? "minecraft:textures/gui/advancements/backgrounds/stone.png" : "minecraft:gui/advancements/backgrounds/stone";
    }
  }

  const rows = (field: string, sub: string, typeId: string) => list<Row>(adv[field]).map((row) => str(row[sub])).filter(Boolean).map((id) => elementResource(env, typeId, id));
  const xp = Number(adv.rewardXP);
  const fn = str(adv.rewardFunction);
  const loot = rows("rewardLoot", "lootTable", "loot_table");
  const recipes = rows("rewardRecipes", "recipe", "recipe");
  const rewards = {
    ...(xp > 0 ? { experience: xp } : {}),
    ...(fn ? { function: elementResource(env, "function", fn) } : {}),
    ...(loot.length ? { loot } : {}),
    ...(recipes.length ? { recipes } : {}),
  };
  const json = {
    ...(parent ? { parent } : {}),
    ...(display ? { display } : {}),
    criteria: { [str(adv.trigger) || "custom"]: criterion(adv, env) },
    ...(Object.keys(rewards).length ? { rewards } : {}),
  };
  return {
    lang: { [`${key}.descr`]: str(adv.achievementDescription) },
    textures,
    files: [{ path: `data/${env.modId}/${legacy ? "advancements" : "advancement"}/${adv.id}.json`, json: JSON.stringify(json, null, 2) }],
  };
}

export default { element } satisfies TypeModule;
