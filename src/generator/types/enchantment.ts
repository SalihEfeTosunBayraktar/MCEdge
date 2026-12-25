import type { Element } from "../../elements/model.ts";
import { attributeId, idExpr, list, qualify, str } from "../java.ts";
import { registryClass, registryClassName } from "../registries.ts";
import type { ElementContext, GenEnv, ResourceFile, TagEntry, TypeModule } from "../typeModule.ts";

/**
 * Enchantments: a data-driven enchantment file with its tags on 1.21.5+, an Enchantment subclass registered in
 * code on 1.16.5. The effect fields (extra damage, protection, reflect, speeds, knockback, ignite) become entries of the
 * enchantment's "effects" on 1.21.5+ and Enchantment overrides plus Forge events on 1.16.5 (Q393).
 */

type Row = Record<string, unknown>;

/** Vanilla 1.21 item tags that name a 1.16.5 enchantment type. */
const TYPES_1165: Record<string, string> = {
  "#minecraft:enchantable/foot_armor": "ARMOR_FEET", "#minecraft:enchantable/leg_armor": "ARMOR_LEGS",
  "#minecraft:enchantable/chest_armor": "ARMOR_CHEST", "#minecraft:enchantable/head_armor": "ARMOR_HEAD",
  "#minecraft:enchantable/armor": "ARMOR", "#minecraft:enchantable/weapon": "WEAPON", "#minecraft:enchantable/sword": "WEAPON",
  "#minecraft:enchantable/mining": "DIGGER", "#minecraft:enchantable/fishing": "FISHING_ROD", "#minecraft:enchantable/trident": "TRIDENT",
  "#minecraft:enchantable/durability": "BREAKABLE", "#minecraft:enchantable/bow": "BOW", "#minecraft:enchantable/equippable": "WEARABLE",
  "#minecraft:enchantable/crossbow": "CROSSBOW", "#minecraft:enchantable/vanishing": "VANISHABLE",
};

/** EquipmentSlotType constants of an MCEdge slot group on 1.16.5, which has no groups. */
const SLOTS_1165: Record<string, string[]> = {
  any: ["HEAD", "CHEST", "LEGS", "FEET", "MAINHAND", "OFFHAND"], hand: ["MAINHAND", "OFFHAND"], armor: ["HEAD", "CHEST", "LEGS", "FEET"],
  body: ["CHEST"], saddle: ["CHEST"], mainhand: ["MAINHAND"], offhand: ["OFFHAND"], feet: ["FEET"], legs: ["LEGS"], chest: ["CHEST"], head: ["HEAD"],
};

/** Vanilla rarity weights, used to pick the 1.16.5 rarity (which also sets the anvil cost there). */
const rarity1165 = (weight: number) => (weight <= 1 ? "VERY_RARE" : weight <= 2 ? "RARE" : weight <= 5 ? "UNCOMMON" : "COMMON");

/** Vanilla item tags that 26.x removed, and the tag that holds the same items there (enchantable/sword became melee_weapon, which also holds axes and spears). */
const REMOVED_IN_26: Record<string, string> = { "#minecraft:enchantable/sword": "#minecraft:swords" };

const refs = (value: unknown, key: string) => list<Row>(value).map((row) => str(row[key])).filter(Boolean);

/** The effect fields of an enchantment; 0 or empty is off. Every amount is per enchantment level. */
function effectOf(ench: Row) {
  const n = (key: string) => (Number.isFinite(Number(ench[key])) ? Number(ench[key]) : 0);
  const against = str(ench.protectionAgainst);
  return {
    damage: n("bonusDamage"), damageTarget: str(ench.bonusDamageTarget),
    protection: n("protection"), against: against && against !== "any" ? against : "",
    reflectChance: Math.min(100, Math.max(0, n("reflectChance"))), reflectDamage: Math.max(1, n("reflectDamage") || 1),
    speed: n("speedBonus"), mining: n("miningSpeedBonus"), knockback: n("knockbackBonus"), ignite: n("igniteSeconds"),
  };
}

