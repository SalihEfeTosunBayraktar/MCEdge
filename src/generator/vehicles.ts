import { str } from "./java.ts";
import { cameraDistance, engineSoundsClass, hullBoxes, isHover, isSeated, isVehicle, seats, tell, vehiclesClass } from "./mob/vehicle.ts";
import { procedureBuild } from "./procedures.ts";
import { modClassName } from "./registries.ts";
import type { GenEnv, JavaSourceFile } from "./typeModule.ts";

/**
 * <Mod>Vehicles (Q406): what the mod's vehicles share, written once.
 *
 * - `Seated`: implemented by every living entity with seats and every vehicle; the seat procedure blocks call it
 *   (seat of a rider, driver of a vehicle, switch seat, board a seat) through the static methods here, which also
 *   answer for other mobs (list index, controlling passenger).
 * - `Hull`: one solid, clickable box of a vehicle's hull. NeoForge and Forge have part entities (the level lists them
 *   for collisions and clicks, the server finds them by id); Fabric has none, so the box is a plain entity and two
 *   mixins add the loaded vehicles' boxes to Level.getEntities and ServerLevel.getEntityOrPart, as the game does for the
 *   ender dragon's parts.
 * - Forced riding past the last seat: 1.21.5+ asks the vehicle (couldAcceptPassenger, in the entity class); Forge
 *   1.16.5 has no such check, so its mount event is cancelled.
 * - `Hovering` (Q484): a hover vehicle keeps its driver in the air while the sneak key sinks it; the mount event
 *   (NeoForge, Forge) or a mixin on Player.wantsToStopRiding (Fabric) refuses the dismount.
 * - "Hide other riders in first person": a client mixin on the entity render dispatcher (NeoForge and Fabric), the
 *   living render event on Forge 1.16.5.
 */

interface Mixin { id: string; code: string; client: boolean }

/** Whether procedures call <Mod>Vehicles (the seat procedure blocks). */
const procedureUsesVehicles = (env: GenEnv) =>
  [...procedureBuild(env).compiled.values()].some((c) => `${c.source}${c.clientSource ?? ""}`.includes(`${modClassName(env)}Vehicles.`));

export function vehicleOutputs(env: GenEnv): { sources: JavaSourceFile[]; init: string[]; clientInit: string[]; mixins: Mixin[] } {
  const mobs = (env.generated.living_entity ?? []).filter(isSeated);
  if (!mobs.length && !procedureUsesVehicles(env)) return { sources: [], init: [], clientInit: [], mixins: [] };
  const hulls = mobs.some((e) => hullBoxes(e).length > 0);
  const hides = mobs.some((e) => e.hideRidersInFirstPerson === true);
  const legacy = env.mc === "1.16.5";
  const V = vehiclesClass(env);
  const init: string[] = [];
  const clientInit: string[] = [];
  const mixins: Mixin[] = [];
  if (legacy && mobs.some((e) => seats(e).length)) {
    init.push(`net.minecraftforge.common.MinecraftForge.EVENT_BUS.addListener(net.minecraftforge.eventbus.api.EventPriority.NORMAL, false, net.minecraftforge.event.entity.EntityMountEvent.class, event -> {
            // Forced riding (summoned passengers) past the last seat is refused, as couldAcceptPassenger does on 1.21.5+.
            if (event.isMounting() && event.getEntityBeingMounted() instanceof ${V}.Seated && !((${V}.Seated) event.getEntityBeingMounted()).mcedgeHasFreeSeat()) event.setCanceled(true);
        });`);
  }
  const hovers = mobs.some(isHover);
  if (hovers && env.loader === "fabric") mixins.push(hoverMixin(env));
  else if (hovers) {
    const bus = legacy ? "net.minecraftforge.common.MinecraftForge.EVENT_BUS.addListener(net.minecraftforge.eventbus.api.EventPriority.NORMAL, false, net.minecraftforge.event.entity.EntityMountEvent.class"
      : "net.neoforged.neoforge.common.NeoForge.EVENT_BUS.addListener(net.neoforged.bus.api.EventPriority.NORMAL, false, net.neoforged.neoforge.event.entity.EntityMountEvent.class";
    init.push(`${bus}, event -> {
            // Q484: in the air the sneak key sinks a hover vehicle, so it does not let the rider out.
            if (event.isDismounting() && event.getEntityBeingMounted() instanceof ${V}.Hovering && event.getEntityBeingMounted().isAlive()
                    && event.getEntityMounting().isAlive() && event.getEntityMounting().isShiftKeyDown()
                    && ((${V}.Hovering) event.getEntityBeingMounted()).mcedgeKeepsRider()) event.setCanceled(true);
        });`);
  }
  if (hides && legacy) {
    clientInit.push(`net.minecraftforge.common.MinecraftForge.EVENT_BUS.addListener(net.minecraftforge.eventbus.api.EventPriority.NORMAL, false, net.minecraftforge.client.event.RenderLivingEvent.Pre.class, event -> {
            net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
            net.minecraft.entity.Entity entity = event.getEntity();
            net.minecraft.entity.Entity camera = mc.getCameraEntity();
            net.minecraft.entity.Entity vehicle = entity.getVehicle();
            if (camera != null && entity != camera && vehicle != null && vehicle == camera.getVehicle() && mc.options.getCameraType().isFirstPerson()
                    && vehicle instanceof ${V}.Seated && ((${V}.Seated) vehicle).mcedgeHidesRiders()) event.setCanceled(true);
        });`);
  }
  if (hides && !legacy) mixins.push(hideRidersMixin(env));
  if (hulls && env.loader === "fabric") mixins.push(...hullMixins(env));
  // Q410: a vehicle's camera distance. 26.3 reads the vehicle's camera distance attribute itself (entity.ts).
  if (env.mc !== "26.3" && mobs.some((e) => cameraDistance(e) > 0)) {
    if (env.loader === "fabric") mixins.push(cameraMixin(env));
    else clientInit.push(cameraListener(env));
  }
  const sources = [helperSource(env, hulls)];
  if (hovers) sources[0].code = sources[0].code.replace("    /** A mob with seat slots", `    /** A vehicle that flies without wings (Q484). */
    public interface Hovering {
        /** Whether the sneak key sinks it instead of letting the rider out. */
        boolean mcedgeKeepsRider();
    }

    /** A mob with seat slots`);
  if (mobs.some((e) => isVehicle(e) && str(e.engineSound))) sources.push(engineSoundsSource(env));
  return { sources, init, clientInit, mixins };
}

