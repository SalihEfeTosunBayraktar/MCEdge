// Q393: the enchantment effect fields generate the vanilla data-driven effects in each version's own format (1.21.5 and
// 26.3) and the same behaviour as Enchantment overrides plus Forge events on 1.16.5; an enchantment of an older project
// (a stale `effectsxml`, no effect fields) generates no effects. Generated files on every engine (no Gradle, no game).
// usage: node tools/codegen-test/enchantment-effects-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const MOD = "ench";
const dir = makeTempDir("mcedge-q393-");
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Ench", version: "0.1.0", package: "dev.mcedge.ench", authors: ["MCEdge"], description: "Q393", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const type = typeRegistry().byId.get("enchantment")!;
const write = (id: string, values: Record<string, unknown>, old = false) => {
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  const base: Record<string, unknown> = { ...newElement(type, id), name: id, supportedItems: [{ item: "#minecraft:enchantable/weapon" }], supportedSlots: "mainhand", ...values };
  if (old) base.effectsxml = "<xml></xml>";
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify(base, null, 2));
};
write("old_project", {}, true);
write("fury", { bonusDamage: 1.5, bonusDamageTarget: "#minecraft:undead", knockbackBonus: 1, igniteSeconds: 4, protection: 2, protectionAgainst: "is_fire", reflectChance: 15, reflectDamage: 5, speedBonus: 10, miningSpeedBonus: 2 });
write("plain_damage", { bonusDamage: 2 });
write("plain_protection", { protection: 1 });

const linear = (v: number) => ({ type: "minecraft:linear", base: v, per_level_above_first: v });
const add = (v: number) => ({ type: "minecraft:add", value: linear(v) });

const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)]));

for (const e of listEngines()) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const mc = e.minecraft;
  const root = join(dir, "out", e.id, "src/main");
  const at = `${e.id}:`;
  if (mc === "1.16.5") {
    const src = readFileSync(files(join(root, "java")).find((f) => f.endsWith("EnchMod" + "Enchantments.java"))!, "utf8");
    assert.match(src, /getDamageProtection\(int level, net\.minecraft\.util\.DamageSource source\) \{ return source\.isBypassInvul\(\) \? 0 : \(source\.isFire\(\) \? Math\.round\(level \* 2\.0F\) : 0\); \}/, `${at} protection against fire`);
    assert.match(src, /public void doPostAttack\([^)]*\)/, `${at} doPostAttack`);
    assert.match(src, /setSecondsOnFire\(Math\.round\(level \* 4\.0F\)\)/, `${at} ignite`);
    assert.match(src, /\.knockback\(level \* 1\.0F \* 0\.5F,/, `${at} knockback`);
    assert.match(src, /public void doPostHurt\([^)]*\)/, `${at} doPostHurt`);
    assert.match(src, /nextFloat\(\) >= level \* 0\.15F/, `${at} reflect chance`);
    assert.match(src, /nextInt\(5\)/, `${at} reflect damage`);
    assert.match(src, /FURY_hurt\(net\.minecraftforge\.event\.entity\.living\.LivingHurtEvent event\)/, `${at} damage event`);
    assert.match(src, /getMobType\(\) != net\.minecraft\.entity\.CreatureAttribute\.UNDEAD/, `${at} undead target`);
    assert.match(src, /FURY_break\(net\.minecraftforge\.event\.entity\.player\.PlayerEvent\.BreakSpeed event\)/, `${at} mining speed event`);
    assert.match(src, /FURY_tick\(net\.minecraftforge\.event\.entity\.living\.LivingEvent\.LivingUpdateEvent event\)/, `${at} movement speed event`);
    assert.match(src, /Operation\.MULTIPLY_BASE/, `${at} movement speed operation`);
    const mod = files(join(root, "java")).filter((f) => f.endsWith("EnchMod.java")).map((f) => readFileSync(f, "utf8")).join("");
    for (const hook of ["FURY_hurt", "FURY_break", "FURY_tick"]) assert.ok(mod.includes(`EVENT_BUS.addListener(dev.mcedge.ench.init.EnchModEnchantments::${hook})`), `${at} ${hook} is registered`);
    assert.ok(!/OLD_PROJECT_(hurt|break|tick)/.test(src), `${at} an old enchantment has no events`);
    console.log(`${e.id} OK`);
    continue;
  }
  const read = (id: string) => JSON.parse(readFileSync(join(root, "resources/data", MOD, "enchantment", `${id}.json`), "utf8"));
  const modern = mc === "26.3";
  // Attribute ids lost their prefix in 1.21.2.
  const prefixed = mc === "1.21.1";
  const key = modern ? "type" : "condition";
  const tag = (t: string) => `${modern ? "#" : ""}minecraft:${t}`;
  const effects = read("fury").effects;
  assert.equal(read("old_project").effects, undefined, `${at} an old enchantment has no effects`);
  assert.deepEqual(effects["minecraft:damage"], [{ effect: add(1.5), requirements: { [key]: "minecraft:entity_properties", entity: "this", predicate: { [modern ? "minecraft:entity_type" : "type"]: "#minecraft:undead" } } }], `${at} damage vs a tag`);
  assert.deepEqual(effects["minecraft:damage_protection"], [{ effect: add(2), requirements: { [key]: "minecraft:damage_source_properties", predicate: { tags: [{ id: tag("is_fire"), expected: true }, { id: tag("bypasses_invulnerability"), expected: false }] } } }], `${at} protection against fire`);
  assert.deepEqual(effects["minecraft:knockback"], [{ effect: add(1) }], `${at} knockback`);
  assert.deepEqual(effects["minecraft:post_attack"], [
    { affected: "attacker", enchanted: "victim", effect: { type: "minecraft:damage_entity", damage_type: "minecraft:thorns", min_damage: 1, max_damage: 5 }, requirements: { [key]: "minecraft:random_chance", chance: { type: "minecraft:enchantment_level", amount: linear(0.15) } } },
    { affected: "victim", enchanted: "attacker", effect: { type: "minecraft:ignite", duration: linear(4) }, requirements: { [key]: "minecraft:damage_source_properties", predicate: { is_direct: true } } },
  ], `${at} reflect and ignite`);
  assert.deepEqual(effects["minecraft:attributes"], [
    { id: "ench:enchantment.fury_speed", attribute: `minecraft:${prefixed ? "generic." : ""}movement_speed`, amount: linear(0.1), operation: "add_multiplied_base" },
    { id: "ench:enchantment.fury_mining", attribute: `minecraft:${prefixed ? "player." : ""}mining_efficiency`, amount: linear(2), operation: "add_value" },
  ], `${at} speeds`);
  assert.deepEqual(Object.keys(read("plain_damage").effects), ["minecraft:damage"], `${at} damage for every target`);
  assert.equal(read("plain_damage").effects["minecraft:damage"][0].requirements, undefined, `${at} no target, no requirement`);
  assert.deepEqual(read("plain_protection").effects["minecraft:damage_protection"][0].requirements.predicate.tags, [{ id: tag("bypasses_invulnerability"), expected: false }], `${at} protection against everything`);
  console.log(`${e.id} OK`);
}
console.log("enchantment-effects-check OK");