/** 1.16.5 DamageSource test of each protectionAgainst option (named after the 1.21 damage type tags). */
const DAMAGE_TESTS_1165: Record<string, string> = {
  is_fire: "source.isFire()", is_explosion: "source.isExplosion()", is_projectile: "source.isProjectile()", is_fall: "source.isFall()",
  is_drowning: "source == net.minecraft.util.DamageSource.DROWN", is_lightning: "source == net.minecraft.util.DamageSource.LIGHTNING_BOLT",
  is_player_attack: "source.getEntity() instanceof net.minecraft.entity.player.PlayerEntity",
};

/** Vanilla entity tags that 1.16.5 has as a mob group instead of a tag. */
const MOB_GROUPS_1165: Record<string, string> = {
  "minecraft:undead": "UNDEAD", "minecraft:sensitive_to_smite": "UNDEAD", "minecraft:arthropod": "ARTHROPOD", "minecraft:sensitive_to_bane_of_arthropods": "ARTHROPOD",
  "minecraft:illager": "ILLAGER", "minecraft:aquatic": "WATER", "minecraft:sensitive_to_impaling": "WATER",
};

/** Java float literal. */
const jf = (value: number) => (Number.isInteger(value) ? `${value}.0F` : `${value}F`);

function element(ench: Element, env: GenEnv): ElementContext {
  const tags: TagEntry[] = [];
  // A tag 26.x removed is replaced by a tag of this mod holding what the old one held.
  const modern = (ref: string): string => {
    const replacement = env.mc === "26.3" ? REMOVED_IN_26[ref] : undefined;
    if (!replacement) return ref;
    const tag = `${env.modId}:enchantable/${ench.id}_${ref.slice(ref.lastIndexOf("/") + 1)}`;
    tags.push({ registry: "item", tag, value: replacement });
    return `#${tag}`;
  };
  const items = refs(ench.supportedItems, "item").map((ref) => modern(qualify(env, ref)));
  const exclusive = refs(ench.incompatibleEnchantments, "enchantment").map((ref) => qualify(env, ref));
  if (env.mc === "1.16.5") return {};

  const id = qualify(env, ench.id);
  const files: ResourceFile[] = [];
  // A holder set is one "#tag" or a list of ids; anything else goes through a tag of this mod.
  const holderSet = (refsIn: string[], registry: string, folder: string): unknown => {
    if (refsIn.length === 1) return refsIn[0];
    if (!refsIn.some((r) => r.startsWith("#"))) return refsIn;
    const tag = `${env.modId}:${folder}/${ench.id}`;
    tags.push(...refsIn.map((value) => ({ registry, tag, value })));
    return `#${tag}`;
  };
  const damage = Number(ench.damageModifier);
  const fx = effectOf(ench);
  const modern26 = env.mc === "26.3";
  // 26.x names a condition by "type", 1.21.5 by "condition"; the same split names the entity type predicate and prefixes damage tags with #.
  const when = (condition: string, extra: Record<string, unknown>) => ({ [modern26 ? "type" : "condition"]: `minecraft:${condition}`, ...extra });
  const notInvulnerable = { id: `${modern26 ? "#" : ""}minecraft:bypasses_invulnerability`, expected: false };
  const linear = (value: number) => ({ type: "minecraft:linear", base: value, per_level_above_first: value });
  const add = (value: number) => ({ type: "minecraft:add", value: linear(value) });
  const protect = (value: number, tag?: string) => ({
    effect: add(value),
    requirements: when("damage_source_properties", { predicate: { tags: [...(tag ? [{ id: `${modern26 ? "#" : ""}minecraft:${tag}`, expected: true }] : []), notInvulnerable] } }),
  });
  const attribute = (suffix: string, attr: string, amount: number, operation: string) => ({ id: `${env.modId}:enchantment.${ench.id}_${suffix}`, attribute: attributeId(env, `enchantment/${ench.id}`, `minecraft:${attr}`), amount: linear(amount), operation });
  const damageTarget = fx.damageTarget ? qualify(env, fx.damageTarget) : "";
  const direct = when("damage_source_properties", { predicate: { is_direct: true } });
  const effects: Record<string, unknown[]> = {};
  const push = (name: string, entry: unknown) => { (effects[`minecraft:${name}`] ??= []).push(entry); };
  if (damage) push("damage_protection", protect(damage));
  if (fx.protection) push("damage_protection", protect(fx.protection, fx.against || undefined));
  if (fx.damage) {
    push("damage", {
      effect: add(fx.damage),
      ...(damageTarget ? { requirements: when("entity_properties", { entity: "this", predicate: { [modern26 ? "minecraft:entity_type" : "type"]: damageTarget } }) } : {}),
    });
  }
  if (fx.reflectChance) {
    push("post_attack", {
      affected: "attacker", enchanted: "victim",
      effect: { type: "minecraft:damage_entity", damage_type: "minecraft:thorns", min_damage: 1.0, max_damage: fx.reflectDamage },
      requirements: when("random_chance", { chance: { type: "minecraft:enchantment_level", amount: linear(fx.reflectChance / 100) } }),
    });
  }
  if (fx.ignite) push("post_attack", { affected: "victim", enchanted: "attacker", effect: { type: "minecraft:ignite", duration: linear(fx.ignite) }, requirements: direct });
  if (fx.knockback) push("knockback", { effect: add(fx.knockback) });
  if (fx.speed) push("attributes", attribute("speed", "movement_speed", fx.speed / 100, "add_multiplied_base"));
  if (fx.mining) push("attributes", attribute("mining", "mining_efficiency", fx.mining, "add_value"));
  const json = {
    description: { translate: `enchantment.${env.modId}.${ench.id}` },
    supported_items: holderSet(items, "item", "enchantable"),
    weight: Number(ench.weight),
    max_level: Number(ench.maxLevel),
    min_cost: { base: 1, per_level_above_first: 10 },
    max_cost: { base: 6, per_level_above_first: 10 },
    anvil_cost: Number(ench.anvilCost),
    slots: [str(ench.supportedSlots)],
    ...(exclusive.length ? { exclusive_set: holderSet(exclusive, "enchantment", "exclusive_set") } : {}),
    ...(Object.keys(effects).length ? { effects } : {}),
  };
  files.push({ path: `data/${env.modId}/enchantment/${ench.id}.json`, json: JSON.stringify(json, null, 2) });
  const tag = (name: string, when: unknown) => { if (when === true) tags.push({ registry: "enchantment", tag: `minecraft:${name}`, value: id }); };
  tag("tradeable", ench.canVillagerTrade);
  tag("on_random_loot", ench.canGenerateInLootTables);
  tag("curse", ench.isCurse);
  tag("treasure", ench.isTreasureEnchantment);
  // Non-treasure enchantments are offered by enchanting tables and found on enchanted mob gear.
  tag("non_treasure", ench.isTreasureEnchantment !== true);
  return { files, tags };
}

