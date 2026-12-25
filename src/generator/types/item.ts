import type { Element } from "../../elements/model.ts";
import { idExpr, itemExpr, itemTagExpr, itemForm, itemPkg, jfloat, list, meleeModifiers, modifierRows, qualify, stackExpr, str } from "../java.ts";
import { guiIcon, isBuiltinItemModel, itemRows, itemTraits, modelParent, override } from "../itemTraits.ts";
import { isJavaItemModel, javaItemModel } from "../javaModels.ts";
import { itemStates } from "../states.ts";
import { energyTexts, itemEnergy } from "../itemEnergy.ts";
import { procedureBuild, procedureCallById, procedureMembers } from "../procedures.ts";
import { qualifiedName } from "../../procedures/javaNames.ts";
import { guiSlots, menusClass, openGuiCall } from "./gui.ts";
import { registryClassName } from "../registries.ts";
import type { GenEnv, ResourceFile, TagEntry, TypeModule } from "../typeModule.ts";
import { registryGet } from "../../procedures/nbt.ts";

/** Use animation constant per generation; values missing from a generation are not offered there (layer.json). */
const ANIMATIONS: Record<GenEnv["mc"], Record<string, string>> = {
  "1.16.5": { none: "NONE", eat: "EAT", drink: "DRINK", block: "BLOCK", bow: "BOW", trident: "SPEAR", crossbow: "CROSSBOW" },
  "1.21.1": {
    none: "NONE", eat: "EAT", drink: "DRINK", block: "BLOCK", bow: "BOW", trident: "SPEAR", crossbow: "CROSSBOW",
    spyglass: "SPYGLASS", toot_horn: "TOOT_HORN", brush: "BRUSH",
  },
  "1.21.5": {
    none: "NONE", eat: "EAT", drink: "DRINK", block: "BLOCK", bow: "BOW", trident: "SPEAR", crossbow: "CROSSBOW",
    spyglass: "SPYGLASS", toot_horn: "TOOT_HORN", brush: "BRUSH", bundle: "BUNDLE",
  },
  "26.3": {
    none: "NONE", eat: "EAT", drink: "DRINK", block: "BLOCK", bow: "BOW", trident: "TRIDENT", crossbow: "CROSSBOW",
    spyglass: "SPYGLASS", toot_horn: "TOOT_HORN", brush: "BRUSH", bundle: "BUNDLE", spear: "SPEAR",
  },
};

/** Vanilla food takes 32 ticks to eat; 0 keeps that default. */
const DEFAULT_EAT_TICKS = 32;

