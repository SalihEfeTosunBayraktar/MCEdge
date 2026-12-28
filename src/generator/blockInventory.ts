import type { Element } from "../elements/model.ts";
import { blockDataHolderSource } from "../procedures/runtime.ts";
import { signEntity } from "./hologramSigns.ts";
import { displayMembers } from "./blockDisplay.ts";
import { blockExpr, idExpr, jstr, list, pascal, str } from "./java.ts";
import { carrierHolder, carrierMembers, carriesItems, itemPathSource } from "./itemTransport.ts";
import { javaBlockEntityAnimation, javaBlockEventMember } from "./javaModels.ts";
import { procedureBuild, procedureCall, procedureCallById } from "./procedures.ts";
import { modClassName } from "./registries.ts";
import { openGuiCall } from "./types/gui.ts";
import type { ElementContext, GenEnv, JavaSourceFile } from "./typeModule.ts";
import { controllerMembers, legacyStructureForward, memberMembers, memberStorageInit, structurePartSource, structureSaving, structuresSource, type StructureRole } from "./structures.ts";
import { nbt as nbtCode } from "../procedures/nbt.ts";

/**
 * Block inventories: a block with `hasInventory` gets a block entity (<Block>BlockEntity) that is a sided container
 * (hoppers insert into the in-slot ids and extract from the out-slot ids), registered in <Mod>BlockEntities. The
 * block creates it, drops its items when broken (unless turned off), feeds comparators and can open its bound GUI
 * on right-click; a GUI opened at the block's position uses the block entity's slots. Energy and fluid tanks live in
 * the block entity too: each engine exposes them through its own API (Forge and NeoForge capabilities, the Fabric
 * transfer API for fluids, Team Reborn Energy for energy, bundled into the jar).
 */

export interface BlockInventory {
  /** Interface the block class implements (modern EntityBlock), or "". */
  interface: string;
  members: string[];
  /** Statement opening the bound GUI in the right-click override (`world`, `entity`, `pos` in scope), or "". */
  openGui: string;
}

/**
 * A block entity made only for energy, a tank, vibrations, a Java model or a plant's data is the inventory's block
 * entity without slots (`hasInventory` set by the generator, Q405): it carries `noItemContainer`, so it is not an item
 * container and exposes no item capability. Only a block whose own `hasInventory` is on has slots.
 */
export const hasItems = (block: Record<string, unknown>) => block.hasInventory === true && block.noItemContainer !== true;

/** Slots past the largest stack a game saves hold more than a stack of any stackable item (Q374). */
export const bigSlots = (block: Record<string, unknown>) => hasItems(block) && Number(block.inventoryStackSize) > 99;

const VIBRATION = "net.minecraft.world.level.gameevent.vibrations.VibrationSystem";

export const beClass = (block: Element) => `${pascal(block.id)}BlockEntity`;
const owner = (env: GenEnv) => `${env.project.mod.package}.init.${modClassName(env)}BlockEntities`;
export const typeExpr = (env: GenEnv, block: Element) => `${owner(env)}.${block.id.toUpperCase()}${env.loader === "fabric" ? "" : ".get()"}`;

/** `removed`: a statement for when the block is gone (`world`, `pos` in scope), run in the same override. */
export function blockInventory(env: GenEnv, block: Element, removed = ""): BlockInventory | undefined {
  if (block.hasInventory !== true) return undefined;
  const legacy = env.mc === "1.16.5";
  const be = `${env.project.mod.package}.block.entity.${beClass(block)}`;
  const members: string[] = [];
  const S = legacy ? "net.minecraft.block.BlockState" : "net.minecraft.world.level.block.state.BlockState";
  const P = legacy ? "net.minecraft.util.math.BlockPos" : "net.minecraft.core.BlockPos";
  const L = legacy ? "net.minecraft.world.World" : "net.minecraft.world.level.Level";
  const comparator = (hasItems(block) && block.inventoryComparatorPower === true) || energyComparator(block);
  if (legacy) {
    members.push(`
    @Override
    public boolean hasTileEntity(${S} state) {
        return true;
    }

    @Override
    public net.minecraft.tileentity.TileEntity createTileEntity(${S} state, net.minecraft.world.IBlockReader world) {
        return new ${be}();
    }

    @Override
    public void onRemove(${S} state, ${L} world, ${P} pos, ${S} newState, boolean moving) {
        if (state.getBlock() != newState.getBlock()) {
${hasItems(block) && block.inventoryDropWhenDestroyed === true ? `            net.minecraft.tileentity.TileEntity blockEntity = world.getBlockEntity(pos);
            if (blockEntity instanceof net.minecraft.inventory.IInventory) net.minecraft.inventory.InventoryHelper.dropContents(world, pos, (net.minecraft.inventory.IInventory) blockEntity);
` : ""}${roleOf(block) === "controller" ? `            net.minecraft.tileentity.TileEntity controller = world.getBlockEntity(pos);
            if (controller instanceof ${be}) ((${be}) controller).structureRemoved();
` : ""}            world.updateNeighbourForOutputSignal(pos, this);
        }
        super.onRemove(state, world, pos, newState, moving);${removed ? `
        if (state.getBlock() != newState.getBlock()) ${removed}` : ""}
    }
`);
  } else {
    members.push(`
    @Override
    public net.minecraft.world.level.block.entity.BlockEntity newBlockEntity(${P} pos, ${S} state) {
        return new ${be}(pos, state);
    }
`);
    const drops = hasItems(block) && block.inventoryDropWhenDestroyed === true;
    const controller = roleOf(block) === "controller";
    if (env.mc === "1.21.1") {
      // Here the block drops the container and unlinks a structure; later versions ask the block entity.
      if (drops || controller || comparator || removed) members.push(`
    @Override
    protected void onRemove(${S} state, ${L} world, ${P} pos, ${S} newState, boolean moving) {
        if (!state.is(newState.getBlock())) {
${drops ? `            if (world.getBlockEntity(pos) instanceof net.minecraft.world.Container container) net.minecraft.world.Containers.dropContents(world, pos, container);
` : ""}${controller ? `            if (world.getBlockEntity(pos) instanceof ${be} controller) controller.structureRemoved();
` : ""}            world.updateNeighbourForOutputSignal(pos, this);
        }
        super.onRemove(state, world, pos, newState, moving);${removed ? `
        if (!state.is(newState.getBlock())) ${removed}` : ""}
    }
`);
    } else if (comparator || removed) {
      members.push(`
    @Override
    protected void affectNeighborsAfterRemoval(${S} state, net.minecraft.server.level.ServerLevel world, ${P} pos, boolean moved) {
        net.minecraft.world.Containers.updateNeighboursAfterDestroy(state, world, pos);${removed ? `
        ${removed}` : ""}
    }
`);
    }
  }
  // A block listening to vibrations ticks its vibration system on the server (Q395); one moving energy to and from
  // its neighbours (Q401) ticks that transfer. 1.16.5 block entities tick themselves (ITickableTileEntity).
  const vibrates = !legacy && block.sensitiveToVibration === true;
  // A structure controller (Q441) checks its structure from its tick.
  const controls = roleOf(block) === "controller";
  // A block that moves items (Q472) moves them along.
  const carries = carriesItems(block);
  if (vibrates || (!legacy && (ticksEnergy(block) || controls || carries))) {
    const BE = "net.minecraft.world.level.block.entity";
    members.push(`
    @Override
    public <T extends ${BE}.BlockEntity> ${BE}.BlockEntityTicker<T> getTicker(${L} world, ${S} state, ${BE}.BlockEntityType<T> type) {
        if (world.isClientSide()) return ${carries ? `(level, pos, blockState, blockEntity) -> {
            if (blockEntity instanceof ${be} carrier) carrier.carry();
        }` : "null"};
        return (level, pos, blockState, blockEntity) -> {
${vibrates ? `            if (blockEntity instanceof ${VIBRATION} system) ${VIBRATION}.Ticker.tick(level, system.getVibrationData(), system.getVibrationUser());\n` : ""}${transfersEnergy(block) ? `            if (blockEntity instanceof ${be} machine) machine.transferEnergy();\n` : ""}${chargesItem(block) ? `            if (blockEntity instanceof ${be} machine) machine.chargeItem();\n` : ""}${controls ? `            if (blockEntity instanceof ${be} machine) machine.structureTick();\n` : ""}${carries ? `            if (blockEntity instanceof ${be} carrier) carrier.carry();\n` : ""}        };
    }
`);
  }
  if (comparator) {
    const menu = legacy ? "net.minecraft.inventory.container.Container" : "net.minecraft.world.inventory.AbstractContainerMenu";
    members.push(`
    @Override
    ${legacy ? "public" : "protected"} boolean hasAnalogOutputSignal(${S} state) {
        return true;
    }

    @Override
    ${legacy ? "public" : "protected"} int getAnalogOutputSignal(${S} state, ${L} world, ${P} pos${env.mc === "26.3" ? ", net.minecraft.core.Direction direction" : ""}) {
        ${energyComparator(block)
          ? `${legacy ? "net.minecraft.tileentity.TileEntity" : "net.minecraft.world.level.block.entity.BlockEntity"} blockEntity = world.getBlockEntity(pos);
        return blockEntity instanceof ${be} ? ((${be}) blockEntity).energyComparatorSignal() : 0;`
          : `return ${menu}.getRedstoneSignalFromBlockEntity(world.getBlockEntity(pos));`}
    }
`);
  }
  let openGui = "";
  const gui = str(block.guiBoundTo);
  if (gui && block.openGUIOnRightClick === true) {
    if (env.generated.gui?.some((g) => g.id === gui)) {
      const SP = legacy ? "net.minecraft.entity.player.ServerPlayerEntity" : "net.minecraft.server.level.ServerPlayer";
      openGui = `if (entity instanceof ${SP}) ${openGuiCall(env, gui, `(${SP}) entity`, "pos", "null")}`;
    } else {
      procedureBuild(env).warnings.push(`block/${block.id}: bound GUI "${gui}" is not generated`);
    }
  }
  // Q478: "play block animation" reaches a Java model block's renderer through a block event.
  const events = javaBlockEventMember(env, block);
  if (events) members.push(events);
  return { interface: legacy ? "" : "net.minecraft.world.level.block.EntityBlock", members, openGui };
}

