// Q513: damage dealt as an attacker counts as the attacker's: kill credit, player loot, anger, Thorns, the project's own
// damage types, an optional direct entity, and hits right after a hit once the hurt cooldown is ended.
// Generated code on every engine (no Gradle); `--run [engine...]` also builds the mod (Gradle) and runs a scenario per
// engine on a headless dedicated server (no game client).
// usage: node tools/codegen-test/q513-attack-check.ts [--run [neoforge-26.3 ...]]
import assert from "node:assert/strict";
import { listEngines } from "../../src/engines/registry.ts";
import { add, arena, b, blockProject, call, dep, local, math, read, runEngines, set, setLocal, spawn, wait, when } from "./block-kit.ts";

const p = blockProject("attackq", [
  "kills", "direct_kills", "other_deaths", "orbs", "plain_orbs", "angry", "calm_before", "own_health", "generic_health", "swallowed", "counted", "thorns", "no_thorns", "self_health",
]);
p.write("damage_type", "spell", { name: "Spell", scaling: "always", exhaustion: 0.5, normalDeathMessage: "<player> was spelled", itemDeathMessage: "<player> was spelled", playerDeathMessage: "<player> was spelled" });

const player = dep();
const mob = local("mob");
const attack = (entity: unknown, amount: unknown, type = "minecraft:mob_attack", more: Record<string, unknown> = {}) => b("damage_deal_as", { entity, amount, attacker: player, ...more }, { type });
const health = (e: unknown) => b("entity_health", { entity: e });
const orbs = (name: string) => b("for_each_entity", { x: 3.5, y: 100, z: 3.5, range: 5, do: [when(b("entity_type_is", { entity: local("o") }, { type: "minecraft:experience_orb" }), [add(name), b("entity_discard", { entity: local("o") })])] }, { var: "o" });
const remove = b("entity_discard", { entity: mob });

// Who the game names as the killer, and what touched the victim.
p.procedure("on_death", [
  b("if_else", { cond: b("entity_is_player", { entity: dep("sourceentity") }), then: [add("kills")], else: [add("other_deaths")] }),
  when(b("entity_type_is", { entity: dep("immediatesourceentity") }, { type: "minecraft:armor_stand" }), [add("direct_kills")]),
], { globalTrigger: "entity_dies", skipDependencyNullCheck: true });
p.procedure("kill_as", [setLocal("mob", spawn("minecraft:zombie", 3.5, 3.5)), attack(mob, 100)]);
p.procedure("kill_plain", [setLocal("mob", spawn("minecraft:zombie", 3.5, 3.5)), b("damage_deal", { entity: mob, amount: 100 }, { type: "generic" })]);
p.procedure("kill_through", [
  setLocal("mob", spawn("minecraft:zombie", 3.5, 3.5)), setLocal("stand", spawn("minecraft:armor_stand", 5.5, 3.5)),
  attack(mob, 100, "minecraft:indirect_magic", { direct: local("stand") }), b("entity_discard", { entity: local("stand") }),
]);
p.procedure("count_orbs", [orbs("orbs")]);
p.procedure("count_plain_orbs", [orbs("plain_orbs")]);
// A neutral mob turns on the attacker.
const pig = b("for_each_entity", { x: 10.5, y: 100, z: 10.5, range: 30, do: [when(b("entity_type_is", { entity: local("o") }, { type: "minecraft:zombified_piglin" }), [
  when(b("entity_is_player", { entity: b("entity_target", { entity: local("o") }) }), [set("angry", 1)]), b("entity_discard", { entity: local("o") }),
])] }, { var: "o" });
// The game does not notice who hit a mob in the tick it was spawned in, so the hit comes a little later.
p.procedure("anger", [setLocal("mob", spawn("minecraft:zombified_piglin", 10.5, 10.5)), when(b("logic_negate", { value: b("entity_exists", { entity: b("entity_target", { entity: mob }) }) }), [set("calm_before", 1)]), b("wait", { ticks: 5, do: [attack(mob, 1)] })]);
p.procedure("read_anger", [pig]);
// The project's own damage type, one the game does not know, and one without a namespace.
p.procedure("types", [
  setLocal("mob", spawn("minecraft:creeper", 3.5, 12.5)), attack(mob, 5, "attackq:spell"), set("own_health", health(mob)), remove,
  setLocal("mob", spawn("minecraft:creeper", 3.5, 12.5)), attack(mob, 5, "other_mod:nothing"), set("generic_health", health(mob)), remove,
]);
// The second equal hit is ignored by the game, and counts after the cooldown is ended.
p.procedure("cooldown", [
  setLocal("mob", spawn("minecraft:creeper", 12.5, 3.5)), attack(mob, 4), attack(mob, 4), set("swallowed", health(mob)),
  b("damage_end_cooldown", { entity: mob }), attack(mob, 4), set("counted", health(mob)), remove,
]);
// Thorns 100 on the victim's chest plate always answers; without it nothing comes back.
const plate = b("item_stack", { count: 1 }, { item: "minecraft:diamond_chestplate" });
p.procedure("thorns", [
  b("entity_set_health", { entity: player, health: 20 }), setLocal("mob", spawn("minecraft:skeleton", 12.5, 12.5)), attack(mob, 1), set("no_thorns", health(player)), remove,
  setLocal("mob", spawn("minecraft:skeleton", 12.5, 12.5)), b("player_set_slot_item", { entity: mob, itemstack: plate }, { slot: "chest" }),
  b("item_enchant", { itemstack: b("player_slot_item", { entity: mob }, { slot: "chest" }), level: 100 }, { enchantment: "minecraft:thorns" }),
  attack(mob, 1), set("thorns", math("MINUS", 20, health(player))), remove,
]);
// No attacker at all is a plain hit; the attacker may be the victim.
p.procedure("nobody", [
  setLocal("mob", spawn("minecraft:creeper", 8.5, 12.5)), b("damage_deal_as", { entity: mob, amount: 3 }, { type: "minecraft:magic" }), b("damage_end_cooldown", { entity: mob }),
  b("damage_deal_as", { entity: mob, amount: 3, attacker: mob }, { type: "attackq:spell" }), set("self_health", health(mob)), remove,
]);