function helperSource(env: GenEnv, hulls: boolean): JavaSourceFile {
  const pkg = env.project.mod.package;
  const cls = `${modClassName(env)}Vehicles`;
  const legacy = env.mc === "1.16.5";
  const E = legacy ? "net.minecraft.entity.Entity" : "net.minecraft.world.entity.Entity";
  const client = (x: string) => (legacy ? `${x}.level.isClientSide` : `${x}.level().isClientSide()`);
  const Vec = legacy ? "net.minecraft.util.math.vector.Vector3d" : "net.minecraft.world.phys.Vec3";
  const code = `package ${pkg}.entity;

/** Generated by MCEdge: seats and hulls of this mod's vehicles (Q406) and the seat procedure blocks. */
public final class ${cls} {
    private ${cls}() {}

    /** A mob with seat slots: every rider keeps its seat until it gets out; seat 0 is the driver's. */
    public interface Seated {
        int mcedgeSeatOf(${E} rider);

        /** The rider that steers: the one in seat 0 (of a vehicle only a player), or null. */
        ${E} mcedgeDriver();

        /** Gets a rider in at a seat (-1: the first free one), or moves one of its riders there; false when taken. */
        boolean mcedgeBoard(${E} rider, int seat);

        /** Moves a rider to the free seat it looks at, else to the next free seat. */
        void mcedgeSwitchSeat(${E} rider);

        boolean mcedgeHasFreeSeat();

        /** Whether a rider looking from its own eyes sees the other riders. */
        boolean mcedgeHidesRiders();
    }

    /** A vehicle (Q410): what the fuel, speed and driver procedure blocks, overlays and the camera read, on both sides. */
    public interface Driven {
        /** Ticks of driving left in the tank (a client knows it to the second). */
        int mcedgeFuelLeft();

        /** Ticks of driving a full tank holds; 0 without a fuel system. */
        int mcedgeFuelTank();

        /** Speed in km/h, smoothed over a few ticks. */
        double mcedgeSpeedKmh();

        /** Third-person camera distance of its riders in blocks; 0 keeps the game's. */
        float mcedgeCameraDistance();

        // Towing (Q412): a vehicle that can tow pulls a trailer by its hitch; one that can be towed follows a tower.

        /** The vehicle towing this one, or null. */
        default ${E} mcedgeTower() {
            return null;
        }

        /** Server: hitches this trailer to a tower (null: lets go); hitch() and unhitch() check and call it. */
        default void mcedgeSetTower(${E} tower) {
        }

        /** The trailer this vehicle tows, or null. */
        default ${E} mcedgeTrailer() {
            return null;
        }

        default void mcedgeSetTrailer(${E} trailer) {
        }

        /** Whether this vehicle can tow that entity. */
        default boolean mcedgeCanTow(${E} other) {
            return false;
        }

        /** Whether this vehicle can be towed. */
        default boolean mcedgeTowable() {
            return false;
        }

        /** World position of the tow hitch (a vehicle that can tow). */
        default ${Vec} mcedgeTowHitch() {
            return null;
        }

        /** World position of the trailer hitch (a vehicle that can be towed). */
        default ${Vec} mcedgeTrailerHitch() {
            return null;
        }

        /** How far the hitches may get apart before the trailer comes loose, in blocks. */
        default double mcedgeHitchReach() {
            return 0;
        }

        /** Moves this trailer behind its tower (snap: straight behind it), then its own trailer. */
        default void mcedgeFollow(boolean snap) {
        }

        /** Client: the player at this client drives this vehicle (its trailers move here too). */
        default boolean mcedgeLocallyDriven() {
            return false;
        }
    }

${hulls ? `    /** A box of a vehicle's hull stands for its vehicle (an entity event or a nearest-entity search may find the box). */
    private static ${E} root(${E} entity) {
        return entity instanceof Hull ? ((Hull) entity).getParent() : entity;
    }

` : ""}    /** The vehicle an entity is or rides, or null. */
    private static Driven drivenOf(${E} entity) {
        ${E} vehicle = ${hulls ? "root(entity)" : "entity"};
        if (vehicle instanceof Driven) return (Driven) vehicle;
        return vehicle != null && vehicle.getVehicle() instanceof Driven ? (Driven) vehicle.getVehicle() : null;
    }

    /** Fuel left in the vehicle an entity is or rides, in "ticks", "seconds" or "percent" of the tank; 0 without fuel. */
    public static double fuel(${E} entity, String unit) {
        Driven vehicle = drivenOf(entity);
        if (vehicle == null || vehicle.mcedgeFuelTank() <= 0) return 0;
        int ticks = Math.max(0, vehicle.mcedgeFuelLeft());
        if ("percent".equals(unit)) return Math.min(100.0, ticks * 100.0 / vehicle.mcedgeFuelTank());
        return "seconds".equals(unit) ? Math.ceil(ticks / 20.0) : ticks;
    }

    /** The fuel gauge step, 0 to steps: 0 only when the tank is empty, steps when it is full. */
    public static double fuelStep(${E} entity, double steps) {
        Driven vehicle = drivenOf(entity);
        int n = Math.max(1, (int) Math.round(steps));
        if (vehicle == null || vehicle.mcedgeFuelTank() <= 0) return 0;
        return Math.min(n, (int) Math.ceil(Math.max(0, vehicle.mcedgeFuelLeft()) * (double) n / vehicle.mcedgeFuelTank()));
    }

    /** Whether the vehicle an entity is or rides runs on fuel. */
    public static boolean hasFuelTank(${E} entity) {
        Driven vehicle = drivenOf(entity);
        return vehicle != null && vehicle.mcedgeFuelTank() > 0;
    }

    /** Speed in km/h of the vehicle an entity is or rides, else of what the entity rides, else of the entity. */
    public static double speedKmh(${E} entity) {
        Driven vehicle = drivenOf(entity);
        if (vehicle != null) return vehicle.mcedgeSpeedKmh();
        if (entity == null) return 0;
        ${E} moving = entity.getRootVehicle();
        return Math.sqrt(Math.pow(moving.getX() - moving.xo, 2) + Math.pow(moving.getY() - moving.yo, 2) + Math.pow(moving.getZ() - moving.zo, 2)) * 72.0;
    }

    /** Whether an entity steers the vehicle it rides. */
    public static boolean isDriver(${E} entity) {
        return entity != null && entity.getVehicle() != null && driverOf(entity.getVehicle()) == entity;
    }

    /** The third-person camera distance for a camera entity: its vehicle's when that is larger. */
    public static float cameraDistance(${E} camera, float distance) {
        if (camera == null || !(camera.getVehicle() instanceof Driven)) return distance;
        return Math.max(distance, ((Driven) camera.getVehicle()).mcedgeCameraDistance());
    }

${towCode(env, hulls)}
    /** The seat number of a rider (1 is the driver's), 0 when it rides nothing. */
    public static int seatOf(${E} rider) {
        if (rider == null || rider.getVehicle() == null) return 0;
        ${E} vehicle = rider.getVehicle();
        if (vehicle instanceof Seated) return ((Seated) vehicle).mcedgeSeatOf(rider) + 1;
        return vehicle.getPassengers().indexOf(rider) + 1;
    }

    /** The rider that steers a vehicle, or null. */
    public static ${E} driverOf(${E} entity) {
        ${E} vehicle = ${hulls ? "root(entity)" : "entity"};
        if (vehicle == null) return null;
        if (vehicle instanceof Seated) return ((Seated) vehicle).mcedgeDriver();
        return vehicle.getControllingPassenger();
    }

    public static void switchSeat(${E} rider) {
        if (rider != null && rider.getVehicle() instanceof Seated) ((Seated) rider.getVehicle()).mcedgeSwitchSeat(rider);
    }

    /** Gets a rider into a vehicle at a seat number (1 is the driver's; 0 the first free seat). */
    public static void board(${E} rider, ${E} entity, double seat) {
        ${E} vehicle = ${hulls ? "root(entity)" : "entity"};
        if (rider == null || vehicle == null || rider == vehicle || ${client("rider")}) return;
        int index = (int) Math.round(seat) - 1;
        if (vehicle instanceof Seated) ((Seated) vehicle).mcedgeBoard(rider, Math.max(index, -1));
        else if (index <= 0) rider.startRiding(vehicle);
    }
${hulls ? hullCode(env) : ""}}
`;
  return { path: `${pkg.replaceAll(".", "/")}/entity/${cls}.java`, code };
}

