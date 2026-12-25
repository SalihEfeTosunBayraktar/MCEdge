import type { Element } from "../../elements/model.ts";
import { idExpr, itemExpr, jfloat, list, qualify, str } from "../java.ts";
import { modClassName } from "../registries.ts";
import type { GenEnv } from "../typeModule.ts";
import { blocksPerSecond } from "../../elements/speed.ts";
import { names, soundExpr as soundEventExpr } from "./entity.ts";

/**
 * Vehicle parts of a living entity (Q369): several seats, fuel and plane flight. The server moves the vehicle from the
 * driver's keys, like the other ridable mobs.
 *
 * Q406: seats are slots (each rider keeps its seat until it gets out, a click boards the seat nearest to the clicked
 * point, forced riding past the last seat is refused), only a player in the driver's seat steers a vehicle, riders get
 * out beside their seat, and a vehicle can have a hull: solid, clickable boxes along the model (NeoForge and Forge part
 * entities, on Fabric MCEdge's own boxes added to the level's entity queries by two mixins) that stop it at walls.
 * The shared code (seat and hull interfaces, the hull box entity, the procedure blocks' entry points) is
 * <Mod>Vehicles (src/generator/vehicles.ts).
 */

/** A mob that is a vehicle: not a monster, no goals of its own, never despawns. */
export const isVehicle = (e: Element) => e.ridable === true && e.vehicle === true;
export const isPlane = (e: Element) => isVehicle(e) && movementOf(e) === "plane";
/** Q484: flies without wings: jump rises, sneak sinks, without a key it stays where it is. */
export const isHover = (e: Element) => isVehicle(e) && movementOf(e) === "hover";

const EXITS = ["auto", "left", "right", "front", "back"];
interface Seat { x: number; y: number; z: number; exit: number }
export const seats = (e: Element): Seat[] => (e.ridable === true ? list<Record<string, unknown>>(e.seats) : [])
  .map((r) => ({ x: Number(r.x) || 0, y: Number(r.y) || 0, z: Number(r.z) || 0, exit: Math.max(0, EXITS.indexOf(str(r.exit))) }));

/** A mob that keeps seat slots and answers the seat procedure blocks: one with seats, or any vehicle. */
export const isSeated = (e: Element) => seats(e).length > 0 || isVehicle(e);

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

/** The helper class shared by the mod's vehicles. */
export const vehiclesClass = (env: GenEnv) => `${env.project.mod.package}.entity.${modClassName(env)}Vehicles`;

/** A hull box: left, up (its bottom) and forward of the feet to its centre, its square width and height, in blocks. */
export interface HullBox { left: number; up: number; forward: number; width: number; height: number }

/** The hull boxes of a vehicle beside its hitbox: the box list, else boxes of the hitbox's size along the hull length. */
export function hullBoxes(e: Element): HullBox[] {
  if (!isVehicle(e)) return [];
  const rows = list<Record<string, unknown>>(e.hullBoxes);
  if (rows.length) {
    return rows.map((r) => ({ left: -(Number(r.x) || 0), up: Number(r.y) || 0, forward: Number(r.z) || 0, width: Math.max(0.1, Number(r.width) || 1), height: Math.max(0.1, Number(r.height) || 1) }));
  }
  const width = Number(e.modelWidth) || 0.6;
  const height = Number(e.modelHeight) || 1.8;
  const half = (Number(e.modelLength) || 0) / 2;
  const out: HullBox[] = [];
  // Boxes of the hitbox's width each side, the last one ending at the hull's end.
  for (let k = 1; k * width - width / 2 < half - 0.01; k++) {
    const forward = Math.min(k * width, half - width / 2);
    out.push({ left: 0, up: 0, forward, width, height }, { left: 0, up: 0, forward: -forward, width, height });
  }
  return out;
}

/** How far the hull and seats reach from the feet, sideways, to the front and to the back; and the top of the hull. */
function reach(e: Element) {
  const half = (Number(e.modelWidth) || 0.6) / 2;
  let side = half, front = half, back = half, top = Number(e.modelHeight) || 1.8;
  for (const b of hullBoxes(e)) {
    side = Math.max(side, Math.abs(b.left) + b.width / 2);
    front = Math.max(front, b.forward + b.width / 2);
    back = Math.max(back, -b.forward + b.width / 2);
    top = Math.max(top, b.up + b.height);
  }
  for (const s of seats(e)) {
    side = Math.max(side, Math.abs(s.x));
    front = Math.max(front, s.z);
    back = Math.max(back, -s.z);
  }
  return { side, front, back, top, radius: Math.max(...hullBoxes(e).map((b) => Math.hypot(b.left, b.forward) + b.width * 0.75), ...seats(e).map((s) => Math.hypot(s.x, s.z) + 0.5), half * 1.5) };
}

/** Java names and expressions that differ between 1.16.5 and 1.21.5+. */
function J(env: GenEnv) {
  const legacy = env.mc === "1.16.5";
  return {
    legacy,
    v26: env.mc === "26.3",
    n: names(env),
    client: legacy ? "this.level.isClientSide" : "this.level().isClientSide()",
    yaw: (x = "this") => (legacy ? `${x}.yRot` : `${x}.getYRot()`),
    setYaw: (v: string, x = "this") => (legacy ? `${x}.yRot = ${v};` : `${x}.setYRot(${v});`),
    box: legacy ? "net.minecraft.util.math.AxisAlignedBB" : "net.minecraft.world.phys.AABB",
    pose: legacy ? "net.minecraft.entity.Pose" : "net.minecraft.world.entity.Pose",
    eye: (x: string) => (legacy ? `${x}.getEyePosition(1.0F)` : `${x}.getEyePosition()`),
    mover: legacy ? "net.minecraft.entity.MoverType" : "net.minecraft.world.entity.MoverType",
    step: legacy ? "this.maxUpStep" : "this.maxUpStep()",
  };
}

/** Java expression for the driver: the seat-0 rider of a seated mob (a player for a vehicle), else the first passenger. */
export const driver = (env: GenEnv, e: Element) => isSeated(e)
  ? "this.mcedgeDriver()"
  : `this.getPassengers().isEmpty() ? null : this.getPassengers().get(0)`;

export interface SeatParts { fields: string[]; members: string[]; defines: string[]; save: string[]; load: string[] }

/**
 * The seats of a mob: how many passengers fit, where each sits (blocks: right, up and forward of its feet) and gets
 * out, and which rider sits where. Every rider keeps its seat until it gets out (riders behind do not move up); the
 * server decides and sends the seats to clients as "entityId:seat,...".
 */
