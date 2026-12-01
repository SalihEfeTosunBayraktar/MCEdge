import type { Element } from "../../elements/model.ts";
import { idExpr, itemExpr, jfloat, list, qualify, str } from "../java.ts";
import type { GenEnv } from "../typeModule.ts";
import { names } from "./entity.ts";

/**
 * Vehicle parts of a living entity (Q369): several seats, fuel and plane flight. The server moves the vehicle from the
 * driver's keys (the first passenger), like the other ridable mobs.
 */

/** A mob that is a vehicle: not a monster, no goals of its own, never despawns. */
export const isVehicle = (e: Element) => e.ridable === true && e.vehicle === true;
export const isPlane = (e: Element) => isVehicle(e) && e.flight === true;

interface Seat { x: number; y: number; z: number }
export const seats = (e: Element): Seat[] => (e.ridable === true ? list<Record<string, unknown>>(e.seats) : [])
  .map((r) => ({ x: Number(r.x) || 0, y: Number(r.y) || 0, z: Number(r.z) || 0 }));

interface Fuel { item: string; seconds: number }
export const fuels = (e: Element): Fuel[] => (isVehicle(e) ? list<Record<string, unknown>>(e.fuel) : [])
  .map((r) => ({ item: str(r.item), seconds: Math.max(1, Math.round(Number(r.seconds) || 0)) })).filter((r) => r.item);

/** Java condition: `stack` is the item or has the item tag ("#ns:tag"). */
export function itemTest(env: GenEnv, ref: string): string {
  if (!ref.startsWith("#")) return `stack.getItem() == ${itemExpr(env, ref)}`;
  const id = idExpr(env, qualify(env, ref).slice(1));
  return env.mc === "1.16.5"
    ? `stack.getItem().is(net.minecraft.tags.ItemTags.createOptional(${id}))`
    : `stack.is(net.minecraft.tags.TagKey.create(net.minecraft.core.registries.Registries.ITEM, ${id}))`;
}

/**
 * Java expression for the driver, the passenger that got in first. 1.16.5 puts every player that gets in at the start of
 * the list, later versions at its end.
 */
export const driver = (env: GenEnv, e: Element) =>
  `this.getPassengers().isEmpty() ? null : this.getPassengers().get(${env.mc === "1.16.5" && seats(e).length > 1 ? "this.getPassengers().size() - 1" : "0"})`;

/** The seats of a mob: how many passengers fit and where each sits (blocks: right, up and forward of its feet). */
export function seatMembers(env: GenEnv, e: Element): { fields: string[]; members: string[] } {
  const rows = seats(e);
  if (!rows.length) return { fields: [], members: [] };
  const n = names(env);
  const legacy = env.mc === "1.16.5";
  // A mob's own +x is its left side.
  const fields = [`    /** Seat of each passenger, the driver first: left, up and forward of the feet, in blocks. */
    private static final ${n.vec}[] SEATS = {${rows.map((s) => `new ${n.vec}(${-s.x}, ${s.y}, ${s.z})`).join(", ")}};`];
  const members = [`    @Override
    protected boolean canAddPassenger(${n.entity} passenger) {
        return this.getPassengers().size() < SEATS.length;
    }`, legacy
    ? `    @Override
    public void positionRider(${n.entity} passenger) {
        if (!this.getPassengers().contains(passenger)) return;
        // 1.16.5 puts every player that gets in at the start of the list: the first one in is the last.
        int seat = this.getPassengers().size() - 1 - this.getPassengers().indexOf(passenger);
        if (seat >= SEATS.length) return;
        ${n.vec} offset = SEATS[seat].yRot(-this.yRot * ((float) Math.PI / 180.0F));
        passenger.setPos(this.getX() + offset.x, this.getY() + offset.y + passenger.getMyRidingOffset(), this.getZ() + offset.z);
    }`
    : `    @Override
    protected ${n.vec} getPassengerAttachmentPoint(${n.entity} entity, net.minecraft.world.entity.EntityDimensions dimensions, float scale) {
        int seat = this.getPassengers().indexOf(entity);
        if (seat < 0 || seat >= SEATS.length) return super.getPassengerAttachmentPoint(entity, dimensions, scale);
        return SEATS[seat].scale(scale).yRot(-this.getYRot() * ((float) Math.PI / 180.0F));
    }`];
  return { fields, members };
}