/** The hull box entity per engine, and Fabric's list of loaded vehicles with a hull. */
function hullCode(env: GenEnv): string {
  const legacy = env.mc === "1.16.5";
  const v26 = env.mc === "26.3";
  if (legacy) {
    return `
    /** One box of a vehicle's hull (a Forge part entity): solid, clickable, it passes clicks and hits to the vehicle. */
    public static final class Hull extends net.minecraftforge.entity.PartEntity<net.minecraft.entity.MobEntity> {
        public final double left;
        public final double up;
        public final double forward;
        public final double width;
        public final double height;
        private final net.minecraft.entity.EntitySize size;

        public Hull(net.minecraft.entity.MobEntity parent, double[] box) {
            super(parent);
            this.left = box[0];
            this.up = box[1];
            this.forward = box[2];
            this.width = box[3];
            this.height = box[4];
            this.size = net.minecraft.entity.EntitySize.scalable((float) box[3], (float) box[4]);
            this.refreshDimensions();
        }

        /** Moves the box to a point, also as where it was (it has no interpolation of its own). */
        public void mcedgeMoveTo(double x, double y, double z) {
            this.xo = this.getX();
            this.yo = this.getY();
            this.zo = this.getZ();
            this.xOld = this.getX();
            this.yOld = this.getY();
            this.zOld = this.getZ();
            this.setPos(x, y, z);
        }

        @Override
        protected void defineSynchedData() {
        }

        @Override
        protected void readAdditionalSaveData(net.minecraft.nbt.CompoundNBT tag) {
        }

        @Override
        protected void addAdditionalSaveData(net.minecraft.nbt.CompoundNBT tag) {
        }

        @Override
        public boolean isPickable() {
            return true;
        }

        @Override
        public boolean canBeCollidedWith() {
            return true;
        }

        /**
         * Q418: Forge 1.16.5 puts part entities into the server's entity list with the vehicle's type, so @e selectors
         * (which keep only living entities) would find, count and kill the boxes too. On the server they count as not
         * alive; newer engines keep parts out of that list. Clicks, hits and collisions do not ask.
         */
        @Override
        public boolean isAlive() {
            return this.level.isClientSide && super.isAlive();
        }

        /** The vehicle's riders and the vehicle itself do not collide with its hull. */
        @Override
        public net.minecraft.entity.Entity getRootVehicle() {
            return this.getParent().getRootVehicle();
        }

        @Override
        public boolean hurt(net.minecraft.util.DamageSource source, float amount) {
            return this.getParent().hurt(source, amount);
        }

        @Override
        public net.minecraft.util.ActionResultType interactAt(net.minecraft.entity.player.PlayerEntity player, net.minecraft.util.math.vector.Vector3d location, net.minecraft.util.Hand hand) {
            return this.getParent().interactAt(player, this.position().add(location).subtract(this.getParent().position()), hand);
        }

        @Override
        public net.minecraft.util.ActionResultType interact(net.minecraft.entity.player.PlayerEntity player, net.minecraft.util.Hand hand) {
            return this.getParent().interact(player, hand);
        }

        @Override
        public net.minecraft.item.ItemStack getPickedResult(net.minecraft.util.math.RayTraceResult target) {
            return this.getParent().getPickedResult(target);
        }

        @Override
        public boolean is(net.minecraft.entity.Entity other) {
            return this == other || this.getParent() == other;
        }

        @Override
        public net.minecraft.entity.EntitySize getDimensions(net.minecraft.entity.Pose pose) {
            return this.size != null ? this.size : super.getDimensions(pose);
        }
    }
`;
  }
  const fabric = env.loader === "fabric";
  const [input, output] = v26 ? ["net.minecraft.world.level.storage.ValueInput input", "net.minecraft.world.level.storage.ValueOutput output"] : ["net.minecraft.nbt.CompoundTag tag", "net.minecraft.nbt.CompoundTag tag"];
  const base = fabric ? "net.minecraft.world.entity.Entity" : "net.neoforged.neoforge.entity.PartEntity<net.minecraft.world.entity.Mob>";
  const P = "net.minecraft.world.entity.player.Player";
  const H = "net.minecraft.world.InteractionHand";
  const R = "net.minecraft.world.InteractionResult";
  const Vec = "net.minecraft.world.phys.Vec3";
  const parent = fabric ? "this.parent" : "this.getParent()";
  const interact = v26
    ? `        @Override
        public ${R} interact(${P} player, ${H} hand, ${Vec} location) {
            return ${parent}.interact(player, hand, this.position().add(location).subtract(${parent}.position()));
        }`
    : `        @Override
        public ${R} interactAt(${P} player, ${Vec} location, ${H} hand) {
            return ${parent}.interactAt(player, this.position().add(location).subtract(${parent}.position()), hand);
        }

        @Override
        public ${R} interact(${P} player, ${H} hand) {
            return ${parent}.interact(player, hand);
        }`;
  const fabricList = fabric ? `
    /** A vehicle with a hull boxes; the level mixins (VehicleHullMixin, VehicleHullServerMixin) ask it for them. */
    public interface Hulled {
        Hull[] mcedgeHull();
    }

    /** The vehicles with a hull that ticked in a level and are not removed (Fabric has no part entities). */
    public static final java.util.List<net.minecraft.world.entity.Entity> HULLED = new java.util.concurrent.CopyOnWriteArrayList<>();

    /** Level.getEntities: adds the hull boxes in the box, like the game adds the ender dragon's parts. */
    public static void addHullParts(net.minecraft.world.level.Level level, net.minecraft.world.entity.Entity except, net.minecraft.world.phys.AABB box, java.util.function.Predicate<? super net.minecraft.world.entity.Entity> predicate, java.util.List<net.minecraft.world.entity.Entity> out) {
        if (HULLED.isEmpty()) return;
        for (net.minecraft.world.entity.Entity vehicle : HULLED) {
            if (vehicle.isRemoved()) {
                HULLED.remove(vehicle);
                continue;
            }
            if (vehicle.level() != level || vehicle == except) continue;
            for (Hull part : ((Hulled) vehicle).mcedgeHull()) {
                if (part != except && part.getBoundingBox().intersects(box) && predicate.test(part)) out.add(part);
            }
        }
    }

    /** ServerLevel.getEntityOrPart: a hull box by its id (a client clicked it). */
    public static net.minecraft.world.entity.Entity hullPart(net.minecraft.world.level.Level level, int id) {
        for (net.minecraft.world.entity.Entity vehicle : HULLED) {
            if (vehicle.isRemoved() || vehicle.level() != level) continue;
            for (Hull part : ((Hulled) vehicle).mcedgeHull()) if (part.getId() == id) return part;
        }
        return null;
    }
` : "";
  return `${fabricList}
    /** One box of a vehicle's hull${fabric ? "" : " (a NeoForge part entity)"}: solid, clickable, it passes clicks and hits to the vehicle. */
    public static final class Hull extends ${base} {${fabric ? "\n        private final net.minecraft.world.entity.Mob parent;" : ""}
        public final double left;
        public final double up;
        public final double forward;
        public final double width;
        public final double height;
        private final net.minecraft.world.entity.EntityDimensions size;

        public Hull(net.minecraft.world.entity.Mob parent, double[] box) {
            ${fabric ? "super(parent.getType(), parent.level());\n            this.parent = parent;" : "super(parent);"}
            this.left = box[0];
            this.up = box[1];
            this.forward = box[2];
            this.width = box[3];
            this.height = box[4];
            this.size = net.minecraft.world.entity.EntityDimensions.scalable((float) box[3], (float) box[4]);
            this.refreshDimensions();
        }
${fabric ? `
        public net.minecraft.world.entity.Mob getParent() {
            return this.parent;
        }
` : ""}
        /** Moves the box to a point, also as where it was (it has no interpolation of its own). */
        public void mcedgeMoveTo(double x, double y, double z) {
            this.xo = this.getX();
            this.yo = this.getY();
            this.zo = this.getZ();
            this.xOld = this.getX();
            this.yOld = this.getY();
            this.zOld = this.getZ();
            this.setPos(x, y, z);
        }

        @Override
        protected void defineSynchedData(net.minecraft.network.syncher.SynchedEntityData.Builder builder) {
        }

        @Override
        protected void readAdditionalSaveData(${input}) {
        }

        @Override
        protected void addAdditionalSaveData(${output}) {
        }

        @Override
        public boolean isPickable() {
            return true;
        }

        @Override
        public boolean canBeCollidedWith(${v26 ? "net.minecraft.world.entity.Entity other" : ""}) {
            return true;
        }

        /** The vehicle's riders and the vehicle itself do not collide with its hull. */
        @Override
        public net.minecraft.world.entity.Entity getRootVehicle() {
            return ${parent}.getRootVehicle();
        }

        @Override
        public boolean ${env.mc === "1.21.1" ? "hurt(" : "hurtServer(net.minecraft.server.level.ServerLevel level, "}net.minecraft.world.damagesource.DamageSource source, float amount) {
            return ${parent}.${env.mc === "1.21.1" ? "hurt(" : "hurtServer(level, "}source, amount);
        }

${interact}

        @Override
        public net.minecraft.world.item.ItemStack getPickResult() {
            return ${parent}.getPickResult();
        }

        @Override
        public boolean is(net.minecraft.world.entity.Entity other) {
            return this == other || ${parent} == other;
        }

        @Override
        public net.minecraft.world.entity.EntityDimensions getDimensions(net.minecraft.world.entity.Pose pose) {
            return this.size != null ? this.size : super.getDimensions(pose);
        }

        @Override
        public boolean shouldBeSaved() {
            return false;
        }
    }
`;
}

