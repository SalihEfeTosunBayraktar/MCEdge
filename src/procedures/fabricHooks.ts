import type { Gen } from "./javaNames.ts";
import type { JavaSource } from "./runtime.ts";

/**
 * MCEdge's own Fabric events for global triggers Fabric API has no event for (Q300). Each hook is a generated
 * `<pkg>.procedures.<Id>Events` class with a listener list the trigger registrations add to, and the mixins that
 * fire it. A listener returns true to cancel what the hook allows cancelling (the mixin decides what that means).
 * The sources and mixins are generated only for the hooks a mod's triggers use.
 */

export interface FabricHook {
  id: string;
  /** Listener parameters (Java, comma separated, no generic types with commas). */
  params: (gen: Gen) => string;
  /** One-line description for the generated class comment. */
  doc: string;
  /** Mixins firing the hook; `fire(args)` is the call expression, true when a listener cancelled. */
  mixins: (m: MixinCtx) => HookMixin[];
  /** The hook fires on the client (its mixins are client mixins). */
  client?: boolean;
}

interface MixinCtx {
  gen: Gen;
  modId: string;
  fire: (args: string) => string;
}

interface HookMixin {
  /** Class name in <pkg>.mixin. */
  id: string;
  target: string;
  members: string;
}

const M = "org.spongepowered.asm.mixin";
const INJ = `${M}.injection`;
const CI = `${INJ}.callback.CallbackInfo`;
const CIR = (t: string) => `${INJ}.callback.CallbackInfoReturnable<${t}>`;
const LE = "net.minecraft.world.entity.LivingEntity";
const PL = "net.minecraft.world.entity.player.Player";
const SP = "net.minecraft.server.level.ServerPlayer";
const IS = "net.minecraft.world.item.ItemStack";
const LV = "net.minecraft.world.level.Level";
const SL = "net.minecraft.server.level.ServerLevel";
const BP = "net.minecraft.core.BlockPos";
const BS = "net.minecraft.world.level.block.state.BlockState";
const DS = "net.minecraft.world.damagesource.DamageSource";
const EN = "net.minecraft.world.entity.Entity";
const self = (cls: string) => `${cls} self = (${cls}) (Object) this;`;
const inject = (method: string, at: string, cancellable = false) => `@${INJ}.Inject(method = "${method}", at = @${INJ}.At(${at})${cancellable ? ", cancellable = true" : ""})`;
const HEAD = `"HEAD"`;
const RETURN = `"RETURN"`;
const TAIL = `"TAIL"`;
/** The mixed-in method's own float argument, to change it (MixinExtras, part of Fabric Loader). */
const FLOAT_ARG = "@com.llamalad7.mixinextras.sugar.Local(argsOnly = true) com.llamalad7.mixinextras.sugar.ref.LocalFloatRef";
const invoke = (target: string) => `value = "INVOKE", target = "${target}"`;

/** One injector method, indented as a class member. */
const member = (annotation: string, signature: string, body: string) => `    ${annotation}\n    ${signature} {\n${body.split("\n").map((l) => `        ${l}`).join("\n")}\n    }`;

