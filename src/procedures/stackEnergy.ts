/**
 * Energy of an item stack through the engine's energy API (Q434), as static Java methods: itemEnergyAmount(stack,
 * capacity), itemEnergyReceive(stack, amount) and itemEnergyExtract(stack, amount) (what moved, in whole units). Shared
 * by the procedure helpers and by the block entities that charge the item in a slot, so items of this mod and of any
 * other mod take part. Forge and NeoForge ask the stack's capability; Fabric goes through Team Reborn Energy's
 * SimpleEnergyItem, which every battery item of that API implements.
 */
export type StackEnergyVariant = "1.16.5" | "neoforge-1.21.5" | "neoforge-26.3" | "fabric";

export function stackEnergyMethods(variant: StackEnergyVariant, stack: string): { amount: string; receive: string; extract: string } {
  const [amount, receive, extract] = split(variant, stack);
  return { amount, receive, extract };
}

/** All three methods as one source text (for a block entity). */
export const stackEnergyCode = (variant: StackEnergyVariant, stack: string) => split(variant, stack).join("\n");

/** The methods apart, in the order amount, receive, extract: each starts at a line beginning with "static int". */
function split(variant: StackEnergyVariant, stack: string): string[] {
  return source(variant, stack).split(/\n(?=static int)/);
}

function source(variant: StackEnergyVariant, stack: string): string {
  if (variant === "fabric") {
    const E = "team.reborn.energy.api.base.SimpleEnergyItem";
    return `static int itemEnergyAmount(${stack} stack, boolean capacity) {
if (stack.isEmpty() || !(stack.getItem() instanceof ${E} energy)) return 0;
return (int) Math.min(Integer.MAX_VALUE, capacity ? energy.getEnergyCapacity(stack) : energy.getStoredEnergy(stack));
}
static int itemEnergyReceive(${stack} stack, int amount) {
if (amount <= 0 || stack.isEmpty() || !(stack.getItem() instanceof ${E} energy)) return 0;
long stored = energy.getStoredEnergy(stack);
long moved = Math.max(0, Math.min(Math.min(amount, energy.getEnergyMaxInput(stack)), energy.getEnergyCapacity(stack) - stored));
if (moved > 0) energy.setStoredEnergy(stack, stored + moved);
return (int) moved;
}
static int itemEnergyExtract(${stack} stack, int amount) {
if (amount <= 0 || stack.isEmpty() || !(stack.getItem() instanceof ${E} energy)) return 0;
long stored = energy.getStoredEnergy(stack);
long moved = Math.max(0, Math.min(Math.min(amount, energy.getEnergyMaxOutput(stack)), stored));
if (moved > 0) energy.setStoredEnergy(stack, stored - moved);
return (int) moved;
}`;
  }
  if (variant === "1.16.5") {
    const CAP = "net.minecraftforge.energy.CapabilityEnergy.ENERGY";
    return `static int itemEnergyAmount(${stack} stack, boolean capacity) {
if (stack.isEmpty()) return 0;
return stack.getCapability(${CAP}).map(energy -> capacity ? energy.getMaxEnergyStored() : energy.getEnergyStored()).orElse(0);
}
static int itemEnergyReceive(${stack} stack, int amount) {
if (amount <= 0 || stack.isEmpty()) return 0;
return stack.getCapability(${CAP}).map(energy -> energy.receiveEnergy(amount, false)).orElse(0);
}
static int itemEnergyExtract(${stack} stack, int amount) {
if (amount <= 0 || stack.isEmpty()) return 0;
return stack.getCapability(${CAP}).map(energy -> energy.extractEnergy(amount, false)).orElse(0);
}`;
  }
  if (variant === "neoforge-1.21.5") {
    const find = "stack.isEmpty() ? null : stack.getCapability(net.neoforged.neoforge.capabilities.Capabilities.EnergyStorage.ITEM)";
    return `static int itemEnergyAmount(${stack} stack, boolean capacity) {
var energy = ${find};
return energy == null ? 0 : capacity ? energy.getMaxEnergyStored() : energy.getEnergyStored();
}
static int itemEnergyReceive(${stack} stack, int amount) {
var energy = amount <= 0 ? null : ${find};
return energy == null ? 0 : energy.receiveEnergy(amount, false);
}
static int itemEnergyExtract(${stack} stack, int amount) {
var energy = amount <= 0 ? null : ${find};
return energy == null ? 0 : energy.extractEnergy(amount, false);
}`;
  }
  const find = "stack.isEmpty() ? null : net.neoforged.neoforge.capabilities.Capabilities.Energy.ITEM.getCapability(stack, net.neoforged.neoforge.transfer.access.ItemAccess.forStack(stack))";
  const T = "net.neoforged.neoforge.transfer.transaction.Transaction";
  return `static int itemEnergyAmount(${stack} stack, boolean capacity) {
var energy = ${find};
return energy == null ? 0 : capacity ? energy.getCapacityAsInt() : energy.getAmountAsInt();
}
static int itemEnergyReceive(${stack} stack, int amount) {
var energy = amount <= 0 ? null : ${find};
if (energy == null) return 0;
try (var transaction = ${T}.openRoot()) {
int moved = energy.insert(amount, transaction);
transaction.commit();
return moved;
}
}
static int itemEnergyExtract(${stack} stack, int amount) {
var energy = amount <= 0 ? null : ${find};
if (energy == null) return 0;
try (var transaction = ${T}.openRoot()) {
int moved = energy.extract(amount, transaction);
transaction.commit();
return moved;
}
}`;
}