export function seatMembers(env: GenEnv, e: Element, cls: string): SeatParts {
  const out: SeatParts = { fields: [], members: [], defines: [], save: [], load: [] };
  if (!isSeated(e)) return out;
  const j = J(env);
  const n = j.n;
  const rows = seats(e);
  const vehicle = isVehicle(e);
  const driverOf = (rider: string) => (vehicle ? `${rider} instanceof ${n.player} ? ${rider} : null` : rider);
  out.members.push(`    @Override
    public boolean mcedgeHidesRiders() {
        return ${vehicle && e.hideRidersInFirstPerson === true};
    }`);
  if (!rows.length) {
    // A vehicle without a seat list carries one rider at the default place; only a player drives it.
    out.members.push(`    @Override
    public ${n.entity} mcedgeDriver() {
        ${n.entity} rider = this.getPassengers().isEmpty() ? null : this.getPassengers().get(0);
        return ${driverOf("rider")};
    }`, `    @Override
    public int mcedgeSeatOf(${n.entity} rider) {
        return this.getPassengers().indexOf(rider) == 0 ? 0 : -1;
    }`, `    @Override
    public boolean mcedgeHasFreeSeat() {
        return this.getPassengers().isEmpty();
    }`, `    @Override
    public boolean mcedgeBoard(${n.entity} rider, int seat) {
        return !${j.client} && seat <= 0 && rider.getVehicle() != this && rider.startRiding(this);
    }`, `    @Override
    public void mcedgeSwitchSeat(${n.entity} rider) {
    }`);
    return out;
  }
  const r = reach(e);
  const V = n.vec;
  const DATA = j.legacy
    ? `net.minecraft.network.datasync.DataParameter<String> DATA_MCEDGE_SEATS = net.minecraft.network.datasync.EntityDataManager.defineId(${cls}.class, net.minecraft.network.datasync.DataSerializers.STRING)`
    : `net.minecraft.network.syncher.EntityDataAccessor<String> DATA_MCEDGE_SEATS = net.minecraft.network.syncher.SynchedEntityData.defineId(${cls}.class, net.minecraft.network.syncher.EntityDataSerializers.STRING)`;
  // A mob's own +x is its left side.
  out.fields.push(`    /** Seat of each passenger, the driver first: left, up and forward of the feet, in blocks. */
    private static final ${V}[] SEATS = {${rows.map((s) => `new ${V}(${-s.x}, ${s.y}, ${s.z})`).join(", ")}};
    /** Where the rider of each seat gets out: 0 on the seat's side, 1 left, 2 right, 3 in front, 4 behind. */
    private static final int[] SEAT_EXITS = {${rows.map((s) => s.exit).join(", ")}};
    /** Seats of the riders, "entityId:seat,..." (entity ids are the same on both sides). */
    private static final ${DATA};
    /** The seat of each rider by entity id: the server decides, clients read DATA_MCEDGE_SEATS. */
    private final java.util.Map<Integer, Integer> mcedgeSeats = new java.util.HashMap<>();
    private String mcedgeSeatsRead = "";
    /** The seat the next rider takes (a click or a procedure chose it), and the seats a loaded vehicle's riders had. */
    private int mcedgePendingSeat = -1;
    private int[] mcedgeLoadedSeats = new int[0];
    /** The rider that just got off and its seat: where it stands is asked for after it has left. */
    private int mcedgeLeftId = -1;
    private int mcedgeLeftSeat = -1;
    /** The point of the vehicle the last right click hit. */
    private ${V} mcedgeClickPoint;`);
  out.defines.push(j.legacy ? `this.entityData.define(DATA_MCEDGE_SEATS, "");` : `builder.define(DATA_MCEDGE_SEATS, "");`);
  // The seat of each passenger in the order the passengers are saved (and loaded again).
  out.save.push(`tag.putIntArray("McedgeSeats", this.getPassengers().stream().mapToInt(this::mcedgeSeatOf).toArray());`);
  out.load.push(j.legacy ? 'this.mcedgeLoadedSeats = tag.getIntArray("McedgeSeats");' : 'this.mcedgeLoadedSeats = tag.getIntArray("McedgeSeats")' + (env.mc === "1.21.1" ? ";" : ".orElse(new int[0]);"));
  const rad = `-${j.yaw()} * ((float) Math.PI / 180.0F)`;
  const reach2 = Math.round((r.radius + 2) ** 2 * 100) / 100;
  out.members.push(`    /** The seat a rider sits in (0 is the driver's), -1 for none. */
    @Override
    public int mcedgeSeatOf(${n.entity} rider) {
        if (${j.client}) {
            String text = this.entityData.get(DATA_MCEDGE_SEATS);
            if (!text.equals(this.mcedgeSeatsRead)) {
                this.mcedgeSeatsRead = text;
                this.mcedgeSeats.clear();
                for (String pair : text.split(",")) {
                    int colon = pair.indexOf(':');
                    if (colon > 0) this.mcedgeSeats.put(Integer.parseInt(pair.substring(0, colon)), Integer.parseInt(pair.substring(colon + 1)));
                }
            }
        }
        Integer seat = this.mcedgeSeats.get(rider.getId());
        if (seat != null) return seat;
        // A client may know a rider before the server's seats arrive.
        int index = ${j.client} ? this.getPassengers().indexOf(rider) : -1;
        return index < SEATS.length ? index : -1;
    }`, `    @Override
    public ${n.entity} mcedgeDriver() {
        for (${n.entity} rider : this.getPassengers()) if (this.mcedgeSeatOf(rider) == 0) return ${driverOf("rider")};
        return null;
    }`, `    private boolean mcedgeSeatFree(int seat) {
        for (${n.entity} rider : this.getPassengers()) if (this.mcedgeSeatOf(rider) == seat) return false;
        return true;
    }`, `    @Override
    public boolean mcedgeHasFreeSeat() {
        return this.getPassengers().size() < SEATS.length;
    }`, `    private void mcedgeSyncSeats() {
        StringBuilder text = new StringBuilder();
        for (java.util.Map.Entry<Integer, Integer> seat : this.mcedgeSeats.entrySet()) text.append(text.length() == 0 ? "" : ",").append(seat.getKey()).append(':').append(seat.getValue());
        this.entityData.set(DATA_MCEDGE_SEATS, text.toString());
    }`, `    /** World position of a seat. */
    private ${V} mcedgeSeatPos(int seat) {
        return this.position().add(SEATS[seat].yRot(${rad}));
    }`, `    @Override
    protected void addPassenger(${n.entity} passenger) {
        if (!${j.client}) {
            // The chosen seat, else the seat it had when the vehicle was saved, else the first free one.
            int seat = this.mcedgePendingSeat >= 0 && this.mcedgeSeatFree(this.mcedgePendingSeat) ? this.mcedgePendingSeat : -1;
            int index = this.getPassengers().size();
            if (seat < 0 && index < this.mcedgeLoadedSeats.length) {
                int saved = this.mcedgeLoadedSeats[index];
                this.mcedgeLoadedSeats[index] = -1;
                if (saved >= 0 && saved < SEATS.length && this.mcedgeSeatFree(saved)) seat = saved;
            }
            for (int i = 0; seat < 0 && i < SEATS.length; i++) if (this.mcedgeSeatFree(i)) seat = i;
            this.mcedgePendingSeat = -1;
            if (seat >= 0) this.mcedgeSeats.put(passenger.getId(), seat);
        }
        super.addPassenger(passenger);
        if (!${j.client}) this.mcedgeSyncSeats();
    }`, `    @Override
    protected void removePassenger(${n.entity} passenger) {
        this.mcedgeLeftId = passenger.getId();
        this.mcedgeLeftSeat = this.mcedgeSeatOf(passenger);
        super.removePassenger(passenger);
        if (!${j.client} && this.mcedgeSeats.remove(passenger.getId()) != null) this.mcedgeSyncSeats();
    }`, `    @Override
    protected boolean canAddPassenger(${n.entity} passenger) {
        return this.getPassengers().size() < SEATS.length;
    }`, ...(j.legacy ? [] : [`    /** Forced riding (/ride, summoned passengers) is refused too when every seat is taken. */
    @Override
    protected boolean couldAcceptPassenger() {
        return this.getPassengers().size() < SEATS.length;
    }`]), `    /** Gets a rider in: at a free seat (-1: the first free one); a rider of this vehicle moves to that seat. */
    @Override
    public boolean mcedgeBoard(${n.entity} rider, int seat) {
        if (${j.client} || rider == this || seat >= SEATS.length) return false;
        if (rider.getVehicle() == this) {
            if (seat < 0 || !this.mcedgeSeatFree(seat)) return false;
            this.mcedgeSeats.put(rider.getId(), seat);
            this.mcedgeSyncSeats();
            return true;
        }
        if (seat >= 0 && !this.mcedgeSeatFree(seat)) return false;
        this.mcedgePendingSeat = seat;
        boolean riding = rider.startRiding(this);
        this.mcedgePendingSeat = -1;
        return riding;
    }`, `    /** A right click: gets in at the free seat nearest to the clicked point (else to the point the player looks at). */
    private void mcedgeBoardClicked(${n.player} player) {
        ${V} point = this.mcedgeClickPoint;
        this.mcedgeClickPoint = null;
        if (${j.client} || player.getVehicle() == this) return;
        if (point == null || point.distanceToSqr(this.position()) > ${reach2}) {
            ${V} eye = ${j.eye("player")};
            ${V} look = player.getLookAngle();
            ${V} centre = this.position().add(0, this.getBbHeight() * 0.5, 0);
            point = eye.add(look.scale(Math.max(0.0, centre.subtract(eye).dot(look))));
        }
        int best = -1;
        double bestDistance = Double.MAX_VALUE;
        for (int i = 0; i < SEATS.length; i++) {
            if (!this.mcedgeSeatFree(i)) continue;
            double distance = this.mcedgeSeatPos(i).distanceToSqr(point);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = i;
            }
        }
        if (best >= 0) this.mcedgeBoard(player, best);
    }`, `    /** Moves a rider to the free seat it looks at, else to the next free seat. */
    @Override
    public void mcedgeSwitchSeat(${n.entity} rider) {
        if (${j.client} || rider.getVehicle() != this) return;
        int current = this.mcedgeSeatOf(rider);
        ${V} eye = ${j.eye("rider")};
        ${V} look = rider.getLookAngle();
        int best = -1;
        double bestDistance = 1.2;
        for (int i = 0; i < SEATS.length; i++) {
            if (i == current || !this.mcedgeSeatFree(i)) continue;
            ${V} to = this.mcedgeSeatPos(i).add(0, 0.6, 0).subtract(eye);
            double along = to.dot(look);
            if (along <= 0) continue;
            double off = to.subtract(look.scale(along)).length();
            if (off < bestDistance) {
                bestDistance = off;
                best = i;
            }
        }
        for (int k = 1; best < 0 && k < SEATS.length; k++) {
            int i = (Math.max(current, 0) + k) % SEATS.length;
            if (this.mcedgeSeatFree(i)) best = i;
        }
        if (best < 0) return;
        this.mcedgeSeats.put(rider.getId(), best);
        this.mcedgeSyncSeats();
    }`, `    /** Gets out beside the own seat (the seat's exit side) when there is room, else on the other side, else the usual way. */
    @Override
    public ${V} getDismountLocationForPassenger(${n.living} passenger) {
        int seat = passenger.getId() == this.mcedgeLeftId ? this.mcedgeLeftSeat : this.mcedgeSeatOf(passenger);
        if (seat >= 0 && seat < SEATS.length) {
            ${V} s = SEATS[seat];
            int exit = SEAT_EXITS[seat];
            boolean sideways = exit <= 2;
            double sign = exit == 0 ? (s.x >= 0 ? 1 : -1) : exit == 1 || exit == 3 ? 1 : -1;
            double start = this.getBbWidth() * 0.5 + 0.7;
            double end = (sideways ? ${r.side} : sign > 0 ? ${r.front} : ${r.back}) + 1.0;
            for (double side : new double[] {sign, -sign}) {
                for (double d = start; d <= Math.max(start, end); d += 0.5) {
                    ${V} out = (sideways ? new ${V}(side * d, 0, s.z) : new ${V}(s.x, 0, side * d)).yRot(${rad});
                    // A little up or down too: a vehicle on farmland sits lower than the grass beside it.
                    for (double dy : new double[] {0, 0.1, 0.5, 1, -0.5, -1}) {
                        ${V} at = this.position().add(out.x, dy, out.z);
                        ${j.box} box = passenger.getDimensions(${j.pose}.STANDING).makeBoundingBox(at);
                        if (${j.legacy ? "this.level" : "this.level()"}.noCollision(passenger, box) && !${j.legacy ? "this.level" : "this.level()"}.noCollision(passenger, box.move(0, -0.6, 0))) return at;
                    }
                }
            }
        }
        return super.getDismountLocationForPassenger(passenger);
    }`);
  out.members.push(j.legacy
    ? `    @Override
    public void positionRider(${n.entity} passenger) {
        if (!this.hasPassenger(passenger)) return;
        int seat = this.mcedgeSeatOf(passenger);
        if (seat < 0) {
            super.positionRider(passenger);
            return;
        }
        ${V} offset = SEATS[seat].yRot(${rad});
        passenger.setPos(this.getX() + offset.x, this.getY() + offset.y + passenger.getMyRidingOffset(), this.getZ() + offset.z);
    }`
    : `    @Override
    protected ${V} getPassengerAttachmentPoint(${n.entity} entity, net.minecraft.world.entity.EntityDimensions dimensions, float scale) {
        int seat = this.mcedgeSeatOf(entity);
        if (seat < 0) return super.getPassengerAttachmentPoint(entity, dimensions, scale);
        return SEATS[seat].scale(scale).yRot(${rad});
    }`);
  // The clicked point: 26.x passes it to interact, older versions to interactAt first.
  out.members.push(j.v26
    ? `    @Override
    public ${n.result} interact(${n.player} player, ${n.hand} hand, ${V} location) {
        this.mcedgeClickPoint = this.position().add(location);
        return super.interact(player, hand, location);
    }`
    : `    @Override
    public ${n.result} interactAt(${n.player} player, ${V} location, ${n.hand} hand) {
        this.mcedgeClickPoint = this.position().add(location);
        return super.interactAt(player, location, hand);
    }`);
  return out;
}