/** 1.16.5: one Enchantment subclass per element, registered with Forge. */
function enchantmentClass1165(env: GenEnv, ench: ElementContext): string {
  const items = refs(ench.supportedItems, "item").map((ref) => qualify(env, ref));
  const exclusive = refs(ench.incompatibleEnchantments, "enchantment").map((ref) => qualify(env, ref)).filter((ref) => !ref.startsWith("#"));
  const known = items.length === 1 ? TYPES_1165[items[0]] : undefined;
  const itemTest = items.map((ref) => ref.startsWith("#")
    ? `net.minecraft.tags.ItemTags.getAllTags().getTagOrEmpty(${idExpr(env, ref.slice(1))}).contains(item)`
    : `item == net.minecraftforge.registries.ForgeRegistries.ITEMS.getValue(${idExpr(env, ref)})`).join(" || ") || "false";
  const category = known ? `net.minecraft.enchantment.EnchantmentType.${known}`
    : `net.minecraft.enchantment.EnchantmentType.create(${JSON.stringify(`${env.modId}_${ench.id}`)}, item -> ${itemTest})`;
  const slots = (SLOTS_1165[str(ench.supportedSlots)] ?? SLOTS_1165.any).map((s) => `net.minecraft.inventory.EquipmentSlotType.${s}`).join(", ");
  const E = "net.minecraft.enchantment.Enchantment";
  const methods: string[] = [
    `public int getMinCost(int level) { return 1 + (level - 1) * 10; }`,
    `public int getMaxCost(int level) { return 6 + (level - 1) * 10; }`,
    `public int getMaxLevel() { return ${Number(ench.maxLevel)}; }`,
  ];
  const damage = Number(ench.damageModifier);
  const fx = effectOf(ench);
  if (damage || fx.protection) {
    const terms = [damage ? `level * ${damage}` : "", fx.protection ? `(${fx.against ? DAMAGE_TESTS_1165[fx.against] : "true"} ? Math.round(level * ${jf(fx.protection)}) : 0)` : ""].filter(Boolean);
    methods.push(`public int getDamageProtection(int level, net.minecraft.util.DamageSource source) { return source.isBypassInvul() ? 0 : ${terms.join(" + ")}; }`);
  }
  const L = "net.minecraft.entity.LivingEntity";
  if (fx.ignite || fx.knockback) {
    methods.push(`public void doPostAttack(${L} user, net.minecraft.entity.Entity target, int level) {
            if (!(target instanceof ${L})) return;
${fx.ignite ? `            target.setSecondsOnFire(Math.round(level * ${jf(fx.ignite)}));\n` : ""}${fx.knockback ? `            ((${L}) target).knockback(level * ${jf(fx.knockback)} * 0.5F, net.minecraft.util.math.MathHelper.sin(user.yRot * 0.017453292F), -net.minecraft.util.math.MathHelper.cos(user.yRot * 0.017453292F));\n` : ""}        }`);
  }
  if (fx.reflectChance) {
    methods.push(`public void doPostHurt(${L} user, net.minecraft.entity.Entity attacker, int level) {
            if (attacker == null || user.level.random.nextFloat() >= level * ${jf(fx.reflectChance / 100)}) return;
            attacker.hurt(net.minecraft.util.DamageSource.thorns(user), 1 + user.level.random.nextInt(${Math.max(1, Math.round(fx.reflectDamage))}));
        }`);
  }
  if (exclusive.length) {
    methods.push(`protected boolean checkCompatibility(${E} other) {
            return super.checkCompatibility(other) && !java.util.Arrays.asList(${exclusive.map((ref) => JSON.stringify(ref)).join(", ")}).contains(String.valueOf(other.getRegistryName()));
        }`);
  }
  if (ench.isTreasureEnchantment === true) methods.push("public boolean isTreasureOnly() { return true; }");
  if (ench.isCurse === true) methods.push("public boolean isCurse() { return true; }");
  if (ench.canGenerateInLootTables !== true) methods.push("public boolean isDiscoverable() { return false; }");
  if (ench.canVillagerTrade !== true) methods.push("public boolean isTradeable() { return false; }");
  return `new ${E}(${E}.Rarity.${rarity1165(Number(ench.weight))}, ${category}, new net.minecraft.inventory.EquipmentSlotType[] { ${slots} }) {
${methods.map((m) => `        @Override\n        ${m}`).join("\n\n")}
    }`;
}