function element(item: Element, env: GenEnv) {
  const pkg = itemPkg(env);
  const stack = `${pkg}.ItemStack`;
  const legacy = env.mc === "1.16.5";
  // 1.21.1: food asks the item for its animation, duration and sounds; the consumable component came with 1.21.2.
  const old = env.mc === "1.21.1";
  const food = item.isFood === true;
  const durability = Number(item.damageCount);
  const animation = str(item.animation);
  // A ranged item is used like a bow: as long as the player holds it when no duration is set.
  const ranged = item.enableRanged === true;
  const useTicks = Number(item.useDuration) > 0 || !ranged ? Number(item.useDuration) : RANGED_USE_TICKS;
  const disc = item.isMusicDisc === true;
  const energy = itemEnergy(env, item);
  const energyLine = energy && item.energyShowBar !== false ? energy.tooltip : undefined;
  const traits = itemTraits(env, {
    id: item.id,
    rarity: item.rarity,
    immuneToFire: item.immuneToFire,
    glow: item.glowCondition,
    // A tooltip procedure replaces the fixed lines.
    tooltip: str(item.specialInformationProcedure) ? "" : item.specialInformation,
    tooltipExtra: str(item.specialInformationProcedure) ? undefined : energyLine,
    enchantability: Number(item.enchantability),
    repairItems: itemRows(item.repairItems),
    durability,
    stayInGrid: item.stayInGridWhenCrafting,
    damageOnCrafting: item.damageOnCrafting,
    recipeRemainder: str(item.recipeRemainder),
    modifiers: [...(item.enableMeleeDamage === true ? meleeModifiers(item.damageVsEntity, item.attackSpeed) : []), ...modifierRows(item.attributeModifiers)],
  });
  const props = [...traits.props];
  const members = [...traits.members];
  // Procedure fields; an item that starts using on right-click keeps doing so when its use procedure runs.
  const startsUsing = useTicks > 0 && !food;
  // A GUI bound to the item gives it an inventory; right-click can open the GUI on it.
  const gui = boundGui(env, item);
  const opensGui = gui !== "" && item.openGUIOnRightClick === true;
  const openGui = opensGui ? itemGuiOpen(env, item, gui) : "";
  const shooting = ranged ? rangedParts(env, item, useTicks) : undefined;
  const startUse = !startsUsing ? "" : shooting ? `if (${shooting.canShoot}) entity.startUsingItem(hand);` : "entity.startUsingItem(hand);";
  const rightClick = [startUse, openGui].filter(Boolean).join("\n");
  // The item left after eating goes with the finish procedure, which overrides the same method.
  const eatRef = food && str(item.eatResultItem) ? str(item.eatResultItem) : "";
  const useSound = str(item.useSound);
  const procedures = procedureMembers(env, "item", { ...item, glowConditionProcedure: item.glowCondition === true ? "" : item.glowConditionProcedure },
    {
      ...(rightClick ? { onRightClickedInAir: rightClick } : {}), ...(eatRef ? { onFinishUsingItem: stackExpr(env, eatRef) } : {}),
      ...(shooting?.release ? { onStoppedUsing: shooting.release } : {}), ...(shooting?.tick ? { everyTickWhileUsing: shooting.tick } : {}),
      ...(energyLine ? { specialInformationProcedure: energyLine("itemstack") } : {}),
    });
  if (opensGui && !procedures.handled.has("onRightClickedInAir")) members.push(useOpensGui(env, openGui, startUse));
  if (shooting) {
    members.push(...shooting.members);
    if (shooting.release && !procedures.handled.has("onStoppedUsing")) members.push(releaseOverride(env, shooting.release));
    if (shooting.tick && !procedures.handled.has("everyTickWhileUsing")) members.push(useTickOverride(env, shooting.tick));
  }
  const legacyGui = legacy && opensGui && guiSlots(env.generated.gui!.find((g) => g.id === gui)!) > 0;
  if (legacyGui) members.push(legacyInventory(Number(item.inventorySize) || 1, Number(item.inventoryStackSize) || 64, energy?.storage));
  if (energy) members.push(...energy.members, ...(legacyGui || !energy.capabilityMember ? [] : [energy.capabilityMember]));
  const tags: TagEntry[] = [...traits.tags];
  const lang: Record<string, string> = {};

  // Durability makes an item unstackable; the stack size only applies without it.
  // An item that stores energy is one stack (its amount belongs to the stack).
  if (durability <= 0 && (energy || Number(item.stackSize) !== 64)) props.push(`.stacksTo(${energy ? 1 : item.stackSize})`);
  if (energyLine) Object.assign(lang, energyTexts(env, "en_us"));

  if (food) {
    if (legacy) {
      props.push(`.food(new net.minecraft.item.Food.Builder().nutrition(${item.nutritionalValue}).saturationMod(${jfloat(item.saturation)})${item.isMeat === true ? ".meat()" : ""}${item.isAlwaysEdible === true ? ".alwaysEat()" : ""}.build())`);
    } else if (old) {
      props.push(`.food(new net.minecraft.world.food.FoodProperties.Builder().nutrition(${item.nutritionalValue}).saturationModifier(${jfloat(item.saturation)})${item.isAlwaysEdible === true ? ".alwaysEdible()" : ""}.build())`);
      if (item.isMeat === true) tags.push({ registry: "item", tag: "minecraft:meat", value: qualify(env, item.id) });
      if (useSound) {
        const sound = `return net.minecraft.sounds.SoundEvent.createVariableRangeEvent(${idExpr(env, qualify(env, useSound))});`;
        members.push(override("public net.minecraft.sounds.SoundEvent getEatingSound()", sound), override("public net.minecraft.sounds.SoundEvent getDrinkingSound()", sound));
      }
    } else {
      const consumable = "net.minecraft.world.item.component.Consumables";
      const anim = animation === "none" || animation === "eat" ? "" : `.animation(${pkg}.ItemUseAnimation.${ANIMATIONS[env.mc][animation]})`;
      const seconds = useTicks > 0 && useTicks !== DEFAULT_EAT_TICKS ? `.consumeSeconds(${jfloat(useTicks / 20)})` : "";
      props.push(`.food(new net.minecraft.world.food.FoodProperties.Builder().nutrition(${item.nutritionalValue}).saturationModifier(${jfloat(item.saturation)})${item.isAlwaysEdible === true ? ".alwaysEdible()" : ""}.build(), ${consumable}.${animation === "drink" ? "defaultDrink()" : "defaultFood()"}${animation === "drink" ? "" : anim}${seconds}${useSound ? `.sound(net.minecraft.core.Holder.direct(net.minecraft.sounds.SoundEvent.createVariableRangeEvent(${idExpr(env, qualify(env, useSound))})))` : ""}.build())`);
      if (item.isMeat === true) tags.push({ registry: "item", tag: "minecraft:meat", value: qualify(env, item.id) });
    }
    if (eatRef && !procedures.handled.has("onFinishUsingItem")) members.push(eatResult(env, eatRef));
  }
  // 1.16.5 asks the item for the sound of eating and drinking; 1.21+ takes it from the consumable (above).
  if (legacy && useSound) {
    const sound = `net.minecraftforge.registries.ForgeRegistries.SOUND_EVENTS.getValue(${idExpr(env, qualify(env, useSound))})`;
    members.push(override("public net.minecraft.util.SoundEvent getEatingSound()", `return ${sound};`), override("public net.minecraft.util.SoundEvent getDrinkingSound()", `return ${sound};`));
  }
  // 1.21.2+ food reads its animation and duration from the consumable component; before that food asks the item.
  if (!food || legacy || old) {
    const useAction = legacy ? "net.minecraft.item.UseAction" : `${pkg}.${old ? "UseAnim" : "ItemUseAnimation"}`;
    if (animation !== "none" && !(food && animation === "eat")) {
      members.push(override(`public ${useAction} getUseAnimation(${stack} stack)`, `return ${useAction}.${ANIMATIONS[env.mc][animation]};`));
    }
    if (useTicks > 0) {
      members.push(override(legacy ? `public int getUseDuration(${stack} stack)` : `public int getUseDuration(${stack} stack, net.minecraft.world.entity.LivingEntity entity)`, `return ${useTicks};`));
      // Non-food items only start being used when told to.
      if (!food && !opensGui && !procedures.handled.has("onRightClickedInAir")) members.push(startUsing(env, startUse));
    }
  }

  if (Number(item.toolType) !== 1) {
    const state = legacy ? "net.minecraft.block.BlockState" : "net.minecraft.world.level.block.state.BlockState";
    members.push(override(`public float getDestroySpeed(${stack} stack, ${state} state)`, `return ${jfloat(item.toolType)};`));
  }
  if (item.destroyAnyBlock === true) {
    members.push(legacy
      ? override("public boolean isCorrectToolForDrops(net.minecraft.block.BlockState state)", "return true;")
      : override(`public boolean isCorrectToolForDrops(${stack} stack, net.minecraft.world.level.block.state.BlockState state)`, "return true;"));
  }
  if (item.isPiglinCurrency === true && env.loader !== "fabric") members.push(override(`public boolean isPiglinCurrency(${stack} stack)`, "return true;"));
  // Fabric (Q308): the item joins the mod's piglin currency tag, which PiglinCurrencyMixin adds to vanilla's gold ingot.
  const piglinMixins = item.isPiglinCurrency === true && env.loader === "fabric" ? [piglinCurrencyMixin(env)] : [];
  if (piglinMixins.length) tags.push({ registry: "item", tag: `${env.modId}:piglin_currency`, value: qualify(env, item.id) });

  // Banner patterns (1.21.5+): the item names a banner pattern tag listing its patterns. The patterns are banner
  // pattern elements, generated later, so the entries are optional.
  const files: ResourceFile[] = [];
  const patterns = list<Record<string, unknown>>(item.providedBannerPatterns).map((row) => str(row.pattern)).filter(Boolean);
  if (patterns.length && !legacy) {
    const tag = `${env.modId}:pattern_item/${item.id}`;
    const key = `net.minecraft.tags.TagKey.create(net.minecraft.core.registries.Registries.BANNER_PATTERN, ${idExpr(env, tag)})`;
    const component = "net.minecraft.core.component.DataComponents.PROVIDES_BANNER_PATTERNS";
    if (!old) props.push(env.mc === "26.3" ? `.delayedComponent(${component}, context -> context.getOrThrow(${key}))` : `.component(${component}, ${key})`);
    files.push({ path: `data/${env.modId}/tags/banner_pattern/pattern_item/${item.id}.json`, json: JSON.stringify({ values: patterns.map((p) => ({ id: qualify(env, p), required: false })) }, null, 2) });
    if (env.mc === "26.3") tags.push({ registry: "item", tag: "minecraft:loom_patterns", value: qualify(env, item.id) });
  }

  let superClass = `${pkg}.Item`;
  let superArgs = "properties";
  if (disc) {
    const sound = qualify(env, str(item.musicDiscMusic));
    if (legacy) {
      superClass = "net.minecraft.item.MusicDiscItem";
      superArgs = `${item.musicDiscAnalogOutput}, () -> net.minecraftforge.registries.ForgeRegistries.SOUND_EVENTS.getValue(${idExpr(env, sound)}), properties`;
      lang[`item.${env.modId}.${item.id}.desc`] = str(item.musicDiscDescription);
    } else {
      const songs = "net.minecraft.core.registries.Registries.JUKEBOX_SONG";
      props.push(`.jukeboxPlayable(net.minecraft.resources.ResourceKey.create(${songs}, ${idExpr(env, `${env.modId}:${item.id}`)}))`);
      lang[`jukebox_song.${env.modId}.${item.id}`] = str(item.musicDiscDescription);
    }
  }

  // Banner patterns (1.21.1): a BannerPatternItem names the tag itself and shows a description line.
  if (patterns.length && old) {
    if (disc) procedureBuild(env).warnings.push(`item/${item.id}: provided banner patterns are not generated (a music disc)`);
    else {
      superClass = `${pkg}.BannerPatternItem`;
      superArgs = `net.minecraft.tags.TagKey.create(net.minecraft.core.registries.Registries.BANNER_PATTERN, ${idExpr(env, `${env.modId}:pattern_item/${item.id}`)}), properties`;
      const names = patterns.map((p) => str(env.generated.banner_pattern?.find((b) => b.id === p)?.name) || p);
      lang[`item.${env.modId}.${item.id}.desc`] = names.join(", ");
    }
  }

  // Banner patterns (1.16.5): a BannerPatternItem holds one pattern, named by its description line.
  if (patterns.length && legacy) {
    const generated = patterns.filter((p) => env.generated.banner_pattern?.some((b) => b.id === p));
    if (disc || !generated.length) procedureBuild(env).warnings.push(`item/${item.id}: provided banner patterns are not generated (${disc ? "a music disc" : "no generated banner pattern"})`);
    else {
      if (patterns.length > 1) procedureBuild(env).warnings.push(`item/${item.id}: a ${env.engine.id} pattern item provides one banner pattern, only ${generated[0]} is generated`);
      const pattern = env.generated.banner_pattern!.find((b) => b.id === generated[0])!;
      superClass = "net.minecraft.item.BannerPatternItem";
      superArgs = `${registryClassName(env, "BannerPatterns")}.${pattern.id.toUpperCase()}, properties`;
      lang[`item.${env.modId}.${item.id}.desc`] = str(pattern.name);
    }
  }

  // A Java model (models/<name>.java) is drawn by an item renderer.
  const javaItem = isJavaItemModel(env, str(item.model)) ? javaItemModel(env, item.id, str(item.model), `${env.modId}:textures/item/${item.id}.png`, undefined, item.animations) : undefined;
  if (javaItem) props.push(...javaItem.props);
  // Model states: other models while properties (custom procedures or built in) reach their values.
  const plainDefinition = javaItem?.definition ?? { type: "minecraft:model", model: `${env.modId}:item/${item.id}` };
  const states = itemStates(env, item, plainDefinition);
  const plainModel: Record<string, unknown> = javaItem?.modelJson ?? { parent: modelParent(env, `item/${item.id}`, item.model), textures: { layer0: `${env.modId}:item/${item.id}` } };
  if (states) files.push(...states.files);
  // A custom model may show a separate flat icon in inventories.
  const model = states?.overrides.length ? { ...plainModel, overrides: states.overrides } : plainModel;
  const icon = guiIcon(env, item.id, isBuiltinItemModel(item.model) ? "" : str(item.guiTexture), states?.definition ?? plainDefinition, model);
  files.push(...icon.files);
  const textures = states || icon.texture
    ? [{ from: str(item.texture), to: `item/${item.id}` }, ...(states?.textures ?? []), ...(icon.texture ? [icon.texture] : [])]
    : undefined;

  return {
    ...itemForm(env, item.id, item.creativeTabs),
    superClass,
    implementsClause: energy?.implementsClause ?? "",
    ...(energy?.init.length ? { init: energy.init } : {}),
    superArgs: superArgs.replace("properties", ["properties", ...props].join("\n                ")),
    propsType: `${pkg}.Item.Properties`,
    members: [...members, ...procedures.members].join(""),
    itemModelJson: JSON.stringify(icon.modelJson, null, 2),
    itemDefinitionJson: JSON.stringify({ model: icon.definition }, null, 2),
    ...(textures ? { textures } : {}),
    ...(piglinMixins.length ? { mixins: piglinMixins } : {}),
    ...(states ? { client: { setup: states.setup } } : {}),
    musicDisc: disc && !legacy,
    jukeboxSongJson: disc && !legacy ? JSON.stringify({
      sound_event: qualify(env, str(item.musicDiscMusic)),
      description: { translate: `jukebox_song.${env.modId}.${item.id}` },
      length_in_seconds: Number(item.musicDiscLengthInTicks) / 20,
      comparator_output: Number(item.musicDiscAnalogOutput),
    }, null, 2) : "",
    tags,
    lang,
    files,
  };
}