/** Fabric: the hull boxes join the level's entity queries (collisions, clicks) and the server finds them by id. */
function hullMixins(env: GenEnv): Mixin[] {
  const m = "org.spongepowered.asm.mixin";
  const pkg = env.project.mod.package;
  const V = vehiclesClass(env);
  return [{
    id: "VehicleHullMixin",
    client: false,
    code: `package ${pkg}.mixin;

/** Generated by MCEdge: the hull boxes of this mod's vehicles are found by Level.getEntities, as the ender dragon's parts are. */
@${m}.Mixin(net.minecraft.world.level.Level.class)
public abstract class VehicleHullMixin {
    @${m}.injection.Inject(method = "getEntities(Lnet/minecraft/world/entity/Entity;Lnet/minecraft/world/phys/AABB;Ljava/util/function/Predicate;)Ljava/util/List;", at = @${m}.injection.At("RETURN"))
    private void ${env.modId}$hullParts(net.minecraft.world.entity.Entity except, net.minecraft.world.phys.AABB box, java.util.function.Predicate<? super net.minecraft.world.entity.Entity> predicate, ${m}.injection.callback.CallbackInfoReturnable<java.util.List<net.minecraft.world.entity.Entity>> result) {
        ${V}.addHullParts((net.minecraft.world.level.Level) (Object) this, except, box, predicate, result.getReturnValue());
    }
}
`,
  }, {
    id: "VehicleHullServerMixin",
    client: false,
    code: `package ${pkg}.mixin;

/** Generated by MCEdge: a click on a hull box of this mod's vehicles reaches it (the server looks the box up by id). */
@${m}.Mixin(net.minecraft.server.level.ServerLevel.class)
public abstract class VehicleHullServerMixin {
    @${m}.injection.Inject(method = "getEntityOrPart", at = @${m}.injection.At("RETURN"), cancellable = true)
    private void ${env.modId}$hullPart(int id, ${m}.injection.callback.CallbackInfoReturnable<net.minecraft.world.entity.Entity> result) {
        if (result.getReturnValue() != null) return;
        net.minecraft.world.entity.Entity part = ${V}.hullPart((net.minecraft.world.level.Level) (Object) this, id);
        if (part != null) result.setReturnValue(part);
    }
}
`,
  }];
}

