import type { Element } from "../elements/model.ts";
import { itemExpr, itemPkg, jstr, str } from "./java.ts";
import { registryClass } from "./registries.ts";
import { override } from "./itemTraits.ts";
import texts from "../../config/item-energy.json" with { type: "json" };
import type { GenEnv, JavaSourceFile } from "./typeModule.ts";

/**
 * Items and tools that store energy (Q434, fields hasEnergyStorage, energyCapacity, energyMaxReceive, energyMaxExtract,
 * energyShowBar, energyBarColor). Each engine keeps the amount where its energy API reads it and exposes the item to
 * other mods' chargers and machines through that API:
 * - Forge 1.16.5: the "Energy" int of the stack's NBT, CapabilityEnergy provided by initCapabilities;
 * - NeoForge 1.21.5: a data component of the mod (<mod>:energy), ComponentEnergyStorage as the item capability
 *   Capabilities.EnergyStorage.ITEM;
 * - NeoForge 26.3: the same component, ItemAccessEnergyHandler as Capabilities.Energy.ITEM;
 * - Fabric (both): Team Reborn Energy's own component; the item implements SimpleEnergyItem and EnergyStorage.ITEM
 *   serves it.
 * The charge bar draws like a durability bar (isBarVisible, getBarWidth, getBarColor; 1.16.5: the durability display
 * methods); a tooltip line shows stored and capacity.
 */
export const hasItemEnergy = (element: Element) => element.hasEnergyStorage === true;

/** Items and tools of the project that store energy. */
export const energyElements = (env: GenEnv): Element[] => [...(env.generated.item ?? []), ...(env.generated.tool ?? [])].filter(hasItemEnergy);

/** Lang key of the tooltip line. */
export const energyTooltipKey = (env: GenEnv) => `tooltip.${env.modId}.energy`;

/** Texts the mod's language files get for the energy line: English for the base language, Turkish as the default of "tr". */
export function energyTexts(env: GenEnv, code: string): Record<string, string> {
  if (!energyElements(env).length) return {};
  const language = code === "en_us" ? "en" : code.split("_")[0];
  const text = (texts.tooltip as Record<string, string>)[language];
  return text ? { [energyTooltipKey(env)]: text } : {};
}

const int = (value: unknown, fallback: number, min: number) => {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? Math.max(min, Math.min(2147483647, n)) : fallback;
};