/** The GUI element bound to the item, or "" when none is set or the GUI is not generated (warned). */
function boundGui(env: GenEnv, item: Element): string {
  const gui = str(item.guiBoundTo);
  if (!gui) return "";
  if (env.generated.gui?.some((g) => g.id === gui)) return gui;
  procedureBuild(env).warnings.push(`item/${item.id}: bound GUI "${gui}" is not generated`);
  return "";
}

/**
 * Opens the bound GUI on the item's own inventory (`world`, `entity`, `hand` in scope), when the open condition
 * procedure (if set) allows it.
 */
function itemGuiOpen(env: GenEnv, item: Element, gui: string): string {
  const legacy = env.mc === "1.16.5";
  const SP = legacy ? "net.minecraft.entity.player.ServerPlayerEntity" : "net.minecraft.server.level.ServerPlayer";
  const container = guiSlots(env.generated.gui!.find((g) => g.id === gui)!) > 0
    ? `new ${menusClass(env)}.ItemContainer(entity.getItemInHand(hand), ${Number(item.inventorySize) || 1}, ${Number(item.inventoryStackSize) || 64})`
    : "null";
  const allowed = procedureCallById(env, item.openGUIOnRightClickProcedure, { x: "entity.getX()", y: "entity.getY()", z: "entity.getZ()", world: "world", entity: "entity", itemstack: "entity.getItemInHand(hand)" },
    `item/${item.id}: openGUIOnRightClickProcedure`, "logic");
  return `if (!world.isClientSide() && entity instanceof ${SP}${allowed ? ` && ${allowed}` : ""}) ${openGuiCall(env, gui, `(${SP}) entity`, "entity.blockPosition()", container)}`;
}