/** Right-click override opening the bound GUI, for blocks whose right-click procedure does not already do it. */
export function openGuiOverride(env: GenEnv, open: string): string {
  if (env.mc === "1.16.5") {
    return `
    @Override
    public net.minecraft.util.ActionResultType use(net.minecraft.block.BlockState blockstate, net.minecraft.world.World world, net.minecraft.util.math.BlockPos pos, net.minecraft.entity.player.PlayerEntity entity, net.minecraft.util.Hand hand, net.minecraft.util.math.BlockRayTraceResult hit) {
        if (world.isClientSide() || hand != net.minecraft.util.Hand.MAIN_HAND) return net.minecraft.util.ActionResultType.SUCCESS;
        ${open}
        return net.minecraft.util.ActionResultType.SUCCESS;
    }
`;
  }
  return `
    @Override
    protected net.minecraft.world.InteractionResult useWithoutItem(net.minecraft.world.level.block.state.BlockState blockstate, net.minecraft.world.level.Level world, net.minecraft.core.BlockPos pos, net.minecraft.world.entity.player.Player entity, net.minecraft.world.phys.BlockHitResult hit) {
        if (world.isClientSide()) return net.minecraft.world.InteractionResult.SUCCESS;
        ${open}
        return net.minecraft.world.InteractionResult.SUCCESS;
    }
`;
}

const ENERGY_CAP = "net.minecraftforge.energy.CapabilityEnergy.ENERGY";
const FLUID_CAP = "net.minecraftforge.fluids.capability.CapabilityFluidHandler.FLUID_HANDLER_CAPABILITY";
const DROPLETS_PER_MB = 81;

const hasEnergy = (block: ElementContext) => block.hasEnergyStorage === true;
/** The block's part in a multiblock structure (Q441), set by the block generator. */
const roleOf = (block: Record<string, unknown>) => (str(block.structureRole) || undefined) as StructureRole | undefined;
/**
 * Comparators read the stored energy (Q439): 0 when empty, 15 when full, in between like vanilla's container signal
 * (1 + floor(fill * 14)). It wins over the item fill level (`inventoryComparatorPower`) of a block that has both.
 */
export const energyComparator = (block: Record<string, unknown>) => block.hasInventory === true && block.hasEnergyStorage === true && block.energyComparatorPower === true;
const hasTank = (block: ElementContext) => block.isFluidTank === true;

/** Directions in the order of the energyTransferSides options (Direction constant names). */
const ENERGY_SIDES = ["down", "up", "north", "south", "west", "east"];
const energyMode = (block: ElementContext) => str(block.energyTransfer);
/** Sides the block moves energy through; a block that never had the field moves it through all six. */
const transferSides = (block: ElementContext) =>
  Array.isArray(block.energyTransferSides) ? ENERGY_SIDES.filter((s) => (block.energyTransferSides as unknown[]).includes(s)) : ENERGY_SIDES;
/** True when the block pushes energy to or pulls it from its neighbours each tick (Q401). */
export const transfersEnergy = (block: ElementContext) =>
  hasEnergy(block) && ["push", "pull", "both"].includes(energyMode(block)) && Number(block.energyTransferRate) > 0 && transferSides(block).length > 0;

/**
 * True when the block charges the item in one of its inventory slots from its own energy each tick (Q434, a charging
 * station): through the item's energy API like a push to a neighbour, so it honours the block's max output.
 */
export const chargesItem = (block: ElementContext) => hasEnergy(block) && hasItems(block) && Number(block.energyChargeSlot) >= 0 && Number(block.energyChargeRate) > 0;
/** True when the block entity has an energy tick (transfer with neighbours and/or charging an item). */
export const ticksEnergy = (block: ElementContext) => transfersEnergy(block) || chargesItem(block);

/**
 * Energy transfer with the neighbours (Q401): each server tick, through each chosen side, the block pushes up to the
 * rate into the neighbour's energy storage and/or pulls up to the rate out of it, within both storages' input and output
 * limits, through the engine's energy API (Forge/NeoForge capability, Team Reborn Energy on Fabric), so other mods'
 * blocks take part. Between two blocks of this mod that transfer (EnergyNode), roles decide (Q450): nothing is pushed into
 * a block that only pushes (a generator) and nothing is pulled from one that only pulls, so energy never flows back into
 * a source. Two "both" blocks (a cable and a battery set to both) are relays: energy moves from the fuller one (by fill
 * ratio) to the emptier one, and only as much as makes the ratios equal, so a small cable next to a big battery does not
 * overshoot and hand everything back. A pusher or a puller ignores the ratio: a nearly empty generator still fills a
 * cable and the battery behind it. In "both" mode a neighbour of another mod is pulled from only when nothing could be
 * pushed into it.
 */
function energyTransferMembers(env: GenEnv, block: ElementContext): string {
  const legacy = env.mc === "1.16.5";
  const Dir = legacy ? "net.minecraft.util.Direction" : "net.minecraft.core.Direction";
  const node = `${env.project.mod.package}.block.entity.EnergyNode`;
  const mode = energyMode(block);
  const push = mode === "push" || mode === "both";
  const pull = mode === "pull" || mode === "both";
  const rate = Math.max(0, Math.floor(Number(block.energyTransferRate)));
  const BEc = legacy ? "net.minecraft.tileentity.TileEntity" : "net.minecraft.world.level.block.entity.BlockEntity";
  const other = `${BEc} other = this.level.getBlockEntity(this.worldPosition.relative(side));`;
  const { Storage, target, fill, stored, capacity, move } = energyApi(env);
  const self = "this.energyStorage";
  const nodeOf = legacy ? `other instanceof ${node} ? (${node}) other : null` : `other instanceof ${node} n ? n : null`;
  const steps = [
    push ? `${pull ? "int pushed = 0;\n            " : ""}if (node == null || node.energyTakes()) {
                int limit = relay ? balance(energyStored(), energyCapacity(), node.energyStored(), node.energyCapacity(), ${rate}) : ${rate};
                if (limit > 0) ${pull ? "pushed = " : ""}moveEnergy(${self}, target, limit);
            }` : "",
    pull ? `if (${push ? "pushed == 0 && " : ""}(node == null || node.energyGives())) {
                int limit = relay ? balance(node.energyStored(), node.energyCapacity(), energyStored(), energyCapacity(), ${rate}) : ${rate};
                if (limit > 0) moveEnergy(target, ${self}, limit);
            }` : "",
  ].filter(Boolean).map((s) => `            ${s}`).join("\n");
  return `
    /** Sides this block moves energy through (Q401). */
    private static final ${Dir}[] ENERGY_SIDES = {${transferSides(block).map((s) => `${Dir}.${s.toUpperCase()}`).join(", ")}};

    @Override
    public double energyFill() {
        return ${fill};
    }

    @Override
    public double energyStored() {
        return ${stored};
    }

    @Override
    public double energyCapacity() {
        return ${capacity};
    }

    @Override
    public boolean energyGives() {
        return ${push};
    }

    @Override
    public boolean energyTakes() {
        return ${pull};
    }

    /** Runs each server tick: ${[push && "pushes energy into", pull && "pulls energy out of"].filter(Boolean).join(" and ")} the neighbours on ENERGY_SIDES, up to ${rate} per side. */
    public void transferEnergy() {
        if (this.level == null || this.level.isClientSide${legacy ? "" : "()"}) return;
        for (${Dir} side : ENERGY_SIDES) {
            ${other}
            ${Storage} target = ${target};
            if (target == null) continue;
            ${node} node = ${nodeOf};
            // Two blocks that give and take (relays) go by fill ratio; any other neighbour of this mod by its role.
            boolean relay = ${push && pull} && node != null && node.energyGives() && node.energyTakes();
${steps}
        }
    }

    /** How much moves from one relay to the other so that both end at the same fill ratio, at most max. */
    private static int balance(double fromStored, double fromCapacity, double toStored, double toCapacity, int max) {
        if (fromCapacity <= 0 || toCapacity <= 0) return 0;
        return (int) Math.min(max, Math.floor((fromStored * toCapacity - toStored * fromCapacity) / (fromCapacity + toCapacity)));
    }

    private static int moveEnergy(${Storage} from, ${Storage} to, int max) {
        ${move}
    }
`;
}

