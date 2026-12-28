// Q515: entity attributes from procedures: value and base, changes under a name (add, share of base, share of total) that
// replace instead of adding up, removal, the project's own attributes, max health and the current health, entities
// without the attribute, names that are no ids, and values that stay after the entity was unloaded.
// Generated code on every engine (no Gradle); `--run [engine...]` also builds the mod (Gradle) and runs a scenario per
// engine on a headless dedicated server (no game client).
// usage: node tools/codegen-test/q515-attribute-check.ts [--run [neoforge-26.3 ...]]
import assert from "node:assert/strict";
import { listEngines } from "../../src/engines/registry.ts";
import { arena, b, blockProject, call, dep, local, math, read, runEngines, set, setLocal, spawn, wait, when } from "./block-kit.ts";

const vars = ["max", "base", "raised", "health_kept", "added", "again", "share", "total", "own_name", "removed", "cut", "own", "own_base", "lacking", "not_living", "speed", "later", "later_base", "player_max", "player_base"];
const p = blockProject("attrq", vars);
p.write("attribute", "mana", { name: "Mana", defaultValue: 10, minValue: 0, maxValue: 200, addToAllEntities: true });

const MAX = "minecraft:max_health";
const value = (entity: unknown, attribute = MAX, which = "value") => b("entity_attribute", { entity }, { attribute, which });
const base = (entity: unknown, v: unknown, attribute = MAX) => b("entity_attribute_set_base", { entity, value: v }, { attribute });
const modify = (entity: unknown, op: string, amount: unknown, name: unknown = "bonus", attribute = MAX) => b("entity_attribute_modify", { entity, name, amount }, { op, attribute });
const unmodify = (entity: unknown, name: unknown = "bonus", attribute = MAX) => b("entity_attribute_unmodify", { entity, name }, { attribute });
const health = (e: unknown) => b("entity_health", { entity: e });
const mob = local("mob");
const remove = (e: unknown = mob) => b("entity_discard", { entity: e });

p.procedure("changes", [
  setLocal("mob", spawn("minecraft:creeper", 4.5, 4.5)), set("max", value(mob)), base(mob, 30), set("base", value(mob, MAX, "base")), set("health_kept", health(mob)),
  modify(mob, "add", 10), set("added", value(mob)), modify(mob, "add", 10), set("again", value(mob)),
  modify(mob, "multiply_base", 0.5, "share"), set("share", value(mob)), modify(mob, "multiply_total", 1, "Güç: iki kat!"), set("total", value(mob)),
  b("entity_set_health", { entity: mob, health: 120 }), set("raised", health(mob)),
  unmodify(mob, "Güç: iki kat!"), unmodify(mob, "share"), unmodify(mob), unmodify(mob, "never there"), set("removed", value(mob)), set("cut", health(mob)), remove(),
]);
p.procedure("others", [
  setLocal("mob", spawn("minecraft:pig", 4.5, 4.5)), set("own_base", value(mob, "attrq:mana", "base")), modify(mob, "add", 5, "bonus", "mana"), set("own", value(mob, "attrq:mana")),
  base(mob, 3, "minecraft:attack_damage"), modify(mob, "add", 3, "bonus", "minecraft:attack_damage"), set("lacking", value(mob, "minecraft:attack_damage")),
  base(mob, 0.5, "minecraft:movement_speed"), set("speed", value(mob, "minecraft:movement_speed")), remove(),
  setLocal("orb", spawn("minecraft:armor_stand", 6.5, 4.5)), remove(local("orb")),
  setLocal("orb", spawn("minecraft:tnt", 6.5, 4.5)), base(local("orb"), 5), set("not_living", value(local("orb"))), remove(local("orb")),
]);
p.procedure("player", [base(dep(), 30), modify(dep(), "add", 10), set("player_max", value(dep())), set("player_base", value(dep(), MAX, "base")), unmodify(dep()), base(dep(), 20)]);
// A cow far away: its chunk is unloaded and loaded again between the two.
p.procedure("far_make", [setLocal("mob", spawn("minecraft:cow", 1000.5, 1000.5)), base(mob, 40), modify(mob, "add", 2.5)]);
p.procedure("far_read", [b("for_each_entity", { x: 1000.5, y: 100, z: 1000.5, range: 8, do: [when(b("entity_type_is", { entity: local("o") }, { type: "minecraft:cow" }), [set("later", value(local("o"))), set("later_base", value(local("o"), MAX, "base")), remove(local("o"))])] }, { var: "o" })]);

for (const e of listEngines()) {
  const { text, java } = p.generate(e.id);
  assert.doesNotMatch(text, /not generated|unknown/, `${e.id}: ${text}`);
  const id = { "1.16.5": "minecraft:generic.max_health", "1.21.1": "minecraft:generic.max_health" }[e.minecraft] ?? "minecraft:max_health";
  assert.ok(java("procedures/PlayerProcedure").includes(`"${id}"`), `${e.id}: the engine's own id ${id}`);
  console.log(`${e.id}: generated code OK`);
}
// An attribute an engine does not have is reported, on the others it is generated.
const newer = blockProject("newerq", ["n"]);
newer.procedure("scale", [base(dep(), 2, "minecraft:scale"), modify(dep(), "add", 1, "bonus", "minecraft:scale")], {});
for (const e of listEngines()) {
  const { text } = newer.generate(e.id);
  if (e.minecraft === "1.16.5") assert.match(text, /entity_attribute_set_base: Minecraft 1\.16\.5 has no attribute minecraft:scale\s/, text);
  else assert.doesNotMatch(text, /has no attribute/, `${e.id}: ${text}`);
}
console.log("missing attribute reported OK");

const near = (n: number) => ({ min: n - 0.001, max: n + 0.001 });
await p.run(runEngines(), "Q515 attributes", () => [
  ...arena(),
  { op: "command", command: "forceload add 1000 1000" }, wait(40), { op: "command", command: "fill 996 99 996 1005 99 1005 minecraft:stone" },
  { op: "command", command: "fill 996 100 996 1005 102 1005 minecraft:glass hollow" }, { op: "command", command: "fill 997 100 997 1004 101 1004 minecraft:air" },
  call("far_make"),
  call("changes"), read("max health of a creeper", "max", 20), read("base set", "base", 30), read("the health stays", "health_kept", 20),
  read("add 10", "added", 40), read("the same name again replaces", "again", 40), read("plus half of base and additions", "share", near(60)), read("doubled, under a name that is no id", "total", near(120)),
  read("health up to the new maximum", "raised", near(120)), read("all changes removed", "removed", 30), read("and the health cut to it", "cut", 30),
  call("others"), read("own attribute's base", "own_base", 10), read("own attribute changed", "own", 15), read("an attribute the entity lacks", "lacking", 0),
  read("movement speed", "speed", near(0.5)), read("not a living entity", "not_living", 0),
  call("player"), read("player's max health", "player_max", 40), read("player's base", "player_base", 30),
  { op: "command", command: "forceload remove 1000 1000" }, wait(400), { op: "command", command: "forceload add 1000 1000" }, wait(60),
  call("far_read"), read("kept when the chunk was unloaded: base", "later_base", 40), read("and the change", "later", near(42.5)),
]);
console.log(`q515-attribute-check OK (${p.dir})`);