/** A rider looking from its own eyes does not see the other riders of a vehicle that hides them. */
function hoverMixin(env: GenEnv): Mixin {
  const m = "org.spongepowered.asm.mixin";
  return {
    id: "VehicleHoverMixin",
    client: false,
    code: `package ${env.project.mod.package}.mixin;

/** Generated by MCEdge: in the air the sneak key sinks a hover vehicle instead of letting the rider out (Q484). */
@${m}.Mixin(net.minecraft.world.entity.player.Player.class)
public abstract class VehicleHoverMixin {
    @${m}.injection.Inject(method = "wantsToStopRiding", at = @${m}.injection.At("HEAD"), cancellable = true)
    private void mcedgeSinkInstead(${m}.injection.callback.CallbackInfoReturnable<Boolean> result) {
        if (((net.minecraft.world.entity.player.Player) (Object) this).getVehicle() instanceof ${vehiclesClass(env)}.Hovering hovering && hovering.mcedgeKeepsRider()) result.setReturnValue(false);
    }
}
`,
  };
}

function hideRidersMixin(env: GenEnv): Mixin {
  const m = "org.spongepowered.asm.mixin";
  const V = vehiclesClass(env);
  const extra = env.mc === "26.3" ? ", float partialTicks" : "";
  return {
    id: "VehicleRidersMixin",
    client: true,
    code: `package ${env.project.mod.package}.mixin;

/** Generated by MCEdge: in first person the other riders of a vehicle with "hide other riders" are not drawn. */
@${m}.Mixin(net.minecraft.client.renderer.entity.EntityRenderDispatcher.class)
public abstract class VehicleRidersMixin {
    @${m}.injection.Inject(method = "shouldRender", at = @${m}.injection.At("HEAD"), cancellable = true)
    private void ${env.modId}$hideRiders(net.minecraft.world.entity.Entity entity, net.minecraft.client.renderer.culling.Frustum frustum, double x, double y, double z${extra}, ${m}.injection.callback.CallbackInfoReturnable<Boolean> result) {
        net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
        net.minecraft.world.entity.Entity camera = mc.getCameraEntity();
        net.minecraft.world.entity.Entity vehicle = entity.getVehicle();
        if (camera != null && entity != camera && vehicle != null && vehicle == camera.getVehicle() && mc.options.getCameraType().isFirstPerson()
                && vehicle instanceof ${V}.Seated seated && seated.mcedgeHidesRiders()) result.setReturnValue(false);
    }
}
`,
  };
}