/** The energy API of the engine as Java text: the storage type, how a neighbour's storage is found (`other` and `side` in scope), the fill ratio of this block's own storage and the body of moveEnergy(from, to, max). */
function energyApi(env: GenEnv): { Storage: string; target: string; fill: string; stored: string; capacity: string; move: string } {
  const legacy = env.mc === "1.16.5";
  let Storage: string;
  let target: string;
  let fill: string;
  let stored = "this.energyStorage.getEnergyStored()";
  let capacity = "this.energyStorage.getMaxEnergyStored()";
  let move: string;
  const forgeMove = `int amount = to.receiveEnergy(from.extractEnergy(max, true), true);
        return amount > 0 ? to.receiveEnergy(from.extractEnergy(amount, false), false) : 0;`;
  const forgeFill = "this.energyStorage.getMaxEnergyStored() <= 0 ? 1 : (double) this.energyStorage.getEnergyStored() / this.energyStorage.getMaxEnergyStored()";
  if (legacy) {
    Storage = "net.minecraftforge.energy.IEnergyStorage";
    target = `other == null ? null : other.getCapability(${ENERGY_CAP}, side.getOpposite()).orElse(null)`;
    fill = forgeFill;
    move = forgeMove;
  } else if (env.loader === "fabric") {
    Storage = "team.reborn.energy.api.EnergyStorage";
    target = `${Storage}.SIDED.find(this.level, this.worldPosition.relative(side), side.getOpposite())`;
    stored = "this.energyStorage.getAmount()";
    capacity = "this.energyStorage.getCapacity()";
    fill = "this.energyStorage.getCapacity() <= 0 ? 1 : (double) this.energyStorage.getAmount() / this.energyStorage.getCapacity()";
    move = "return (int) team.reborn.energy.api.EnergyStorageUtil.move(from, to, max, null);";
  } else if (env.mc === "26.3") {
    Storage = "net.neoforged.neoforge.transfer.energy.EnergyHandler";
    const T = "net.neoforged.neoforge.transfer.transaction.Transaction";
    target = `this.level.getCapability(net.neoforged.neoforge.capabilities.Capabilities.Energy.BLOCK, this.worldPosition.relative(side), side.getOpposite())`;
    stored = "this.energyStorage.getAmountAsInt()";
    capacity = "this.energyStorage.getCapacityAsInt()";
    fill = "this.energyStorage.getCapacityAsInt() <= 0 ? 1 : (double) this.energyStorage.getAmountAsInt() / this.energyStorage.getCapacityAsInt()";
    // A first transaction finds what both sides allow and is rolled back; the second moves exactly that.
    move = `int amount;
        try (${T} simulation = ${T}.openRoot()) {
            int out = from.extract(max, simulation);
            amount = out > 0 ? to.insert(out, simulation) : 0;
        }
        if (amount <= 0) return 0;
        try (${T} transaction = ${T}.openRoot()) {
            int out = from.extract(amount, transaction);
            if (out != amount || to.insert(out, transaction) != out) return 0;
            transaction.commit();
            return out;
        }`;
  } else {
    Storage = "net.neoforged.neoforge.energy.IEnergyStorage";
    target = `this.level.getCapability(net.neoforged.neoforge.capabilities.Capabilities.EnergyStorage.BLOCK, this.worldPosition.relative(side), side.getOpposite())`;
    fill = forgeFill;
    move = forgeMove;
  }
  return { Storage, target, fill, stored, capacity, move };
}

/**
 * Charging station (Q434): each server tick the item in the chosen slot is filled from the block's energy, up to the
 * rate, through the item's own energy API (Forge/NeoForge item capability, Team Reborn Energy item storage on Fabric),
 * with the same move as a push to a neighbour (Q401): both sides' limits hold, and items of any mod can be charged.
 * `own` also writes moveEnergy, which a block that does not transfer has not got.
 */
function chargeMembers(env: GenEnv, block: ElementContext, own: boolean): string {
  const legacy = env.mc === "1.16.5";
  const slot = Math.floor(Number(block.energyChargeSlot));
  const rate = Math.max(0, Math.floor(Number(block.energyChargeRate)));
  const Stack = legacy ? "net.minecraft.item.ItemStack" : "net.minecraft.world.item.ItemStack";
  const { Storage, move } = energyApi(env);
  let find: string;
  if (legacy) find = `stack.getCapability(${ENERGY_CAP}).orElse(null)`;
  else if (env.loader === "fabric") find = `${Storage}.ITEM.find(stack, net.fabricmc.fabric.api.transfer.v1.context.ContainerItemContext.ofSingleSlot(net.fabricmc.fabric.api.transfer.v1.item.${env.mc === "26.3" ? "ContainerStorage" : "InventoryStorage"}.of(this, null).getSlot(CHARGE_SLOT)))`;
  else if (env.mc === "26.3") find = "net.neoforged.neoforge.capabilities.Capabilities.Energy.ITEM.getCapability(stack, net.neoforged.neoforge.transfer.access.ItemAccess.forStack(stack))";
  else find = "stack.getCapability(net.neoforged.neoforge.capabilities.Capabilities.EnergyStorage.ITEM)";
  return `
    /** Inventory slot whose item this block charges (Q434). */
    private static final int CHARGE_SLOT = ${slot};

    /** Runs each server tick: fills the item in slot ${slot} from the block's energy, up to ${rate} per tick. */
    public void chargeItem() {
        if (this.level == null || this.level.isClientSide${legacy ? "" : "()"} || CHARGE_SLOT >= this.items.size()) return;
        ${Stack} stack = this.items.get(CHARGE_SLOT);
        if (stack.isEmpty()) return;
        ${Storage} target = ${find};
        if (target != null && moveEnergy(this.energyStorage, target, ${rate}) > 0) setChanged();
    }
${own ? `
    private static int moveEnergy(${Storage} from, ${Storage} to, int max) {
        ${move}
    }
` : ""}`;
}

/** Marker of this mod's block entities that move energy, so two of them compare fill ratios (see energyTransferMembers). */
function energyNodeSource(pkg: string): JavaSourceFile {
  return { path: `${pkg.replaceAll(".", "/")}/block/entity/EnergyNode.java`, code: `package ${pkg}.block.entity;

/** Generated by MCEdge: a block entity of this mod that pushes or pulls energy each tick (Q401). */
public interface EnergyNode {
    /** Stored energy over capacity, 0 to 1. */
    double energyFill();

    /** Stored energy and capacity, for two relays to even out their fill ratios (Q450). */
    double energyStored();

    double energyCapacity();

    /** Whether the block pushes energy out (push or both) and whether it takes energy in (pull or both). */
    boolean energyGives();

    boolean energyTakes();
}
` };
}