/** "#d93a2b" -> 0xd93a2b as a Java int literal. */
function barColor(value: unknown): string {
  const hex = str(value).replace(/^#/, "").slice(-6);
  return /^[0-9a-fA-F]{6}$/.test(hex) ? `0x${hex.toUpperCase()}` : "0xD93A2B";
}

/** The data component of the mod's stored energy (NeoForge): one registry class holding it. */
function componentRegistry(env: GenEnv) {
  return registryClass(env, {
    name: "ItemEnergy",
    valueType: "net.minecraft.core.component.DataComponentType<Integer>",
    registryType: "net.minecraft.core.component.DataComponentType<?>",
    key: "DATA_COMPONENT_TYPE",
    entries: [{
      constant: "ENERGY", id: "energy",
      factory: "net.minecraft.core.component.DataComponentType.<Integer>builder().persistent(com.mojang.serialization.Codec.INT).networkSynchronized(net.minecraft.network.codec.ByteBufCodecs.VAR_INT).build()",
    }],
  });
}

const neoforgeModern = (env: GenEnv) => env.loader === "neoforge" && env.mc !== "1.16.5";

/** The mod-wide part: the component registry (NeoForge). */
export function itemEnergyOutputs(env: GenEnv): { sources: JavaSourceFile[]; init: string[] } {
  if (!neoforgeModern(env) || !energyElements(env).length) return { sources: [], init: [] };
  const registry = componentRegistry(env);
  return { sources: [registry.source], init: [registry.init] };
}

export interface ItemEnergyParts {
  /** Members of the item class. */
  members: string[];
  /** Statements run when the mod loads (capability registration). */
  init: string[];
  /** Interfaces the item class implements, with a leading space ("" for none). */
  implementsClause: string;
  /** Statement adding the tooltip line to the lines consumer `tooltip`, `stack` being the stack variable's name. */
  tooltip: (stack: string) => string;
  /** 1.16.5: the initCapabilities override serving the energy capability; an item with an inventory serves `storage` from its own provider instead. */
  capabilityMember?: string;
  /** 1.16.5: expression of the item's IEnergyStorage for the variable `stack`. */
  storage?: string;
}

/** Everything an item or tool needs when it stores energy; undefined for one that does not. */
export function itemEnergy(env: GenEnv, element: Element): ItemEnergyParts | undefined {
  if (!hasItemEnergy(element)) return undefined;
  const legacy = env.mc === "1.16.5";
  const fabric = env.loader === "fabric";
  const stackType = `${itemPkg(env)}.ItemStack`;
  const capacity = int(element.energyCapacity, 10000, 1);
  const receive = int(element.energyMaxReceive, 500, 0);
  const extract = int(element.energyMaxExtract, 500, 0);
  const bar = element.energyShowBar !== false;
  const color = barColor(element.energyBarColor);
  const component = `${componentRegistry(env).owner}.ENERGY.get()`;
  const members: string[] = [`
    /** Energy storage of this item (Q434). */
    public static final int ENERGY_CAPACITY = ${capacity};
    public static final int ENERGY_MAX_RECEIVE = ${receive};
    public static final int ENERGY_MAX_EXTRACT = ${extract};
`];
  // The stored amount, clamped to the capacity.
  const stored = legacy ? `stack.hasTag() ? stack.getTag().getInt("Energy") : 0`
    : fabric ? "(int) Math.min(ENERGY_CAPACITY, team.reborn.energy.api.base.SimpleEnergyItem.getStoredEnergyUnchecked(stack))"
      : `stack.getOrDefault(${component}, 0)`;
  members.push(`
    /** Energy the stack holds, 0 to the capacity. */
    public static int energyStored(${stackType} stack) {
        return Math.max(0, Math.min(ENERGY_CAPACITY, ${stored}));
    }
`);
  if (bar) {
    if (legacy) {
      members.push(
        override(`public boolean showDurabilityBar(${stackType} stack)`, "return true;"),
        override(`public double getDurabilityForDisplay(${stackType} stack)`, "return 1.0D - (double) energyStored(stack) / ENERGY_CAPACITY;"),
        override(`public int getRGBDurabilityForDisplay(${stackType} stack)`, `return ${color};`),
      );
    } else {
      members.push(
        override(`public boolean isBarVisible(${stackType} stack)`, "return true;"),
        override(`public int getBarWidth(${stackType} stack)`, "return Math.round(13.0F * energyStored(stack) / ENERGY_CAPACITY);"),
        override(`public int getBarColor(${stackType} stack)`, `return ${color};`),
      );
    }
  }
  const init: string[] = [];
  let storage: string | undefined;
  let capabilityMember: string | undefined;
  if (legacy) {
    storage = legacyStorage();
    members.push(legacySetStored(env));
    capabilityMember = override(`public net.minecraftforge.common.capabilities.ICapabilityProvider initCapabilities(${stackType} stack, net.minecraft.nbt.CompoundNBT nbt)`, `return ${legacyProvider()};`);
  } else if (fabric) {
    const E = "team.reborn.energy.api";
    members.push(
      override(`public long getEnergyCapacity(${stackType} stack)`, "return ENERGY_CAPACITY;"),
      override(`public long getEnergyMaxInput(${stackType} stack)`, "return ENERGY_MAX_RECEIVE;"),
      override(`public long getEnergyMaxOutput(${stackType} stack)`, "return ENERGY_MAX_EXTRACT;"),
    );
    init.push(`${E}.EnergyStorage.ITEM.registerForItems((stack, context) -> ${E}.base.SimpleEnergyItem.createStorage(context, ${capacity}L, ${receive}L, ${extract}L), ${itemExpr(env, str(element.id))});`);
  } else {
    const Caps = "net.neoforged.neoforge.capabilities.Capabilities";
    const provider = env.mc === "26.3"
      ? `${Caps}.Energy.ITEM, (stack, access) -> new net.neoforged.neoforge.transfer.energy.ItemAccessEnergyHandler(access, ${component}, ${capacity}, ${receive}, ${extract})`
      : `${Caps}.EnergyStorage.ITEM, (stack, context) -> new net.neoforged.neoforge.energy.ComponentEnergyStorage(stack, ${component}, ${capacity}, ${receive}, ${extract})`;
    init.push(`modBus.addListener(net.neoforged.neoforge.capabilities.RegisterCapabilitiesEvent.class, event -> event.registerItem(${provider}, ${itemExpr(env, str(element.id))}));`);
  }
  const key = jstr(energyTooltipKey(env));
  const tooltip = (stack: string) => legacy
    ? `tooltip.add(new net.minecraft.util.text.TranslationTextComponent(${key}, energyStored(${stack}), ENERGY_CAPACITY));`
    : `tooltip.${env.mc === "1.21.1" ? "add" : "accept"}(net.minecraft.network.chat.Component.translatable(${key}, energyStored(${stack}), ENERGY_CAPACITY));`;
  return {
    members, init, tooltip, storage, capabilityMember,
    implementsClause: fabric ? " implements team.reborn.energy.api.base.SimpleEnergyItem" : "",
  };
}

/** The 1.16.5 energy storage over a stack's "Energy" tag, as an anonymous class of the item (`stack` in scope). */
function legacyStorage(): string {
  return `new net.minecraftforge.energy.IEnergyStorage() {
                    @Override
                    public int receiveEnergy(int maxReceive, boolean simulate) {
                        int stored = energyStored(stack);
                        int moved = Math.max(0, Math.min(Math.min(maxReceive, ENERGY_MAX_RECEIVE), ENERGY_CAPACITY - stored));
                        if (moved > 0 && !simulate) setStored(stack, stored + moved);
                        return moved;
                    }

                    @Override
                    public int extractEnergy(int maxExtract, boolean simulate) {
                        int stored = energyStored(stack);
                        int moved = Math.max(0, Math.min(Math.min(maxExtract, ENERGY_MAX_EXTRACT), stored));
                        if (moved > 0 && !simulate) setStored(stack, stored - moved);
                        return moved;
                    }

                    @Override
                    public int getEnergyStored() {
                        return energyStored(stack);
                    }

                    @Override
                    public int getMaxEnergyStored() {
                        return ENERGY_CAPACITY;
                    }

                    @Override
                    public boolean canExtract() {
                        return ENERGY_MAX_EXTRACT > 0;
                    }

                    @Override
                    public boolean canReceive() {
                        return ENERGY_MAX_RECEIVE > 0;
                    }
                }`;
}

/**
 * 1.16.5: the capability provider of an item that stores energy. The amount lives in the stack's tag (key "Energy",
 * removed at 0 so empty stacks stack again), so the provider holds no state of its own and needs no saving.
 */
export function legacyProvider(): string {
  const Lazy = "net.minecraftforge.common.util.LazyOptional";
  return `new net.minecraftforge.common.capabilities.ICapabilityProvider() {
            private final ${Lazy}<net.minecraftforge.energy.IEnergyStorage> energy = ${Lazy}.of(() -> ${legacyStorage()});

            @Override
            public <T> ${Lazy}<T> getCapability(net.minecraftforge.common.capabilities.Capability<T> capability, net.minecraft.util.Direction side) {
                return capability == net.minecraftforge.energy.CapabilityEnergy.ENERGY ? this.energy.cast() : ${Lazy}.empty();
            }
        }`;
}

/** 1.16.5: writes the stored amount into the stack's tag (a member of the item class, used by the storage above). */
export function legacySetStored(env: GenEnv): string {
  const stackType = `${itemPkg(env)}.ItemStack`;
  return `
    /** Stores the amount in the stack's tag; 0 removes the key (and an empty tag), so the stack stacks again. */
    private static void setStored(${stackType} stack, int amount) {
        if (amount > 0) {
            stack.getOrCreateTag().putInt("Energy", amount);
        } else if (stack.hasTag()) {
            stack.getTag().remove("Energy");
            if (stack.getTag().isEmpty()) stack.setTag(null);
        }
    }
`;
}
