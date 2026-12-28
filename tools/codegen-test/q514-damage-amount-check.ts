// Q514: a procedure changes the damage of the hit it runs for (damage_set_amount): both damage triggers and a living
// entity's hurt procedure, several procedures on one hit, players, zero and negative values, the hit protection, a hit
// inside a hit, and no effect after a wait or outside a hit (the editor and MCP warn).
// Generated code on every engine (no Gradle); `--run [engine...]` also builds the mod (Gradle) and runs a scenario per
// engine on a headless dedicated server (no game client).
// usage: node tools/codegen-test/q514-damage-amount-check.ts [--run [neoforge-26.3 ...]]
import assert from "node:assert/strict";
import { listEngines } from "../../src/engines/registry.ts";
import { analyzeProcedure } from "../../src/procedures/analyze.ts";
import type { ProcedureIR } from "../../src/procedures/model.ts";
import { runsOnDamage, type FieldUse } from "../../src/procedures/project.ts";
import { arena, b, blockProject, call, dep, depNumber, get, local, math, read, runEngines, set, setLocal, spawn, when } from "./block-kit.ts";

const p = blockProject("damageq", ["next", "both", "zero", "negative", "pre", "player_pre", "player_hit", "first", "stronger", "weaker", "less", "outer", "inner", "waited", "own", "plain"]);
const type = (t: string) => b("entity_type_is", { entity: dep() }, { type: t });
const change = (amount: unknown) => b("damage_set_amount", { amount });
const health = (e: unknown) => b("entity_health", { entity: e });
const mob = local("mob");
const deal = (entity: unknown, amount: number) => b("damage_deal", { entity, amount }, { type: "generic" });
const remove = b("entity_discard", { entity: mob });

// Two procedures on the same hit, in the order the project lists them: the second sees what the first set.
p.procedure("a_double", [when(type("minecraft:creeper"), [change(math("MULTIPLY", depNumber(), 2))])], { globalTrigger: "entity_attacked" });
p.procedure("b_more", [when(type("minecraft:creeper"), [change(math("ADD", depNumber(), 1))])], { globalTrigger: "entity_attacked" });
p.procedure("on_attacked", [
  when(type("minecraft:skeleton"), [change(0)]), when(type("minecraft:spider"), [change(-5)]), when(type("minecraft:iron_golem"), [change(get("next"))]),
  when(b("entity_is_player", { entity: dep() }), [when(b("entity_exists", { entity: dep("sourceentity") }), [change(4)])]),
  when(type("minecraft:chicken"), [b("wait", { ticks: 1, do: [change(100)] })]),
  when(type("minecraft:wolf"), [setLocal("other", spawn("minecraft:creeper", 12.5, 12.5)), deal(local("other"), 2), set("inner", health(local("other"))), b("entity_discard", { entity: local("other") }), change(1)]),
], { globalTrigger: "entity_attacked", skipDependencyNullCheck: true });
p.procedure("on_pre_hurt", [
  when(type("minecraft:cow"), [change(4)]), when(b("entity_is_player", { entity: dep() }), [when(b("logic_negate", { value: b("entity_exists", { entity: dep("sourceentity") }) }), [change(6)])]),
], { globalTrigger: "entity_pre_hurt", skipDependencyNullCheck: true });
p.procedure("on_own_hurt", [change(math("DIVIDE", depNumber(), 2))]);
p.write("living_entity", "tough", { mobName: "Tough", mobModelTexture: "textures/mob.png", spawnThisMob: false, health: 20, whenMobIsHurt: "on_own_hurt" });