/** Fluids a tank accepts, as namespaced ids; none means any. */
function allowedFluids(env: GenEnv, block: ElementContext): string[] {
  return list<unknown>(block.fluidRestrictions)
    .map((row) => (typeof row === "string" ? row : str((row as Record<string, unknown>).fluid)))
    .filter(Boolean)
    .map((id) => (id.includes(":") ? id : `${env.modId}:${id}`));
}

/** Java test that the fluid id expression is allowed. */
const fluidCheck = (ids: string[], id: string) => `java.util.Arrays.asList(${ids.map(jstr).join(", ")}).contains(${id})`;

/** Forge-style energy storage: every change is sent to the client that watches the block. */
function capabilityEnergy(block: ElementContext, storage: string): string {
  const update = (method: string, amount: string) => `        @Override
        public int ${method}(int ${amount}, boolean simulate) {
            int moved = super.${method}(${amount}, simulate);
            if (!simulate) storageChanged();
            return moved;
        }`;
  return `    private final ${storage} energyStorage = new ${storage}(${Number(block.energyCapacity)}, ${Number(block.energyMaxReceive)}, ${Number(block.energyMaxExtract)}, ${Number(block.energyInitial)}) {
${update("receiveEnergy", "maxReceive")}

${update("extractEnergy", "maxExtract")}
    };
`;
}

/**
 * Fabric: a Team Reborn Energy storage (Q308), the energy API Fabric mods share, registered for the block entity in
 * storageInit. Procedures reach it through BlockDataHolder, each move in its own transaction.
 */
function fabricEnergy(block: ElementContext): string {
  const E = "team.reborn.energy.api";
  const T = "net.fabricmc.fabric.api.transfer.v1.transaction.Transaction";
  const move = (method: string, call: string) => `    @Override
    public int ${method}(int amount) {
        return ${method}(amount, false);
    }

    @Override
    public int ${method}(int amount, boolean simulate) {
        if (amount <= 0) return 0;
        try (${T} transaction = ${T}.openOuter()) {
            long moved = this.energyStorage.${call}(amount, transaction);
            if (!simulate) transaction.commit();
            return (int) moved;
        }
    }
`;
  return `    private final ${E}.base.SimpleEnergyStorage energyStorage = new ${E}.base.SimpleEnergyStorage(${Number(block.energyCapacity)}L, ${Number(block.energyMaxReceive)}L, ${Number(block.energyMaxExtract)}L) {
        {
            this.amount = ${Number(block.energyInitial)}L;
        }

        @Override
        protected void onFinalCommit() {
            storageChanged();
        }
    };

    public ${E}.EnergyStorage energyStorage() {
        return this.energyStorage;
    }

    @Override
    public int energy(boolean capacity) {
        return (int) (capacity ? this.energyStorage.getCapacity() : this.energyStorage.getAmount());
    }

${move("receiveEnergy", "insert")}
${move("extractEnergy", "extract")}`;
}

/** The comparator signal of the stored energy (Q439) and the last one sent, so neighbours are told only when it changes. */
function energyComparatorMembers(env: GenEnv): string {
  const stored = env.mc === "1.16.5" || (env.mc.startsWith("1.21") && env.loader !== "fabric") ? ["this.energyStorage.getEnergyStored()", "this.energyStorage.getMaxEnergyStored()"]
    : env.loader === "fabric" ? ["this.energyStorage.getAmount()", "this.energyStorage.getCapacity()"]
      : ["this.energyStorage.getAmountAsInt()", "this.energyStorage.getCapacityAsInt()"];
  return `
    private int comparatorSignal = -1;

    /** What a comparator reads (Q439): 0 when empty, 15 when full. */
    public int energyComparatorSignal() {
        long amount = ${stored[0]};
        long capacity = ${stored[1]};
        return amount <= 0 || capacity <= 0 ? 0 : (int) Math.min(15L, 1L + amount * 14L / capacity);
    }
`;
}

function energyMembers(env: GenEnv, block: ElementContext): string {
  if (env.mc === "1.16.5") return capabilityEnergy(block, "net.minecraftforge.energy.EnergyStorage");
  if (env.loader === "fabric") return fabricEnergy(block);
  if (env.mc === "26.3") {
    const H = "net.neoforged.neoforge.transfer.energy";
    return `    private final ${H}.SimpleEnergyHandler energyStorage = new ${H}.SimpleEnergyHandler(${Number(block.energyCapacity)}, ${Number(block.energyMaxReceive)}, ${Number(block.energyMaxExtract)}, ${Number(block.energyInitial)}) {
        @Override
        protected void onEnergyChanged(int previousAmount) {
            storageChanged();
        }
    };

    public ${H}.EnergyHandler energyStorage() {
        return this.energyStorage;
    }
`;
  }
  return `${capabilityEnergy(block, "net.neoforged.neoforge.energy.EnergyStorage")}
    public net.neoforged.neoforge.energy.IEnergyStorage energyStorage() {
        return this.energyStorage;
    }
`;
}

function tankMembers(env: GenEnv, block: ElementContext): string {
  const capacity = Number(block.fluidCapacity);
  const ids = allowedFluids(env, block);
  if (env.loader === "fabric") {
    const V = "net.fabricmc.fabric.api.transfer.v1.fluid.FluidVariant";
    const S = `net.fabricmc.fabric.api.transfer.v1.storage.base.SingleVariantStorage<${V}>`;
    return `    private final ${S} fluidTank = new ${S}() {
        @Override
        protected ${V} getBlankVariant() {
            return ${V}.blank();
        }

        @Override
        protected long getCapacity(${V} variant) {
            return ${capacity}L * ${DROPLETS_PER_MB}L;
        }
${ids.length ? `
        @Override
        protected boolean canInsert(${V} variant) {
            return ${fluidCheck(ids, "net.minecraft.core.registries.BuiltInRegistries.FLUID.getKey(variant.getFluid()).toString()")};
        }
` : ""}
        @Override
        protected void onFinalCommit() {
            storageChanged();
        }
    };

    public ${S} fluidTank() {
        return this.fluidTank;
    }
`;
  }
  if (env.mc === "26.3") {
    const T = "net.neoforged.neoforge.transfer.fluid";
    return `    private final ${T}.FluidStacksResourceHandler fluidTank = new ${T}.FluidStacksResourceHandler(1, ${capacity}) {
        @Override
        protected void onContentsChanged(int index, net.neoforged.neoforge.fluids.FluidStack previousContents) {
            storageChanged();
        }
${ids.length ? `
        @Override
        public boolean isValid(int index, ${T}.FluidResource resource) {
            return ${fluidCheck(ids, "net.minecraft.core.registries.BuiltInRegistries.FLUID.getKey(resource.getFluid()).toString()")};
        }
` : ""}    };

    public net.neoforged.neoforge.transfer.ResourceHandler<${T}.FluidResource> fluidTank() {
        return this.fluidTank;
    }
`;
  }
  const legacy = env.mc === "1.16.5";
  const Tank = legacy ? "net.minecraftforge.fluids.capability.templates.FluidTank" : "net.neoforged.neoforge.fluids.capability.templates.FluidTank";
  const key = legacy ? "stack.getFluid().getRegistryName().toString()" : "net.minecraft.core.registries.BuiltInRegistries.FLUID.getKey(stack.getFluid()).toString()";
  return `    private final ${Tank} fluidTank = new ${Tank}(${capacity}${ids.length ? `, stack -> ${fluidCheck(ids, key)}` : ""}) {
        @Override
        protected void onContentsChanged() {
            storageChanged();
        }
    };
${legacy ? "" : `
    public ${Tank} fluidTank() {
        return this.fluidTank;
    }
`}`;
}

/**
 * Slots holding more than the game saves in one stack: the items are saved with a count it can, the real counts of
 * larger ones beside them. Nothing takes more than one stack of the item out at once.
 */
function bigSlotMembers(env: GenEnv, Stack: string, NNL: string): string {
  return `
    /** How many of the item one slot holds: more than a stack, unless the item does not stack. */
    public int limit(${Stack} stack) {
        return stack.getMaxStackSize() > 1 ? this.getMaxStackSize() : 1;
    }

    private int[] counts() {
        int[] counts = new int[this.items.size()];
        for (int i = 0; i < counts.length; i++) if (this.items.get(i).getCount() > this.items.get(i).getMaxStackSize()) counts[i] = this.items.get(i).getCount();
        return counts;
    }

    private void readCounts(int[] counts) {
        for (int i = 0; i < counts.length && i < this.items.size(); i++) if (counts[i] > 0 && !this.items.get(i).isEmpty()) this.items.get(i).setCount(counts[i]);
    }

    private ${NNL}<${Stack}> savedItems() {
        ${NNL}<${Stack}> saved = ${NNL}.withSize(this.items.size(), ${Stack}.EMPTY);
        for (int i = 0; i < saved.size(); i++) {
            ${Stack} stack = this.items.get(i).copy();
            if (stack.getCount() > stack.getMaxStackSize()) stack.setCount(stack.getMaxStackSize());
            saved.set(i, stack);
        }
        return saved;
    }
`;
}