/** Fuel: burnt a tick at a time, taken from the mob's inventory or loaded by right-clicking with it. */
export function fuelMembers(env: GenEnv, e: Element, hasInventory: boolean): { fields: string[]; members: string[] } {
  const rows = fuels(e);
  if (!rows.length) return { fields: [], members: [] };
  const n = names(env);
  const S = `${n.item}.ItemStack`;
  return {
    fields: ["    /** Ticks of driving the fuel burnt so far still gives. */\n    private int rideFuel;"],
    members: [`    /** Ticks of driving one of these gives; 0 when it is no fuel. */
    private static int fuelTicks(${S} stack) {
${rows.map((r) => `        if (${itemTest(env, r.item)}) return ${r.seconds * 20};`).join("\n")}
        return 0;
    }`, `    /** Uses a tick of fuel; false when there is none left. */
    private boolean burnFuel() {
        if (this.rideFuel <= 0) {${hasInventory ? `
            for (${S} stack : this.inventory.items) {
                int ticks = stack.isEmpty() ? 0 : fuelTicks(stack);
                if (ticks <= 0) continue;
                stack.shrink(1);
                this.inventory.setChanged();
                this.rideFuel = ticks;
                break;
            }` : ""}
            if (this.rideFuel <= 0) return false;
        }
        this.rideFuel--;
        return true;
    }`],
  };
}

/** mobInteract: a right-click with fuel loads it when the mob has no inventory to keep it in. */
export function fuelClick(env: GenEnv, e: Element): string {
  const level = env.mc === "1.16.5" ? "this.level" : "this.level()";
  const free = env.mc === "1.16.5" ? "player.abilities.instabuild" : "player.hasInfiniteMaterials()";
  return `if (fuelTicks(itemstack) > 0) {
    if (!${level}.isClientSide()) {
        this.rideFuel += fuelTicks(itemstack);
        if (!${free}) itemstack.shrink(1);
    }
    return result;
}`;
}

/** Ticks a plane needs from standing to full speed, and from full speed to standing when braking. */
const SPEED_UP_TICKS = 60;
const BRAKE_TICKS = 40;

/** Plane flight: the throttle builds up speed, the wings carry above the stall speed, the driver's look steers. */
export function planeMembers(env: GenEnv, e: Element): { fields: string[]; members: string[] } {
  const n = names(env);
  const legacy = env.mc === "1.16.5";
  const max = (Number(e.flightSpeed) || 20) / 20;
  const stall = Math.min((Number(e.stallSpeed) || 8) / 20, max);
  const M = legacy ? "net.minecraft.util.math.MathHelper" : "net.minecraft.util.Mth";
  const mover = legacy ? "net.minecraft.entity.MoverType" : "net.minecraft.world.entity.MoverType";
  const yaw = legacy ? "this.yRot" : "this.getYRot()";
  const ground = legacy ? "this.onGround" : "this.onGround()";
  const burn = fuels(e).length ? " && this.burnFuel()" : "";
  return {
    fields: ["    /** Speed along the nose, in blocks a tick. */\n    private double planeSpeed;"],
    members: [`    /** One tick of plane flight; \`throttle\` is 1 for forward, -1 for backward. */
    private void fly(${n.entity} driver, float throttle) {
        if (throttle > 0.0F${burn}) this.planeSpeed += ${max / SPEED_UP_TICKS};
        else if (throttle < 0.0F) this.planeSpeed -= ${max / BRAKE_TICKS};
        else this.planeSpeed *= ${ground} ? 0.95 : 0.995;
        float pitch = ${ground} ? 0.0F : 20.0F;
        if (driver != null) {
            float turn = ${M}.clamp(${M}.wrapDegrees(driver.${legacy ? "yRot" : "getYRot()"} - ${yaw}), -4.0F, 4.0F);
            ${legacy ? "this.yRot += turn;" : "this.setYRot(this.getYRot() + turn);"}
            pitch = ${M}.clamp(driver.${legacy ? "xRot" : "getXRot()"}, -45.0F, 45.0F);
        }
        ${legacy ? "this.xRot = pitch;" : "this.setXRot(pitch);"}
        this.yBodyRot = ${yaw};
        this.yHeadRot = ${yaw};
        ${n.vec} nose = ${n.vec}.directionFromRotation(pitch, ${yaw});
        // In the air climbing costs speed and diving gives it back.
        this.planeSpeed = Math.max(0.0, Math.min(${max * 1.5}, this.planeSpeed - (${ground} ? 0.0 : nose.y * 0.01)));
        double lift = Math.min(1.0, this.planeSpeed / ${stall});
        double rise = nose.y * this.planeSpeed;
        // Below the stall speed the wings carry only a part: the plane sinks, on the ground it rolls.
        if (lift < 1.0) rise = ${ground} ? -0.08 : Math.max(-3.0, Math.min(rise, this.getDeltaMovement().y - 0.08 * (1.0 - lift)));
        else this.fallDistance = 0.0F;
        this.setDeltaMovement(nose.x * this.planeSpeed, rise, nose.z * this.planeSpeed);
        this.move(${mover}.SELF, this.getDeltaMovement());
        if (this.horizontalCollision) this.planeSpeed *= 0.3;
        if (this.isInWater()) this.planeSpeed *= 0.8;
    }`],
  };
}