export interface VehicleParts {
  fields: string[];
  members: string[];
  ctor: string[];
  tickBefore: string[];
  tickAfter: string[];
  /** Lines at the start of the damage method (may return false). */
  hurt: string[];
  /** Lines after super.finalizeSpawn. */
  spawn: string[];
  /** The hull is solid: canBeCollidedWith is written here. */
  solid: boolean;
}

/**
 * What a vehicle does beyond its seats: the model turns with it and its riders face its way, it is placed from its
 * egg facing the player, riders cannot hurt it, the vehicle-health bar is optional, and its hull boxes.
 */
export function vehicleMembers(env: GenEnv, e: Element, model: { radius: number; top: number }): VehicleParts {
  const out: VehicleParts = { fields: [], members: [], ctor: [], tickBefore: [], tickAfter: [], hurt: [], spawn: [], solid: false };
  if (!isVehicle(e)) return out;
  const j = J(env);
  const n = j.n;
  const V = n.vec;
  const H = `${vehiclesClass(env)}.Hull`;
  const hull = hullBoxes(e);
  const r = reach(e);
  const yaw = j.yaw();
  const rad = `-${j.yaw()} * ((float) Math.PI / 180.0F)`;
  const setAll = (v: string) => `${j.setYaw(v)}\n            this.yRotO = ${v};\n            this.yBodyRot = ${v};\n            this.yHeadRot = ${v};`;

  // The model turns with the vehicle (the mob body and head controls would ease it toward an old facing), riders
  // that are not players face its way.
  out.tickAfter.push(`this.yBodyRot = ${yaw};`, `this.yHeadRot = ${yaw};`, `for (${n.entity} rider : this.getPassengers()) {
            if (rider instanceof ${n.player}) continue;
            ${j.setYaw(yaw, "rider")}
            rider.setYHeadRot(${yaw});
            if (rider instanceof ${n.living}) ((${n.living}) rider).yBodyRot = ${yaw};
        }`);
  // Q410: the speed in km/h on both sides (the procedure blocks and overlays read it), from this tick's move, smoothed.
  out.fields.push("    /** Speed in km/h on this side, smoothed over a few ticks (Q410). */\n    private double mcedgeKmh;");
  out.tickAfter.push(`double moved = Math.sqrt(Math.pow(this.getX() - this.xo, 2) + Math.pow(this.getY() - this.yo, 2) + Math.pow(this.getZ() - this.zo, 2));
        this.mcedgeKmh = this.mcedgeKmh * 0.7 + moved * 72.0 * 0.3;
        if (this.mcedgeKmh < 0.05) this.mcedgeKmh = 0.0;`);
  const camera = cameraDistance(e);
  out.members.push(`    @Override
    public double mcedgeSpeedKmh() {
        return this.mcedgeKmh;
    }`, `    /** Third-person camera distance of the riders in blocks; 0 keeps the game's. */
    @Override
    public float mcedgeCameraDistance() {
        return ${jfloat(camera)};
    }`);
  // Q410: the engine sound, a loop on clients while there is a driver, pitched by the speed.
  const sound = str(e.engineSound);
  if (sound) {
    out.fields.push("    /** Client: the playing engine sound (a client class, held as an Object here). */\n    private Object mcedgeEngine;");
    out.tickAfter.push(`if (${j.client} && this.mcedgeDriver() != null && !${engineSoundsClass(env)}.playing(this.mcedgeEngine)) this.mcedgeEngine = ${engineSoundsClass(env)}.play(this, ${soundEventExpr(env, sound)}, ${jfloat(Math.round(topKmh(e) * 10) / 10)});`);
  }
  // A rider cannot hurt its own vehicle (a click from inside hits the hull).
  out.hurt.push(`if (source.getEntity() != null && source.getEntity().getRootVehicle() == this) return false;`);
  if (e.showVehicleHealth !== true) out.members.push("    /** The riders keep their food bar (the vehicle's hearts would replace it). */\n    @Override\n    public boolean showVehicleHealth() {\n        return false;\n    }");

  // Placed from its egg: faces the way the player looks and is moved forward off the player.
  const reason = j.legacy ? "net.minecraft.entity.SpawnReason.SPAWN_EGG" : env.mc === "1.21.1" ? "net.minecraft.world.entity.MobSpawnType.SPAWN_EGG" : "net.minecraft.world.entity.EntitySpawnReason.SPAWN_ITEM_USE";
  out.spawn.push(`if (reason == ${reason}) {
            ${n.player} player = world.getNearestPlayer(this, 8.0);
            if (player != null) this.mcedgePlaceFacing(player);
        }`);
  out.members.push(`    /** Faces the way the player looks, like a boat; a hull that would close over the player moves forward until it clears. */
    private void mcedgePlaceFacing(${n.player} player) {
        float yaw = ${j.yaw("player")};
        ${j.setYaw("yaw")}
        this.yRotO = yaw;
        this.yBodyRot = yaw;
        this.yBodyRotO = yaw;
        this.yHeadRot = yaw;
        this.yHeadRotO = yaw;
        ${V} start = this.position();
        ${V} ahead = ${V}.directionFromRotation(0.0F, yaw);
        for (int i = 0; i <= 16; i++) {
            ${V} at = start.add(ahead.scale(i * 0.5));
            this.setPos(at.x, at.y, at.z);${hull.length ? "\n            this.mcedgePlaceHull();" : ""}
            if (!this.mcedgeOverlaps(player.getBoundingBox()) && (i == 0 || ${j.legacy ? "this.level" : "this.level()"}.noCollision(this)${hull.length ? " && this.mcedgeHullFits(yaw, 0, 0)" : ""})) return;
        }
        this.setPos(start.x, start.y, start.z);${hull.length ? "\n        this.mcedgePlaceHull();" : ""}
    }`, `    private boolean mcedgeOverlaps(${j.box} box) {
        if (this.getBoundingBox().intersects(box)) return true;${hull.length ? `\n        for (${H} part : this.mcedgeHull) if (part.getBoundingBox().intersects(box)) return true;` : ""}
        return false;
    }`);

  // The whole model stays drawn: the renderer culls by this box (normally the hitbox).
  const top = Math.max(r.top, model.top);
  const radius = Math.max(r.radius, model.radius);
  out.members.push(`    /** The box the renderer culls by: the hitbox widened to the whole model (hull, seats and model parts). */
    public ${j.box} mcedgeCullingBox(${j.box} box) {
        double x = (box.minX + box.maxX) * 0.5;
        double z = (box.minZ + box.maxZ) * 0.5;
        return new ${j.box}(x - ${round(radius)}, box.minY - 0.2, z - ${round(radius)}, x + ${round(radius)}, box.minY + ${round(top + 0.6)}, z + ${round(radius)});
    }`);
  if (j.legacy || env.mc === "1.21.1") out.members.push(`    @Override\n    public ${j.box} getBoundingBoxForCulling() {\n        return this.mcedgeCullingBox(super.getBoundingBoxForCulling());\n    }`);

  if (!hull.length) return out;

  // ---- Hull
  out.solid = true;
  out.fields.push(`    /** Hull boxes beside the hitbox: left, up (bottom) and forward of the feet, width and height, in blocks. */
    private static final double[][] HULL = {${hull.map((b) => `{${b.left}, ${b.up}, ${b.forward}, ${b.width}, ${b.height}}`).join(", ")}};
    private final ${H}[] mcedgeHull;
    /** The yaw at the start of the tick: a turn that would swing the hull into a wall is taken back. */
    private float mcedgeYawAtTickStart;`);
  if (env.loader === "fabric") out.fields.push("    private boolean mcedgeListed;");
  out.ctor.push(`this.mcedgeHull = new ${H}[HULL.length];`, `for (int i = 0; i < HULL.length; i++) this.mcedgeHull[i] = new ${H}(this, HULL[i]);`,
    "// The boxes take the ids after the vehicle's. A client has none yet (26.3 throws on getId): its packet sets the id, and setId then numbers the boxes.", `if (!${j.client}) this.setId(this.getId());`, "this.mcedgePlaceHull();");
  out.tickBefore.push(`this.mcedgeYawAtTickStart = ${yaw};`);
  out.tickAfter.push("this.mcedgePlaceHull();");
  if (env.loader === "fabric") out.tickAfter.push(`if (!this.mcedgeListed) {\n            this.mcedgeListed = true;\n            ${vehiclesClass(env)}.HULLED.add(this);\n        }`);
  out.members.push(`    @Override
    public void setId(int id) {
        super.setId(id);
        if (this.mcedgeHull != null) for (int i = 0; i < this.mcedgeHull.length; i++) this.mcedgeHull[i].setId(id + i + 1);
    }`, env.loader === "fabric"
    ? `    @Override
    public ${H}[] mcedgeHull() {
        return this.mcedgeHull;
    }`
    : `    @Override
    public boolean isMultipartEntity() {
        return true;
    }

    @Override
    public ${j.legacy ? "net.minecraftforge" : "net.neoforged.neoforge"}.entity.PartEntity<?>[] getParts() {
        return this.mcedgeHull;
    }`, `    /** Moves the hull boxes with the vehicle. */
    private void mcedgePlaceHull() {
        float rad = ${rad};
        for (${H} part : this.mcedgeHull) {
            ${V} at = new ${V}(part.left, part.up, part.forward).yRot(rad);
            part.mcedgeMoveTo(this.getX() + at.x, this.getY() + at.y, this.getZ() + at.z);
        }
    }`, `    /** Whether every hull box, turned to yaw and moved by dx, dz, is free of blocks and solid entities above the step height. */
    private boolean mcedgeHullFits(float yaw, double dx, double dz) {
        float rad = -yaw * ((float) Math.PI / 180.0F);
        double step = ${j.step} + 0.01;
        for (${H} part : this.mcedgeHull) {
            double bottom = Math.max(part.up, step);
            double top = part.up + part.height;
            if (top - bottom < 0.05) continue;
            ${V} at = new ${V}(part.left, 0, part.forward).yRot(rad);
            double half = part.width * 0.5 - 0.1;
            double x = this.getX() + at.x + dx;
            double z = this.getZ() + at.z + dz;
            if (!${j.legacy ? "this.level" : "this.level()"}.noCollision(this, new ${j.box}(x - half, this.getY() + bottom, z - half, x + half, this.getY() + top - 0.01, z + half))) return false;
        }
        return true;
    }`, `    /** The hull may not move into a wall it does not touch yet (a vehicle can still back out of a tight spot). */
    @Override
    public void move(${j.mover} type, ${V} delta) {
        if ((delta.x != 0 || delta.z != 0) && !this.mcedgeHullFits(${yaw}, delta.x, delta.z) && this.mcedgeHullFits(${yaw}, 0, 0)) {
            super.move(type, new ${V}(0, delta.y, 0));
            this.horizontalCollision = true;
        } else {
            super.move(type, delta);
        }
        this.mcedgePlaceHull();
    }`, `    /** Takes back this tick's turn when it would swing the hull into a wall. */
    private void mcedgeKeepHullOutOfWalls() {
        float start = this.mcedgeYawAtTickStart;
        if (${yaw} != start && !this.mcedgeHullFits(${yaw}, 0, 0) && this.mcedgeHullFits(start, 0, 0)) {
            ${setAll("start")}
        }
    }`, `    /** Solid like a boat: others stand on it and bump into it (its riders do not: the hull shares their root vehicle). */
    @Override
    public boolean canBeCollidedWith(${j.v26 ? `${n.entity} other` : ""}) {
        return true;
    }`);
  if (e.disableCollisions !== true) out.members.push("    @Override\n    public boolean isPushable() {\n        return false;\n    }");
  return out;
}