/** Energy and tank fields of a block entity, with the change hook they call. */
function storageMembers(env: GenEnv, block: ElementContext): string {
  if (!hasEnergy(block) && !hasTank(block)) return "";
  const comparator = energyComparator(block);
  return `${hasEnergy(block) ? energyMembers(env, block) : ""}${hasTank(block) ? `\n${tankMembers(env, block)}` : ""}
${comparator ? energyComparatorMembers(env) : ""}
    private void storageChanged() {
        this.setChanged();
        if (this.level != null) this.level.sendBlockUpdated(this.worldPosition, this.getBlockState(), this.getBlockState(), 2);${comparator ? `
        if (this.level != null && !${env.mc === "1.16.5" ? "this.level.isClientSide" : "this.level.isClientSide()"}) {
            int signal = energyComparatorSignal();
            if (signal != this.comparatorSignal) {
                this.comparatorSignal = signal;
                this.level.updateNeighbourForOutputSignal(this.worldPosition, this.getBlockState().getBlock());
            }
        }` : ""}
    }
`;
}

/** Statements restoring and storing energy and tanks; the names in scope depend on the version's save methods. */
function storageSaving(env: GenEnv, block: ElementContext): { load: string; save: string } {
  const energy = hasEnergy(block);
  const tank = hasTank(block);
  const lines = (...rows: (string | false)[]) => rows.filter(Boolean).map((row) => `\n        ${row}`).join("");
  const V = "net.fabricmc.fabric.api.transfer.v1.fluid.FluidVariant";
  const S = "net.fabricmc.fabric.api.transfer.v1.storage.base.SingleVariantStorage";
  const fabric = env.loader === "fabric";
  if (env.mc === "1.16.5") {
    return {
      load: lines(energy && `if (tag.contains("energyStorage")) ${ENERGY_CAP}.readNBT(this.energyStorage, null, tag.get("energyStorage"));`, tank && `this.fluidTank.readFromNBT(tag.getCompound("fluidTank"));`),
      save: lines(energy && `tag.put("energyStorage", ${ENERGY_CAP}.writeNBT(this.energyStorage, null));`, tank && `tag.put("fluidTank", this.fluidTank.writeToNBT(new net.minecraft.nbt.CompoundNBT()));`),
    };
  }
  if (env.mc === "26.3") {
    return {
      load: lines(energy && (fabric ? `this.energyStorage.amount = input.getIntOr("energyStorage", (int) this.energyStorage.amount);` : `input.child("energyStorage").ifPresent(this.energyStorage::deserialize);`),
        tank && (fabric ? `input.child("fluidTank").ifPresent(child -> ${S}.readValue(this.fluidTank, ${V}.CODEC, ${V}::blank, child));` : `input.child("fluidTank").ifPresent(this.fluidTank::deserialize);`)),
      save: lines(energy && (fabric ? `output.putInt("energyStorage", (int) this.energyStorage.amount);` : `this.energyStorage.serialize(output.child("energyStorage"));`),
        tank && (fabric ? `${S}.writeValue(this.fluidTank, ${V}.CODEC, output.child("fluidTank"));` : `this.fluidTank.serialize(output.child("fluidTank"));`)),
    };
  }
  return {
    load: lines(energy && (fabric ? `this.energyStorage.amount = tag.getIntOr("energyStorage", (int) this.energyStorage.amount);` : `if (tag.contains("energyStorage")) this.energyStorage.deserializeNBT(registries, tag.get("energyStorage"));`),
      tank && (fabric ? `${S}.readNbt(this.fluidTank, ${V}.CODEC, ${V}::blank, tag.getCompoundOrEmpty("fluidTank"), registries);` : `this.fluidTank.readFromNBT(registries, ${nbtCode(env.mc).compound('"fluidTank"')});`)),
    save: lines(energy && (fabric ? `tag.putInt("energyStorage", (int) this.energyStorage.amount);` : `tag.put("energyStorage", this.energyStorage.serializeNBT(registries));`),
      tank && (fabric ? `net.minecraft.nbt.CompoundTag fluidTag = new net.minecraft.nbt.CompoundTag();\n        ${S}.writeNbt(this.fluidTank, ${V}.CODEC, fluidTag, registries);\n        tag.put("fluidTank", fluidTag);` : `tag.put("fluidTank", this.fluidTank.writeToNBT(registries, new net.minecraft.nbt.CompoundTag()));`)),
  };
}

/**
 * 1.16.5 block entity capabilities, as MCreator made them: the item handler answers per side, and a null side gets the
 * whole inventory (MCreator's LockableTileEntity did; procedures ask with a null side), and the block entity sends its
 * whole tag to clients, which screens read.
 */
export function legacyCapabilities(energy: boolean, tank: boolean, items = true, forward = "", ownUpdates = false): string {
  const Handler = "net.minecraftforge.items.IItemHandler";
  const Lazy = "net.minecraftforge.common.util.LazyOptional";
  return `${items ? `    private final ${Lazy}<? extends ${Handler}>[] handlers = net.minecraftforge.items.wrapper.SidedInvWrapper.create(this, net.minecraft.util.Direction.values());
    private final ${Lazy}<${Handler}> unsidedHandler = ${Lazy}.of(() -> new net.minecraftforge.items.wrapper.InvWrapper(this));

` : ""}    @Override
    public <T> ${Lazy}<T> getCapability(net.minecraftforge.common.capabilities.Capability<T> capability, net.minecraft.util.Direction side) {
${forward}${items ? `        if (!this.remove && capability == net.minecraftforge.items.CapabilityItemHandler.ITEM_HANDLER_CAPABILITY) return side == null ? this.unsidedHandler.cast() : this.handlers[side.ordinal()].cast();
` : ""}${energy ? `        if (!this.remove && capability == ${ENERGY_CAP}) return ${Lazy}.of(() -> this.energyStorage).cast();\n` : ""}${tank ? `        if (!this.remove && capability == ${FLUID_CAP}) return ${Lazy}.of(() -> this.fluidTank).cast();\n` : ""}        return super.getCapability(capability, side);
    }

${items ? `    @Override
    public void setRemoved() {
        super.setRemoved();
        for (${Lazy}<? extends ${Handler}> handler : this.handlers) handler.invalidate();
        this.unsidedHandler.invalidate();
    }

` : ""}${ownUpdates ? "" : `    @Override
    public net.minecraft.network.play.server.SUpdateTileEntityPacket getUpdatePacket() {
        return new net.minecraft.network.play.server.SUpdateTileEntityPacket(this.worldPosition, 0, this.getUpdateTag());
    }

    @Override
    public net.minecraft.nbt.CompoundNBT getUpdateTag() {
        return this.save(new net.minecraft.nbt.CompoundNBT());
    }

`}    @Override
    public void onDataPacket(net.minecraft.network.NetworkManager net, net.minecraft.network.play.server.SUpdateTileEntityPacket packet) {
        this.load(this.getBlockState(), packet.getTag());
    }`;
}

/**
 * Vibrations (Q395): the block entity is a vanilla VibrationSystem and game event listener holder (what the sculk
 * sensor is); EntityBlock.getListener registers it and the block's ticker runs it. The user mirrors the living
 * entity's (`mob/entity.ts`): events from the `<id>_can_listen` tag, radius, the two procedures, with the block's
 * own position as the listener. 1.16.5 has no game events, so it is left out.
 */