/**
 * 1.16.5: the inventory is an item handler capability, which Forge saves under the stack's `ForgeCaps.Parent` (the format
 * MCreator worlds use); the handler refuses the item itself, and the share tag carries the contents to the client.
 */
function legacyInventory(size: number, limit: number, energyStorage?: string): string {
  const ST = "net.minecraft.item.ItemStack";
  const NBT = "net.minecraft.nbt.CompoundNBT";
  const CAP = "net.minecraftforge.items.CapabilityItemHandler.ITEM_HANDLER_CAPABILITY";
  const H = "net.minecraftforge.items.ItemStackHandler";
  return override(`public net.minecraftforge.common.capabilities.ICapabilityProvider initCapabilities(${ST} stack, ${NBT} compound)`,
    `final net.minecraft.item.Item self = this;
        return new net.minecraftforge.common.capabilities.ICapabilitySerializable<${NBT}>() {
            private final net.minecraftforge.common.util.LazyOptional<${H}> inventory = net.minecraftforge.common.util.LazyOptional.of(() -> new ${H}(${size}) {
                @Override
                public int getSlotLimit(int slot) {
                    return ${limit};
                }

                @Override
                public boolean isItemValid(int slot, ${ST} other) {
                    return other.getItem() != self;
                }

                @Override
                public void setSize(int newSize) {
                }
            });

${energyStorage ? `            private final net.minecraftforge.common.util.LazyOptional<net.minecraftforge.energy.IEnergyStorage> energy = net.minecraftforge.common.util.LazyOptional.of(() -> ${energyStorage});

` : ""}            @Override
            public <T> net.minecraftforge.common.util.LazyOptional<T> getCapability(net.minecraftforge.common.capabilities.Capability<T> capability, net.minecraft.util.Direction side) {
                ${energyStorage ? `if (capability == net.minecraftforge.energy.CapabilityEnergy.ENERGY) return this.energy.cast();\n                ` : ""}return capability == ${CAP} ? this.inventory.cast() : net.minecraftforge.common.util.LazyOptional.empty();
            }

            @Override
            public ${NBT} serializeNBT() {
                return this.inventory.orElseThrow(RuntimeException::new).serializeNBT();
            }

            @Override
            public void deserializeNBT(${NBT} nbt) {
                this.inventory.orElseThrow(RuntimeException::new).deserializeNBT(nbt);
            }
        };`)
    + override(`public ${NBT} getShareTag(${ST} stack)`,
      `${NBT} nbt = super.getShareTag(stack);
        if (nbt != null) stack.getCapability(${CAP}).ifPresent(handler -> nbt.put("Inventory", ((${H}) handler).serializeNBT()));
        return nbt;`)
    + override(`public void readShareTag(${ST} stack, ${NBT} nbt)`,
      `super.readShareTag(stack, nbt);
        if (nbt != null && nbt.contains("Inventory")) stack.getCapability(${CAP}).ifPresent(handler -> ((${H}) handler).deserializeNBT(nbt.getCompound("Inventory")));`);
}