/** The turn-back call a vehicle with a hull makes after its driver turned it. */
export const hullTurnCheck = (e: Element) => (hullBoxes(e).length ? "this.mcedgeKeepHullOutOfWalls();" : "");

const round = (v: number) => Math.round(v * 100) / 100;

/** Break into the spawn egg: the die override of a vehicle with breaksIntoItem. */
export function breakMembers(env: GenEnv, e: Element, egg: string | undefined, dies: string | undefined, hasInventory: boolean): { hurt: string[]; die?: string } {
  if (!isVehicle(e) || e.breaksIntoItem !== true) return { hurt: [] };
  const j = J(env);
  const n = j.n;
  const creative = (p: string) => (j.legacy ? `((${n.player}) ${p}).abilities.instabuild` : `((${n.player}) ${p}).hasInfiniteMaterials()`);
  const byCreative = `source.getEntity() instanceof ${n.player} && ${creative("source.getEntity()")}`;
  const drop = egg ? (j.legacy || env.mc === "1.21.1" ? `this.spawnAtLocation(new ${n.item}.ItemStack(${egg}));` : `this.spawnAtLocation(world, new ${n.item}.ItemStack(${egg}));`) : "";
  const inventory = hasInventory ? (j.legacy || env.mc === "1.21.1" ? "this.dropEquipment();" : "this.dropEquipment(world);") : "";
  const body = [dies ? `${dies};` : "", `if (!(${byCreative})) {`, drop ? `    ${drop}` : "", inventory ? `    ${inventory}` : "", "}", "this.ejectPassengers();", j.legacy ? "this.remove();" : "this.discard();"]
    .filter(Boolean).map((l) => `            ${l}`).join("\n");
  const die = j.legacy
    ? `    /** Breaks into its item like a boat: no death animation, no loot. */
    @Override
    public void die(${n.source} source) {
        if (!this.level.isClientSide) {
${body}
        }
    }`
    : `    /** Breaks into its item like a boat: no death animation, no loot. */
    @Override
    public void die(${n.source} source) {
        if (this.level() instanceof ${n.server} world) {
${body}
        }
    }`;
  // A player in creative mode breaks it at once.
  return { hurt: [`if (${byCreative}) {\n            ${j.legacy ? "this.remove();" : "this.discard();"}\n            return true;\n        }`], die };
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
        this.mcedgeSyncFuel();
        return true;
    }`],
  };
}

/** The tank of a fuelled vehicle in ticks (Q410): the `fuelTank` field in seconds. */
export const fuelTank = (e: Element) => Math.round(num(e.fuelTank, 600, 1, 86400) * 20);

/**
 * mobInteract: a right click with fuel loads it into the tank (Q410: also when the vehicle has a bound GUI, which a
 * sneaking click opens). A tank that already holds fuel takes no item that would overfill it; the player is told.
 */
export function fuelClick(env: GenEnv, e: Element): string {
  const level = env.mc === "1.16.5" ? "this.level" : "this.level()";
  const free = env.mc === "1.16.5" ? "player.abilities.instabuild" : "player.hasInfiniteMaterials()";
  return `if (fuelTicks(itemstack) > 0) {
    if (!${level}.isClientSide()) {
        int ticks = fuelTicks(itemstack);
        if (this.rideFuel > 0 && this.rideFuel + ticks > TANK) {
            ${tell(env, "player", `vehicle.${env.modId}.tank_full`)};
        } else {
            this.rideFuel += ticks;
            if (!${free}) itemstack.shrink(1);
            this.mcedgeSyncFuel();
        }
    }
    return result;
}`;
}

/** Java statement: an action-bar message (a translation key) to a player expression. */
export function tell(env: GenEnv, player: string, key: string): string {
  return env.mc === "1.16.5"
    ? `${player}.displayClientMessage(new net.minecraft.util.text.TranslationTextComponent("${key}"), true)`
    : env.mc === "26.3" ? `${player}.sendOverlayMessage(net.minecraft.network.chat.Component.translatable("${key}"))`
      : `${player}.displayClientMessage(net.minecraft.network.chat.Component.translatable("${key}"), true)`;
}

/** How a vehicle moves (Q409): on the ground, floating on water, or flying. Stored before Q409 as `flight`. */
export type Movement = "land" | "boat" | "plane" | "hover";
export function movementOf(e: Element): Movement {
  const value = e.flight === true ? "plane" : str(e.vehicleMovement);
  return value === "boat" || value === "plane" || value === "hover" ? value : "land";
}

/** A number field, its default when it was never stored, clamped. */
const num = (v: unknown, fallback: number, min: number, max: number) => {
  const n = v === undefined || v === "" ? fallback : Number(v);
  return Math.min(max, Math.max(min, Number.isFinite(n) ? n : fallback));
};

/** A boat floats with the water this high over its feet, in blocks. */
const DRAFT = 0.3;

export interface DriveParts { fields: string[]; members: string[]; ctor: string[]; defines: string[]; tickAfter: string[] }

/**
 * Driving a vehicle (Q409), the same code on the server and on the driver's own client: the forward key builds up the
 * speed (acceleration), the backward key brakes and then reverses, without a key it rolls out; the driver's look or the
 * left and right keys turn it, by at most the turn rate a tick, scaled by the speed on the ground (a standing vehicle does
 * not turn); it never strafes. Water deeper than `maxWaterDepth` floods the engine (no thrust, no fuel use, the driver is
 * told). A boat floats at the water surface and moves only in water; a plane flies above its stall speed. A hover
 * vehicle (Q484) drives like a land one in the air: the jump key rises, the sneak key sinks (the driver gets out with it
 * only on the ground), without them it keeps its height; with an empty tank it sinks slowly.
 *
 * The server moves the vehicle as before. The driver's client moves it too, each tick in aiStep (the keys act at once
 * instead of a ping later), and keeps its own place while the server's copy, which trails it by the ping, is near; when
 * the two drift apart the server's position wins. While it moves the vehicle the client counts as authoritative, so the
 * game's own move checks allow it; it sends nothing (the server does not take a client's vehicle position).
 */
export function driveMembers(env: GenEnv, e: Element, cls: string): DriveParts {
  const out: DriveParts = { fields: [], members: [], ctor: [], defines: [], tickAfter: [] };
  if (!isVehicle(e)) return out;
  const j = J(env);
  const n = j.n;
  const V = n.vec;
  const kind = movementOf(e);
  const plane = kind === "plane";
  const boat = kind === "boat";
  const hover = kind === "hover";
  const M = j.legacy ? "net.minecraft.util.math.MathHelper" : "net.minecraft.util.Mth";
  const yaw = j.yaw();
  const ground = j.legacy ? "this.onGround" : "this.onGround()";
  const fuelled = fuels(e).length > 0;
  const keys = str(e.steering) === "keys";
  const turnRate = num(e.turnRate, 10, 0.5, 90);
  const accelTicks = num(e.acceleration, 3, 0, 60) * 20;
  const brakeTicks = num(e.braking, 2, 0, 60) * 20;
  const reverse = plane ? 0 : num(e.reverseSpeed, 30, 0, 100) / 100;
  const maxDepth = num(e.maxWaterDepth, 1, 0, 64);
  const bank = num(e.bankAngle, 0, 0, 60);
  const forwardKey = plane || e.canControlForward === true;
  const R = (v: number) => String(Math.round(v * 1e6) / 1e6);
  // Steps a tick: a share of the top speed on land and water, blocks a tick in the air.
  const top = plane ? num(e.flightSpeed, 20, 1, 100) / 20 : 1;
  const accel = accelTicks > 0 ? top / accelTicks : top;
  const brake = brakeTicks > 0 ? top / brakeTicks : top;
  const coast = brake / 4;
  const stall = Math.min(num(e.stallSpeed, 8, 0.5, 100) / 20, top);
  const water = num(e.waterSpeed, 8, 0.5, 100) / 20;

  out.fields.push(`    /** Speed along the nose: ${plane ? "blocks a tick" : "a share of the top speed, below 0 backward"} (Q409). */
    private double mcedgeSpeed;
    /** Client: true while this client moves the vehicle (it counts as authoritative for that move). */
    private boolean mcedgeDrivingHere;`);
  if (bank > 0) out.fields.push("    /** Client: the model's lean into the turn in degrees (right is positive), this tick and the one before. */\n    public float mcedgeBank;\n    public float mcedgeBankO;");

  // ---- The driver's keys
  // 1.16.5 and 1.21.1 send the server the rider's movement, not its keys.
  const byMovement = j.legacy || env.mc === "1.21.1";
  const lastInput = (what: string) => `player.getLastClientInput().${what}()`;
  out.members.push(`    /** The driver's forward and backward keys: 1, -1, or 0 for none or both. */
    private static float mcedgeThrottle(${n.entity} driver) {${byMovement ? "" : `
        if (driver instanceof ${n.serverPlayer} player) return ${lastInput("forward")} == ${lastInput("backward")} ? 0.0F : ${lastInput("forward")} ? 1.0F : -1.0F;`}
        return driver instanceof ${n.living} ? Math.signum(((${n.living}) driver).zza) : 0.0F;
    }`);
  if (keys) {
    out.members.push(`    /** The driver's left and right keys: 1 left, -1 right, 0 for none or both. */
    private static float mcedgeSteer(${n.entity} driver) {${byMovement ? "" : `
        if (driver instanceof ${n.serverPlayer} player) return ${lastInput("left")} == ${lastInput("right")} ? 0.0F : ${lastInput("left")} ? 1.0F : -1.0F;`}
        return driver instanceof ${n.living} ? Math.signum(((${n.living}) driver).xxa) : 0.0F;
    }`);
  }
  // Turning: `share` (0 to 1) of the turn rate; the keys turn the other way when driving backward, like a car.
  const turn = keys
    ? `-mcedgeSteer(driver) * ${R(turnRate)}F * (float) share * (backward ? -1.0F : 1.0F)`
    : `${M}.clamp(${M}.wrapDegrees(${j.yaw("driver")} - ${yaw}), -${R(turnRate)}F * (float) share, ${R(turnRate)}F * (float) share)`;
  out.members.push(`    /** Turns ${keys ? "by the driver's left and right keys" : "toward the driver's look"}, at most ${R(turnRate)} degrees a tick times \`share\`. */
    private void mcedgeTurn(${n.entity} driver, double share, boolean backward) {
        float turn = ${turn};
        if (turn == 0.0F) return;
        ${j.setYaw(`${yaw} + turn`)}${hullTurnCheck(e) && `
        ${hullTurnCheck(e)}`}
    }`);

  // ---- Flooding and fuel
  const notice = tell(env, `((${n.player}) driver)`, `vehicle.${env.modId}.flooded`);
  if (!boat) {
    out.members.push(`    /** In water deeper than ${R(maxDepth)} (blocks) the engine is flooded: no thrust and no fuel use; the driver is told. */
    private boolean mcedgeFlooded(${n.entity} driver) {
        if (this.getFluidHeight(net.minecraft.tags.FluidTags.WATER) <= ${R(maxDepth)}) return false;
        if (!${j.client} && driver instanceof ${n.player} && this.tickCount % 40 == 0) ${notice};
        return true;
    }`);
  }
  if (fuelled) {
    const DATA = j.legacy
      ? `net.minecraft.network.datasync.DataParameter<Boolean> DATA_MCEDGE_NO_FUEL = net.minecraft.network.datasync.EntityDataManager.defineId(${cls}.class, net.minecraft.network.datasync.DataSerializers.BOOLEAN)`
      : `net.minecraft.network.syncher.EntityDataAccessor<Boolean> DATA_MCEDGE_NO_FUEL = net.minecraft.network.syncher.SynchedEntityData.defineId(${cls}.class, net.minecraft.network.syncher.EntityDataSerializers.BOOLEAN)`;
    out.fields.push(`    /** The last tick of thrust found no fuel (the driver's client stops too). */\n    private static final ${DATA};`);
    out.defines.push(j.legacy ? "this.entityData.define(DATA_MCEDGE_NO_FUEL, false);" : "builder.define(DATA_MCEDGE_NO_FUEL, false);");
    out.members.push(`    /** Fuel for a tick of thrust: the server burns it, the driver's client goes by the server's last answer. */
    private boolean mcedgeFuel() {
        if (${j.client}) return !this.entityData.get(DATA_MCEDGE_NO_FUEL);
        boolean burnt = this.burnFuel();
        this.entityData.set(DATA_MCEDGE_NO_FUEL, !burnt);
        return burnt;
    }`);
    // Q410: the fuel left is synced (overlays and procedure blocks on clients read it), the tank has a size.
    const FUEL = j.legacy
      ? `net.minecraft.network.datasync.DataParameter<Integer> DATA_MCEDGE_FUEL = net.minecraft.network.datasync.EntityDataManager.defineId(${cls}.class, net.minecraft.network.datasync.DataSerializers.INT)`
      : `net.minecraft.network.syncher.EntityDataAccessor<Integer> DATA_MCEDGE_FUEL = net.minecraft.network.syncher.SynchedEntityData.defineId(${cls}.class, net.minecraft.network.syncher.EntityDataSerializers.INT)`;
    out.fields.push(`    /** Ticks of driving a full tank holds: a right click loads no fuel past it (Q410). */
    private static final int TANK = ${fuelTank(e)};
    /** The fuel left in ticks as clients know it (sent when it changed by a second or ran out). */
    private static final ${FUEL};`);
    out.defines.push(j.legacy ? "this.entityData.define(DATA_MCEDGE_FUEL, 0);" : "builder.define(DATA_MCEDGE_FUEL, 0);");
    out.members.push(`    /** Sends the fuel left to clients when it changed by a second or more, or ran out. */
    private void mcedgeSyncFuel() {
        int synced = this.entityData.get(DATA_MCEDGE_FUEL);
        if (Math.abs(this.rideFuel - synced) >= 20 || (this.rideFuel <= 0) != (synced <= 0)) this.entityData.set(DATA_MCEDGE_FUEL, Math.max(0, this.rideFuel));
    }`, `    @Override
    public int mcedgeFuelLeft() {
        return ${j.client} ? this.entityData.get(DATA_MCEDGE_FUEL) : this.rideFuel;
    }`, `    @Override
    public int mcedgeFuelTank() {
        return TANK;
    }`);
  } else {
    out.members.push(`    @Override
    public int mcedgeFuelLeft() {
        return 0;
    }`, `    /** No fuel system. */
    @Override
    public int mcedgeFuelTank() {
        return 0;
    }`);
  }
  const fuel = fuelled ? " && this.mcedgeFuel()" : "";
  const throttleOf = forwardKey ? "driver == null ? 0.0F : mcedgeThrottle(driver)" : "0.0F";
  // Land and water: brake against the way it rolls (no fuel needed), thrust with fuel, else roll out.
  const speedStepWith = (needs: string) => `if (throttle != 0.0F && speed * throttle < 0.0) speed = throttle > 0.0F ? Math.min(0.0, speed + ${R(brake)}) : Math.max(0.0, speed - ${R(brake)});
        else if (${reverse > 0 ? "throttle != 0.0F" : "throttle > 0.0F"}${needs}) speed = Math.max(${R(-reverse)}, Math.min(1.0, speed + throttle * ${R(accel)}));
        else speed = speed > 0.0 ? Math.max(0.0, speed - ${R(coast)}) : Math.min(0.0, speed + ${R(coast)});`;
  const speedStep = speedStepWith(fuel);
  const resetFall = j.legacy ? "this.fallDistance = 0.0F;" : "this.resetFallDistance();";
  let body: string;
  if (plane) {
    body = `        boolean flooded = this.mcedgeFlooded(driver);
        double speed = this.mcedgeSpeed;
        if (throttle > 0.0F && !flooded${fuel}) speed += ${R(accel)};
        else if (throttle < 0.0F) speed -= ${R(brake)};
        // Rolling out on the ground ends in a stop (no creeping turn of a parked plane).
        else speed = ${ground} ? (speed < 0.02 ? 0.0 : speed * 0.95) : speed * 0.995;
        float pitch = ${ground} ? 0.0F : 20.0F;
        if (driver != null) {
            // The plane turns with its speed, at the full rate from the stall speed on: no pivoting on the spot. Not by the
            // ground flag (Q422): a plane that has not moved yet is not on the ground yet, and it turned toward its pilot.
            this.mcedgeTurn(driver, Math.min(1.0, speed / ${R(stall)}), false);
            pitch = ${M}.clamp(${j.legacy ? "driver.xRot" : "driver.getXRot()"}, -45.0F, 45.0F);
        }
        ${j.legacy ? "this.xRot = pitch;" : "this.setXRot(pitch);"}
        ${V} nose = ${V}.directionFromRotation(pitch, ${yaw});
        // In the air climbing costs speed and diving gives it back.
        speed = Math.max(0.0, Math.min(${R(top * 1.5)}, speed - (${ground} ? 0.0 : nose.y * 0.01)));
        double lift = Math.min(1.0, speed / ${R(stall)});
        double rise = nose.y * speed;
        // Below the stall speed the wings carry only a part: the plane sinks, on the ground it rolls.
        if (lift < 1.0) rise = ${ground} ? -0.08 : Math.max(-3.0, Math.min(rise, this.getDeltaMovement().y - 0.08 * (1.0 - lift)));
        else ${resetFall}
        this.setDeltaMovement(nose.x * speed, rise, nose.z * speed);
        this.move(${j.mover}.SELF, this.getDeltaMovement());
        if (this.horizontalCollision) speed *= 0.3;
        if (this.isInWater()) speed *= 0.8;
        this.mcedgeSpeed = speed;`;
  } else if (hover) {
    const climb = R(num(e.climbSpeed, 6, 0.5, 40) / 20);
    const DATA = j.legacy
      ? `net.minecraft.network.datasync.DataParameter<Float> DATA_MCEDGE_LIFT = net.minecraft.network.datasync.EntityDataManager.defineId(${cls}.class, net.minecraft.network.datasync.DataSerializers.FLOAT)`
      : `net.minecraft.network.syncher.EntityDataAccessor<Float> DATA_MCEDGE_LIFT = net.minecraft.network.syncher.SynchedEntityData.defineId(${cls}.class, net.minecraft.network.syncher.EntityDataSerializers.FLOAT)`;
    out.fields.push(`    /** Climb this tick in blocks, set by the server from the driver's keys (the driver's client goes by it). */
    private static final ${DATA};
    /** The sneak key still held from sinking: it does not let the driver out on landing. */
    private boolean mcedgeSinking;`);
    out.defines.push(j.legacy ? "this.entityData.define(DATA_MCEDGE_LIFT, 0.0F);" : "builder.define(DATA_MCEDGE_LIFT, 0.0F);");
    const keysOf = j.legacy
      ? `if (!(driver instanceof ${n.serverPlayer})) return 0;
        Boolean jumping = net.minecraftforge.fml.common.ObfuscationReflectionHelper.getPrivateValue(${n.living}.class, (${n.living}) driver, "field_70703_bu");
        return (jumping ? 1 : 0) - (driver.isShiftKeyDown() ? 1 : 0);`
      : byMovement ? `if (!(driver instanceof ${n.serverPlayer} player)) return 0;
        return (((${n.living}) player).jumping ? 1 : 0) - (player.isShiftKeyDown() ? 1 : 0);`
      : `if (!(driver instanceof ${n.serverPlayer} player)) return 0;
        return (${lastInput("jump")} ? 1 : 0) - (${lastInput("shift")} ? 1 : 0);`;
    out.members.push(`    /** The driver's jump and sneak keys: 1 up, -1 down, 0 for none or both. */
    private static int mcedgeClimb(${n.entity} driver) {
        ${keysOf}
    }`, `    /** The climb of this tick (server): the keys, and a slow sink with an empty tank. */
    private void mcedgeLift(${n.entity} driver, int climb) {
        boolean sneaking = ${byMovement ? "driver != null && driver.isShiftKeyDown()" : `driver instanceof ${n.serverPlayer} player && ${lastInput("shift")}`};
        if (climb < 0 && !${ground}) this.mcedgeSinking = true;
        else if (!sneaking) this.mcedgeSinking = false;
        float lift = climb * ${climb}F;${fuelled ? `
        if (climb == 0 && this.rideFuel <= 0 && this.entityData.get(DATA_MCEDGE_NO_FUEL)) lift = -0.08F;` : ""}
        this.entityData.set(DATA_MCEDGE_LIFT, lift);
    }`, `    /** Sneaking in the air sinks instead of getting out. */
    @Override
    public boolean mcedgeKeepsRider() {
        return !${ground} || this.mcedgeSinking;
    }`);
    body = `        boolean flooded = this.mcedgeFlooded(driver);
        double speed = flooded ? 0.0 : this.mcedgeSpeed;
        if (flooded) throttle = 0.0F;
        if (!${j.client}) {
            int climb = driver == null ? 0 : mcedgeClimb(driver);
            if (flooded) climb = Math.min(climb, 0);${fuelled ? `
            // Climbing and speeding up burn fuel; braking, sinking and holding the height do not.
            if ((climb > 0 || throttle != 0.0F && speed * throttle >= 0.0) && !this.mcedgeFuel()) {
                throttle = 0.0F;
                climb = Math.min(climb, 0);
            }` : ""}
            this.mcedgeLift(driver, climb);
        }${fuelled ? " else if (throttle != 0.0F && speed * throttle >= 0.0 && !this.mcedgeFuel()) throttle = 0.0F;" : ""}
        ${speedStepWith("")}
        // In the air it turns on the spot; on the ground like a car.
        if (driver != null) this.mcedgeTurn(driver, ${ground} ? Math.min(1.0, Math.abs(speed)) : 1.0, ${ground} && speed < 0.0);
        ${V} nose = ${V}.directionFromRotation(0.0F, ${yaw});
        double rise = this.entityData.get(DATA_MCEDGE_LIFT);
        // A touch of weight keeps a landed one on the ground; one resting on a block lands before its first move (Q492).
        if (rise == 0.0 && (${ground} || !${j.legacy ? "this.level" : "this.level()"}.noCollision(this, this.getBoundingBox().move(0.0, -0.04, 0.0)))) rise = -0.04;
        this.setDeltaMovement(nose.x * speed * ${R(num(e.flightSpeed, 20, 1, 100) / 20)}, rise, nose.z * speed * ${R(num(e.flightSpeed, 20, 1, 100) / 20)});
        this.move(${j.mover}.SELF, this.getDeltaMovement());
        ${resetFall}
        if (this.horizontalCollision) speed *= 0.3;
        if (this.isInWater()) speed *= 0.8;
        this.mcedgeSpeed = speed;`;
  } else if (boat) {
    body = `        double depth = this.getFluidHeight(net.minecraft.tags.FluidTags.WATER);
        double speed = this.mcedgeSpeed;
        if (depth <= 0.0) {
            // On land a boat does not move by itself.
            this.mcedgeSpeed = 0.0;
            this.setSpeed(0.0F);
            super.travel(${V}.ZERO);
            return;
        }
        ${speedStep}
        if (driver != null) this.mcedgeTurn(driver, Math.min(1.0, Math.abs(speed)), speed < 0.0);
        // Floats with the water ${DRAFT} blocks over its feet: rises when lower, sinks when higher, damped.
        ${V} nose = ${V}.directionFromRotation(0.0F, ${yaw});
        double rise = Math.max(-0.1, Math.min(0.1, this.getDeltaMovement().y * 0.6 + (depth - ${DRAFT}) * 0.1));
        this.setDeltaMovement(nose.x * speed * ${R(water)}, rise, nose.z * speed * ${R(water)});
        this.move(${j.mover}.SELF, this.getDeltaMovement());
        ${resetFall}
        if (this.horizontalCollision) speed *= 0.5;
        this.mcedgeSpeed = speed;`;
  } else {
    body = `        double speed = this.mcedgeSpeed;
        if (this.mcedgeFlooded(driver)) speed = 0.0;
        else ${speedStep}
        if (driver != null) this.mcedgeTurn(driver, Math.min(1.0, Math.abs(speed)), speed < 0.0);
        this.setSpeed((float) this.getAttributeValue(${n.attrs}.MOVEMENT_SPEED));
        super.travel(new ${V}(0.0, 0.0, speed));
        // Pushing against a wall does not keep the full speed.
        if (this.horizontalCollision) speed *= 0.5;
        this.mcedgeSpeed = speed;`;
  }
  // Q412: a towed vehicle does not drive itself (its riders do not steer it); gravity and floating still act.
  const driverLine = canBeTowed(e)
    ? `boolean towed = this.mcedgeTower() != null;
        ${n.entity} driver = towed ? null : this.mcedgeDriver();
        if (towed) this.mcedgeSpeed = 0.0;`
    : `${n.entity} driver = this.mcedgeDriver();`;
  out.members.push(`    /** One tick of driving: on the server, and on the driver's own client (aiStep). */
    private void mcedgeDrive() {
        ${driverLine}
        float throttle = ${throttleOf};
${body}
    }`);

  // ---- Server: travel drives. 1.16.5 and 1.21.1 also call travel on clients: there it only animates (the driver's client drives
  // in aiStep, where a land vehicle's vanilla travel animates it).
  out.members.push(byMovement
    ? `    @Override
    public void travel(${V} direction) {
        if (${j.client}) {
            ${kind === "land" ? "if (!this.mcedgeDrivenHere()) " : ""}this.calculateEntityAnimation(${j.legacy ? "this, " : ""}${plane || hover});
            return;
        }
        this.mcedgeDrive();
    }`
    : `    @Override
    public void travel(${V} direction) {
        this.mcedgeDrive();
    }`);

  // ---- Client: the driver's client moves the vehicle itself.
  const flying = e.flyingMob === true;
  out.members.push(`    /** Client: the player at this client drives. */
    private boolean mcedgeDrivenHere() {
        if (!${j.client}) return false;${canBeTowed(e) ? `
        // A towed vehicle moves here when its tower does (Q412).
        if (this.mcedgeTower() instanceof ${vehiclesClass(env)}.Driven) return ((${vehiclesClass(env)}.Driven) this.mcedgeTower()).mcedgeLocallyDriven();` : ""}
        ${n.entity} driver = this.mcedgeDriver();
        return driver instanceof ${n.player} && ((${n.player}) driver).isLocalPlayer();
    }`, `    @Override
    public void aiStep() {
        if (this.mcedgeDrivenHere()) {
            // The driver's client moves the vehicle the way the server will, without waiting a ping for it.
            this.mcedgeDrivingHere = true;
            this.mcedgeDrive();
            this.mcedgeDrivingHere = false;
            ${V} motion = this.getDeltaMovement();
            super.aiStep();
            this.setDeltaMovement(motion);
        } else {
            super.aiStep();
        }${flying ? "\n        this.setNoGravity(true);" : ""}
    }`, byMovement
    ? `    /** While this client moves the vehicle it is the one in control (vanilla travel moves only such an entity). */
    @Override
    public boolean isControlledByLocalInstance() {
        return this.mcedgeDrivingHere || super.isControlledByLocalInstance();
    }`
    : `    /** While this client moves the vehicle it is authoritative (the game moves an entity only on such a side). */
    @Override
    protected boolean isLocalClientAuthoritative() {
        return this.mcedgeDrivingHere || super.isLocalClientAuthoritative();
    }`, `    /** Client: the driver's client keeps its own place while the server's, which trails it by the ping, is near. */
    private boolean mcedgeKeepsOwnPlace(${V} server) {
        if (!this.mcedgeDrivenHere()) return false;
        if (server == null) return true;
        double slack = 3.0 + 12.0 * this.getDeltaMovement().length();
        return server.distanceToSqr(this.position()) < slack * slack;
    }`);
  const onlyClient = j.legacy ? "    @net.minecraftforge.api.distmarker.OnlyIn(net.minecraftforge.api.distmarker.Dist.CLIENT)\n" : "";
  if (j.v26) {
    const I = "net.minecraft.world.entity.InterpolationHandler";
    out.members.push(`    /** The server's positions and turns do not pull back the vehicle its own client drives (they trail it by the ping). */
    @Override
    protected ${I} createInterpolationHandler() {
        ${I} base = super.createInterpolationHandler();
        return new ${I}() {
            @Override
            public net.minecraft.world.entity.InterpolationTracker interpolationTracker() {
                return base.interpolationTracker();
            }

            @Override
            public net.minecraft.core.PositionAndRotation target() {
                return base.target();
            }

            @Override
            public boolean interpolateTo(net.minecraft.world.entity.PositionPath position, float yRot, float xRot, boolean hasRotation) {
                if (${cls}.this.mcedgeKeepsOwnPlace(position == null ? null : position.endPosition())) return true;
                return base.interpolateTo(position, yRot, xRot, hasRotation);
            }

            @Override
            public void interpolate() {
                base.interpolate();
            }

            @Override
            public void applyPredictedMovement(${V} delta) {
                base.applyPredictedMovement(delta);
            }

            @Override
            public boolean hasActiveInterpolation() {
                return base.hasActiveInterpolation();
            }

            @Override
            public void cancel() {
                base.cancel();
            }
        };
    }`, `    @Override
    public void lerpMotion(${V} movement) {
        if (!this.mcedgeDrivenHere()) super.lerpMotion(movement);
    }`);
  } else if (!byMovement) {
    out.ctor.push(`// The server's positions do not pull back the vehicle its own client drives (they trail it by the ping).