for (const e of listEngines()) {
  const { text, java } = p.generate(e.id);
  assert.doesNotMatch(text, /not generated|unknown/, `${e.id}: ${text}`);
  assert.match(java("procedures/KillAsProcedure"), /ProcedureHelpers\.hurtAs\(var_mob, "minecraft:mob_attack", 100\.0, entity, null/, `${e.id}: hit as the attacker`);
  if (e.minecraft === "1.16.5") assert.match(java("procedures/TypesProcedure"), /hurtAs\(var_mob, "attackq:spell", 5\.0, entity, null, "always", 0\.5\)/, "1.16.5: the own type brings its scaling and exhaustion");
  console.log(`${e.id}: generated code OK`);
}

await p.run(runEngines(), "Q513 damage as an attacker", () => [
  ...arena(),
  call("kill_as"), wait(25), read("the kill is the player's", "kills", 1), call("count_orbs"), read("experience drops as for a player's kill", "orbs", { min: 1 }),
  call("kill_plain"), wait(25), read("a plain kill has no killer", "other_deaths", 1), read("and is not counted for the player", "kills", 1), call("count_plain_orbs"), read("no experience", "plain_orbs", 0),
  call("kill_through"), wait(5), read("killed through another entity: the player's", "kills", 2), read("the direct entity is known", "direct_kills", 1),
  call("anger"), wait(20), call("read_anger"), read("a neutral mob had no target", "calm_before", 1), read("it turns on the attacker", "angry", 1),
  call("types"), read("own damage type", "own_health", 15), read("unknown type: generic damage", "generic_health", 15),
  call("cooldown"), read("an equal hit right after a hit is ignored", "swallowed", 16), read("it counts once the cooldown is ended", "counted", 12),
  wait(25), call("thorns"), read("nothing comes back without Thorns", "no_thorns", 20), read("Thorns answers the attacker", "thorns", { min: 1 }),
  call("nobody"), read("no attacker, and the victim itself", "self_health", 14),
]);
console.log(`q513-attack-check OK (${p.dir})`);