/** What Item.use returns: 1.21.1 hands back the held stack with the result. */
const useResult = (env: GenEnv) => (env.mc === "1.21.1" ? "net.minecraft.world.InteractionResultHolder<net.minecraft.world.item.ItemStack>" : "net.minecraft.world.InteractionResult");

function useOpensGui(env: GenEnv, open: string, startUse: string): string {
  const use = startUse ? `${startUse}\n        ` : "";
  if (env.mc === "1.16.5") {
    return override("public net.minecraft.util.ActionResult<net.minecraft.item.ItemStack> use(net.minecraft.world.World world, net.minecraft.entity.player.PlayerEntity entity, net.minecraft.util.Hand hand)",
      `${use}${open}
        return net.minecraft.util.ActionResult.sidedSuccess(entity.getItemInHand(hand), world.isClientSide());`);
  }
  return override(`public ${useResult(env)} use(net.minecraft.world.level.Level world, net.minecraft.world.entity.player.Player entity, net.minecraft.world.InteractionHand hand)`,
    `${use}${open}
        return ${env.mc === "1.21.1" ? "net.minecraft.world.InteractionResultHolder.sidedSuccess(entity.getItemInHand(hand), world.isClientSide())" : "net.minecraft.world.InteractionResult.SUCCESS"};`);
}