this.interpolation = new net.minecraft.world.entity.InterpolationHandler(this) {
            @Override
            public void interpolateTo(${V} position, float yRot, float xRot) {
                if (!${cls}.this.mcedgeKeepsOwnPlace(position)) super.interpolateTo(position, yRot, xRot);
            }
        };`);
    out.members.push(`    @Override
    public void lerpMotion(double x, double y, double z) {
        if (!this.mcedgeDrivenHere()) super.lerpMotion(x, y, z);
    }`);
  } else {
    out.members.push(`    /** The server's positions and turns do not pull back the vehicle its own client drives (they trail it by the ping). */
${onlyClient}    @Override
    public void lerpTo(double x, double y, double z, float yRot, float xRot, int steps${j.legacy ? ", boolean teleport" : ""}) {
        if (!this.mcedgeKeepsOwnPlace(new ${V}(x, y, z))) super.lerpTo(x, y, z, yRot, xRot, steps${j.legacy ? ", teleport" : ""});
    }`, `${onlyClient}    @Override
    public void lerpMotion(double x, double y, double z) {
        if (!this.mcedgeDrivenHere()) super.lerpMotion(x, y, z);
    }`);
  }

  // ---- Lean into turns (client; the renderer rolls the model by it)
  if (bank > 0) {
    out.tickAfter.push(`if (${j.client}) {
            this.mcedgeBankO = this.mcedgeBank;
            float lean = ${plane ? `${ground} ? 0.0F : ` : ""}${M}.clamp(${M}.wrapDegrees(${yaw} - this.yRotO) / ${R(turnRate)}F, -1.0F, 1.0F) * ${R(bank)}F;
            this.mcedgeBank += (lean - this.mcedgeBank) * 0.3F;
        }`);
  }
  return out;
}

/** Third-person camera distance of a vehicle's riders in blocks (Q410); 0 keeps the game's 4 blocks. */
export const cameraDistance = (e: Element) => (isVehicle(e) ? num(e.cameraDistance, 0, 0, 64) : 0);

/** How far away clients see a living entity, in blocks (Q410): a plane's untouched default (64) becomes 160. */
export function trackingRange(e: Element): number {
  const range = Number(e.trackingRange) || 64;
  return (isPlane(e) || isHover(e)) && range === 64 ? 160 : range;
}

/** The client class that plays the vehicles' engine sounds (Q410). */
export const engineSoundsClass = (env: GenEnv) => `${env.project.mod.package}.client.${modClassName(env)}EngineSounds`;

/** A vehicle's top speed in km/h: the engine sound's pitch is highest there (Q410). */
export function topKmh(e: Element): number {
  const kind = movementOf(e);
  const perSecond = kind === "plane" || kind === "hover" ? num(e.flightSpeed, 20, 1, 100)
    : kind === "boat" ? num(e.waterSpeed, 8, 0.5, 100)
      : blocksPerSecond("attribute", Number(e.movementSpeed) || 0.3);
  return Math.max(1, perSecond * 3.6);
}

/** The lean of a vehicle's model into turns, in degrees (0: none). */
export const bankAngle = (e: Element) => (isVehicle(e) ? num(e.bankAngle, 0, 0, 60) : 0);

/** Q412: a vehicle that tows trailers, and one that can be towed (a trailer); any vehicle may be both. */
export const canTow = (e: Element) => isVehicle(e) && e.canTow === true;
export const canBeTowed = (e: Element) => isVehicle(e) && e.canBeTowed === true;
export const isHitched = (e: Element) => canTow(e) || canBeTowed(e);

/** The tow hitch of a tower and the hitch of a trailer: left, up and forward of the feet; Z 0 is just past the hull's end. */
export function hitchPoints(e: Element): { tow?: { x: number; y: number; z: number }; trailer?: { x: number; y: number; z: number } } {
  const r = reach(e);
  const point = (prefix: string, auto: number) => ({
    x: -num(e[`${prefix}X`], 0, -32, 32),
    y: num(e[`${prefix}Y`], 0.5, -16, 32),
    z: num(e[`${prefix}Z`], 0, -64, 64) || auto,
  });
  return {
    ...(canTow(e) ? { tow: point("towHitch", -round(r.back + 0.25)) } : {}),
    ...(canBeTowed(e) ? { trailer: point("trailerHitch", round(r.front + 0.25)) } : {}),
  };
}

/** How far the hitches of a trailer and its tower may get apart before it comes loose, in blocks. */
export const hitchReach = (e: Element) => num(e.hitchReach, 3, 0.5, 32);

export interface TowParts { fields: string[]; members: string[]; defines: string[]; save: string[]; load: string[]; tickAfter: string[] }

/**
 * Towing (Q412). A trailer keeps the link (its tower's UUID, saved; the tower's entity id synced to clients) and tells
 * its tower each tick, so both sides know both ends. The front of a chain moves its trailer after its own move, on the
 * server and on its driver's client: the trailer turns toward the tower's hitch (it pivots about its feet, so it swings
 * into turns like a real trailer) and moves (colliding with blocks, stepping up) so its hitch meets the tower's; then
 * its own trailer follows. It comes loose when it would have to move further than the hitch reach (a teleport) or is
 * left behind by more than that (stuck at a wall), and when its tower is gone. Linked vehicles do not collide with or
 * push each other (entity.ts). The hitching itself, the click with the hitch item and the procedure blocks are in
 * <Mod>Vehicles.
 */
export function towMembers(env: GenEnv, e: Element, cls: string): TowParts {
  const out: TowParts = { fields: [], members: [], defines: [], save: [], load: [], tickAfter: [] };
  if (!isHitched(e)) return out;
  const j = J(env);
  const n = j.n;
  const V = n.vec;
  const D = `${vehiclesClass(env)}.Driven`;
  const Veh = vehiclesClass(env);
  const level = j.legacy ? "this.level" : "this.level()";
  const rad = `-${j.yaw()} * ((float) Math.PI / 180.0F)`;
  const points = hitchPoints(e);
  if (points.tow) {
    const t = points.tow;
    const filter = list<Record<string, unknown>>(e.towableEntities).map((r) => str(r.entity)).filter(Boolean);
    const test = (ref: string) => {
      if (!ref.startsWith("#")) return `${n.entityType}.getKey(other.getType()).toString().equals(${JSON.stringify(qualify(env, ref))})`;
      const id = idExpr(env, qualify(env, ref).slice(1));
      return j.legacy
        ? `net.minecraft.tags.EntityTypeTags.getAllTags().getTagOrEmpty(${id}).contains(other.getType())`
        : `other.getType().builtInRegistryHolder().is(net.minecraft.tags.TagKey.create(net.minecraft.core.registries.Registries.ENTITY_TYPE, ${id}))`;
    };
    out.fields.push(`    /** The tow hitch (Q412): left, up and forward of the feet, in blocks. */
    private static final ${V} TOW_HITCH = new ${V}(${t.x}, ${t.y}, ${t.z});
    /** The trailer this vehicle tows, on both sides (the trailer keeps the link and tells its tower every tick). */
    private ${n.entity} mcedgeTrailerRef;`);
    out.members.push(`    @Override
    public ${n.entity} mcedgeTrailer() {
        ${n.entity} trailer = this.mcedgeTrailerRef;
        if (trailer != null && (!trailer.isAlive() || !(trailer instanceof ${D}) || ((${D}) trailer).mcedgeTower() != this)) this.mcedgeTrailerRef = null;
        return this.mcedgeTrailerRef;
    }`, `    @Override
    public void mcedgeSetTrailer(${n.entity} trailer) {
        this.mcedgeTrailerRef = trailer;
    }`, `    /** Whether this vehicle tows that entity: a vehicle that can be towed${filter.length ? ", of the listed types" : ""}. */
    @Override
    public boolean mcedgeCanTow(${n.entity} other) {
        return other != this && other instanceof ${D} && ((${D}) other).mcedgeTowable()${filter.length ? ` && (${filter.map(test).join(" || ")})` : ""};
    }`, `    /** World position of the tow hitch. */
    @Override
    public ${V} mcedgeTowHitch() {
        return this.position().add(TOW_HITCH.yRot(${rad}));
    }`, `    @Override
    public boolean mcedgeLocallyDriven() {
        return this.mcedgeDrivenHere();
    }`);
    // The front of a chain pulls its trailers after its own move: on the server, and on its driver's client.
    out.tickAfter.push(`if (this.mcedgeTower() == null && (!${j.client} || this.mcedgeDrivenHere()) && this.mcedgeTrailer() instanceof ${D}) ((${D}) this.mcedgeTrailer()).mcedgeFollow(false);`);
  }
  if (points.trailer) {
    const t = points.trailer;
    const reachBlocks = hitchReach(e);
    const DATA = j.legacy
      ? `net.minecraft.network.datasync.DataParameter<Integer> DATA_MCEDGE_TOWER = net.minecraft.network.datasync.EntityDataManager.defineId(${cls}.class, net.minecraft.network.datasync.DataSerializers.INT)`
      : `net.minecraft.network.syncher.EntityDataAccessor<Integer> DATA_MCEDGE_TOWER = net.minecraft.network.syncher.SynchedEntityData.defineId(${cls}.class, net.minecraft.network.syncher.EntityDataSerializers.INT)`;
    out.fields.push(`    /** The trailer hitch (Q412): left, up and forward of the feet, in blocks. */
    private static final ${V} TRAILER_HITCH = new ${V}(${t.x}, ${t.y}, ${t.z});
    /** How far the hitches may get apart before this trailer comes loose, in blocks. */
    private static final double HITCH_REACH = ${reachBlocks};
    /** The entity id of the tower as clients know it, -1 for none. */
    private static final ${DATA};
    /** Server: the tower, and its UUID (saved: the tower is found again after loading). */
    private ${n.entity} mcedgeTowerRef;
    private java.util.UUID mcedgeTowerId;
    /** Server: ticks spent looking for a saved tower that is not loaded. */
    private int mcedgeTowerLost;`);
    out.defines.push(j.legacy ? "this.entityData.define(DATA_MCEDGE_TOWER, -1);" : "builder.define(DATA_MCEDGE_TOWER, -1);");
    out.save.push('if (this.mcedgeTowerId != null) tag.putString("McedgeTower", this.mcedgeTowerId.toString());');
    out.load.push(`String mcedgeTower = ${j.legacy || env.mc === "1.21.1" ? 'tag.getString("McedgeTower")' : 'tag.getStringOr("McedgeTower", "")'};`,
      "this.mcedgeTowerId = mcedgeTower.isEmpty() ? null : java.util.UUID.fromString(mcedgeTower);");
    // A tower that was only unloaded (chunk, dimension) is looked for again; one that died or was removed lets go.
    // (1.16.5 cannot tell the two apart: there it lets go.)
    const gone = j.legacy ? "" : "tower.getRemovalReason() == null || tower.getRemovalReason().shouldDestroy()";
    const serverLevel = j.legacy ? "net.minecraft.world.server.ServerWorld" : "net.minecraft.server.level.ServerLevel";
    const turn = (v: string) => `${j.setYaw(v)}\n        this.yBodyRot = ${v};\n        this.yHeadRot = ${v};`;
    const M = j.legacy ? "net.minecraft.util.math.MathHelper" : "net.minecraft.util.Mth";
    out.members.push(`    @Override
    public ${n.entity} mcedgeTower() {
        if (${j.client}) {
            int id = this.entityData.get(DATA_MCEDGE_TOWER);
            return id < 0 ? null : ${level}.getEntity(id);
        }
        return this.mcedgeTowerRef;
    }`, `    /** Server: hitches this trailer to a tower, or lets go (null). <Mod>Vehicles.hitch checks the pair. */
    @Override
    public void mcedgeSetTower(${n.entity} tower) {
        if (${j.client}) return;
        this.mcedgeTowerRef = tower;
        this.mcedgeTowerId = tower == null ? null : tower.getUUID();
        this.mcedgeTowerLost = 0;
        this.entityData.set(DATA_MCEDGE_TOWER, tower == null ? -1 : tower.getId());
    }`, `    @Override
    public boolean mcedgeTowable() {
        return true;
    }`, `    @Override
    public double mcedgeHitchReach() {
        return HITCH_REACH;
    }`, `    /** World position of the trailer hitch. */
    @Override
    public ${V} mcedgeTrailerHitch() {
        return this.position().add(TRAILER_HITCH.yRot(${rad}));
    }`, `    /** Keeps the link: finds a saved tower again once it is loaded, lets go of one that is gone, tells the tower it tows this one. */
    private void mcedgeKeepHitch() {
        if (!${j.client}) {
            ${n.entity} tower = this.mcedgeTowerRef;
            if (tower != null && !tower.isAlive()) {${gone ? `
                if (${gone}) {
                    ${Veh}.unhitch(this);
                    return;
                }
                this.mcedgeTowerRef = null;
                this.entityData.set(DATA_MCEDGE_TOWER, -1);` : `
                ${Veh}.unhitch(this);
                return;`}
            }
            if (this.mcedgeTowerRef == null && this.mcedgeTowerId != null) {
                ${n.entity} found = ((${serverLevel}) ${level}).getEntity(this.mcedgeTowerId);
                if (found instanceof ${D} && found.isAlive() && ((${D}) found).mcedgeCanTow(this) && (((${D}) found).mcedgeTrailer() == null || ((${D}) found).mcedgeTrailer() == this)) {
                    java.util.UUID id = this.mcedgeTowerId;
                    this.mcedgeSetTower(found);
                    this.mcedgeTowerId = id;
                } else if (++this.mcedgeTowerLost > 100) {
                    // Not loaded within five seconds: it lets go.
                    this.mcedgeTowerId = null;
                    this.mcedgeTowerLost = 0;
                }
            }
        }
        ${n.entity} tower = this.mcedgeTower();
        if (tower instanceof ${D} && ((${D}) tower).mcedgeTrailer() != this) ((${D}) tower).mcedgeSetTrailer(this);
    }`, `    /**
     * Follows the tower: turns toward its hitch (pivoting about the feet, so it swings into turns) and moves so the two
     * hitches meet; \`snap\` puts it straight behind the tower instead. Comes loose when it would have to jump further than
     * the hitch reach or is left behind by more than that. Its own trailer follows next.
     */
    @Override
    public void mcedgeFollow(boolean snap) {
        ${n.entity} tower = this.mcedgeTower();
        if (!(tower instanceof ${D})) return;
        ${V} hitch = ((${D}) tower).mcedgeTowHitch();
        float yaw = ${j.yaw("tower")};
        if (!snap) {
            double dx = hitch.x - this.getX();
            double dz = hitch.z - this.getZ();
            yaw = ${j.yaw()};
            if (dx * dx + dz * dz > 1.0E-6) yaw += ${M}.wrapDegrees((float) Math.toDegrees(Math.atan2(-dx, dz) - Math.atan2(-TRAILER_HITCH.x, TRAILER_HITCH.z)) - yaw);
        }
        ${V} own = TRAILER_HITCH.yRot(-yaw * ((float) Math.PI / 180.0F));
        ${turn("yaw")}
        if (snap) {
            this.yRotO = yaw;
            this.setPos(hitch.x - own.x, hitch.y - own.y, hitch.z - own.z);${j.legacy ? `
            // 1.16.5 files an entity under its chunk only after a move or its next tick: a search by area in the same tick finds it there.
            if (${level} instanceof net.minecraft.world.server.ServerWorld) ((net.minecraft.world.server.ServerWorld) ${level}).updateChunkPos(this);` : ""}
        } else {
            ${V} delta = new ${V}(hitch.x - own.x - this.getX(), 0.0, hitch.z - own.z - this.getZ());
            if (delta.lengthSqr() > HITCH_REACH * HITCH_REACH) {
                ${Veh}.unhitch(this);
                return;
            }
${j.v26 ? `            // The tower's driver follows on its client too: 26.3 (dev runs) refuses a SELF move there, a PLAYER one counts as moved on both sides.
            this.move(${j.client} ? ${j.mover}.PLAYER : ${j.mover}.SELF, delta);` : `            this.move(${j.mover}.SELF, delta);`}
            if (this.mcedgeTrailerHitch().distanceTo(hitch) > HITCH_REACH) {
                ${Veh}.unhitch(this);
                return;
            }
        }${hullBoxes(e).length ? "\n        this.mcedgePlaceHull();" : ""}
        for (${n.entity} rider : this.getPassengers()) this.positionRider(rider);
        ${n.entity} next = this.mcedgeTrailer();
        if (next instanceof ${D}) ((${D}) next).mcedgeFollow(snap);
    }`);
    out.tickAfter.unshift("this.mcedgeKeepHitch();");
  }
  return out;
}