function vibrationParts(env: GenEnv, block: ElementContext, cls: string): { interfaces: string; fields: string; members: string; load: string; save: string } | undefined {
  if (block.sensitiveToVibration !== true || env.mc === "1.16.5") return undefined;
  const V = VIBRATION;
  const GE = "net.minecraft.world.level.gameevent.GameEvent";
  const SL = "net.minecraft.server.level.ServerLevel";
  const P = "net.minecraft.core.BlockPos";
  const E = "net.minecraft.world.entity.Entity";
  const self = `${cls}.this`;
  const id = String(block.id);
  const where = `block/${id}`;
  const at = { x: `${self}.getBlockPos().getX()`, y: `${self}.getBlockPos().getY()`, z: `${self}.getBlockPos().getZ()`, world: `${self}.getLevel()`, blockstate: `${self}.getBlockState()` };
  const vib = { ...at, world: "world", entity: "context.sourceEntity()", sourceentity: "context.sourceEntity()", vibrationX: "vibrationPos.getX()", vibrationY: "vibrationPos.getY()", vibrationZ: "vibrationPos.getZ()" } as Record<string, string>;
  const radiusProc = procedureCallById(env, block.vibrationSensitivityRadiusProcedure, at, `${where}: vibrationSensitivityRadiusProcedure`, "number");
  const can = procedureCallById(env, block.canReceiveVibrationCondition, vib, `${where}: canReceiveVibrationCondition`, "logic");
  const received = procedureCall(env, "block", block as unknown as Element, "onReceivedVibration", { ...vib, entity: "source", sourceentity: "source", immediatesourceentity: "projectileOwner", distance: "distance" });
  const events = list<Record<string, unknown>>(block.vibrationalEvents).map((r) => str(r.event)).filter(Boolean);
  const radius = Number.isFinite(Number(block.vibrationSensitivityRadius)) ? Math.round(Number(block.vibrationSensitivityRadius)) : 7;
  const ops = "registries.createSerializationContext(net.minecraft.nbt.NbtOps.INSTANCE)";
  const codec = `${V}.Data.CODEC`;
  const v26 = env.mc === "26.3";
  return {
    interfaces: `net.minecraft.world.level.gameevent.GameEventListener.Provider<${V}.Listener>, ${V}`,
    fields: `    private ${V}.Data vibrationData = new ${V}.Data();
    private final ${V}.Listener vibrationListener = new ${V}.Listener(this);
    private final ${V}.User vibrationUser = new VibrationUser();
`,
    members: `
    @Override
    public ${V}.Data getVibrationData() {
        return this.vibrationData;
    }

    @Override
    public ${V}.User getVibrationUser() {
        return this.vibrationUser;
    }

    @Override
    public ${V}.Listener getListener() {
        return this.vibrationListener;
    }

    private class VibrationUser implements ${V}.User {
        private final net.minecraft.world.level.gameevent.PositionSource positionSource = new net.minecraft.world.level.gameevent.BlockPositionSource(${self}.getBlockPos());

        @Override
        public net.minecraft.world.level.gameevent.PositionSource getPositionSource() {
            return this.positionSource;
        }
${events.length ? `
        @Override
        public net.minecraft.tags.TagKey<${GE}> getListenableEvents() {
            return net.minecraft.tags.TagKey.create(net.minecraft.core.registries.Registries.GAME_EVENT, ${idExpr(env, `${env.modId}:${id}_can_listen`)});
        }
` : ""}
        @Override
        public int getListenerRadius() {
            return ${radiusProc ? `(int) (${radiusProc})` : radius};
        }

        @Override
        public boolean canReceiveVibration(${SL} world, ${P} vibrationPos, net.minecraft.core.Holder<${GE}> event, ${GE}.Context context) {
            return ${can ?? "true"};
        }

        @Override
        public void onReceiveVibration(${SL} world, ${P} vibrationPos, net.minecraft.core.Holder<${GE}> event, ${E} source, ${E} projectileOwner, float distance) {
            ${received ? `${received};` : ""}
        }

        @Override
        public void onDataChanged() {
            ${self}.setChanged();
        }

        @Override
        public boolean requiresAdjacentChunksToBeTicking() {
            return true;
        }
    }
`,
    load: v26
      ? `\n        this.vibrationData = input.read("listener", ${codec}).orElseGet(${V}.Data::new);`
      : `\n        this.vibrationData = ${nbtCode(env.mc).read('"listener"', codec, ops)}.orElseGet(${V}.Data::new);`,
    save: v26
      ? `\n        output.store("listener", ${codec}, this.vibrationData);`
      : `\n        ${nbtCode(env.mc).store('"listener"', codec, "this.vibrationData", ops)}`,
  };
}