/** Right click starts using the item so its use animation and duration play (`start`: the statement, `entity` in scope). */
function startUsing(env: GenEnv, start: string): string {
  if (env.mc === "1.16.5") {
    return override("public net.minecraft.util.ActionResult<net.minecraft.item.ItemStack> use(net.minecraft.world.World world, net.minecraft.entity.player.PlayerEntity entity, net.minecraft.util.Hand hand)",
      `${start}\n        return net.minecraft.util.ActionResult.consume(entity.getItemInHand(hand));`);
  }
  return override(`public ${useResult(env)} use(net.minecraft.world.level.Level world, net.minecraft.world.entity.player.Player entity, net.minecraft.world.InteractionHand hand)`,
    `${start}\n        return ${env.mc === "1.21.1" ? "net.minecraft.world.InteractionResultHolder.consume(entity.getItemInHand(hand))" : "net.minecraft.world.InteractionResult.CONSUME"};`);
}

/** Use ticks of a ranged item without a use duration (the bow's). */
const RANGED_USE_TICKS = 72000;
/** Ammo item of vanilla projectiles a player shoots from the inventory; other projectiles need none. */
const VANILLA_AMMO: Record<string, string> = {
  "minecraft:arrow": "minecraft:arrow", "minecraft:spectral_arrow": "minecraft:spectral_arrow", "minecraft:snowball": "minecraft:snowball",
  "minecraft:egg": "minecraft:egg", "minecraft:ender_pearl": "minecraft:ender_pearl", "minecraft:trident": "minecraft:trident",
  "minecraft:firework_rocket": "minecraft:firework_rocket", "minecraft:small_fireball": "minecraft:fire_charge", "minecraft:fireball": "minecraft:fire_charge",
  "minecraft:experience_bottle": "minecraft:experience_bottle",
};

/**
 * Ranged items (MCreator's "Shoots projectiles", Q301/Q315): right-click starts using when the can-shoot condition
 * holds and ammo is found; the projectile flies on release with the bow's charge (or full power), or every 5 ticks
 * while held when it shoots continuously. Ammo is the projectile element's item (or a vanilla projectile's item),
 * taken from the off hand, the main hand, then the inventory, unless no ammo is needed or the player is in creative.
 * `canShoot` is a condition in use() (`world`, `entity`, `hand` in scope); `release` and `tick` run in releaseUsing
 * and onUseTick (`world`, `entity`, `itemstack`, `time` in scope).
 */