/** Fabric 1.21.5 (Q410): the camera keeps the distance of the vehicle its entity rides (26.3 has an attribute for it). */
function cameraMixin(env: GenEnv): Mixin {
  const m = "org.spongepowered.asm.mixin";
  return {
    id: "VehicleCameraMixin",
    client: true,
    code: `package ${env.project.mod.package}.mixin;

/** Generated by MCEdge: in third person the camera of a rider stays as far back as its vehicle's camera distance. */
@${m}.Mixin(net.minecraft.client.Camera.class)
public abstract class VehicleCameraMixin {
    @${m}.injection.ModifyVariable(method = "getMaxZoom", at = @${m}.injection.At("HEAD"), argsOnly = true)
    private float ${env.modId}$vehicleDistance(float distance) {
        return ${vehiclesClass(env)}.cameraDistance(((net.minecraft.client.Camera) (Object) this).getEntity(), distance);
    }
}
`,
  };
}

/**
 * NeoForge 1.21.5 and Forge 1.16.5 (Q410): the camera keeps the distance of the vehicle its entity rides. NeoForge has
 * an event for it; Forge 1.16.5 has none, so after the camera is set up it is moved back the rest of the way (by the
 * camera's own collision-checked zoom, found by its SRG names), unless a wall already held it closer than the game's 4.
 */