function beSource(env: GenEnv, block: ElementContext): JavaSourceFile {
  const legacy = env.mc === "1.16.5";
  const v26 = env.mc === "26.3";
  const pkg = env.project.mod.package;
  const cls = beClass(block as unknown as Element);
  const size = Math.max(1, Number(block.inventorySize) || 1);
  const items = hasItems(block);
  const slots = (key: string) => list<Record<string, unknown>>(block[key]).map((row) => Number(row.slot)).filter((n) => Number.isInteger(n));
  const ins = slots("inventoryInSlotIDs");
  const outs = slots("inventoryOutSlotIDs");
  const has = (ids: number[]) => (ids.length ? ids.map((i) => `index == ${i}`).join(" || ") : "false");
  // Hoppers and pipes also ask the block's insert and extract conditions (Q301), on top of the slot ids.
  const automation = (field: string, ids: number[]) => {
    const condition = procedureCallById(env, block[field], { slot: "index", itemstack: "stack", direction: "side", x: "this.getBlockPos().getX()", y: "this.getBlockPos().getY()", z: "this.getBlockPos().getZ()", world: "this.getLevel()" }, `block/${String(block.id)}: ${field}`, "logic");
    return condition ? `(${has(ids)}) && ${condition}` : has(ids);
  };
  // Q447: the bound GUI's slots with a filter condition also decide what hoppers and pipes may insert there.
  const boundGui = (env.generated.gui ?? []).find((g) => g.id === str(block.guiBoundTo));
  const slotFilters = list<Record<string, unknown>>(boundGui?.components).filter((w) => w.kind === "slot" && str(w.filterCondition)).flatMap((w) => {
    const rule = procedureCallById(env, w.filterCondition, { itemstack: "stack", x: "this.getBlockPos().getX()", y: "this.getBlockPos().getY()", z: "this.getBlockPos().getZ()", world: "this.getLevel()" }, `gui/${String(boundGui?.id)}: filterCondition`, "logic");
    return rule ? [`(index != ${Number(w.id ?? 0)} || ${rule})`] : [];
  });
  const slotRule = slotFilters.length ? ` && ${slotFilters.join(" && ")}` : "";
  const Stack = legacy ? "net.minecraft.item.ItemStack" : "net.minecraft.world.item.ItemStack";
  const NNL = legacy ? "net.minecraft.util.NonNullList" : "net.minecraft.core.NonNullList";
  const Dir = legacy ? "net.minecraft.util.Direction" : "net.minecraft.core.Direction";
  const Player = legacy ? "net.minecraft.entity.player.PlayerEntity" : "net.minecraft.world.entity.player.Player";
  const Helper = legacy ? "net.minecraft.inventory.ItemStackHelper" : "net.minecraft.world.ContainerHelper";
  const maxStack = Number(block.inventoryStackSize) || 64;
  const big = bigSlots(block);
  const storage = storageMembers(env, block) + (big ? bigSlotMembers(env, Stack, NNL) : "");
  const transfer = transfersEnergy(block);
  const node = transfer ? `, ${pkg}.block.entity.EnergyNode` : "";
  // 1.16.5 tile entities tick themselves; later versions tick through the block's ticker (blockInventory).
  const charge = chargesItem(block);
  // Q441: a structure controller checks its structure each tick; a member keeps its link to the controller.
  const role = roleOf(block);
  const controls = role === "controller";
  const carries = carriesItems(block);
  const structure = role === "controller" ? controllerMembers(env, block) : role === "member" ? memberMembers(env, block, hasEnergy(block), hasTank(block)) : "";
  const transferMembers = (transfer ? energyTransferMembers(env, block) : "") + (charge ? chargeMembers(env, block, !transfer) : "") + (legacy && (transfer || charge || controls || carries) ? `
    @Override
    public void tick() {${transfer ? "\n        transferEnergy();" : ""}${charge ? "\n        chargeItem();" : ""}${controls ? "\n        structureTick();" : ""}${carries ? "\n        carry();" : ""}
    }
` : "");
  const saving = storageSaving(env, block);
  if (role) {
    const roleSaving = structureSaving(env, role);
    saving.load += roleSaving.load;
    saving.save += roleSaving.save;
  }
  const part = role ? `${pkg}.procedures.StructurePart` : "";
  const saved = big ? "savedItems()" : "this.items";
  if (big) {
    saving.load = `\n        readCounts(${legacy ? 'tag.getIntArray("counts")' : v26 ? 'input.getIntArray("counts").orElse(new int[0])' : nbtCode(env.mc).ints('"counts"')});${saving.load}`;
    saving.save = `\n        ${v26 ? "output" : "tag"}.putIntArray("counts", counts());${saving.save}`;
  }
  const carrier = carries ? carrierMembers(env, block, (key) => (legacy ? `tag.getIntArray("${key}")` : v26 ? `input.getIntArray("${key}").orElse(new int[0])` : nbtCode(env.mc).ints(`"${key}"`))) : undefined;
  if (carrier) {
    saving.load += carrier.load;
    saving.save += carrier.save;
  }
  const vibration = vibrationParts(env, block, cls);
  if (vibration) {
    saving.load += vibration.load;
    saving.save += vibration.save;
  }
  const sign = signEntity(env, block);
  if (sign) {
    saving.load += sign.load;
    saving.save += sign.save;
  }
  let head: string;
  let nbt: string;
  if (legacy) {
    const interfaces = [items ? "net.minecraft.inventory.ISidedInventory" : "", transfer || charge || controls || carries ? "net.minecraft.tileentity.ITickableTileEntity" : "", transfer ? `${pkg}.block.entity.EnergyNode` : "", sign?.interface ?? "", part, carries ? carrierHolder(env) : ""].filter(Boolean);
    head = `public class ${cls} extends net.minecraft.tileentity.TileEntity${interfaces.length ? ` implements ${interfaces.join(", ")}` : ""} {
${items ? `    private ${NNL}<${Stack}> items = ${NNL}.withSize(${size}, ${Stack}.EMPTY);
` : ""}${storage}
    public ${cls}() {
        super(${typeExpr(env, block as unknown as Element)});
    }`;
    nbt = `    @Override
    public void load(net.minecraft.block.BlockState state, net.minecraft.nbt.CompoundNBT tag) {
        super.load(state, tag);${carrier?.before ?? ""}${items ? `
        this.items = ${NNL}.withSize(${size}, ${Stack}.EMPTY);
        ${Helper}.loadAllItems(tag, this.items);` : ""}${saving.load}
    }

    @Override
    public net.minecraft.nbt.CompoundNBT save(net.minecraft.nbt.CompoundNBT tag) {
        super.save(tag);${items ? `
        ${Helper}.saveAllItems(tag, ${saved});` : ""}${saving.save}
        return tag;
    }

${legacyCapabilities(hasEnergy(block), hasTank(block), items, role === "member" ? legacyStructureForward() : "", carries)}`;
  } else {
    head = `public class ${cls} extends net.minecraft.world.level.block.entity.BlockEntity implements ${items ? "net.minecraft.world.WorldlyContainer, " : ""}${pkg}.procedures.BlockDataHolder${node}${vibration ? `, ${vibration.interfaces}` : ""}${sign ? `, ${sign.interface}` : ""}${part ? `, ${part}` : ""}${carries ? `, ${carrierHolder(env)}` : ""} {
${items ? `    private ${NNL}<${Stack}> items = ${NNL}.withSize(${size}, ${Stack}.EMPTY);
` : ""}    private net.minecraft.nbt.CompoundTag data = new net.minecraft.nbt.CompoundTag();
${vibration?.fields ?? ""}${storage}
    public ${cls}(net.minecraft.core.BlockPos pos, net.minecraft.world.level.block.state.BlockState state) {
        super(${typeExpr(env, block as unknown as Element)}, pos, state);
    }`;
    nbt = v26
      ? `    @Override
    protected void loadAdditional(net.minecraft.world.level.storage.ValueInput input) {
        super.loadAdditional(input);${carrier?.before ?? ""}${items ? `
        this.items = ${NNL}.withSize(${size}, ${Stack}.EMPTY);
        ${Helper}.loadAllItems(input, this.items);` : ""}
        this.data = input.read(DATA_KEY, net.minecraft.nbt.CompoundTag.CODEC).orElseGet(${carrier ? '() -> input.getIntArray("transportSent").isPresent() ? this.data : new net.minecraft.nbt.CompoundTag()' : "net.minecraft.nbt.CompoundTag::new"});${saving.load}
    }

    @Override
    protected void saveAdditional(net.minecraft.world.level.storage.ValueOutput output) {
        super.saveAdditional(output);${items ? `
        ${Helper}.saveAllItems(output, ${saved});` : ""}
        output.store(DATA_KEY, net.minecraft.nbt.CompoundTag.CODEC, this.data);${saving.save}
    }`
      : `    @Override
    protected void loadAdditional(net.minecraft.nbt.CompoundTag tag, net.minecraft.core.HolderLookup.Provider registries) {
        super.loadAdditional(tag, registries);${carrier?.before ?? ""}${items ? `
        this.items = ${NNL}.withSize(${size}, ${Stack}.EMPTY);
        ${Helper}.loadAllItems(tag, this.items, registries);` : ""}
        ${carrier ? 'if (tag.contains(DATA_KEY) || !tag.contains("transportSent")) ' : ""}this.data = ${nbtCode(env.mc).compound("DATA_KEY")}.copy();${saving.load}
    }

    @Override
    protected void saveAdditional(net.minecraft.nbt.CompoundTag tag, net.minecraft.core.HolderLookup.Provider registries) {
        super.saveAdditional(tag, registries);${items ? `
        ${Helper}.saveAllItems(tag, ${saved}, registries);` : ""}
        tag.put(DATA_KEY, this.data.copy());${saving.save}
    }`;
  }
  const stillValid = legacy
    ? `this.level != null && this.level.getBlockEntity(this.worldPosition) == this && player.distanceToSqr(this.worldPosition.getX() + 0.5D, this.worldPosition.getY() + 0.5D, this.worldPosition.getZ() + 0.5D) <= 64.0D`
    : "net.minecraft.world.Container.stillValidBlockEntity(this, player)";
  // 1.21.5+ block entities drop their container when removed; keeping the items means emptying it first.
  // A broken structure controller unlinks its members (Q441; 1.16.5 and 1.21.1 do both in the block's onRemove).
  const byBlock = legacy || env.mc === "1.21.1";
  const clears = items && !byBlock && block.inventoryDropWhenDestroyed !== true;
  const unlinks = controls && !byBlock;
  const keep = clears || unlinks
    ? `
    @Override
    public void preRemoveSideEffects(net.minecraft.core.BlockPos pos, net.minecraft.world.level.block.state.BlockState state) {${unlinks ? "\n        structureRemoved();" : ""}${clears ? "\n        this.items.clear();" : ""}
        super.preRemoveSideEffects(pos, state);
    }
` : "";
  // Later versions send the whole tag to watching clients (1.16.5 does by itself), so screens read the block data.
  const updates = `
    @Override
    public net.minecraft.network.protocol.Packet<net.minecraft.network.protocol.game.ClientGamePacketListener> getUpdatePacket() {
        return net.minecraft.network.protocol.game.ClientboundBlockEntityDataPacket.create(this);
    }

    @Override
    public net.minecraft.nbt.CompoundTag getUpdateTag(net.minecraft.core.HolderLookup.Provider registries) {
        return this.saveWithoutMetadata(registries);
    }
`;
  const modernData = legacy ? "" : `
    private static final String DATA_KEY = "mcedge_data";

    @Override
    public net.minecraft.nbt.CompoundTag blockData() {
        return this.data;
    }
${carries ? "" : updates}`;
  const code = `package ${pkg}.block.entity;

/** Generated by MCEdge: inventory of block "${block.id}". */
${head}
${modernData}${javaBlockEntityAnimation(env, block as unknown as Element)}
${nbt}

${items ? `    @Override
    public int getContainerSize() {
        return this.items.size();
    }

    @Override
    public boolean isEmpty() {
        for (${Stack} stack : this.items) if (!stack.isEmpty()) return false;
        return true;
    }

    @Override
    public ${Stack} getItem(int index) {
        return this.items.get(index);
    }

    @Override
    public ${Stack} removeItem(int index, int count) {
        ${Stack} stack = ${Helper}.removeItem(this.items, index, ${big ? "Math.min(count, this.items.get(index).getMaxStackSize())" : "count"});
        if (!stack.isEmpty()) this.setChanged();
        return stack;
    }

    @Override
    public ${Stack} removeItemNoUpdate(int index) {
        return ${Helper}.takeItem(this.items, index);
    }

    @Override
    public void setItem(int index, ${Stack} stack) {
        this.items.set(index, stack);
        if (stack.getCount() > this.getMaxStackSize()) stack.setCount(this.getMaxStackSize());
        this.setChanged();
    }

    @Override
    public int getMaxStackSize() {
        return ${maxStack};
    }
${big && !legacy ? `
    @Override
    public int getMaxStackSize(${Stack} stack) {
        return this.limit(stack);
    }
` : ""}
    @Override
    public boolean stillValid(${Player} player) {
        return ${stillValid};
    }

    @Override
    public void clearContent() {
        this.items.clear();
    }

    @Override
    public int[] getSlotsForFace(${Dir} side) {
        int[] slots = new int[this.items.size()];
        for (int i = 0; i < slots.length; i++) slots[i] = i;
        return slots;
    }

    @Override
    public boolean canPlaceItemThroughFace(int index, ${Stack} stack, ${Dir} side) {
        return ${carries ? "this.carrier.takes(this, this.getBlockState(), index, side)" : slotRule ? `(${automation("inventoryAutomationPlaceCondition", ins)})${slotRule}` : automation("inventoryAutomationPlaceCondition", ins)};
    }

    @Override
    public boolean canTakeItemThroughFace(int index, ${Stack} stack, ${Dir} side) {
        return ${automation("inventoryAutomationTakeCondition", outs)};
    }
` : ""}
${keep}${transferMembers}${displayMembers(env, block)}${vibration?.members ?? ""}${sign?.member ?? ""}${structure}${carrier?.members ?? ""}}
`;
  return { path: `${pkg.replaceAll(".", "/")}/block/entity/${cls}.java`, code };
}