function rangedParts(env: GenEnv, item: Element, useTicks: number): { canShoot: string; release?: string; tick?: string; members: string[] } {
  const legacy = env.mc === "1.16.5";
  const J = (name: string) => qualifiedName(env.mc, name)!;
  const projectile = qualify(env, str(item.projectile) || "minecraft:arrow");
  const own = (env.generated.projectile ?? []).find((p) => `${env.modId}:${p.id}` === projectile);
  const ammoRef = own ? str(own.projectileItem) : VANILLA_AMMO[projectile] ?? "";
  const checksAmmo = item.projectileDisableAmmoCheck !== true && ammoRef !== "";
  const speed = (own ? Number(own.power) || 1 : 1) * 3;
  const stack = `${itemPkg(env)}.ItemStack`;
  const living = legacy ? "net.minecraft.entity.LivingEntity" : "net.minecraft.world.entity.LivingEntity";
  const player = legacy ? "net.minecraft.entity.player.PlayerEntity" : "net.minecraft.world.entity.player.Player";
  const world = legacy ? "net.minecraft.world.World" : "net.minecraft.world.level.Level";
  const deps = (stackExpr: string) => ({ x: "entity.getX()", y: "entity.getY()", z: "entity.getZ()", world: "world", entity: "entity", itemstack: stackExpr });
  const condition = procedureCallById(env, item.rangedUseCondition, deps("entity.getItemInHand(hand)"), `item/${item.id}: rangedUseCondition`, "logic");
  const shot = procedureCallById(env, item.onRangedItemUsed, deps("itemstack"), `item/${item.id}: onRangedItemUsed`);
  const creative = legacy ? "player.abilities.instabuild" : "player.getAbilities().instabuild";
  const inventory = legacy ? "player.inventory" : "player.getInventory()";
  const type = legacy
    ? `net.minecraftforge.registries.ForgeRegistries.ENTITIES.getValue(${idExpr(env, projectile)})`
    : `net.minecraft.core.registries.BuiltInRegistries.ENTITY_TYPE.${registryGet(env.mc)}(${idExpr(env, projectile)})`;
  const created = legacy ? "type == null ? null : type.create(world)" : env.mc === "1.21.1" ? "type.create(world)" : "type.create(world, net.minecraft.world.entity.EntitySpawnReason.TRIGGERED)";
  const arrow = J("AbstractArrow");
  const pickup = legacy ? `${arrow}.PickupStatus` : `${arrow}.Pickup`;
  const durability = Number(item.damageCount) > 0
    ? `\n        ${legacy ? "itemstack.hurtAndBreak(1, entity, e -> e.broadcastBreakEvent(entity.getUsedItemHand()));"
      : env.mc === "26.3" ? "itemstack.hurtAndBreak(1, entity, entity.getUsedItemHand());"
        : `itemstack.hurtAndBreak(1, entity, ${living}.getSlotForHand(entity.getUsedItemHand()));`}`
    : "";
  const sound = own ? "" : `\n        world.playSound(null, entity.getX(), entity.getY(), entity.getZ(), ${legacy ? "net.minecraft.util.SoundEvents.ARROW_SHOOT, net.minecraft.util.SoundCategory.PLAYERS" : "net.minecraft.sounds.SoundEvents.ARROW_SHOOT, net.minecraft.sounds.SoundSource.PLAYERS"}, 1.0F, 1.0F / (entity.getRandom().nextFloat() * 0.4F + 1.2F) + power * 0.5F);`;
  const members = [`
    /** The ammo to shoot: EMPTY when none is needed, null when the player has none. */
    private ${stack} findAmmo(${living} entity) {
        ${checksAmmo ? `if (!(entity instanceof ${player})) return ${stack}.EMPTY;
        ${player} player = (${player}) entity;
        if (${creative}) return ${stack}.EMPTY;
        ${itemPkg(env)}.Item ammo = ${itemExpr(env, ammoRef)};
        if (player.getOffhandItem().getItem() == ammo) return player.getOffhandItem();
        if (player.getMainHandItem().getItem() == ammo) return player.getMainHandItem();
        for (int i = 0; i < ${inventory}.getContainerSize(); i++) {
            ${stack} candidate = ${inventory}.getItem(i);
            if (candidate.getItem() == ammo) return candidate;
        }
        return null;` : `return ${stack}.EMPTY;`}
    }

    /** Shoots the projectile with the given power (1 = a fully drawn bow) and uses up one ammo. */
    private void shootProjectile(${world} world, ${living} entity, ${stack} itemstack, float power) {
        if (world.isClientSide() || power < 0.1F) return;
        ${stack} ammo = findAmmo(entity);
        if (ammo == null) return;
        ${J("EntityType")}<?> type = ${type};
        ${J("Entity")} created = ${created};
        if (!(created instanceof ${J("Projectile")})) return;
        ${J("Projectile")} projectile = (${J("Projectile")}) created;
        projectile.setOwner(entity);
        projectile.setPos(entity.getX(), entity.getEyeY() - 0.1, entity.getZ());
        projectile.shootFromRotation(entity, entity.${legacy ? "xRot" : "getXRot()"}, entity.${legacy ? "yRot" : "getYRot()"}, 0.0F, power * ${jfloat(speed)}, 1.0F);
        if (projectile instanceof ${arrow}) {
            ${arrow} shotArrow = (${arrow}) projectile;
            if (power >= 1.0F) shotArrow.setCritArrow(true);
            shotArrow.pickup = ammo.isEmpty() ? ${pickup}.CREATIVE_ONLY : ${pickup}.ALLOWED;
        }
        world.addFreshEntity(projectile);${sound}
        if (!ammo.isEmpty()) ammo.shrink(1);${durability}${shot ? `\n        ${shot};` : ""}
    }
`];
  const canShoot = `${condition ? `${condition} && ` : ""}findAmmo(entity) != null`;
  if (item.shootConstantly === true) return { canShoot, tick: `if (!world.isClientSide() && (${useTicks} - time) % 5 == 0) shootProjectile(world, entity, itemstack, 1.0F);`, members };
  const power = item.rangedItemChargesPower === true ? `${itemPkg(env)}.BowItem.getPowerForTime(${useTicks} - time)` : "1.0F";
  return { canShoot, release: `if (!world.isClientSide()) shootProjectile(world, entity, itemstack, ${power});`, members };
}