function cameraListener(env: GenEnv): string {
  const V = vehiclesClass(env);
  if (env.mc !== "1.16.5") {
    return `net.neoforged.neoforge.common.NeoForge.EVENT_BUS.addListener(net.neoforged.bus.api.EventPriority.NORMAL, false, net.neoforged.neoforge.client.event.CalculateDetachedCameraDistanceEvent.class, event -> {
            event.setDistance(${V}.cameraDistance(event.getCamera().getEntity(), event.getDistance()));
        });`;
  }
  const C = "net.minecraft.client.renderer.ActiveRenderInfo";
  const find = "net.minecraftforge.fml.common.ObfuscationReflectionHelper.findMethod";
  return `final java.lang.reflect.Method[] mcedgeCameraMoves = new java.lang.reflect.Method[2];
        net.minecraftforge.common.MinecraftForge.EVENT_BUS.addListener(net.minecraftforge.eventbus.api.EventPriority.NORMAL, false, net.minecraftforge.client.event.EntityViewRenderEvent.CameraSetup.class, event -> {
            ${C} camera = event.getInfo();
            net.minecraft.entity.Entity entity = camera.getEntity();
            float distance = ${V}.cameraDistance(entity, 0.0F);
            if (distance <= 4.0F || !camera.isDetached()) return;
            double gone = camera.getPosition().distanceTo(entity.getEyePosition((float) event.getRenderPartialTicks()));
            if (gone < 3.9) return;
            try {
                if (mcedgeCameraMoves[0] == null) {
                    mcedgeCameraMoves[0] = ${find}(${C}.class, "func_216779_a", double.class);
                    mcedgeCameraMoves[1] = ${find}(${C}.class, "func_216782_a", double.class, double.class, double.class);
                }
                double more = (double) mcedgeCameraMoves[0].invoke(camera, distance - gone);
                mcedgeCameraMoves[1].invoke(camera, -more, 0.0, 0.0);
            } catch (ReflectiveOperationException | RuntimeException failed) {
                // The game's camera distance stays.
            }
        });`;
}

/** The client class that plays the engine sounds of the mod's vehicles (Q410), loaded only on the physical client. */
function engineSoundsSource(env: GenEnv): JavaSourceFile {
  const legacy = env.mc === "1.16.5";
  const cls = engineSoundsClass(env);
  const simple = cls.slice(cls.lastIndexOf(".") + 1);
  const E = legacy ? "net.minecraft.entity.Entity" : "net.minecraft.world.entity.Entity";
  const S = legacy ? "net.minecraft.util.SoundEvent" : "net.minecraft.sounds.SoundEvent";
  const base = legacy ? "net.minecraft.client.audio.TickableSound" : "net.minecraft.client.resources.sounds.AbstractTickableSoundInstance";
  const instance = legacy ? "net.minecraft.client.audio.ISound" : "net.minecraft.client.resources.sounds.SoundInstance";
  const superCall = legacy ? "super(sound, net.minecraft.util.SoundCategory.NEUTRAL);" : `super(sound, net.minecraft.sounds.SoundSource.NEUTRAL, ${instance}.createUnseededRandom());`;
  const code = `package ${env.project.mod.package}.client;

/** Generated by MCEdge: vehicle engine sounds (Q410), a loop that follows the vehicle while it has a driver, pitched by its speed. */
public final class ${simple} {
    private ${simple}() {}

    /** Starts the engine loop of a vehicle; returns it for playing(). */
    public static Object play(${E} vehicle, ${S} sound, float topKmh) {
        if (sound == null) return null;
        Engine engine = new Engine(vehicle, sound, topKmh);
        net.minecraft.client.Minecraft.getInstance().getSoundManager().play(engine);
        return engine;
    }

    /** Whether an engine loop play() returned still plays. */
    public static boolean playing(Object engine) {
        return engine instanceof Engine && !((Engine) engine).isStopped() && net.minecraft.client.Minecraft.getInstance().getSoundManager().isActive((Engine) engine);
    }

    private static final class Engine extends ${base} {
        private final ${E} vehicle;
        private final float topKmh;
        private int silent;

        Engine(${E} vehicle, ${S} sound, float topKmh) {
            ${superCall}
            this.vehicle = vehicle;
            this.topKmh = topKmh;
            this.looping = true;
            this.delay = 0;
            this.volume = 0.6F;
            this.pitch = 0.7F;
            this.x = vehicle.getX();
            this.y = vehicle.getY();
            this.z = vehicle.getZ();
        }

        @Override
        public void tick() {
            if (!this.vehicle.isAlive()) {
                this.stop();
                return;
            }
            this.x = this.vehicle.getX();
            this.y = this.vehicle.getY();
            this.z = this.vehicle.getZ();
            double share = Math.min(1.0, ${vehiclesClass(env)}.speedKmh(this.vehicle) / this.topKmh);
            this.pitch = (float) (0.7 + 0.8 * share);
            // Without a driver the engine dies down within a second.
            boolean running = ${vehiclesClass(env)}.driverOf(this.vehicle) != null;
            this.silent = running ? 0 : this.silent + 1;
            this.volume = running ? (float) (0.6 + 0.4 * share) : Math.max(0.0F, this.volume - 0.05F);
            if (this.silent > 20) this.stop();
        }
    }
}
`;
  return { path: `${cls.replaceAll(".", "/")}.java`, code };
}