export const FABRIC_HOOKS: FabricHook[] = [
  {
    id: "Heal", doc: "a living entity is about to heal", params: () => `${LE} living, float amount`,
    mixins: (m) => [{ id: "HealHookMixin", target: LE, members: member(inject("heal", HEAD, true), `private void ${m.modId}$heal(float amount, ${CI} ci)`,
      `${self(LE)}\nif (!self.level().isClientSide() && ${m.fire("self, amount")}) ci.cancel();`) }],
  },
  {
    id: "Jump", doc: "a living entity jumped", params: () => `${LE} living`,
    mixins: (m) => [{ id: "JumpHookMixin", target: LE, members: member(inject("jumpFromGround", HEAD), `private void ${m.modId}$jump(${CI} ci)`,
      `${self(LE)}\nif (!self.level().isClientSide()) ${m.fire("self")};`) }],
  },
  {
    id: "Fall", doc: "a living entity lands and may take fall damage", params: () => `${LE} living, double distance`,
    mixins: (m) => [{ id: "FallHookMixin", target: LE, members: member(inject("causeFallDamage", HEAD, true), `private void ${m.modId}$fall(double distance, float multiplier, ${DS} source, ${CIR("Boolean")} cir)`,
      `${self(LE)}\nif (!self.level().isClientSide() && ${m.fire("self, distance")}) cir.setReturnValue(false);`) }],
  },
  {
    id: "XpLevel", doc: "a player gains or loses experience levels", params: () => `${PL} player, int amount`,
    mixins: (m) => [{ id: "XpLevelHookMixin", target: PL, members: member(inject("giveExperienceLevels", HEAD, true), `private void ${m.modId}$xpLevel(int amount, ${CI} ci)`,
      `${self(PL)}\nif (!self.level().isClientSide() && ${m.fire("self, amount")}) ci.cancel();`) }],
  },
  {
    id: "XpPoints", doc: "a player gains or loses experience points", params: () => `${PL} player, int amount`,
    mixins: (m) => [{ id: "XpPointsHookMixin", target: PL, members: member(inject("giveExperiencePoints", HEAD, true), `private void ${m.modId}$xpPoints(int amount, ${CI} ci)`,
      `${self(PL)}\nif (!self.level().isClientSide() && ${m.fire("self, amount")}) ci.cancel();`) }],
  },
  ...(["Crafted", "Smelted"] as const).map((id): FabricHook => ({
    id, doc: id === "Crafted" ? "a player takes a crafting result" : "a player takes a furnace result", params: () => `${PL} player, ${IS} stack`,
    mixins: (m) => [{ id: `${id}HookMixin`, target: `net.minecraft.world.inventory.${id === "Crafted" ? "ResultSlot" : "FurnaceResultSlot"}`,
      members: `    @${M}.Shadow @${M}.Final private ${PL} player;\n\n${member(inject(`checkTakeAchievements(L${IS.replaceAll(".", "/")};)V`, HEAD), `private void ${m.modId}$${id.toLowerCase()}(${IS} stack, ${CI} ci)`,
        `if (!this.player.level().isClientSide()) ${m.fire("this.player, stack")};`)}` }],
  })),
  {
    id: "LivingTick", doc: "a living entity ticked on the server", params: () => `${LE} living`,
    mixins: (m) => [{ id: "LivingTickHookMixin", target: LE, members: member(inject("tick", TAIL), `private void ${m.modId}$livingTick(${CI} ci)`,
      `${self(LE)}\nif (!self.level().isClientSide()) ${m.fire("self")};`) }],
  },
  {
    // Where Fabric API's ALLOW_DAMAGE fires, which cannot change the amount.
    id: "IncomingDamage", doc: "a living entity is hit; amount[0] can be changed", params: () => `${LE} living, ${DS} source, float[] amount`,
    mixins: (m) => [{ id: "IncomingDamageHookMixin", target: LE, members: member(inject("hurtServer", invoke("Lnet/minecraft/world/entity/LivingEntity;isSleeping()Z") + ", ordinal = 0", true),
      `private void ${m.modId}$incomingDamage(${SL} level, ${DS} source, float amount, ${CIR("Boolean")} cir, ${FLOAT_ARG} damage)`,
      `float[] value = {damage.get()};\nif (${m.fire(`(${LE}) (Object) this, source, value`)}) cir.setReturnValue(false);\nelse damage.set(value[0]);`) }],
  },
  {
    // Players have their own actuallyHurt.
    id: "PreHurt", doc: "a living entity is about to take damage (before armor); amount[0] can be changed", params: () => `${LE} living, ${DS} source, float[] amount`,
    mixins: (m) => [["PreHurtHookMixin", LE], ["PlayerPreHurtHookMixin", PL]].map(([id, target]) => ({ id, target, members: member(inject("actuallyHurt", HEAD, true),
      `private void ${m.modId}$preHurt(${SL} level, ${DS} source, float amount, ${CI} ci, ${FLOAT_ARG} damage)`,
      `float[] value = {damage.get()};\nif (${m.fire(`(${LE}) (Object) this, source, value`)}) ci.cancel();\nelse damage.set(value[0]);`) })),
  },
  {
    id: "ItemPickup", doc: "a player touches an item it can pick up", params: () => `${PL} player, net.minecraft.world.entity.item.ItemEntity item`,
    mixins: (m) => [{ id: "ItemPickupHookMixin", target: "net.minecraft.world.entity.item.ItemEntity",
      members: `    @${M}.Shadow private int pickupDelay;\n\n${member(inject("playerTouch", HEAD, true), `private void ${m.modId}$itemPickup(${PL} player, ${CI} ci)`,
        `net.minecraft.world.entity.item.ItemEntity self = (net.minecraft.world.entity.item.ItemEntity) (Object) this;\nif (!self.level().isClientSide() && this.pickupDelay == 0 && ${m.fire("player, self")}) ci.cancel();`)}` }],
  },
  {
    id: "XpPickup", doc: "a player touches an experience orb it can pick up", params: () => `${PL} player, net.minecraft.world.entity.ExperienceOrb orb`,
    mixins: (m) => [{ id: "XpPickupHookMixin", target: "net.minecraft.world.entity.ExperienceOrb", members: member(inject("playerTouch", HEAD, true), `private void ${m.modId}$xpPickup(${PL} player, ${CI} ci)`,
      `net.minecraft.world.entity.ExperienceOrb self = (net.minecraft.world.entity.ExperienceOrb) (Object) this;\nif (!self.level().isClientSide() && player.takeXpDelay == 0 && ${m.fire("player, self")}) ci.cancel();`) }],
  },
  {
    id: "DropXp", doc: "a dying living entity drops experience", params: () => `${LE} living, int amount`,
    mixins: (m) => [{ id: "DropXpHookMixin", target: LE, members: member(`@${INJ}.Redirect(method = "dropExperience", at = @${INJ}.At(${invoke("Lnet/minecraft/world/entity/ExperienceOrb;award(Lnet/minecraft/server/level/ServerLevel;Lnet/minecraft/world/phys/Vec3;I)V")}))`,
      `private void ${m.modId}$dropXp(${SL} level, net.minecraft.world.phys.Vec3 pos, int amount)`,
      `if (!${m.fire(`(${LE}) (Object) this, amount`)}) net.minecraft.world.entity.ExperienceOrb.award(level, pos, amount);`) }],
  },
  {
    id: "SetTarget", doc: "a mob is about to choose a new attack target", params: () => `net.minecraft.world.entity.Mob mob, ${LE} target`,
    mixins: (m) => [{ id: "SetTargetHookMixin", target: "net.minecraft.world.entity.Mob", members: member(inject("setTarget", HEAD, true), `private void ${m.modId}$setTarget(${LE} target, ${CI} ci)`,
      `${self("net.minecraft.world.entity.Mob")}\nif (target != null && target != self.getTarget() && !self.level().isClientSide() && ${m.fire("self, target")}) ci.cancel();`) }],
  },
  {
    id: "Spawn", doc: "a mob is finalized after spawning (natural, spawner, egg, command)", params: () => "net.minecraft.world.entity.Mob mob",
    mixins: (m) => [{ id: "SpawnHookMixin", target: "net.minecraft.world.entity.Mob", members: member(inject("finalizeSpawn", HEAD),
      `private void ${m.modId}$spawn(net.minecraft.world.level.ServerLevelAccessor level, net.minecraft.world.DifficultyInstance difficulty, net.minecraft.world.entity.EntitySpawnReason reason, net.minecraft.world.entity.SpawnGroupData data, ${CIR("net.minecraft.world.entity.SpawnGroupData")} cir)`,
      // A cancelled spawn removes the mob before the world adds it, so it never appears.
      `${self("net.minecraft.world.entity.Mob")}\nif (${m.fire("self")}) self.discard();`) }],
  },
  {
    id: "Lightning", doc: "lightning is about to strike an entity", params: () => `${EN} entity`,
    mixins: (m) => [{ id: "LightningHookMixin", target: "net.minecraft.world.entity.LightningBolt", members: member(`@${INJ}.Redirect(method = "tick", at = @${INJ}.At(${invoke("Lnet/minecraft/world/entity/Entity;thunderHit(Lnet/minecraft/server/level/ServerLevel;Lnet/minecraft/world/entity/LightningBolt;)V")}))`,
      `private void ${m.modId}$lightning(${EN} entity, ${SL} level, net.minecraft.world.entity.LightningBolt bolt)`,
      `if (!${m.fire("entity")}) entity.thunderHit(level, bolt);`) }],
  },
  ...([["SwapHands", "a player is about to swap its hand items", "SWAP_ITEM_WITH_OFFHAND"], ["Toss", "a player is about to drop the selected item (drop key)", "DROP_ITEM"]] as const).map(([id, doc, action]): FabricHook => ({
    id, doc, params: () => (id === "Toss" ? `${PL} player, ${IS} stack` : `${PL} player`),
    // The packet handler runs once on the network thread (which only reschedules it) and once on the server thread.
    mixins: (m) => [{ id: `${id}HookMixin`, target: "net.minecraft.server.network.ServerGamePacketListenerImpl",
      members: member(inject("handlePlayerAction", HEAD, true), `private void ${m.modId}$${id === "Toss" ? "toss" : "swapHands"}(net.minecraft.network.protocol.game.ServerboundPlayerActionPacket packet, ${CI} ci)`,
        `${SP} player = ((net.minecraft.server.network.ServerGamePacketListenerImpl) (Object) this).player;
net.minecraft.network.protocol.game.ServerboundPlayerActionPacket.Action action = packet.getAction();
if (${id === "Toss" ? `(action != net.minecraft.network.protocol.game.ServerboundPlayerActionPacket.Action.DROP_ITEM && action != net.minecraft.network.protocol.game.ServerboundPlayerActionPacket.Action.DROP_ALL_ITEMS)` : `action != net.minecraft.network.protocol.game.ServerboundPlayerActionPacket.Action.${action}`} || player.isSpectator() || player.level().getServer() == null || !player.level().getServer().isSameThread()) return;
${id === "Toss"
  ? `${IS} held = player.getMainHandItem();
if (held.isEmpty()) return;
if (${m.fire(`player, action == net.minecraft.network.protocol.game.ServerboundPlayerActionPacket.Action.DROP_ITEM ? held.copyWithCount(1) : held.copy()`)}) {
    ci.cancel();
    player.inventoryMenu.sendAllDataToRemote();
}`
  : `if (${m.fire("player")}) {
    ci.cancel();
    player.inventoryMenu.sendAllDataToRemote();
}`}`) }],
  })),
  {
    id: "Tame", doc: "a player is about to tame an animal", params: () => `net.minecraft.world.entity.animal.Animal animal, ${PL} player`,
    mixins: (m) => [
      { id: "TameHookMixin", target: "net.minecraft.world.entity.TamableAnimal", members: member(inject("tame", HEAD, true), `private void ${m.modId}$tame(${PL} player, ${CI} ci)`,
        `${self("net.minecraft.world.entity.TamableAnimal")}\nif (!self.level().isClientSide() && ${m.fire("self, player")}) ci.cancel();`) },
      { id: "TameHorseHookMixin", target: m.gen === "26.3" ? "net.minecraft.world.entity.animal.equine.AbstractHorse" : "net.minecraft.world.entity.animal.horse.AbstractHorse",
        members: member(inject("tameWithName", HEAD, true), `private void ${m.modId}$tameHorse(${PL} player, ${CIR("Boolean")} cir)`,
          `${m.gen === "26.3" ? "net.minecraft.world.entity.animal.equine.AbstractHorse" : "net.minecraft.world.entity.animal.horse.AbstractHorse"} self = (${m.gen === "26.3" ? "net.minecraft.world.entity.animal.equine.AbstractHorse" : "net.minecraft.world.entity.animal.horse.AbstractHorse"}) (Object) this;\nif (!self.level().isClientSide() && ${m.fire("self, player")}) cir.setReturnValue(false);`) },
    ],
  },
  {
    id: "Totem", doc: "a dying living entity is about to use a death protection item (totem)", params: () => `${LE} living, ${IS} stack, ${DS} source`,
    // The same test as LivingEntity.checkTotemDeathProtection; a cancelled use returns false, so the entity dies.
    mixins: (m) => [{ id: "TotemHookMixin", target: LE, members: member(inject("checkTotemDeathProtection", HEAD, true), `private void ${m.modId}$totem(${DS} source, ${CIR("Boolean")} cir)`,
      `${self(LE)}
if (self.level().isClientSide() || source.is(net.minecraft.tags.DamageTypeTags.BYPASSES_INVULNERABILITY)) return;
for (net.minecraft.world.InteractionHand hand : net.minecraft.world.InteractionHand.values()) {
    ${IS} stack = self.getItemInHand(hand);
    if (stack.get(net.minecraft.core.component.DataComponents.DEATH_PROTECTION) != null) {
        if (${m.fire("self, stack.copy(), source")}) cir.setReturnValue(false);
        return;
    }
}`) }],
  },
  {
    id: "EquipmentChange", doc: "a living entity's equipment changed", params: () => `${LE} living, ${IS} stack`,
    mixins: (m) => [{ id: "EquipmentChangeHookMixin", target: LE, members: member(inject("handleEquipmentChanges", HEAD),
      `private void ${m.modId}$equipmentChange(java.util.Map<net.minecraft.world.entity.EquipmentSlot, ${IS}> changes, ${CI} ci)`,
      `${self(LE)}\nfor (${IS} stack : changes.values()) ${m.fire("self, stack")};`) }],
  },
  {
    id: "ShieldBlock", doc: "a living entity blocked damage with a shield or other blocking item", params: () => `${LE} living, ${DS} source, float amount`,
    mixins: (m) => [{ id: "ShieldBlockHookMixin", target: LE, members: member(inject("applyItemBlocking", RETURN, true), `private void ${m.modId}$shieldBlock(${SL} level, ${DS} source, float amount, ${CIR("Float")} cir)`,
      `float blocked = cir.getReturnValueF();\nif (blocked > 0.0F && ${m.fire(`(${LE}) (Object) this, source, blocked`)}) cir.setReturnValue(0.0F);`) }],
  },
  {
    id: "Explosion", doc: "an explosion is about to happen", params: () => `${SL} world, net.minecraft.world.phys.Vec3 center, ${EN} source`,
    mixins: (m) => [{ id: "ExplosionHookMixin", target: "net.minecraft.world.level.ServerExplosion", members: member(inject("explode", HEAD, true),
      `private void ${m.modId}$explosion(${m.gen === "26.3" ? CIR("Integer") : CI} ci)`,
      `net.minecraft.world.level.ServerExplosion self = (net.minecraft.world.level.ServerExplosion) (Object) this;\nif (${m.fire("self.level(), self.center(), self.getDirectSourceEntity()")}) ${m.gen === "26.3" ? "ci.setReturnValue(0)" : "ci.cancel()"};`) }],
  },
  {
    id: "Farmland", doc: "an entity is about to trample farmland", params: () => `${LV} world, ${BP} pos, ${BS} state, ${EN} entity`,
    mixins: (m) => [m.gen === "26.3"
      ? { id: "FarmlandHookMixin", target: "net.minecraft.world.level.block.FarmlandBlock", members: member(inject("turnToBaseBlock", HEAD, true),
        `private void ${m.modId}$farmland(${EN} entity, ${BS} state, ${LV} level, ${BP} pos, ${CI} ci)`,
        `if (entity != null && !level.isClientSide() && ${m.fire("level, pos, state, entity")}) ci.cancel();`) }
      : { id: "FarmlandHookMixin", target: "net.minecraft.world.level.block.FarmBlock", members: member(inject("turnToDirt", HEAD, true),
        `private static void ${m.modId}$farmland(${EN} entity, ${BS} state, ${LV} level, ${BP} pos, ${CI} ci)`,
        `if (entity != null && !level.isClientSide() && ${m.fire("level, pos, state, entity")}) ci.cancel();`) }],
  },
  {
    id: "CropGrow", doc: "a crop (CropBlock) attempts to grow on a random tick", params: () => `${SL} world, ${BP} pos, ${BS} state`,
    mixins: (m) => [{ id: "CropGrowHookMixin", target: "net.minecraft.world.level.block.CropBlock", members: member(inject("randomTick", HEAD, true),
      `private void ${m.modId}$cropGrow(${BS} state, ${SL} level, ${BP} pos, net.minecraft.util.RandomSource random, ${CI} ci)`,
      `net.minecraft.world.level.block.CropBlock self = (net.minecraft.world.level.block.CropBlock) (Object) this;\nif (!self.isMaxAge(state) && level.getRawBrightness(pos, 0) >= 9 && ${m.fire("level, pos, state")}) ci.cancel();`) }],
  },
  {
    id: "TreeGrow", doc: "a sapling is about to grow into a tree", params: () => `${SL} world, ${BP} pos, ${BS} state`,
    mixins: (m) => [{ id: "TreeGrowHookMixin", target: "net.minecraft.world.level.block.grower.TreeGrower",
      members: member(inject("growTree(Lnet/minecraft/server/level/ServerLevel;Lnet/minecraft/world/level/chunk/ChunkGenerator;Lnet/minecraft/core/BlockPos;Lnet/minecraft/world/level/block/state/BlockState;Lnet/minecraft/util/RandomSource;)Z", HEAD, true),
        `private void ${m.modId}$treeGrow(${SL} level, net.minecraft.world.level.chunk.ChunkGenerator generator, ${BP} pos, ${BS} state, net.minecraft.util.RandomSource random, ${CIR("Boolean")} cir)`,
        `if (${m.fire("level, pos, state")}) cir.setReturnValue(false);`) }],
  },
  {
    id: "Siege", doc: "a zombie siege is about to start at a village", params: () => `${SL} world, ${PL} player, ${BP} pos`,
    // The siege's player is a local of tryToSetupSiege; the player nearest to the spawn point stands in for it.
    mixins: (m) => [{ id: "SiegeHookMixin", target: "net.minecraft.world.entity.ai.village.VillageSiege",
      members: `    @${M}.Shadow private int spawnX;\n    @${M}.Shadow private int spawnY;\n    @${M}.Shadow private int spawnZ;\n\n${member(inject("tryToSetupSiege", RETURN, true), `private void ${m.modId}$siege(${SL} level, ${CIR("Boolean")} cir)`,
        `if (!cir.getReturnValueZ()) return;\n${PL} player = level.getNearestPlayer(this.spawnX, this.spawnY, this.spawnZ, -1.0D, false);\nif (${m.fire(`level, player, new ${BP}(this.spawnX, this.spawnY, this.spawnZ)`)}) cir.setReturnValue(false);`)}` }],
  },
  {
    id: "Command", doc: "a command is about to run", params: () => "net.minecraft.commands.CommandSourceStack source, String command",
    mixins: (m) => [{ id: "CommandHookMixin", target: "net.minecraft.commands.Commands", members: member(inject("performCommand", HEAD, true),
      `private void ${m.modId}$command(com.mojang.brigadier.ParseResults<net.minecraft.commands.CommandSourceStack> parse, String command, ${CI} ci)`,
      `if (${m.fire("parse.getContext().getSource(), command")}) ci.cancel();`) }],
  },
  {
    id: "Expire", doc: "an item entity is about to despawn of age", params: () => "net.minecraft.world.entity.item.ItemEntity item",
    // Age counts up at the start of tick and the item is removed at 6000; a cancelled expiry starts its life again.
    mixins: (m) => [{ id: "ExpireHookMixin", target: "net.minecraft.world.entity.item.ItemEntity",
      members: `    @${M}.Shadow private int age;\n\n${member(inject("tick", HEAD), `private void ${m.modId}$expire(${CI} ci)`,
        `net.minecraft.world.entity.item.ItemEntity self = (net.minecraft.world.entity.item.ItemEntity) (Object) this;\nif (self.level().isClientSide() || this.age == -32768 || this.age < 5999) return;\nif (${m.fire("self")}) this.age = 0;`)}` }],
  },
  {
    id: "ItemBroken", doc: "an item a player held or wore broke", params: () => `${PL} player, ${IS} stack`,
    mixins: (m) => [{ id: "ItemBrokenHookMixin", target: LE, members: member(inject("onEquippedItemBroken", HEAD),
      `private void ${m.modId}$itemBroken(${m.gen === "26.3" ? IS : "net.minecraft.world.item.Item"} broken, net.minecraft.world.entity.EquipmentSlot slot, ${CI} ci)`,
      `if ((Object) this instanceof ${PL} player && !player.level().isClientSide()) ${m.fire(`player, ${m.gen === "26.3" ? "broken.copy()" : `new ${IS}(broken)`}`)};`) }],
  },
  {
    id: "Advancement", doc: "a player completed an advancement (with a display, so not a recipe unlock)", params: () => `${SP} player`,
    mixins: (m) => [{ id: "AdvancementHookMixin", target: "net.minecraft.server.PlayerAdvancements",
      members: `    @${M}.Shadow private ${SP} player;\n    @${M}.Unique private boolean ${m.modId}$wasDone;\n\n    @${M}.Shadow\n    public abstract net.minecraft.advancements.AdvancementProgress getOrStartProgress(net.minecraft.advancements.AdvancementHolder holder);\n\n${member(inject("award", HEAD),
        `private void ${m.modId}$beforeAward(net.minecraft.advancements.AdvancementHolder holder, String criterion, ${CIR("Boolean")} cir)`,
        `this.${m.modId}$wasDone = this.getOrStartProgress(holder).isDone();`)}\n\n${member(inject("award", RETURN),
        `private void ${m.modId}$afterAward(net.minecraft.advancements.AdvancementHolder holder, String criterion, ${CIR("Boolean")} cir)`,
        `if (cir.getReturnValueZ() && !this.${m.modId}$wasDone && this.getOrStartProgress(holder).isDone() && holder.value().display().isPresent()) ${m.fire("this.player")};`)}` }],
  },
  {
    id: "Crit", doc: "a player landed a critical hit", params: () => `${PL} player, ${EN} target`,
    mixins: (m) => [{ id: "CritHookMixin", target: PL, members: member(inject("crit", HEAD), `private void ${m.modId}$crit(${EN} target, ${CI} ci)`,
      `${self(PL)}\nif (!self.level().isClientSide()) ${m.fire("self, target")};`) }],
  },
  {
    id: "Fish", doc: "a player reels in fishing loot", params: () => `${PL} player, ${IS} stack`,
    mixins: (m) => [{ id: "FishHookMixin", target: "net.minecraft.world.entity.projectile.FishingHook", members: member(`@${INJ}.Redirect(method = "retrieve", at = @${INJ}.At(${invoke("Lnet/minecraft/world/level/storage/loot/LootTable;getRandomItems(Lnet/minecraft/world/level/storage/loot/LootParams;)Lit/unimi/dsi/fastutil/objects/ObjectArrayList;")}))`,
      `private it.unimi.dsi.fastutil.objects.ObjectArrayList<${IS}> ${m.modId}$fish(net.minecraft.world.level.storage.loot.LootTable table, net.minecraft.world.level.storage.loot.LootParams params)`,
      `it.unimi.dsi.fastutil.objects.ObjectArrayList<${IS}> loot = table.getRandomItems(params);\n${PL} player = ((net.minecraft.world.entity.projectile.FishingHook) (Object) this).getPlayerOwner();\nif (player != null && ${m.fire(`player, loot.isEmpty() ? ${IS}.EMPTY : loot.get(0)`)}) return new it.unimi.dsi.fastutil.objects.ObjectArrayList<>();\nreturn loot;`) }],
  },
  {
    id: "UseStart", doc: "a player starts using an item (eating, drawing a bow, ...)", params: () => `${PL} player, ${IS} stack, int time`,
    mixins: (m) => [{ id: "UseStartHookMixin", target: LE, members: member(inject("startUsingItem", HEAD, true), `private void ${m.modId}$useStart(net.minecraft.world.InteractionHand hand, ${CI} ci)`,
      `if (!((Object) this instanceof ${PL} player) || player.level().isClientSide() || player.isUsingItem()) return;\n${IS} stack = player.getItemInHand(hand);\nif (!stack.isEmpty() && ${m.fire("player, stack, stack.getUseDuration(player)")}) ci.cancel();`) }],
  },
  {
    id: "UseStop", doc: "a player releases an item before finishing its use", params: () => `${PL} player, ${IS} stack, int time`,
    mixins: (m) => [{ id: "UseStopHookMixin", target: LE, members: member(`@${INJ}.Redirect(method = "releaseUsingItem", at = @${INJ}.At(${invoke("Lnet/minecraft/world/item/ItemStack;releaseUsing(Lnet/minecraft/world/level/Level;Lnet/minecraft/world/entity/LivingEntity;I)V")}))`,
      `private void ${m.modId}$useStop(${IS} stack, ${LV} level, ${LE} entity, int time)`,
      `if (entity instanceof ${PL} player && !level.isClientSide() && ${m.fire("player, stack, time")}) return;\nstack.releaseUsing(level, entity, time);`) }],
  },
  {
    id: "UseFinish", doc: "a player finishes using an item", params: () => `${PL} player, ${IS} stack`,
    mixins: (m) => [{ id: "UseFinishHookMixin", target: LE, members: member(inject("completeUsingItem", HEAD), `private void ${m.modId}$useFinish(${CI} ci)`,
      `if ((Object) this instanceof ${PL} player && !player.level().isClientSide() && player.isUsingItem()) ${m.fire("player, player.getUseItem().copy()")};`) }],
  },
  {
    id: "Bonemeal", doc: "a player uses bone meal on a block that can grow", params: () => `${PL} player, ${LV} world, ${BP} pos, ${BS} state, ${IS} stack`,
    mixins: (m) => [{ id: "BonemealHookMixin", target: "net.minecraft.world.item.BoneMealItem", members: member(inject("useOn", HEAD, true),
      `private void ${m.modId}$bonemeal(net.minecraft.world.item.context.UseOnContext context, ${CIR("net.minecraft.world.InteractionResult")} cir)`,
      `${LV} level = context.getLevel();\n${BP} pos = context.getClickedPos();\n${BS} state = level.getBlockState(pos);\nif (level.isClientSide() || context.getPlayer() == null || !(state.getBlock() instanceof net.minecraft.world.level.block.BonemealableBlock)) return;\nif (${m.fire("context.getPlayer(), level, pos, state, context.getItemInHand()")}) cir.setReturnValue(net.minecraft.world.InteractionResult.FAIL);`) }],
  },
  {
    id: "MultiPlace", doc: "a block of two parts (door, bed, tall plant) was placed", params: () => `${LV} world, ${BP} pos, ${BS} state, ${EN} entity`,
    // A cancelled placement removes both parts, puts back what was at the clicked position and returns the item.
    mixins: (m) => [{ id: "MultiPlaceHookMixin", target: "net.minecraft.world.item.BlockItem",
      members: `    @${M}.Unique\n    private static final ThreadLocal<${BS}> ${m.modId}$multiReplaced = new ThreadLocal<>();\n\n${member(inject("place", HEAD),
        `private void ${m.modId}$beforeMultiPlace(net.minecraft.world.item.context.BlockPlaceContext context, ${CIR("net.minecraft.world.InteractionResult")} cir)`,
        `${m.modId}$multiReplaced.set(context.getLevel().getBlockState(context.getClickedPos()));`)}\n\n${member(inject("place", RETURN),
        `private void ${m.modId}$afterMultiPlace(net.minecraft.world.item.context.BlockPlaceContext context, ${CIR("net.minecraft.world.InteractionResult")} cir)`,
        `${LV} level = context.getLevel();
${BP} pos = context.getClickedPos();
${BS} state = level.getBlockState(pos);
if (level.isClientSide() || !cir.getReturnValue().consumesAction()) return;
${BP} other;
if (state.hasProperty(net.minecraft.world.level.block.state.properties.BlockStateProperties.DOUBLE_BLOCK_HALF)) other = state.getValue(net.minecraft.world.level.block.state.properties.BlockStateProperties.DOUBLE_BLOCK_HALF) == net.minecraft.world.level.block.state.properties.DoubleBlockHalf.LOWER ? pos.above() : pos.below();
else if (state.hasProperty(net.minecraft.world.level.block.state.properties.BlockStateProperties.BED_PART)) other = pos.relative(state.getValue(net.minecraft.world.level.block.state.properties.BlockStateProperties.HORIZONTAL_FACING));
else return;
if (!${m.fire("level, pos, state, context.getPlayer()")}) return;
level.setBlock(other, net.minecraft.world.level.block.Blocks.AIR.defaultBlockState(), 35);
${BS} replaced = ${m.modId}$multiReplaced.get();
level.setBlock(pos, replaced == null ? net.minecraft.world.level.block.Blocks.AIR.defaultBlockState() : replaced, 35);
if (context.getPlayer() != null && !context.getPlayer().getAbilities().instabuild) context.getItemInHand().grow(1);`)}` }],
  },
  {
    id: "LeftClickAir", doc: "the player clicks attack at nothing (client)", params: () => `${PL} player`, client: true,
    mixins: (m) => [{ id: "LeftClickAirHookMixin", target: "net.minecraft.client.Minecraft", members: member(inject("startAttack", HEAD), `private void ${m.modId}$leftClickAir(${CIR("Boolean")} cir)`,
      `net.minecraft.client.Minecraft mc = (net.minecraft.client.Minecraft) (Object) this;\nif (mc.player == null || mc.missTime > 0 || mc.hitResult == null || mc.hitResult.getType() != net.minecraft.world.phys.HitResult.Type.MISS || mc.player.isHandsBusy()) return;\n${m.fire("mc.player")};`) }],
  },
  {
    id: "RightClickEmpty", doc: "the player clicks use at nothing with an empty main hand (client)", params: () => `${PL} player`, client: true,
    mixins: (m) => [{ id: "RightClickEmptyHookMixin", target: "net.minecraft.client.Minecraft", members: member(inject("startUseItem", HEAD), `private void ${m.modId}$rightClickEmpty(${CI} ci)`,
      `net.minecraft.client.Minecraft mc = (net.minecraft.client.Minecraft) (Object) this;\nif (mc.player == null || mc.gameMode == null || mc.gameMode.isDestroying() || mc.player.isHandsBusy() || !mc.player.getMainHandItem().isEmpty()) return;\nif (mc.hitResult != null && mc.hitResult.getType() != net.minecraft.world.phys.HitResult.Type.MISS) return;\n${m.fire("mc.player")};`) }],
  },
  // Element hooks (Q301): item, armor and effect fields listen to these.
  {
    id: "Swing", doc: "a living entity swings a hand (on the server)", params: () => `${LE} entity, net.minecraft.world.InteractionHand hand`,
    // 26.x passes the swing animation and returns whether it swung.
    mixins: (m) => [{ id: "SwingHookMixin", target: LE, members: m.gen === "26.3"
      ? member(inject("swing(Lnet/minecraft/world/InteractionHand;Lnet/minecraft/world/item/component/SwingAnimation;Z)Z", HEAD), `private void ${m.modId}$swing(net.minecraft.world.InteractionHand hand, net.minecraft.world.item.component.SwingAnimation animation, boolean updateSelf, ${CIR("Boolean")} cir)`,
        `${self(LE)}\nif (!self.level().isClientSide()) ${m.fire("self, hand")};`)
      : member(inject("swing(Lnet/minecraft/world/InteractionHand;Z)V", HEAD), `private void ${m.modId}$swing(net.minecraft.world.InteractionHand hand, boolean updateSelf, ${CI} ci)`,
        `${self(LE)}\nif (!self.level().isClientSide()) ${m.fire("self, hand")};`) }],
  },
  {
    id: "ItemDestroyed", doc: "an item entity is destroyed by damage", params: () => `net.minecraft.world.entity.item.ItemEntity item, ${DS} source`,
    mixins: (m) => [{ id: "ItemDestroyedHookMixin", target: "net.minecraft.world.entity.item.ItemEntity",
      members: member(inject("hurtServer", invoke(`L${IS.replaceAll(".", "/")};onDestroyed(Lnet/minecraft/world/entity/item/ItemEntity;)V`)), `private void ${m.modId}$itemDestroyed(${SL} level, ${DS} source, float amount, ${CIR("Boolean")} cir)`,
        `${m.fire("(net.minecraft.world.entity.item.ItemEntity) (Object) this, source")};`) }],
  },
  {
    id: "PiglinNeutral", doc: "piglins check whether a living entity wears safe armor; true makes them neutral", params: () => `${LE} entity`,
    mixins: (m) => [{ id: "PiglinNeutralHookMixin", target: "net.minecraft.world.entity.monster.piglin.PiglinAi",
      members: member(inject("isWearingSafeArmor", RETURN, true), `private static void ${m.modId}$piglinNeutral(${LE} entity, ${CIR("Boolean")} cir)`,
        `if (!cir.getReturnValueZ() && ${m.fire("entity")}) cir.setReturnValue(true);`) }],
  },
  {
    id: "EffectRemoved", doc: "effects of a living entity expired or were removed", params: () => `${LE} entity, net.minecraft.world.effect.MobEffectInstance instance`,
    mixins: (m) => [{ id: "EffectRemovedHookMixin", target: LE, members: member(inject("onEffectsRemoved", HEAD), `private void ${m.modId}$effectRemoved(java.util.Collection<net.minecraft.world.effect.MobEffectInstance> effects, ${CI} ci)`,
      `${self(LE)}\nif (self.level().isClientSide()) return;\nfor (net.minecraft.world.effect.MobEffectInstance instance : effects) ${m.fire("self, instance")};`) }],
  },
];