/**
 * 1.16.5 events of the effects an Enchantment override cannot express: extra damage (vs. a type or tag), mining speed and
 * movement speed. Returns static members of the registry class and the listener registrations.
 */
function events1165(env: GenEnv, contexts: ElementContext[], owner: string): { members: string; init: string[] } {
  const L = "net.minecraft.entity.LivingEntity";
  const bus = "net.minecraftforge.common.MinecraftForge.EVENT_BUS";
  const members: string[] = [`    public static int levelIn(${L} entity, net.minecraft.enchantment.Enchantment enchantment, net.minecraft.inventory.EquipmentSlotType[] slots) {
        int total = 0;
        for (net.minecraft.inventory.EquipmentSlotType slot : slots) total += net.minecraft.enchantment.EnchantmentHelper.getItemEnchantmentLevel(enchantment, entity.getItemBySlot(slot));
        return total;
    }
`];
  const init: string[] = [];
  for (const ctx of contexts) {
    const fx = effectOf(ctx);
    const c = String(ctx.constant);
    const slots = (SLOTS_1165[str(ctx.supportedSlots)] ?? SLOTS_1165.any).map((s) => `net.minecraft.inventory.EquipmentSlotType.${s}`).join(", ");
    const hasEvents = fx.damage || fx.mining || fx.speed;
    if (!hasEvents) continue;
    members.push(`    private static final net.minecraft.inventory.EquipmentSlotType[] ${c}_SLOTS = { ${slots} };`);
    if (fx.damage) {
      const target = fx.damageTarget ? qualify(env, fx.damageTarget) : "";
      const group = target.startsWith("#") ? MOB_GROUPS_1165[target.slice(1)] : undefined;
      const test = !target ? "" : group
        ? `        if (event.getEntityLiving().getMobType() != net.minecraft.entity.CreatureAttribute.${group}) return;
`
        : target.startsWith("#")
        ? `        if (!net.minecraft.tags.EntityTypeTags.getAllTags().getTagOrEmpty(${idExpr(env, target.slice(1))}).contains(event.getEntityLiving().getType())) return;
`
        : `        if (event.getEntityLiving().getType() != net.minecraftforge.registries.ForgeRegistries.ENTITIES.getValue(${idExpr(env, target)})) return;
`;
      members.push(`    public static void ${c}_hurt(net.minecraftforge.event.entity.living.LivingHurtEvent event) {
        net.minecraft.util.DamageSource source = event.getSource();
        if (!(source.getEntity() instanceof ${L}) || source.getDirectEntity() != source.getEntity()) return;
${test}        int level = levelIn((${L}) source.getEntity(), ${c}.get(), ${c}_SLOTS);
        if (level > 0) event.setAmount(event.getAmount() + level * ${jf(fx.damage)});
    }`);
      init.push(`${bus}.addListener(${owner}::${c}_hurt);`);
    }
    if (fx.mining) {
      members.push(`    public static void ${c}_break(net.minecraftforge.event.entity.player.PlayerEvent.BreakSpeed event) {
        int level = levelIn(event.getPlayer(), ${c}.get(), ${c}_SLOTS);
        if (level > 0) event.setNewSpeed(Math.max(0.0F, event.getNewSpeed() + level * ${jf(fx.mining)}));
    }`);
      init.push(`${bus}.addListener(${owner}::${c}_break);`);
    }
    if (fx.speed) {
      members.push(`    private static final java.util.UUID ${c}_SPEED_ID = java.util.UUID.nameUUIDFromBytes(${JSON.stringify(`${env.modId}:${ctx.id}_speed`)}.getBytes(java.nio.charset.StandardCharsets.UTF_8));

    public static void ${c}_tick(net.minecraftforge.event.entity.living.LivingEvent.LivingUpdateEvent event) {
        ${L} entity = event.getEntityLiving();
        if (entity.tickCount % 5 != 0) return;
        net.minecraft.entity.ai.attributes.ModifiableAttributeInstance attribute = entity.getAttribute(net.minecraft.entity.ai.attributes.Attributes.MOVEMENT_SPEED);
        if (attribute == null) return;
        double amount = levelIn(entity, ${c}.get(), ${c}_SLOTS) * ${fx.speed / 100};
        net.minecraft.entity.ai.attributes.AttributeModifier current = attribute.getModifier(${c}_SPEED_ID);
        if (current != null && current.getAmount() == amount) return;
        if (current != null) attribute.removeModifier(${c}_SPEED_ID);
        if (amount != 0.0D) attribute.addTransientModifier(new net.minecraft.entity.ai.attributes.AttributeModifier(${c}_SPEED_ID, ${JSON.stringify(`${env.modId}:${ctx.id}`)}, amount, net.minecraft.entity.ai.attributes.AttributeModifier.Operation.MULTIPLY_BASE));
    }`);
      init.push(`${bus}.addListener(${owner}::${c}_tick);`);
    }
  }
  return { members: members.length > 1 ? `\n${members.join("\n\n")}\n` : "", init };
}

export default {
  element,
  runtime: (contexts: ElementContext[], env: GenEnv) => {
    if (env.mc !== "1.16.5" || !contexts.length) return {};
    const events = events1165(env, contexts, registryClassName(env, "Enchantments"));
    const reg = registryClass(env, {
      name: "Enchantments",
      valueType: "net.minecraft.enchantment.Enchantment",
      forge: "net.minecraftforge.registries.ForgeRegistries.ENCHANTMENTS",
      entries: contexts.map((ctx) => ({ constant: String(ctx.constant), id: String(ctx.id), factory: enchantmentClass1165(env, ctx) })),
      members: events.members,
    });
    return { sources: [reg.source], init: [reg.init, ...events.init] };
  },
} satisfies TypeModule;