/**
 * Towing (Q412), shared by the vehicles and the procedure blocks: hitching (checks the pair: the tower can tow the
 * trailer and tows no other, no loop of vehicles; a trailer out of reach is put behind the tower), letting go, the
 * click with a trailer's hitch item, the tower and trailer of an entity, and whether two entities are hitched together.
 */
function towCode(env: GenEnv, hulls: boolean): string {
  const legacy = env.mc === "1.16.5";
  const E = legacy ? "net.minecraft.entity.Entity" : "net.minecraft.world.entity.Entity";
  const P = legacy ? "net.minecraft.entity.player.PlayerEntity" : "net.minecraft.world.entity.player.Player";
  const client = (x: string) => (legacy ? `${x}.level.isClientSide` : `${x}.level().isClientSide()`);
  const level = (x: string) => (legacy ? `${x}.level` : `${x}.level()`);
  const root = (x: string) => (hulls ? `root(${x})` : x);
  const say = (key: string) => tell(env, "player", `vehicle.${env.modId}.${key}`);
  return `    /** The vehicle towing an entity (a trailer), or null. */
    public static ${E} towerOf(${E} entity) {
        ${E} vehicle = ${root("entity")};
        return vehicle instanceof Driven ? ((Driven) vehicle).mcedgeTower() : null;
    }

    /** The trailer an entity tows, or null. */
    public static ${E} trailerOf(${E} entity) {
        ${E} vehicle = ${root("entity")};
        return vehicle instanceof Driven ? ((Driven) vehicle).mcedgeTrailer() : null;
    }

    /** Whether two entities are hitched together (a tower and its trailer: they do not collide or push each other). */
    public static boolean linked(${E} self, ${E} other) {
        ${E} vehicle = ${root("other")};
        if (!(self instanceof Driven) || vehicle == null) return false;
        return ((Driven) self).mcedgeTower() == vehicle || ((Driven) self).mcedgeTrailer() == vehicle;
    }

    /**
     * Server: hitches a trailer to a tower. False when the tower cannot tow it, already tows another, or the trailer
     * is the tower or pulls it (a loop). A trailer towed by another vehicle changes over; one out of reach of the hitch
     * is put straight behind the tower.
     */
    public static boolean hitch(${E} towerEntity, ${E} trailerEntity) {
        ${E} tower = ${root("towerEntity")};
        ${E} trailer = ${root("trailerEntity")};
        if (tower == null || trailer == null || tower == trailer || ${client("tower")} || !(tower instanceof Driven) || !(trailer instanceof Driven)) return false;
        Driven front = (Driven) tower;
        Driven back = (Driven) trailer;
        if (!front.mcedgeCanTow(trailer) || (front.mcedgeTrailer() != null && front.mcedgeTrailer() != trailer)) return false;
        for (${E} up = tower; up != null; up = up instanceof Driven ? ((Driven) up).mcedgeTower() : null) if (up == trailer) return false;
        if (back.mcedgeTower() != null && back.mcedgeTower() != tower) unhitch(trailer);
        back.mcedgeSetTower(tower);
        front.mcedgeSetTrailer(trailer);
        if (back.mcedgeTrailerHitch().distanceTo(front.mcedgeTowHitch()) > back.mcedgeHitchReach()) back.mcedgeFollow(true);
        return true;
    }

    /** Server: lets a trailer go (an entity that is no trailer: nothing happens). */
    public static void unhitch(${E} entity) {
        ${E} trailer = ${root("entity")};
        if (!(trailer instanceof Driven) || ${client("trailer")}) return;
        ${E} tower = ((Driven) trailer).mcedgeTower();
        ((Driven) trailer).mcedgeSetTower(null);
        if (tower instanceof Driven && ((Driven) tower).mcedgeTrailer() == trailer) ((Driven) tower).mcedgeSetTrailer(null);
    }

    /** Server: a click with a trailer's hitch item: a towed trailer lets go, else it hitches to the nearest free hitch in reach. */
    public static void hitchClick(${E} trailer, ${P} player) {
        if (!(trailer instanceof Driven) || ${client("trailer")}) return;
        Driven back = (Driven) trailer;
        if (back.mcedgeTower() != null) {
            unhitch(trailer);
            ${say("unhitched")};
            return;
        }
        double reach = back.mcedgeHitchReach();
        ${E} best = null;
        double bestDistance = reach * reach;
        // Hitches lie up to 64 blocks from a vehicle's feet.
        for (${E} other : ${level("trailer")}.getEntities(trailer, trailer.getBoundingBox().inflate(reach + 64.0))) {
            if (!(other instanceof Driven) || !((Driven) other).mcedgeCanTow(trailer) || ((Driven) other).mcedgeTrailer() != null) continue;
            double distance = ((Driven) other).mcedgeTowHitch().distanceToSqr(back.mcedgeTrailerHitch());
            if (distance <= bestDistance) {
                bestDistance = distance;
                best = other;
            }
        }
        if (best != null && hitch(best, trailer)) ${say("hitched")};
        else ${say("no_tower")};
    }
`;
}