const HOOKS_BY_ID: ReadonlyMap<string, FabricHook> = new Map(FABRIC_HOOKS.map((h) => [h.id, h]));

/** The listener list of a hook, as trigger registrations in <Mod>Procedures (same package) name it. */
export const hookListeners = (id: string) => `${id}Events.LISTENERS`;

/** Hooks whose listener list the given trigger registrations add to. */
export function usedHooks(code: string[]): FabricHook[] {
  const text = code.join("\n");
  return FABRIC_HOOKS.filter((h) => text.includes(`${hookListeners(h.id)}.add(`));
}

/** The events class of a hook. */
export function hookSource(pkg: string, hook: FabricHook, gen: Gen): JavaSource {
  const params = hook.params(gen);
  const args = params.split(",").map((p) => p.trim().split(/\s+/).pop()).join(", ");
  const cls = `${hook.id}Events`;
  return {
    path: `${pkg.replaceAll(".", "/")}/procedures/${cls}.java`,
    code: `package ${pkg}.procedures;

/** Generated by MCEdge. Fabric API has no event for when ${hook.doc}; MCEdge's mixin fires this one. */
public final class ${cls} {
    public interface Listener {
        /** True cancels what the event allows cancelling. */
        boolean fire(${params});
    }

    public static final java.util.List<Listener> LISTENERS = new java.util.ArrayList<>();

    private ${cls}() {}

    /** Runs every listener; true when one cancelled. */
    public static boolean fire(${params}) {
        boolean cancelled = false;
        for (Listener listener : LISTENERS) cancelled |= listener.fire(${args});
        return cancelled;
    }
}
`,
  };
}

/** The mixins of a hook, ready for the mod's mixin config. */
export function hookMixins(pkg: string, modId: string, hook: FabricHook, gen: Gen): { id: string; code: string; client?: boolean }[] {
  const fire = (args: string) => `${pkg}.procedures.${hook.id}Events.fire(${args})`;
  return hook.mixins({ gen, modId, fire }).map((mx) => ({
    id: mx.id,
    ...(hook.client ? { client: true } : {}),
    code: `package ${pkg}.mixin;

/** Generated by MCEdge. Fires ${hook.id}Events: ${hook.doc}. */
@${M}.Mixin(${mx.target}.class)
public abstract class ${mx.id} {
${mx.members}
}
`,
  }));
}

export const fabricHook = (id: string): FabricHook | undefined => HOOKS_BY_ID.get(id);