/** releaseUsing running the item's own statement (`world`, `entity`, `itemstack`, `time` in scope). */
function releaseOverride(env: GenEnv, body: string): string {
  const pkg = itemPkg(env);
  return env.mc === "1.16.5"
    ? override(`public void releaseUsing(${pkg}.ItemStack itemstack, net.minecraft.world.World world, net.minecraft.entity.LivingEntity entity, int time)`, `super.releaseUsing(itemstack, world, entity, time);\n        ${body}`)
    : env.mc === "1.21.1"
      ? override(`public void releaseUsing(${pkg}.ItemStack itemstack, net.minecraft.world.level.Level world, net.minecraft.world.entity.LivingEntity entity, int time)`, `super.releaseUsing(itemstack, world, entity, time);\n        ${body}`)
      : override(`public boolean releaseUsing(${pkg}.ItemStack itemstack, net.minecraft.world.level.Level world, net.minecraft.world.entity.LivingEntity entity, int time)`, `boolean result = super.releaseUsing(itemstack, world, entity, time);\n        ${body}\n        return result;`);
}

/** onUseTick running the item's own statement (same scope as releaseOverride). */
function useTickOverride(env: GenEnv, body: string): string {
  const legacy = env.mc === "1.16.5";
  return override(`public void onUseTick(${legacy ? "net.minecraft.world.World" : "net.minecraft.world.level.Level"} world, ${legacy ? "net.minecraft.entity.LivingEntity" : "net.minecraft.world.entity.LivingEntity"} entity, ${itemPkg(env)}.ItemStack itemstack, int time)`,
    `super.onUseTick(world, entity, itemstack, time);\n        ${body}`);
}

/** After eating, the player also gets the eat result item (like a bowl after stew). */
function eatResult(env: GenEnv, ref: string): string {
  const pkg = itemPkg(env);
  const result = stackExpr(env, ref);
  if (env.mc === "1.16.5") {
    return override(`public ${pkg}.ItemStack finishUsingItem(${pkg}.ItemStack stack, net.minecraft.world.World world, net.minecraft.entity.LivingEntity entity)`,
      `${pkg}.ItemStack remainder = ${result};
        ${pkg}.ItemStack rest = super.finishUsingItem(stack, world, entity);
        if (rest.isEmpty()) return remainder;
        if (entity instanceof net.minecraft.entity.player.PlayerEntity && !((net.minecraft.entity.player.PlayerEntity) entity).abilities.instabuild) {
            net.minecraft.entity.player.PlayerEntity player = (net.minecraft.entity.player.PlayerEntity) entity;
            if (!player.inventory.add(remainder)) player.drop(remainder, false);
        }
        return rest;`);
  }
  return override(`public ${pkg}.ItemStack finishUsingItem(${pkg}.ItemStack stack, net.minecraft.world.level.Level world, net.minecraft.world.entity.LivingEntity entity)`,
    `${pkg}.ItemStack remainder = ${result};
        ${pkg}.ItemStack rest = super.finishUsingItem(stack, world, entity);
        if (rest.isEmpty()) return remainder;
        if (entity instanceof net.minecraft.world.entity.player.Player player && !player.getAbilities().instabuild) {
            player.getInventory().placeItemBackInInventory(remainder${env.mc === "26.3" ? ", net.minecraft.util.Prediction.SERVER_ONLY" : ""});
        }
        return rest;`);
}

export default { element } satisfies TypeModule;

/** Fabric: piglins barter with the items of the mod's piglin_currency tag too, as NeoForge's isPiglinCurrency. */
function piglinCurrencyMixin(env: GenEnv): { id: string; code: string } {
  const m = "org.spongepowered.asm.mixin";
  return { id: "PiglinCurrencyMixin", code: `package ${env.project.mod.package}.mixin;

/** Generated by MCEdge. Items of #${env.modId}:piglin_currency are barter currency like the gold ingot. */
@${m}.Mixin(net.minecraft.world.entity.monster.piglin.PiglinAi.class)
public abstract class PiglinCurrencyMixin {
    @${m}.injection.Inject(method = "isBarterCurrency(Lnet/minecraft/world/item/ItemStack;)Z", at = @${m}.injection.At("HEAD"), cancellable = true)
    private static void ${env.modId}$isBarterCurrency(net.minecraft.world.item.ItemStack stack, ${m}.injection.callback.CallbackInfoReturnable<Boolean> result) {
        if (stack.is(${itemTagExpr(env, `${env.modId}:piglin_currency`)})) result.setReturnValue(true);
    }
}
` };
}