const hit = (name: string, entity: string, amount: number) => p.procedure(`hit_${name}`, [setLocal("mob", spawn(entity, 4.5, 4.5)), deal(mob, amount), set(name, health(mob)), remove]);
hit("both", "minecraft:creeper", 3);
hit("zero", "minecraft:skeleton", 3);
hit("negative", "minecraft:spider", 3);
hit("pre", "minecraft:cow", 1);
hit("outer", "minecraft:wolf", 5);
hit("own", "damageq:tough", 8);
hit("plain", "minecraft:pig", 3);
p.procedure("hit_waited", [setLocal("mob", spawn("minecraft:chicken", 4.5, 4.5)), deal(mob, 1), b("wait", { ticks: 5, do: [set("waited", health(mob)), remove] })]);
p.procedure("hit_player", [
  b("entity_set_health", { entity: dep(), health: 20 }), deal(dep(), 1), set("player_pre", health(dep())),
  b("damage_end_cooldown", { entity: dep() }), b("entity_set_health", { entity: dep(), health: 20 }),
  setLocal("mob", spawn("minecraft:zombie", 4.5, 4.5)), b("damage_deal_as", { entity: dep(), amount: 10, attacker: mob }, { type: "minecraft:mob_attack" }), set("player_hit", health(dep())), remove,
]);
// Hits in one tick, so all after the first fall into the hit protection: the changed amount decides what counts.
const golem = (next: number, amount: number, into: string) => [set("next", next), deal(mob, amount), set(into, health(mob))];
p.procedure("hit_protected", [setLocal("mob", spawn("minecraft:iron_golem", 4.5, 4.5)), ...golem(10, 1, "first"), ...golem(15, 1, "stronger"), ...golem(12, 100, "weaker"), ...golem(20, 100, "less"), remove]);

// The warning: known runners that are no hit, none for a hit, a hurt field or an unknown caller.
const ir = { format: 1, variables: [], stacks: [{ x: 0, y: 0, blocks: [{ block: "start" }, change(1)] }] } as unknown as ProcedureIR;
const warned = (globalTrigger: string, uses: Partial<FieldUse>[] = []) => analyzeProcedure(ir, { lookup: { ir: () => undefined, globalNeedsWorld: () => false }, onDamage: runsOnDamage({ id: "p", globalTrigger }, uses as FieldUse[]) }).warnings.map((w) => w.kind);
assert.deepEqual(warned("entity_attacked"), []);
assert.deepEqual(warned("entity_pre_hurt"), []);
assert.deepEqual(warned("no_ext_trigger"), []);
assert.deepEqual(warned("no_ext_trigger", [{ procedureId: "p", trigger: "entity_hurt" }]), []);
assert.deepEqual(warned("player_jumps"), ["no_damage"]);
assert.deepEqual(warned("no_ext_trigger", [{ procedureId: "p", trigger: "item_right_click" }]), ["no_damage"]);
console.log("warnings OK");

const plain = blockProject("nodamage", []);
plain.procedure("on_attacked", [b("cancel_event")], { globalTrigger: "entity_attacked" });
for (const e of listEngines()) {
  const { text, java } = p.generate(e.id);
  assert.doesNotMatch(text, /not generated|unknown/, `${e.id}: ${text}`);
  const init = java("procedures/DamageqModProcedures");
  assert.equal(init.match(/beginDamage\(\)/g)?.length, 4, `${e.id}: every damage procedure may change the amount`);
  assert.match(java("entity/ToughLivingEntity"), /if \(!Float\.isNaN\(changed\)\) amount = changed;/, `${e.id}: hurt procedure`);
  // A project without the block keeps its code.
  plain.generate(e.id);
  assert.doesNotMatch(plain.generate(e.id).java("procedures/NodamageModProcedures"), /beginDamage|incomingDamage/, `${e.id}: no block, no code`);
  console.log(`${e.id}: generated code OK`);
}

await p.run(runEngines(), "Q514 change the damage of a hit", () => [
  ...arena(),
  call("hit_plain"), read("a hit nobody changes", "plain", 7),
  call("hit_both"), read("two procedures: 3 x 2 + 1", "both", 13),
  call("hit_zero"), read("0 takes nothing", "zero", 20),
  call("hit_negative"), read("below 0 is 0", "negative", 16),
  call("hit_pre"), read("before it is hurt: 1 becomes 4", "pre", 6),
  call("hit_player"), read("the same for a player", "player_pre", 14), read("an attacked player: 10 becomes 4", "player_hit", 16),
  call("hit_protected"), read("1 becomes 10", "first", 90), read("right after it 15 counts as 5 more", "stronger", 85), read("100 made 12 is too weak", "weaker", 85), read("100 made 20 counts as 5 more", "less", 80),
  call("hit_outer"), read("a hit inside the hit has its own procedures", "inner", 15), read("and the outer hit keeps its own amount", "outer", 7),
  call("hit_waited"), { op: "wait", ticks: 10 }, read("no effect after a wait", "waited", 3),
  call("hit_own"), read("own mob's hurt procedure halves it", "own", 16),
]);
console.log(`q514-damage-amount-check OK (${p.dir})`);