/** Block entity classes and their <Mod>BlockEntities registry. */
export function blockEntityRuntime(env: GenEnv, blocks: ElementContext[]): { sources: JavaSourceFile[]; init: string[] } {
  const withInventory = blocks.filter((b) => b.hasInventory === true);
  if (!withInventory.length) return { sources: [], init: [] };
  const pkg = env.project.mod.package;
  const cls = `${modClassName(env)}BlockEntities`;
  const be = (b: ElementContext) => `${pkg}.block.entity.${beClass(b as unknown as Element)}`;
  const block = (b: ElementContext) => blockExpr(env, String(b.id));
  const C = (b: ElementContext) => String(b.id).toUpperCase();
  let fields: string;
  let init: string;
  if (env.mc === "1.16.5") {
    const T = "net.minecraft.tileentity.TileEntityType";
    fields = `    public static final net.minecraftforge.registries.DeferredRegister<${T}<?>> REGISTRY = net.minecraftforge.registries.DeferredRegister.create(net.minecraftforge.registries.ForgeRegistries.TILE_ENTITIES, ${jstr(env.modId)});
${withInventory.map((b) => `    public static final net.minecraftforge.fml.RegistryObject<${T}<${be(b)}>> ${C(b)} = REGISTRY.register(${jstr(String(b.id))}, () -> ${T}.Builder.of(${be(b)}::new, ${block(b)}).build(null));`).join("\n")}`;
    init = `${owner(env)}.REGISTRY.register(modBus);`;
  } else if (env.loader === "neoforge") {
    const T = "net.minecraft.world.level.block.entity.BlockEntityType";
    fields = `    public static final net.neoforged.neoforge.registries.DeferredRegister<${T}<?>> REGISTRY = net.neoforged.neoforge.registries.DeferredRegister.create(net.minecraft.core.registries.Registries.BLOCK_ENTITY_TYPE, ${jstr(env.modId)});
${withInventory.map((b) => `    public static final net.neoforged.neoforge.registries.DeferredHolder<${T}<?>, ${T}<${be(b)}>> ${C(b)} = REGISTRY.register(${jstr(String(b.id))}, () -> ${env.mc === "1.21.1" ? `${T}.Builder.of(${be(b)}::new, ${block(b)}).build(null)` : `new ${T}<>(${be(b)}::new, ${block(b)})`});`).join("\n")}`;
    init = `${owner(env)}.REGISTRY.register(modBus);`;
  } else {
    const T = "net.minecraft.world.level.block.entity.BlockEntityType";
    fields = `${withInventory.map((b) => `    public static final ${T}<${be(b)}> ${C(b)} = net.minecraft.core.Registry.register(net.minecraft.core.registries.BuiltInRegistries.BLOCK_ENTITY_TYPE, ${idExpr(env, `${env.modId}:${b.id}`)}, net.fabricmc.fabric.api.object.builder.v1.block.entity.FabricBlockEntityTypeBuilder.create(${be(b)}::new, ${block(b)}).build());`).join("\n")}

    /** Loads the class, which registers the block entity types. */
    public static void init() {}`;
    init = `${owner(env)}.init();`;
  }
  const code = `package ${pkg}.init;

/** Generated by MCEdge: block entity types of the mod's blocks with inventories. */
public final class ${cls} {
    private ${cls}() {}

${fields}
}
`;
  return {
    sources: [...withInventory.map((b) => beSource(env, b)), ...(withInventory.some(transfersEnergy) ? [energyNodeSource(pkg)] : []), ...(env.mc === "1.16.5" ? [] : [blockDataHolderSource(pkg)]),
      ...(withInventory.some((b) => roleOf(b)) ? [structurePartSource(env)] : []), ...(withInventory.some(carriesItems) ? [itemPathSource(env)] : []), ...(withInventory.some((b) => roleOf(b) === "controller") ? [structuresSource(env)] : []),
      { path: `${pkg.replaceAll(".", "/")}/init/${cls}.java`, code }],
    init: [init, ...storageInit(env, withInventory)],
  };
}

/** Registers items (NeoForge), energy and tanks with the engine's API so pipes and other mods reach them.
 *  Fabric's item lookup already falls back to the block entity's WorldlyContainer; 1.16.5 answers in getCapability. */
function storageInit(env: GenEnv, blocks: ElementContext[]): string[] {
  const constant = (b: ElementContext) => `${owner(env)}.${String(b.id).toUpperCase()}`;
  if (env.mc === "1.16.5") return [];
  // Q441: structure members forward their storages to the controller (on Fabric they also answer for their own).
  const members = blocks.filter((b) => roleOf(b) === "member");
  const forwards = memberStorageInit(env, members, constant);
  if (env.loader === "fabric") {
    const own = (b: ElementContext) => roleOf(b) !== "member";
    return [
      ...forwards,
      ...blocks.filter(hasEnergy).filter(own).map((b) => `team.reborn.energy.api.EnergyStorage.SIDED.registerForBlockEntity((entity, side) -> entity.energyStorage(), ${constant(b)});`),
      ...blocks.filter(hasTank).filter(own).map((b) => `net.fabricmc.fabric.api.transfer.v1.fluid.FluidStorage.SIDED.registerForBlockEntity((entity, side) -> entity.fluidTank(), ${constant(b)});`),
    ];
  }
  const Caps = "net.neoforged.neoforge.capabilities.Capabilities";
  const energy = `${Caps}.${env.mc === "26.3" ? "Energy" : "EnergyStorage"}.BLOCK`;
  const fluid = `${Caps}.${env.mc === "26.3" ? "Fluid" : "FluidHandler"}.BLOCK`;
  // A side gets the block's face rules (getSlotsForFace, can...ThroughFace); no side gets the whole inventory, as on 1.16.5.
  const items = env.mc === "26.3"
    ? `${Caps}.Item.BLOCK, %s, (entity, side) -> side == null ? net.neoforged.neoforge.transfer.item.VanillaContainerWrapper.of(entity) : new net.neoforged.neoforge.transfer.item.WorldlyContainerWrapper(entity, side)`
    : `${Caps}.ItemHandler.BLOCK, %s, (entity, side) -> side == null ? new net.neoforged.neoforge.items.wrapper.InvWrapper(entity) : new net.neoforged.neoforge.items.wrapper.SidedInvWrapper(entity, side)`;
  const lines = [
    ...forwards,
    ...blocks.filter(hasItems).map((b) => `event.registerBlockEntity(${items.replace("%s", `${constant(b)}.get()`)});`),
    ...blocks.filter(hasEnergy).map((b) => `event.registerBlockEntity(${energy}, ${constant(b)}.get(), (entity, side) -> entity.energyStorage());`),
    ...blocks.filter(hasTank).map((b) => `event.registerBlockEntity(${fluid}, ${constant(b)}.get(), (entity, side) -> entity.fluidTank());`),
  ];
  return lines.length ? [`modBus.addListener(net.neoforged.neoforge.capabilities.RegisterCapabilitiesEvent.class, event -> {\n${lines.join("\n")}\n});`] : [];
}
