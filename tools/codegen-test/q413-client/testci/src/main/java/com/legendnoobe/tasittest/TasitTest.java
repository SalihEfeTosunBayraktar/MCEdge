package com.legendnoobe.tasittest;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import net.minecraft.client.CameraType;
import net.minecraft.client.Minecraft;
import net.minecraft.client.player.ClientInput;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.player.Input;
import net.minecraft.world.inventory.ContainerInput;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.EntityHitResult;
import net.minecraft.world.phys.Vec2;
import net.minecraft.world.phys.Vec3;
import net.neoforged.api.distmarker.Dist;
import net.neoforged.bus.api.SubscribeEvent;
import net.neoforged.fml.common.Mod;
import net.neoforged.neoforge.client.event.CalculateDetachedCameraDistanceEvent;
import net.neoforged.neoforge.client.event.ClientTickEvent;
import net.neoforged.neoforge.common.NeoForge;

/**
 * Test driver for Tasit Modu (development only, never shipped): builds test tracks with commands, then plays the player with
 * real input (the movement keys go through a ClientInput like the keyboard's, right clicks through MultiPlayerGameMode.interact,
 * GUI clicks through handleContainerInput). Logs "[tasit-test]" lines and takes screenshots into run/screenshots.
 */
@Mod(value = "tasittest", dist = Dist.CLIENT)
public final class TasitTest {
    static final int G = -60;   // standing height of the superflat world
    static final int X0 = 1000; // the test area, away from the episode 2 room

    interface Act { void run() throws Exception; }
    record Step(int ticks, Act start, Act each) {}

    final List<Step> steps = new ArrayList<>();
    int index, local, ticks;
    boolean planned;

    // Input state, read by the ClientInput below every tick.
    boolean fwd, back, left, right, jump, shift;
    final ClientInput input = new ClientInput() {
        @Override
        public void tick() {
            keyPresses = new Input(fwd, back, left, right, jump, shift, false);
            moveVector = new Vec2((left ? 1f : 0f) - (right ? 1f : 0f), (fwd ? 1f : 0f) - (back ? 1f : 0f));
        }
    };

    float cameraDistance = 0;
    Entity vehicle;           // client entity under test
    String vid = "";
    Vec3 mark;                // position to measure from
    int markTick;
    double maxY;
    final String only = System.getProperty("tasittest.only", "");

    public TasitTest() {
        NeoForge.EVENT_BUS.register(this);
    }

    static Minecraft mc() { return Minecraft.getInstance(); }
    static void log(String s) { System.out.println("[tasit-test] " + s); }
    static String f(double v) { return String.format(Locale.ROOT, "%.2f", v); }
    static String pos(Entity e) { return e == null ? "null" : "(" + f(e.getX()) + ", " + f(e.getY()) + ", " + f(e.getZ()) + ") yaw " + f(e.getYRot()); }

    static void cmd(String c) {
        MinecraftServer server = mc().getSingleplayerServer();
        server.execute(() -> server.getCommands().performPrefixedCommand(server.createCommandSourceStack().withSuppressedOutput(), c));
    }

    static ServerLevel level() { return mc().getSingleplayerServer().overworld(); }

    /** The server copy of a client entity (same UUID). */
    static Entity server(Entity e) { return e == null ? null : level().getEntity(e.getUUID()); }

    static void hud(boolean hidden) { if (mc().gui.hud.isHidden() != hidden) mc().gui.hud.toggle(); }

    static void shot(String name) {
        Minecraft mc = mc();
        net.minecraft.client.Screenshot.grab(mc.gameDirectory, name + ".png", mc.gameRenderer.mainRenderTarget(), 1, m -> {});
        log("shot " + name);
    }

    static String type(Entity e) { return BuiltInRegistries.ENTITY_TYPE.getKey(e.getType()).toString(); }

    Entity find(String id) {
        Entity best = null;
        for (Entity e : mc().level.entitiesForRendering()) {
            if (type(e).equals("tasit:" + id) && (best == null || e.distanceTo(mc().player) < best.distanceTo(mc().player))) best = e;
        }
        return best;
    }

    static int fuel(Entity serverEntity) {
        for (Class<?> c = serverEntity == null ? null : serverEntity.getClass(); c != null; c = c.getSuperclass()) {
            try {
                java.lang.reflect.Field fld = c.getDeclaredField("rideFuel");
                fld.setAccessible(true);
                return fld.getInt(serverEntity);
            } catch (NoSuchFieldException ex) {
            } catch (Exception ex) { return -1; }
        }
        return -1;
    }

    /** Calls a public method of the mod by reflection (the test harness does not compile against the mod). */
    static Object call(Object target, String name, Object... args) {
        try {
            for (java.lang.reflect.Method m : (target instanceof Class<?> c ? c : target.getClass()).getMethods()) {
                if (m.getName().equals(name) && m.getParameterCount() == args.length) return m.invoke(target instanceof Class<?> ? null : target, args);
            }
        } catch (Exception ex) { return "ERR " + ex; }
        return "NO METHOD " + name;
    }

    static Class<?> modClass(String name) {
        try { return Class.forName(name); } catch (Exception ex) { throw new RuntimeException(ex); }
    }

    void look(float yaw, float pitch) {
        mc().player.setYRot(yaw);
        mc().player.setXRot(pitch);
    }

    /** A right click on the entity with whatever is in the main hand (the client's interact path). */
    void use(Entity e) {
        Minecraft mc = mc();
        // Clicks at the driver seat when the vehicle has seats by choice (Q28), else at the middle of the hitbox.
        Object seat = call(e, "seatPos", 0);
        Vec3 hit = seat instanceof Vec3 v ? v.add(0, 0.5, 0) : e.position().add(0, e.getBbHeight() * 0.5, 0);
        var r = mc.gameMode.interact(mc.player, e, new EntityHitResult(e, hit), InteractionHand.MAIN_HAND);
        log("use " + vid + " with " + mc.player.getMainHandItem() + " -> " + r + " passenger=" + mc.player.isPassenger());
    }

    void hand(String item) { cmd("item replace entity @p weapon.mainhand with " + item); }

    // ---------------------------------------------------------------- sequencing
    void at(Act a) { steps.add(new Step(1, a, null)); }
    void wait(int n) { steps.add(new Step(n, null, null)); }
    void hold(int n, Act each) { steps.add(new Step(n, null, each)); }
    void keys(boolean f, boolean b) { fwd = f; back = b; }

    void markStart(String what) {
        mark = vehicle.position();
        markTick = ticks;
        maxY = vehicle.getY();
        log(vid + " " + what + " start " + pos(vehicle) + (mc().getSingleplayerServer() == null ? "" : " fuel " + fuel(server(vehicle))));
    }

    void markEnd(String what) {
        Vec3 now = vehicle.position();
        double dist = Math.hypot(now.x - mark.x, now.z - mark.z);
        double secs = (ticks - markTick) / 20.0;
        log(vid + " " + what + " end " + pos(vehicle) + " moved " + f(dist) + " blocks in " + f(secs) + " s = " + f(dist / secs) + " blocks/s ("
            + f(dist / secs * 3.6) + " km/h), dy " + f(now.y - mark.y) + ", max y " + f(maxY) + ", fuel " + fuel(server(vehicle))
            + ", walkAnim " + (vehicle instanceof LivingEntity l ? f(l.walkAnimation.speed()) : "-") + " passenger=" + mc().player.isPassenger());
    }

    /** Summons a vehicle facing east and stands the player 3 blocks west of it, looking at it. */
    void spawn(String id, double x, double y, double z, float dist) {
        at(() -> {
            vid = id;
            keys(false, false);
            shift = false;
            cmd("kill @e[type=!minecraft:player]");
            cmd(String.format(Locale.ROOT, "summon tasit:%s %.1f %.1f %.1f {Rotation:[-90f,0f]}", id, x, y, z));
            cmd(String.format(Locale.ROOT, "tp @p %.1f %d %.1f -90 25", x - 3.5 - dist * 0.15, G, z));
            hand("minecraft:air");
            cameraDistance = dist;
        });
        wait(25);
        at(() -> {
            vehicle = find(id);
            log("spawned " + id + " " + pos(vehicle) + " hitbox " + (vehicle == null ? "-" : f(vehicle.getBbWidth()) + "x" + f(vehicle.getBbHeight())));
            look(-90, 25);
        });
    }

    void mount() {
        at(() -> { hand("minecraft:air"); look(-90, 25); });
        wait(3);
        at(() -> use(vehicle));
        wait(8);
        at(() -> log(vid + " mounted passenger=" + mc().player.isPassenger() + " vehicle=" + (mc().player.getVehicle() == null ? "none" : type(mc().player.getVehicle())) + " seat " + seatOfPlayer()));
    }

    void dismount() {
        at(() -> { keys(false, false); shift = true; });
        wait(6);
        at(() -> { shift = false; log(vid + " dismounted passenger=" + mc().player.isPassenger()); });
        wait(4);
    }

    void loadFuelByHand(String item) {
        at(() -> { hand(item + " 4"); look(-90, 25); });
        wait(3);
        at(() -> {
            int before = fuel(server(vehicle));
            use(vehicle);
            log(vid + " fuel load by right click: " + before + " -> (next tick) count left " + mc().player.getMainHandItem().getCount());
        });
        wait(3);
        at(() -> log(vid + " fuel now " + fuel(server(vehicle))));
    }

    void noFuelCheck() {
        at(() -> { look(-90, 10); markStart("no-fuel"); keys(true, false); });
        hold(30, () -> {});
        at(() -> { keys(false, false); markEnd("no-fuel"); });
    }

    /** Drives east for n ticks, then turns toward south for a while (real yaw change, the vehicle follows the driver's look). */
    void drive(int straight, int turn, float pitch, String shotName, CameraType cam) {
        at(() -> { look(-90, pitch); markStart("drive"); keys(true, false); hud(true); mc().options.setCameraType(cam); });
        hold(straight, () -> maxY = Math.max(maxY, vehicle.getY()));
        at(() -> { markEnd("drive straight"); shot(shotName); });
        if (turn > 0) {
            at(() -> markStart("turn"));
            hold(turn, () -> { mc().player.setYRot(mc().player.getYRot() + 90f / turn); maxY = Math.max(maxY, vehicle.getY()); });
            at(() -> { markEnd("turn"); log(vid + " vehicle yaw " + f(vehicle.getYRot()) + " player yaw " + f(mc().player.getYRot())); });
        }
        at(() -> keys(false, false));
        wait(30);
        at(() -> { log(vid + " stopped " + pos(vehicle)); mc().options.setCameraType(CameraType.FIRST_PERSON); });
    }

    /** Summons `expected` villagers (one more than the free seats, the player has one) and rides them in; passengers must equal `expected`. */
    /**
     * Multi-rider check with player-like passengers (26.3 mannequins), the way the recorder can reuse it:
     * the player drives (passenger 0), "/ride <mannequin> mount <vehicle>" fills the other seats-1 seats, then one more
     * mannequin asks with a plain startRiding (what a player's click does) and must be refused. Screenshot 1: third person
     * with the player driving. Then the player gets out, a mannequin takes the free seat and the player films the full
     * vehicle from its side (screenshot 2).
     */
    void seats(int total, String shotName) {
        at(() -> {
            keys(false, false);
            for (int i = 0; i < total; i++)
                cmd(String.format(Locale.ROOT, "summon minecraft:mannequin %.1f %.1f %.1f {Tags:[\"yolcu\",\"yolcu%d\"],Rotation:[%.1ff,0f],profile:{texture:\"minecraft:entity/player/wide/%s\",model:\"wide\"}}",
                    vehicle.getX() + 2.5, vehicle.getY(), vehicle.getZ() + 2.5, i, vyaw(), SKINS[(i + skinOffset++) % SKINS.length]));
        });
        wait(5);
        at(() -> { for (int i = 0; i < total - 1; i++) cmd("ride @e[tag=yolcu" + i + ",limit=1] mount @e[type=tasit:" + vid + ",limit=1,sort=nearest]"); });
        wait(5);
        at(() -> {
            Entity sv = server(vehicle);
            mc().getSingleplayerServer().execute(() -> {
                Entity extra = level().getEntities((Entity) null, sv.getBoundingBox().inflate(8), e -> e.entityTags().contains("yolcu" + (total - 1))).stream().findFirst().orElse(null);
                boolean got = extra != null && extra.startRiding(sv, false, true);
                log(vid + " extra rider (plain startRiding) " + (got ? "ACCEPTED (too many seats)" : "refused: vehicle full"));
            });
        });
        wait(8);
        at(() -> {
            Entity s = server(vehicle);
            int n = s == null ? -1 : s.getPassengers().size();
            String first = s == null || s.getPassengers().isEmpty() ? "-" : type(s.getPassengers().get(0));
            log(vid + " seats: passengers " + n + " of " + total + " seats, driver (passenger 0) " + first + ", player passenger " + mc().player.isPassenger()
                + (n == total && first.equals("minecraft:player") ? " OK full, player drives" : " MISMATCH"));
            mc().options.setCameraType(CameraType.THIRD_PERSON_BACK);
            look(mc().player.getYRot(), 25);
        });
        faceRiders();
        wait(12);
        at(() -> shot(shotName));
        at(() -> { mc().options.setCameraType(CameraType.FIRST_PERSON); shift = true; });
        wait(6);
        at(() -> { shift = false; cmd("ride @e[tag=yolcu" + (total - 1) + ",limit=1] mount @e[type=tasit:" + vid + ",limit=1,sort=nearest]"); });
        wait(8);
        at(() -> {
            Entity s = server(vehicle);
            log(vid + " full without player: passengers " + (s == null ? -1 : s.getPassengers().size()) + ", driver " + (s == null || s.getPassengers().isEmpty() ? "-" : type(s.getPassengers().get(0))));
            double yaw = Math.toRadians(vyaw());
            // Stand off the vehicle's left side (its right side vector is (-cos, -sin)), looking at it.
            double d = Math.max(4, cameraDistance * 0.9);
            double px = vehicle.getX() + Math.cos(yaw) * d, pz = vehicle.getZ() + Math.sin(yaw) * d;
            float faceYaw = (float) Math.toDegrees(Math.atan2(-(vehicle.getX() - px), vehicle.getZ() - pz));
            mc().player.getAbilities().flying = true;
            cmd(String.format(Locale.ROOT, "tp @p %.2f %.2f %.2f %.1f 12", px, vehicle.getY() + 1.2 + d * 0.15, pz, faceYaw));
        });
        faceRiders();
        wait(12);
        at(() -> shot(shotName + "_yan"));
        hero();
        at(() -> cmd("kill @e[type=minecraft:mannequin]"));
        wait(5);
    }

    // ---------------------------------------------------------------- the plan
    /** 26.3 default skins for the mannequin passengers (Alex last so riders vary). */
    static final String[] SKINS = {"steve", "ari", "kai", "noor", "sunny", "zuri", "efe", "makena", "alex"};
    int skinOffset = 0;

    /** The vehicle's facing from the server copy (the client copy of a rider-steered vehicle can lag at yaw 0). */
    float vyaw() { Entity s = server(vehicle); return s instanceof net.minecraft.world.entity.LivingEntity l ? l.yBodyRot : vehicle.getYRot(); }

    /** Mannequin passengers keep their own facing (the vehicle does not turn riders, G23): face them along the vehicle. */
    void faceRiders() {
        at(() -> {
            cmd(String.format(Locale.ROOT, "rotate @e[tag=yolcu] %.1f 0", vyaw()));
            mc().getSingleplayerServer().execute(() -> level().getEntities((Entity) null, server(vehicle).getBoundingBox().inflate(8), e -> e.entityTags().contains("yolcu"))
                .forEach(e -> log(vid + " rider yaw " + f(e.getYRot()) + " body " + f(((net.minecraft.world.entity.LivingEntity) e).yBodyRot) + " vehicle " + f(vyaw()))));
        });
        wait(3);
    }

    /** Hero shot: 3/4 front from the vehicle's left, a little above, in noon light. */
    void hero() {
        faceRiders();
        at(() -> {
            // Hero shot: 3/4 front from the vehicle's left, a little above, looking down at it.
            double yaw = Math.toRadians(vyaw());
            double d = Math.max(5, cameraDistance * 0.75);
            double fx = -Math.sin(yaw), fz = Math.cos(yaw), sx = Math.cos(yaw), sz = Math.sin(yaw);
            double px = vehicle.getX() + (fx * 0.75 + sx * 0.66) * d, pz = vehicle.getZ() + (fz * 0.75 + sz * 0.66) * d;
            float faceYaw = (float) Math.toDegrees(Math.atan2(-(vehicle.getX() - px), vehicle.getZ() - pz));
            mc().player.getAbilities().flying = true;
            cmd(String.format(Locale.ROOT, "tp @p %.2f %.2f %.2f %.1f 15", px, vehicle.getY() + 0.6 + d * 0.22, pz, faceYaw));
        });
        wait(20);
        at(() -> shot(vid + "_on34"));
    }

    /** One-seat work vehicles: a mannequin driver, then the hero shot. */
    void heroWithDriver() {
        at(() -> cmd(String.format(Locale.ROOT, "summon minecraft:mannequin %.1f %.1f %.1f {Tags:[\"yolcu\",\"yolcu0\"],Rotation:[%.1ff,0f],profile:{texture:\"minecraft:entity/player/wide/%s\",model:\"wide\"}}",
            vehicle.getX() + 2.5, vehicle.getY(), vehicle.getZ() + 2.5, vyaw(), SKINS[skinOffset++ % SKINS.length])));
        wait(5);
        at(() -> cmd("ride @e[tag=yolcu0,limit=1] mount @e[type=tasit:" + vid + ",limit=1,sort=nearest]"));
        wait(5);
        hero();
        at(() -> cmd("kill @e[type=minecraft:mannequin]"));
        wait(5);
    }

    boolean want(String id) { return only.isEmpty() || (',' + only + ',').contains(',' + id + ','); }

    // ---------------------------------------------------------------- Q28 rework checks (2026-12-07)
    /** Vehicle id, model front/back (blocks, forward +), seats, fuel, camera distance. */
    record V(String id, double front, double back, int seats, boolean fuel, float cam) {}
    static final V[] Q28 = {
        new V("araba", 2.19, -2.25, 4, true, 6), new V("motosiklet", 1.38, -1.38, 2, true, 4), new V("traktor", 2.0, -1.56, 1, false, 6),
        new V("ekim_makinesi", 1.63, -2.38, 1, false, 7), new V("tekne", 2.81, -2.44, 4, false, 6), new V("bicerdover", 3.0, -2.75, 1, false, 11),
        new V("tir", 4.25, -6.06, 2, true, 14), new V("otobus", 4.75, -4.69, 9, true, 13), new V("ucak", 2.88, -3.31, 2, true, 13),
        new V("helikopter", 1.5, -3.81, 2, true, 9)};

    Object seatPos(int seat) {
        try {
            java.lang.reflect.Field f = vehicle.getClass().getDeclaredField("SEATS");
            f.setAccessible(true);
            Vec3 s = ((Vec3[]) f.get(null))[seat];
            return vehicle.position().add(s.yRot(-vehicle.getYRot() * ((float) Math.PI / 180.0F)));
        } catch (Exception ex) { return "ERR " + ex; }
    }

    /** A HUD text the overlay draws: its block procedure (Q413: no hand-written HUD code). */
    static String hudText(String procedure) {
        return String.valueOf(call(modClass("com.legendnoobe.tasit.procedures." + procedure + "Procedure"), "execute", mc().player));
    }

    /** What the client shows the rider: camera distance, engine sound, the overlay message line. */
    static float lastCameraDistance = -1;
    String clientState() {
        Object engine = "-";
        for (Class<?> c = vehicle == null ? null : vehicle.getClass(); c != null && "-".equals(engine); c = c.getSuperclass()) {
            try {
                java.lang.reflect.Field f = c.getDeclaredField("mcedgeEngine");
                f.setAccessible(true);
                Object sound = f.get(vehicle);
                engine = sound == null ? "none" : (mc().getSoundManager().isActive((net.minecraft.client.resources.sounds.SoundInstance) sound) ? "playing pitch " + f(((net.minecraft.client.resources.sounds.SoundInstance) sound).getPitch()) : "stopped");
            } catch (NoSuchFieldException ex) {
            } catch (Exception ex) { engine = "ERR " + ex; }
        }
        Object msg = "-";
        try {
            java.lang.reflect.Field f = net.minecraft.client.gui.Hud.class.getDeclaredField("overlayMessageString");
            f.setAccessible(true);
            Object c = f.get(mc().gui.hud);
            msg = c == null ? "none" : ((net.minecraft.network.chat.Component) c).getString();
        } catch (Exception ex) { msg = "ERR " + ex; }
        return "camera distance " + f(lastCameraDistance) + ", engine " + engine + ", action bar \"" + msg + "\", hud hidden " + mc().gui.hud.isHidden();
    }
    String seatOfPlayer() { Entity s = server(vehicle); return s == null ? "-" : String.valueOf(call(s, "mcedgeSeatOf", level().getPlayerByUUID(mc().player.getUUID()))); }

    /** A right click where the crosshair is (the real client path: pick, then interact with what was hit). */
    void clickAim(String what) {
        var hit = mc().player.raycastHitResult(1.0F, mc().player);
        if (hit instanceof EntityHitResult eh) {
            var r = mc().gameMode.interact(mc().player, eh.getEntity(), eh, InteractionHand.MAIN_HAND);
            log(vid + " click " + what + " from " + f(mc().player.getX()) + "," + f(mc().player.getY()) + "," + f(mc().player.getZ()) + ": hit " + eh.getEntity().getClass().getSimpleName() + " at " + f(eh.getLocation().x) + "," + f(eh.getLocation().y) + "," + f(eh.getLocation().z) + " -> " + r.getClass().getSimpleName());
        } else log(vid + " click " + what + ": MISS (" + (hit == null ? "null" : hit.getType()) + ") from " + f(mc().player.getX()) + "," + f(mc().player.getY()) + "," + f(mc().player.getZ()) + " look " + f(mc().player.getYRot()) + "/" + f(mc().player.getXRot()) + " range " + f(mc().player.entityInteractionRange()));
    }

    /** Stands `side` blocks off the vehicle's left side at `f` blocks forward of its centre and aims at height `h` there. */
    void standAndAim(double f, double side, double h) {
        // Vehicles face east (+x); their left side is north (-z).
        double tx = vehicle.getX() + f, tz = vehicle.getZ();
        mc().player.getAbilities().flying = false;
        // side > 0: north of it, < 0: south of it.
        mc().player.setPos(tx, G, tz - side);
        lookAt(tx, G, tz - side, tx, vehicle.getY() + h, tz);
        // the server moves the player too (in survival it pulls a client-only jump back)
        cmd(String.format(Locale.ROOT, "tp @p %.3f %d %.3f %.2f %.2f", tx, G, tz - side, mc().player.getYRot(), mc().player.getXRot()));
    }

    /** Stand-off distance on the driver's side (seat 0): signed for standAndAim, clear of the plane's wings. */
    double driverSide(V v) {
        Vec3 s0 = (Vec3) seatPos(0);
        double d = v.id().equals("ucak") ? 4.8 : 3.0;
        return s0.z > vehicle.getZ() + 0.05 ? -d : d;
    }

    void q28Vehicle(V v, int lane) {
        double z = lane * 16 - 60;
        spawn(v.id(), X0 + 6, v.id().equals("tekne") ? G - 1 : G, z, v.cam());
        if (v.id().equals("tekne")) wait(30);
        // Fuel by a right click on the back of the model (a hull part), then board by clicking at the driver seat.
        if (v.fuel()) {
            at(() -> { hand("tasit:benzin_bidonu 2"); standAndAim(v.back() * 0.75, Math.signum(driverSide(v)) * 3.0, 1.0); });
            wait(4);
            at(() -> clickAim("rear with fuel can"));
            wait(4);
            at(() -> log(vid + " fuel after rear click " + fuel(server(vehicle)) + " (hand " + mc().player.getMainHandItem().getCount() + ")"));
        }
        at(() -> { hand("minecraft:air"); Vec3 s0 = (Vec3) seatPos(0); standAndAim(s0.x - vehicle.getX(), driverSide(v), s0.y - vehicle.getY() + 0.6); });
        wait(4);
        at(() -> clickAim("driver seat"));
        wait(8);
        at(() -> log(vid + " boarded passenger=" + mc().player.isPassenger() + " seat " + seatOfPlayer()));
        // Drive: straight, HUD screenshot (third person), turn.
        at(() -> { look(-90, 15); markStart("drive"); keys(true, false); hud(false); mc().options.setCameraType(CameraType.THIRD_PERSON_BACK); });
        hold(50, () -> {});
        at(() -> { markEnd("drive straight"); log(vid + " hud: " + hudText("HudHizYazi")
            + " | " + hudText("HudYakitYazi") + " | " + hudText("HudKoltukYazi")); shot(v.id() + "_q28_hud"); });
        at(() -> markStart("turn"));
        hold(25, () -> mc().player.setYRot(mc().player.getYRot() + 60f / 25));
        at(() -> { markEnd("turn"); keys(false, false); hud(true); mc().options.setCameraType(CameraType.FIRST_PERSON); });
        wait(15);
        dismount();
        at(() -> log(vid + " after dismount player " + f(mc().player.getX()) + "," + f(mc().player.getY()) + "," + f(mc().player.getZ()) + " vehicle " + pos(vehicle)));
    }

    /** Fills every seat with mannequins (first free seat each) and films the side and the front from far away with a narrow FOV. */
    void q28Seats(V v, int lane) {
        double z = lane * 16 - 60;
        spawn(v.id(), X0 + 6, v.id().equals("tekne") ? G - 1 : G, z, v.cam());
        if (v.id().equals("tekne")) wait(30);
        at(() -> {
            for (int i = 0; i < v.seats(); i++)
                cmd(String.format(Locale.ROOT, "summon minecraft:mannequin %.1f %.1f %.1f {Tags:[\"yolcu\",\"yolcu%d\"],profile:{texture:\"minecraft:entity/player/wide/%s\",model:\"wide\"}}",
                    vehicle.getX(), vehicle.getY() + 6, vehicle.getZ() + 3, i, SKINS[(i + skinOffset++) % SKINS.length]));
        });
        wait(5);
        at(() -> { for (int i = 0; i < v.seats(); i++) cmd("ride @e[tag=yolcu" + i + ",limit=1] mount @e[type=tasit:" + vid + ",limit=1,sort=nearest]"); });
        wait(10);
        at(() -> {
            Entity s = server(vehicle);
            StringBuilder b = new StringBuilder();
            for (Entity r : s.getPassengers()) b.append(call(s, "mcedgeSeatOf", r)).append(' ');
            log(vid + " seats filled " + s.getPassengers().size() + "/" + v.seats() + " seat numbers " + b + " rider yaw " + (s.getPassengers().isEmpty() ? "-" : f(s.getPassengers().get(0).getYRot())) + " vehicle yaw " + f(s.getYRot()));
            mc().options.fov().set(30);
            mc().options.setCameraType(CameraType.FIRST_PERSON);
            hud(true);
            mc().player.getAbilities().flying = true;
            Vec3 c = seatCam(v, 0);
            cmd(String.format(Locale.ROOT, "tp @p %.2f %.2f %.2f facing %.2f %.2f %.2f", c.x, c.y, c.z, centre(v).x, vehicle.getY() + 1.0, centre(v).z));
        });
        wait(15);
        at(() -> shot(v.id() + "_q28_yan"));
        at(() -> {
            Vec3 c = seatCam(v, 1);
            cmd(String.format(Locale.ROOT, "tp @p %.2f %.2f %.2f facing %.2f %.2f %.2f", c.x, c.y, c.z, vehicle.getX(), vehicle.getY() + 1.0, vehicle.getZ()));
        });
        wait(15);
        at(() -> shot(v.id() + "_q28_on"));
        at(() -> {
            Vec3 c = seatCam(v, 2);
            cmd(String.format(Locale.ROOT, "tp @p %.2f %.2f %.2f facing %.2f %.2f %.2f", c.x, c.y, c.z, centre(v).x, vehicle.getY() + 0.8, centre(v).z));
        });
        wait(15);
        at(() -> shot(v.id() + "_q28_ust"));
        at(() -> { mc().options.fov().set(70); cmd("kill @e[type=minecraft:mannequin]"); mc().player.getAbilities().flying = false; });
        wait(5);
    }

    /** Vehicle's forward direction (uses its real yaw: riders mounted by command can turn it). */
    Vec3 forward() { double r = Math.toRadians(vehicle.getYRot()); return new Vec3(-Math.sin(r), 0, Math.cos(r)); }

    Vec3 centre(V v) { return vehicle.position().add(forward().scale((v.front() + v.back()) / 2)); }

    /** Audit camera: 0 side (left of the vehicle), 1 front, 2 high over the left side. */
    Vec3 seatCam(V v, int kind) {
        Vec3 f = forward(), left = new Vec3(f.z, 0, -f.x);
        double d = 7 + v.cam() * 1.6;
        if (kind == 0) return centre(v).add(left.scale(d)).add(0, 0.3 + 0.0, 0);
        if (kind == 1) return vehicle.position().add(f.scale(v.front() + d)).add(0, 0.3, 0);
        double h = 5 + v.cam() * 1.2;
        return centre(v).add(left.scale(h * 0.6)).add(0, h, 0);
    }

    /** Lets the player drop onto the vehicle's roof/deck at model point f and reports where it stands. */
    void q28StandOn(String id, double f, double expectTop) {
        at(() -> { mc().player.getAbilities().flying = false; mc().player.setDeltaMovement(Vec3.ZERO); cmd(String.format(Locale.ROOT, "tp @p %.2f %.2f %.2f -90 30", vehicle.getX() + f, vehicle.getY() + expectTop + 2.5, vehicle.getZ())); });
        wait(30);
        // Ten more ticks: a floating boat bobs, so sample where the player's feet stay and how often it stands.
        int[] grounded = {0};
        double[] lo = {99}, hi = {-99};
        hold(20, () -> {
            double t = mc().player.getY() - vehicle.getY();
            lo[0] = Math.min(lo[0], t); hi[0] = Math.max(hi[0], t);
            if (mc().player.onGround()) grounded[0]++;
        });
        at(() -> log(vid + " stand sample at f " + f(f) + ": feet " + f(lo[0]) + ".." + f(hi[0]) + " above the vehicle, on ground " + grounded[0] + "/20 ticks, player y " + f(mc().player.getY()) + " vehicle y " + f(vehicle.getY())));
        at(() -> {
            double top = mc().player.getY() - vehicle.getY();
            log(vid + " stand on top at f " + f(f) + ": player feet " + f(top) + " above the vehicle (model top ~" + f(expectTop) + "), onGround=" + mc().player.onGround()
                + (mc().player.onGround() && top > 0.3 ? " -> STANDS ON IT" : " -> FELL THROUGH"));
            hud(true);
            mc().options.setCameraType(CameraType.THIRD_PERSON_FRONT);
            cameraDistance = 6;
        });
        wait(5);
        at(() -> shot(id + "_q28_ustunde"));
        at(() -> { mc().options.setCameraType(CameraType.FIRST_PERSON); });
    }

    void q28(String subset) {
        boolean all = subset.isEmpty();
        java.util.function.Predicate<String> w = id -> all || (',' + subset + ',').contains(',' + id + ',');
        int lane = 0;
        for (V v : Q28) {
            final int l = lane++;
            if (!w.test(v.id())) continue;
            if (v.id().equals("tekne")) at(() -> cmd(String.format("fill %d %d %d %d %d %d minecraft:water", X0 - 4, G - 3, l * 16 - 66, X0 + 70, G - 1, l * 16 - 54)));
            q28Vehicle(v, l);
        }
        // Long vehicles and walls, picking along the model, standing on top.
        if (w.test("tir")) diagnose("tir", -4.25, 6.06, 1.5, 14);
        if (w.test("otobus")) diagnose("otobus", -4.75, 4.69, 1.5, 12);
        if (w.test("ucak")) diagnose("ucak", -2.88, 3.31, 0.8, 14);
        if (w.test("tekne")) {
            at(() -> cmd(String.format("fill %d %d 160 %d %d 176 minecraft:water", X0 - 4, G - 3, X0 + 30, G - 1)));
            spawn("tekne", X0 + 6, G - 1, 168, 6);
            wait(40);
            q28StandOn("tekne", 0.4, 1.0);
            q28StandOn("tekne_pruva", 1.8, 0.8);
        }
        if (w.test("tir")) { spawn("tir", X0 + 6, G, 190, 14); q28StandOn("tir", -4.0, 3.9); q28StandOn("tir_kabin", 3.0, 3.8); }
        if (w.test("otobus")) { spawn("otobus", X0 + 6, G, 210, 13); q28StandOn("otobus", 3.2, 3.3); }
        if (w.test("araba")) { spawn("araba", X0 + 6, G, 230, 6); q28StandOn("araba", 1.6, 0.95); }
        // Seat choice: click the back seats of the bus from outside, then the seat key moves the player to the seat it looks at.
        if (w.test("otobus")) {
            spawn("otobus", X0 + 6, G, 250, 13);
            at(() -> { hand("minecraft:air"); Vec3 s = (Vec3) seatPos(7); standAndAim(s.x - vehicle.getX(), s.z > vehicle.getZ() ? -3.0 : 3.0, s.y - vehicle.getY() + 0.6); });
            wait(4);
            at(() -> clickAim("bus rear seat 8 (index 7)"));
            wait(8);
            at(() -> log(vid + " seat choice: wanted 7, got seat " + seatOfPlayer() + ", driver " + call(server(vehicle), "driver")));
            at(() -> { Vec3 s = (Vec3) seatPos(2); Vec3 eye = mc().player.getEyePosition(); lookAt(eye.x, eye.y - 1.62, eye.z, s.x, s.y + 0.6, s.z); });
            wait(4); // the server needs the new look before the key
            at(() -> { call(modClass("com.legendnoobe.tasit.procedures.KoltukDegistirProcedure"), "execute", mc().level, mc().player); });
            wait(8);
            at(() -> log(vid + " seat key looking at seat 3 (index 2): now seat " + seatOfPlayer()));
            at(() -> { Vec3 s = (Vec3) seatPos(0); Vec3 eye = mc().player.getEyePosition(); lookAt(eye.x, eye.y - 1.62, eye.z, s.x, s.y + 0.6, s.z); });
            wait(4); // the server needs the new look before the key
            at(() -> { call(modClass("com.legendnoobe.tasit.procedures.KoltukDegistirProcedure"), "execute", mc().level, mc().player); });
            wait(8);
            at(() -> { log(vid + " seat key looking at the driver seat: now seat " + seatOfPlayer()); hud(false); mc().options.setCameraType(CameraType.FIRST_PERSON); look(-90, 10); });
            wait(5);
            at(() -> shot("otobus_q28_surucu_hud"));
            at(() -> hud(true));
            dismount();
        }
        // Combine: harvest only (no replanting). Seeder: plants wheat on farmland from the driver's seeds.
        if (w.test("bicerdover")) {
            at(() -> {
                cmd(String.format("fill %d %d 280 %d %d 286 minecraft:farmland", X0 + 12, G - 1, X0 + 32, G - 1));
                cmd(String.format("fill %d %d 280 %d %d 286 minecraft:wheat[age=7]", X0 + 12, G, X0 + 32, G));
            });
            spawn("bicerdover", X0 + 7, G, 283, 12);
            at(() -> log("bicerdover field before: ripe " + count(X0 + 12, X0 + 32, 280, 286, "minecraft:wheat", 7) + ", age0 " + count(X0 + 12, X0 + 32, 280, 286, "minecraft:wheat", 0)));
            mount();
            at(() -> { look(-90, 30); markStart("harvest"); keys(true, false); mc().options.setCameraType(CameraType.THIRD_PERSON_BACK); });
            hold(150, () -> {});
            at(() -> { keys(false, false); markEnd("harvest"); shot("bicerdover_q28_hasat"); });
            wait(20);
            at(() -> log("bicerdover field after: ripe " + count(X0 + 12, X0 + 32, 280, 286, "minecraft:wheat", 7) + ", replanted age0 " + count(X0 + 12, X0 + 32, 280, 286, "minecraft:wheat", 0)
                + " (expected 0: harvest only), wheat in inventory " + mc().player.getInventory().countItem(net.minecraft.world.item.Items.WHEAT)));
            dismount();
        }
        if (w.test("ekim_makinesi")) {
            at(() -> {
                cmd(String.format("fill %d %d 300 %d %d 306 minecraft:farmland", X0 + 8, G - 1, X0 + 40, G - 1));
                cmd(String.format("fill %d %d 300 %d %d 306 minecraft:air", X0 + 8, G, X0 + 40, G));
                cmd("clear @p");
                cmd("give @p minecraft:wheat_seeds 64");
            });
            spawn("ekim_makinesi", X0 + 6, G, 303, 7);
            at(() -> log("ekim field before: wheat " + count(X0 + 8, X0 + 40, 300, 306, "minecraft:wheat", 0) + ", seeds " + mc().player.getInventory().countItem(net.minecraft.world.item.Items.WHEAT_SEEDS)));
            mount();
            at(() -> { look(-90, 30); markStart("sow"); keys(true, false); mc().options.setCameraType(CameraType.THIRD_PERSON_BACK); });
            hold(140, () -> {});
            at(() -> { keys(false, false); markEnd("sow"); shot("ekim_makinesi_q28_ekim"); });
            wait(20);
            at(() -> log("ekim field after: wheat age0 " + count(X0 + 8, X0 + 40, 300, 306, "minecraft:wheat", 0) + ", seeds left " + mc().player.getInventory().countItem(net.minecraft.world.item.Items.WHEAT_SEEDS)));
            dismount();
            at(() -> { mc().player.getAbilities().flying = true; cmd(String.format(Locale.ROOT, "tp @p %d %d %d -90 50", X0 + 10, G + 7, 303)); });
            wait(15);
            at(() -> shot("ekim_makinesi_q28_tarla"));
        }
        // Flight still works with the new hull (plane take-off and climb, helicopter lift).
        if (w.test("ucak")) {
            spawn("ucak", X0 + 6, G, 330, 14);
            at(() -> cmd("data merge entity @e[type=tasit:ucak,limit=1,sort=nearest] {RideFuel:4000}"));
            mount();
            at(() -> { look(-90, 0); markStart("takeoff roll"); keys(true, false); mc().options.setCameraType(CameraType.THIRD_PERSON_BACK); });
            hold(70, () -> {});
            at(() -> { markEnd("takeoff roll"); look(-90, -25); markStart("climb"); });
            hold(60, () -> maxY = Math.max(maxY, vehicle.getY()));
            at(() -> { markEnd("climb"); hud(false); shot("ucak_q28_ucus"); hud(true); keys(false, false); look(-90, 20); });
            hold(200, () -> {});
            at(() -> log("ucak landed onGround=" + vehicle.onGround() + " " + pos(vehicle)));
            dismount();
        }
        if (w.test("helikopter")) {
            spawn("helikopter", X0 + 6, G, 360, 9);
            at(() -> cmd("data merge entity @e[type=tasit:helikopter,limit=1,sort=nearest] {RideFuel:4000}"));
            mount();
            at(() -> { look(-90, -30); markStart("lift off"); keys(true, false); mc().options.setCameraType(CameraType.THIRD_PERSON_BACK); });
            hold(80, () -> maxY = Math.max(maxY, vehicle.getY()));
            at(() -> { markEnd("lift off"); keys(false, false); look(-90, 20); });
            hold(160, () -> {});
            at(() -> log("helikopter down onGround=" + vehicle.onGround() + " " + pos(vehicle)));
            dismount();
        }
        // Seat audit: every seat filled, side, front and top views.
        lane = 0;
        for (V v : Q28) { final int l = lane++; if (w.test(v.id())) q28Seats(v, l); }
    }

    /** Looks from (px, py, pz) at the world point (tx, ty, tz). */
    void lookAt(double px, double py, double pz, double tx, double ty, double tz) {
        double dx = tx - px, dy = ty - (py + 1.62), dz = tz - pz;
        look((float) Math.toDegrees(Math.atan2(-dx, dz)), (float) -Math.toDegrees(Math.atan2(dy, Math.hypot(dx, dz))));
    }

    /** What the crosshair hits (the real client pick), as text. */
    String pick() {
        var hit = mc().player.raycastHitResult(1.0F, mc().player);
        if (hit instanceof EntityHitResult eh) return "ENTITY " + type(eh.getEntity()) + (eh.getEntity() == vehicle ? "" : eh.getEntity().getClass().getSimpleName());
        return hit == null ? "null" : hit.getType().toString();
    }

    /**
     * Diagnosis of long vehicles (Q28 2026-12-07): the vehicle faces east (+x); the player stands 3.5 blocks off its left side
     * and aims at points along the model's length (model z from zMin to zMax, in blocks) at the given height; logs what
     * the crosshair hits. Then drives into a 3-high wall and logs where the front of the model ends up.
     */
    void diagnose(String id, double zMin, double zMax, double aimY, float dist) {
        spawn(id, X0 + 6, G, 140, dist);
        at(() -> log(id + " diag hitbox " + f(vehicle.getBbWidth()) + "x" + f(vehicle.getBbHeight()) + " model length " + f(zMax - zMin) + " (z " + f(zMin) + ".." + f(zMax) + ")"));
        for (double z = Math.ceil(zMin * 2) / 2; z <= zMax; z += 0.5) {
            final double zz = z;
            at(() -> {
                double tx = vehicle.getX() - zz, tz = vehicle.getZ(); // model -z is the front
                double px = tx, pz = tz - 3.5;
                mc().player.setPos(px, G, pz);
                lookAt(px, G, pz, tx, G + aimY, tz);
            });
            wait(2);
            at(() -> log(id + " diag aim model z " + f(zz) + " (" + (zz < 0 ? "front half" : "rear half") + ")" + " y " + f(aimY) + " -> " + pick()));
        }
        // First person in the driver seat: is the vehicle drawn at all (culled by its small hitbox)?
        at(() -> { hand("minecraft:air"); mc().player.setPos(vehicle.getX() - 3.5 - vehicle.getBbWidth() / 2, G, vehicle.getZ()); look(-90, 25); });
        wait(3);
        at(() -> use(vehicle));
        wait(10);
        at(() -> {
            mc().options.setCameraType(CameraType.FIRST_PERSON);
            look(-90, 15);
            hud(false);
            AABB box = vehicle.getBoundingBox();
            Vec3 eye = mc().player.getEyePosition();
            log(id + " diag driver eye " + f(eye.x) + "," + f(eye.y) + "," + f(eye.z) + " hitbox x " + f(box.minX) + ".." + f(box.maxX) + " culling box x "
                + f(vehicle.getInterpolatedBoundingBox(1.0F).minX) + ".." + f(vehicle.getInterpolatedBoundingBox(1.0F).maxX) + " eyeInsideOrBehindFront=" + (eye.x <= box.maxX));
        });
        wait(10);
        at(() -> shot(id + "_tani_fp"));
        at(() -> hud(true));
        dismount();
        // Drive east into a 3 high wall: where does the front of the model stop?
        at(() -> {
            cmd(String.format("fill %d %d 130 %d %d 150 minecraft:stone_bricks", X0 + 34, G, X0 + 34, G + 2));
            cmd("data merge entity @e[type=tasit:" + id + ",limit=1,sort=nearest] {RideFuel:4000}");
            mc().player.setPos(vehicle.getX() - 3.5 - vehicle.getBbWidth() / 2, G, vehicle.getZ());
            look(-90, 25);
        });
        wait(3);
        at(() -> use(vehicle));
        wait(8);
        at(() -> log(id + " wall run seat " + seatOfPlayer()));
        at(() -> { look(-90, 10); markStart("wall"); keys(true, false); mc().options.setCameraType(CameraType.THIRD_PERSON_BACK); });
        hold(100, () -> {});
        at(() -> {
            keys(false, false);
            markEnd("wall");
            log(id + " diag wall at x " + (X0 + 34) + ": vehicle x " + f(vehicle.getX()) + " hitbox front x " + f(vehicle.getBoundingBox().maxX) + " model front x " + f(vehicle.getX() - zMin)
                + (vehicle.getX() - zMin > X0 + 34 + 0.05 ? " -> MODEL INSIDE/THROUGH WALL by " + f(vehicle.getX() - zMin - (X0 + 34)) : " ok"));
            shot(id + "_tani_duvar");
        });
        dismount();
        at(() -> cmd(String.format("fill %d %d 130 %d %d 150 minecraft:air", X0 + 34, G, X0 + 34, G + 2)));
    }

    // ---------------------------------------------------------------- Q28 survival pass (2026-12-08)
    static final String I = "minecraft:iron_ingot", IB = "minecraft:iron_block", GP = "minecraft:glass_pane", MO = "tasit:motor", TE = "tasit:tekerlek", K = "minecraft:dried_kelp";
    /** The mod's recipes as in gen.ts: output, count, then the 3 x 3 grid row by row ("" = empty). */
    static final String[][] RECIPES = {
        {"tasit:tekerlek", "4", "", K, "", K, I, K, "", K, ""},
        {"tasit:motor", "1", I, I, I, I, "minecraft:redstone", I, I, "minecraft:piston", I},
        {"tasit:benzin_bidonu", "2", I, "minecraft:red_dye", "", I, "minecraft:coal", I, I, I, I},
        {"tasit:araba_spawn_egg", "1", "", GP, "", I, MO, I, TE, "minecraft:red_dye", TE},
        {"tasit:motosiklet_spawn_egg", "1", "", I, "", "minecraft:blue_dye", MO, I, TE, "", TE},
        {"tasit:traktor_spawn_egg", "1", "", GP, "", "minecraft:green_dye", MO, IB, TE, TE, TE},
        {"tasit:tekne_spawn_egg", "1", "", GP, "", "minecraft:white_dye", "minecraft:oak_boat", MO, "", "", ""},
        {"tasit:bicerdover_spawn_egg", "1", "minecraft:iron_hoe", "minecraft:iron_hoe", "minecraft:iron_hoe", "minecraft:red_dye", MO, IB, TE, "", TE},
        {"tasit:tir_spawn_egg", "1", IB, IB, GP, "minecraft:chest", MO, IB, TE, TE, TE},
        {"tasit:ucak_spawn_egg", "1", "minecraft:phantom_membrane", IB, "minecraft:phantom_membrane", "", MO, "", "", TE, ""},
        {"tasit:helikopter_spawn_egg", "1", I, I, I, GP, MO, "minecraft:orange_dye", "minecraft:iron_bars", "", "minecraft:iron_bars"},
        {"tasit:ekim_makinesi_spawn_egg", "1", "minecraft:wheat_seeds", "minecraft:hopper", "minecraft:wheat_seeds", "minecraft:yellow_dye", MO, I, TE, "minecraft:iron_hoe", TE},
        {"tasit:otobus_spawn_egg", "1", GP, GP, GP, IB, MO, IB, TE, "minecraft:cyan_dye", TE}};

    static net.minecraft.world.item.Item itemOf(String id) { return BuiltInRegistries.ITEM.getValue(net.minecraft.resources.Identifier.parse(id)); }
    int countOf(String id) { return mc().player.getInventory().countItem(itemOf(id)); }
    void click(int slot, int button, ContainerInput kind) { mc().gameMode.handleContainerInput(mc().player.containerMenu.containerId, slot, button, kind, mc().player); }

    /** Crafts one recipe the survival way: ingredients in the inventory, a crafting table opened by a right click, the grid filled by clicks, the result shift-clicked out. */
    void craft(String[] r) {
        final int tz = 780;
        at(() -> {
            cmd("clear @p");
            java.util.Map<String, Integer> need = new java.util.LinkedHashMap<>();
            for (int i = 2; i < 11; i++) if (!r[i].isEmpty()) need.merge(r[i], 1, Integer::sum);
            need.forEach((id, n) -> cmd("give @p " + id + " " + n));
            cmd(String.format("setblock %d %d %d minecraft:crafting_table", X0, G, tz));
            cmd(String.format("tp @p %d %d %d -90 30", X0 - 2, G, tz));
        });
        wait(6);
        at(() -> {
            mc().player.getInventory().setSelectedSlot(8); // an empty hand opens the table
            var r0 = mc().gameMode.useItemOn(mc().player, InteractionHand.MAIN_HAND, new net.minecraft.world.phys.BlockHitResult(new Vec3(X0, G + 0.5, tz + 0.5), net.minecraft.core.Direction.WEST, new BlockPos(X0, G, tz), false));
            log("craft " + r[0] + ": table use -> " + r0.getClass().getSimpleName());
        });
        wait(5);
        at(() -> {
            var menu = mc().player.containerMenu;
            if (!(menu instanceof net.minecraft.world.inventory.CraftingMenu)) { log("craft " + r[0] + ": NO crafting menu (" + menu.getClass().getSimpleName() + ")"); return; }
            // per grid cell: pick the stack up, right click one into the cell, put the rest back (works for unstackable tools too)
            for (int i = 2; i < 11; i++) {
                String id = r[i];
                if (id.isEmpty()) continue;
                int from = -1;
                for (int s = 10; s < menu.slots.size(); s++) if (menu.slots.get(s).getItem().is(itemOf(id))) { from = s; break; }
                if (from < 0) { log("craft " + r[0] + ": missing " + id); continue; }
                click(from, 0, ContainerInput.PICKUP);
                click(1 + (i - 2), 1, ContainerInput.PICKUP);
                click(from, 0, ContainerInput.PICKUP);
            }
        });
        wait(4);
        at(() -> {
            var menu = mc().player.containerMenu;
            ItemStack out = menu.slots.isEmpty() ? ItemStack.EMPTY : menu.slots.get(0).getItem();
            log("craft " + r[0] + ": result slot shows " + out);
            if (menu instanceof net.minecraft.world.inventory.CraftingMenu) click(0, 0, ContainerInput.QUICK_MOVE);
        });
        wait(5);
        at(() -> {
            int got = countOf(r[0]);
            log("craft " + r[0] + ": inventory now " + got + " (expected " + r[1] + ")" + (got == Integer.parseInt(r[1]) ? " -> OK" : " -> FAIL"));
            mc().player.closeContainer();
        });
        wait(3);
    }

    /** All hull boxes of the client copy: main hitbox and parts. */
    List<AABB> boxes(Entity v) {
        List<AABB> out = new ArrayList<>();
        out.add(v.getBoundingBox());
        if (call(v, "getParts") instanceof Entity[] ps) for (Entity p : ps) out.add(p.getBoundingBox());
        return out;
    }

    /** How deep the player's box is inside the vehicle's boxes (0: not inside). */
    double inside() {
        AABB pb = mc().player.getBoundingBox().deflate(0.05);
        double worst = 0;
        for (AABB b : boxes(vehicle)) if (b.intersects(pb)) worst = Math.max(worst, Math.min(b.maxY - pb.minY, pb.maxY - b.minY));
        return worst;
    }

    double topAtCentre() {
        double t = vehicle.getBoundingBox().maxY;
        return t;
    }

    /** Places the vehicle from its spawn egg the survival way (look east, right click the ground or the water 3-4 blocks ahead). */
    void svPlace(V v, double z) {
        boolean boat = v.id().equals("tekne");
        at(() -> {
            vid = v.id();
            keys(false, false);
            cmd("kill @e[type=!minecraft:player]");
            cmd("clear @p");
            cmd("give @p tasit:" + v.id() + "_spawn_egg 1");
            mc().player.getAbilities().flying = false;
            cmd(String.format(Locale.ROOT, "tp @p %d %d %.1f -90 25", X0, G, z));
        });
        wait(10);
        at(() -> {
            mc().player.getInventory().setSelectedSlot(0);
            int before = countOf("tasit:" + v.id() + "_spawn_egg");
            Object r;
            if (boat) r = mc().gameMode.useItem(mc().player, InteractionHand.MAIN_HAND);
            else {
                Vec3 eye = mc().player.getEyePosition(), l = mc().player.getLookAngle();
                Vec3 hitAt = eye.add(l.scale((eye.y - G) / -l.y));
                BlockPos below = BlockPos.containing(hitAt.x, G - 1, hitAt.z);
                r = mc().gameMode.useItemOn(mc().player, InteractionHand.MAIN_HAND, new net.minecraft.world.phys.BlockHitResult(new Vec3(hitAt.x, G, hitAt.z), net.minecraft.core.Direction.UP, below, false));
            }
            log("sv " + vid + " place from egg -> " + r.getClass().getSimpleName() + " eggs before " + before);
        });
        wait(boat ? 40 : 20);
        at(() -> {
            vehicle = find(v.id());
            log("sv " + vid + " placed " + pos(vehicle) + " yaw (player looked -90) " + (vehicle == null ? "-" : f(vehicle.getYRot())) + ", eggs left " + countOf("tasit:" + v.id() + "_spawn_egg")
                + ", player inside hull " + (vehicle == null ? "-" : f(inside())));
            if (vehicle != null && Math.abs(net.minecraft.util.Mth.wrapDegrees(vehicle.getYRot() + 90)) > 1) {
                log("sv " + vid + " WRONG placement yaw, turning it east for the rest of the test");
                cmd(String.format(Locale.ROOT, "tp @e[type=tasit:%s,limit=1,sort=nearest] %.2f %.2f %.2f -90 0", v.id(), vehicle.getX(), vehicle.getY(), vehicle.getZ()));
            }
        });
        wait(10);
        at(() -> vehicle = find(v.id()));
    }

    void svSeatKey(int lookSeat, int expect) {
        at(() -> { Vec3 s = (Vec3) seatPos(lookSeat); Vec3 eye = mc().player.getEyePosition(); lookAt(eye.x, eye.y - 1.62, eye.z, s.x, s.y + 0.6, s.z); });
        wait(4);
        at(() -> call(modClass("com.legendnoobe.tasit.procedures.KoltukDegistirProcedure"), "execute", mc().level, mc().player));
        wait(6);
        at(() -> { String now = seatOfPlayer(); log("sv " + vid + " key G looking at seat " + (lookSeat + 1) + ": now seat index " + now + (now.equals(String.valueOf(expect)) ? " -> OK" : " -> FAIL")); });
    }

    /** How far the hull reaches sideways at `f` blocks forward (east-facing vehicle): main box, parts, wings. */
    double sideExtent(double f) {
        double x = vehicle.getX() + f, e = 0;
        for (AABB b : boxes(vehicle)) if (b.minX <= x && x <= b.maxX) e = Math.max(e, Math.max(b.maxZ - vehicle.getZ(), vehicle.getZ() - b.minZ));
        return e;
    }

    /** Survival reach is 3 blocks: stand 1.2 blocks off the hull's side at `f`, aim at height h (the plane: at its wing). */
    void svAim(V v, double f, double sideSign, double h) {
        standAndAim(f, sideSign * (sideExtent(f) + 1.2), v.id().equals("ucak") ? 1.65 : h);
        log("aim " + vid + " f " + f(f) + " extent " + f(sideExtent(f)) + " player " + f(mc().player.getX()) + "," + f(mc().player.getY()) + "," + f(mc().player.getZ()) + " look " + f(mc().player.getYRot()) + "/" + f(mc().player.getXRot()) + " vehicle " + pos(vehicle) + " boxes " + boxes(vehicle));
    }

    void svBoardAt(V v, int seat) {
        at(() -> { hand("minecraft:air"); Vec3 s = (Vec3) seatPos(seat); Vec3 c = vehicle.position();
            // stand on the seat's side (seats keep +x as the vehicle's left = north for an east-facing vehicle)
            double sideSign = s.z > c.z + 0.05 ? -1 : 1;
            double f = s.x - c.x;
            if (v.id().equals("ucak")) f = seat == 0 ? 0.75 : 0.1;
            svAim(v, f, sideSign, s.y - c.y + 0.6); });
        wait(4);
        at(() -> clickAim("seat " + (seat + 1)));
        wait(8);
        at(() -> { String got = seatOfPlayer(); log("sv " + vid + " board by click at seat " + (seat + 1) + ": passenger=" + mc().player.isPassenger() + " seat index " + got + (got.equals(String.valueOf(seat)) ? " -> OK" : " -> FAIL")); });
    }

    void svDismount() {
        dismount();
        at(() -> { double in = inside(), up = mc().player.getY() - vehicle.getY(), side = mc().player.position().subtract(vehicle.position()).dot(new Vec3(Math.cos(Math.toRadians(vehicle.getYRot())), 0, Math.sin(Math.toRadians(vehicle.getYRot()))));
            log("sv " + vid + " dismount: player " + f(mc().player.getX()) + "," + f(mc().player.getY()) + "," + f(mc().player.getZ()) + " = " + f(up) + " above the vehicle's base, " + f(side) + " to its side, inside hull " + f(in)
                + (in > 0 ? " -> STUCK" : up > 0.6 ? " -> ON TOP (not beside the seat)" : " -> OK beside")); });
    }

    /** Drops the player on the roof over the main hitbox, then walks forward and back along the vehicle; watches for sinking into the hull. */
    void svRoof() {
        double[] worst = {0}, lo = {99};
        int[] ground = {0}, n = {0};
        at(() -> { mc().player.setDeltaMovement(Vec3.ZERO); hand("minecraft:air");
            cmd(String.format(Locale.ROOT, "tp @p %.2f %.2f %.2f -90 20", vehicle.getX(), topAtCentre() + 1.2, vehicle.getZ())); });
        wait(25);
        at(() -> { Entity sp = level().getPlayerByUUID(mc().player.getUUID()); Entity sv = server(vehicle);
            log("sv " + vid + " roof debug: server player " + (sp == null ? "-" : f(sp.getY()) + " vehicle " + sp.getVehicle()) + ", server vehicle solid for player " + (sv == null ? "-" : sv.canBeCollidedWith(sp)) + " boxes " + boxes(vehicle)); });
        at(() -> log("sv " + vid + " roof: landed feet " + f(mc().player.getY() - vehicle.getY()) + " above base, onGround=" + mc().player.onGround() + " inside " + f(inside())));
        at(() -> keys(true, false));
        hold(18, () -> { worst[0] = Math.max(worst[0], inside()); lo[0] = Math.min(lo[0], mc().player.getY() - vehicle.getY()); if (mc().player.onGround()) ground[0]++; n[0]++; });
        at(() -> keys(false, true));
        hold(40, () -> { worst[0] = Math.max(worst[0], inside()); lo[0] = Math.min(lo[0], mc().player.getY() - vehicle.getY()); if (mc().player.onGround()) ground[0]++; n[0]++; });
        at(() -> { keys(false, false); log("sv " + vid + " roof walk fwd 18 + back 40 ticks: deepest inside hull " + f(worst[0]) + ", lowest feet " + f(lo[0]) + " above base, onGround " + ground[0] + "/" + n[0]
            + (worst[0] > 0.1 ? " -> SANK INTO HULL" : " -> OK")); });
        wait(20);
    }

    /** Survival break: axe hits until the vehicle dies, then pick up what it drops. */
    void svBreak(V v) {
        int[] hits = {0};
        boolean[] dead = {false};
        at(() -> { hand("minecraft:netherite_axe"); svAim(v, v.id().equals("ucak") ? 0.5 : 0, 1, 1.0); });
        wait(5);
        hold(360, () -> {
            Entity s = server(vehicle);
            if (dead[0]) return;
            if (s == null || !s.isAlive()) { dead[0] = true; log("sv " + vid + " broken after " + hits[0] + " axe hits"); return; }
            if (local % 21 == 0) {
                var hit = mc().player.raycastHitResult(1.0F, mc().player);
                if (hit instanceof EntityHitResult eh) { mc().gameMode.attack(mc().player, eh.getEntity()); hits[0]++; }
            }
        });
        at(() -> { if (!dead[0]) log("sv " + vid + " NOT broken after " + hits[0] + " hits");
            log("sv " + vid + " drops near it: " + level().getEntities((Entity) null, vehicle.getBoundingBox().inflate(6), e -> e instanceof net.minecraft.world.entity.item.ItemEntity).stream().map(e -> ((net.minecraft.world.entity.item.ItemEntity) e).getItem().toString()).toList());
            // walk onto the dropped item (its own spot: it can roll off the vehicle's spot)
            Entity drop = level().getEntities((Entity) null, vehicle.getBoundingBox().inflate(6), e -> e instanceof net.minecraft.world.entity.item.ItemEntity).stream().findFirst().orElse(null);
            Vec3 to = drop != null ? drop.position() : vehicle.position();
            cmd(String.format(Locale.ROOT, "tp @p %.2f %.2f %.2f", to.x, to.y, to.z)); });
        wait(40);
        at(() -> log("sv " + vid + " after break: eggs in inventory " + countOf("tasit:" + v.id() + "_spawn_egg") + (countOf("tasit:" + v.id() + "_spawn_egg") == 1 ? " -> OK picked up" : " -> FAIL")
            + ", fuel cans " + countOf("tasit:benzin_bidonu")));
    }

    void svHud(V v) {
        at(() -> {
            
            Entity root = mc().player.getVehicle();
            log("sv " + vid + " hud: " + hudText("HudHizYazi") + " | " + hudText("HudYakitYazi") + " | " + hudText("HudKoltukYazi")
                + " | showVehicleHealth " + (root == null ? "-" : call(root, "showVehicleHealth")) + " | food " + mc().player.getFoodData().getFoodLevel() + " gamemode survival=" + !mc().player.getAbilities().instabuild + " | " + clientState());
            shot(v.id() + "_sv_hud");
        });
    }

    /** One vehicle end to end in survival. */
    void sv(V v, int lane) {
        double z = 800 + lane * 24;
        String id = v.id();
        if (id.equals("tekne")) at(() -> cmd(String.format("fill %d %d %d %d %d %d minecraft:water", X0 + 2, G - 3, (int) z - 6, X0 + 60, G - 1, (int) z + 6)));
        if (id.equals("bicerdover")) at(() -> { cmd(String.format("fill %d %d %d %d %d %d minecraft:farmland", X0 + 12, G - 1, (int) z - 3, X0 + 32, G - 1, (int) z + 3)); cmd(String.format("fill %d %d %d %d %d %d minecraft:wheat[age=7]", X0 + 12, G, (int) z - 3, X0 + 32, G, (int) z + 3)); });
        if (id.equals("ekim_makinesi")) at(() -> { cmd(String.format("fill %d %d %d %d %d %d minecraft:farmland", X0 + 8, G - 1, (int) z - 3, X0 + 40, G - 1, (int) z + 3)); cmd(String.format("fill %d %d %d %d %d %d minecraft:air", X0 + 8, G, (int) z - 3, X0 + 40, G, (int) z + 3)); });
        wait(5);
        svPlace(v, z);
        // Fuel
        if (v.fuel() && !id.equals("tir")) {
            at(() -> { hand("tasit:benzin_bidonu 2"); svAim(v, v.back() * 0.6, Math.signum(driverSide(v)), 1.0); });
            wait(4);
            at(() -> clickAim("rear with a fuel can"));
            wait(5);
            at(() -> log("sv " + vid + " fuel by right click: tank " + fuel(server(vehicle)) + " ticks, cans left in hand " + mc().player.getMainHandItem().getCount() + " (expected 1 in survival)"));
            // Q413: fill the 720 s tank (4 cans) and try a fifth: refused with the "tank full" line above the hotbar.
            for (int k = 0; k < 4; k++) {
                final int n = k;
                at(() -> { if (n == 0) hand("tasit:benzin_bidonu 5"); clickAim("rear with a fuel can (" + (n + 2) + ")"); });
                wait(5);
            }
            at(() -> log("sv " + vid + " tank full: tank " + fuel(server(vehicle)) + " ticks, cans left in hand " + mc().player.getMainHandItem().getCount() + " (expected 2: the fifth is refused) | " + clientState()));
            at(() -> { hud(false); shot(v.id() + "_sv_depo_dolu"); hud(true); });
            wait(2);
            at(() -> hand("tasit:benzin_bidonu 1"));
        }
        if (id.equals("tir")) {
            at(() -> { hand("tasit:benzin_bidonu 2"); svAim(v, 0, 1, 1.0); shift = true; });
            wait(6);
            at(() -> clickAim("truck with sneak (GUI)"));
            wait(8);
            at(() -> {
                shift = false;
                var screen = mc().gui.screen();
                log("sv tir gui " + (screen == null ? "none" : screen.getClass().getSimpleName()));
                int hotbar0 = mc().player.containerMenu.slots.size() - 9 + mc().player.getInventory().getSelectedSlot();
                mc().gameMode.handleContainerInput(mc().player.containerMenu.containerId, hotbar0, 0, ContainerInput.QUICK_MOVE, mc().player);
            });
            wait(6);
            at(() -> { log("sv tir cargo slot 0 = " + mc().player.containerMenu.slots.get(0).getItem() + ", hand " + mc().player.getMainHandItem()); mc().player.closeContainer(); });
            wait(4);
        }
        svBoardAt(v, 0);
        // Drive (with the job of the vehicle)
        if (id.equals("ekim_makinesi")) at(() -> { cmd("give @p minecraft:wheat_seeds 64"); });
        wait(3);
        at(() -> {
            log("sv " + vid + " before drive: " + (id.equals("bicerdover") ? "ripe " + count(X0, X0 + 60, (int) z - 4, (int) z + 4, "minecraft:wheat", 7)
                : id.equals("traktor") ? "farmland " + count(X0, X0 + 60, (int) z - 4, (int) z + 4, "minecraft:farmland", G - 1)
                : id.equals("ekim_makinesi") ? "wheat " + count(X0, X0 + 60, (int) z - 4, (int) z + 4, "minecraft:wheat", 0) + " seeds " + countOf("minecraft:wheat_seeds") : "-"));
            look(-90, id.equals("ucak") ? 0 : id.equals("helikopter") ? -30 : 15);
            markStart("sv drive"); keys(true, false); hud(false); mc().options.setCameraType(CameraType.THIRD_PERSON_BACK); cameraDistance = v.cam();
        });
        int driveTicks = id.equals("bicerdover") ? 160 : id.equals("ekim_makinesi") ? 150 : id.equals("traktor") ? 100 : id.equals("ucak") ? 70 : 50;
        hold(driveTicks, () -> maxY = Math.max(maxY, vehicle.getY()));
        at(() -> markEnd("sv drive"));
        svHud(v);
        if (id.equals("ucak")) {
            at(() -> { look(-90, -25); markStart("sv climb"); });
            hold(60, () -> maxY = Math.max(maxY, vehicle.getY()));
            at(() -> { markEnd("sv climb"); keys(false, false); look(-90, 20); });
            hold(220, () -> {});
            at(() -> log("sv ucak landed onGround=" + vehicle.onGround() + " " + pos(vehicle) + " player health " + f(mc().player.getHealth())));
        }
        if (id.equals("helikopter")) {
            at(() -> { keys(false, false); look(-90, 20); });
            hold(160, () -> {});
            at(() -> log("sv helikopter down onGround=" + vehicle.onGround() + " " + pos(vehicle) + " max y above start " + f(maxY - mark.y) + " player health " + f(mc().player.getHealth())));
        }
        at(() -> { keys(false, false); look(-90, 15); });
        wait(25);
        if (id.equals("bicerdover")) at(() -> log("sv bicerdover after: ripe " + count(X0, X0 + 60, (int) z - 4, (int) z + 4, "minecraft:wheat", 7) + ", replanted age0 " + count(X0, X0 + 60, (int) z - 4, (int) z + 4, "minecraft:wheat", 0) + " (expected 0), wheat picked up " + countOf("minecraft:wheat")));
        if (id.equals("traktor")) at(() -> log("sv traktor after: farmland " + count(X0, X0 + 60, (int) z - 4, (int) z + 4, "minecraft:farmland", G - 1)));
        if (id.equals("ekim_makinesi")) at(() -> {
            long seedItems = level().getEntities((Entity) null, new AABB(X0 - 5, G - 3, z - 8, X0 + 70, G + 4, z + 8), e -> e instanceof net.minecraft.world.entity.item.ItemEntity ie && ie.getItem().is(net.minecraft.world.item.Items.WHEAT_SEEDS)).size();
            int wheatAll = 0;
            for (int a = 0; a <= 7; a++) wheatAll += count(X0, X0 + 60, (int) z - 4, (int) z + 4, "minecraft:wheat", a);
            log("sv ekim_makinesi after: wheat " + wheatAll + ", seeds left " + countOf("minecraft:wheat_seeds") + ", seed item entities on the ground " + seedItems + ", farmland " + count(X0, X0 + 60, (int) z - 4, (int) z + 4, "minecraft:farmland", G - 1)
                + ", dirt (trampled) " + count(X0 + 8, X0 + 40, (int) z - 3, (int) z + 3, "minecraft:dirt", G - 1) + (wheatAll + countOf("minecraft:wheat_seeds") == 64 ? " -> all 64 seeds accounted for" : " -> SEEDS LOST"));
        });
        if (!id.equals("ucak") && !id.equals("helikopter")) {
            at(() -> { look(-90, 15); markStart("sv reverse"); keys(false, true); });
            hold(20, () -> {});
            at(() -> { keys(false, false); markEnd("sv reverse"); });
            wait(10);
        }
        if (id.equals("tekne")) at(() -> log("sv tekne on water: inWater=" + server(vehicle).isInWater() + " " + pos(vehicle)));
        // Seats: key G to seat 2 and back to the driver seat; then out and back in by clicking seat 2 from outside.
        if (v.seats() > 1) {
            svSeatKey(1, 1);
            at(() -> { hud(false); mc().options.setCameraType(CameraType.FIRST_PERSON); });
            wait(3);
            at(() -> {  log("sv " + vid + " hud in seat 2: " + hudText("HudKoltukYazi")); });
            svSeatKey(0, 0);
        }
        at(() -> { hud(true); mc().options.setCameraType(CameraType.FIRST_PERSON); cameraDistance = 0; });
        svDismount();
        if (v.seats() > 1) { svBoardAt(v, 1); svDismount(); }
        if (id.equals("tekne")) {
            // On land: the boat barely moves.
            at(() -> cmd(String.format(Locale.ROOT, "tp @e[type=tasit:tekne,limit=1,sort=nearest] %d %d %.1f -90 0", X0 - 14, G, z)));
            wait(20);
            svBoardAt(v, 0);
            at(() -> { look(-90, 10); markStart("sv boat on land"); keys(true, false); });
            hold(40, () -> {});
            at(() -> { keys(false, false); markEnd("sv boat on land"); });
            svDismount();
        }
        svRoof();
        svBreak(v);
    }

    /** Land and air vehicles driven into a 3 deep pond: depth, distance moved under water. */
    void waterDrive(String id, double z, float cam) {
        at(() -> {
            vid = id;
            cmd("kill @e[type=!minecraft:player]");
            cmd("gamemode creative @p");
            cmd(String.format("fill %d %d %d %d %d %d minecraft:water", X0 + 16, G - 3, (int) z - 7, X0 + 60, G - 1, (int) z + 7));
            cmd(String.format(Locale.ROOT, "summon tasit:%s %d %d %.1f {Rotation:[-90f,0f],RideFuel:4000}", id, X0 + 6, G, z));
            cmd(String.format(Locale.ROOT, "tp @p %d %d %.1f -90 25", X0, G, z));
        });
        wait(20);
        at(() -> vehicle = find(id));
        svBoardAt(new V(id, 0, 0, 1, true, cam), 0);
        double[] under = {0};
        double[] lastX = {0};
        at(() -> { look(-90, 0); markStart("water"); keys(true, false); lastX[0] = vehicle.getX(); });
        hold(140, () -> {
            Entity s = server(vehicle);
            double depth = s.getFluidHeight(net.minecraft.tags.FluidTags.WATER);
            if (depth > 1.0) under[0] += Math.abs(vehicle.getX() - lastX[0]);
            lastX[0] = vehicle.getX();
            if (local % 20 == 0) log("water " + id + " t" + local + " x " + f(vehicle.getX() - X0) + " y " + f(vehicle.getY() - G) + " water depth at it " + f(depth) + " inWater " + s.isInWater());
        });
        at(() -> { keys(false, false); markEnd("water"); log("water " + id + ": moved " + f(under[0]) + " blocks while more than 1 block under water" + (under[0] > 1 ? " -> DRIVES UNDER WATER" : " -> OK stops") + " | " + clientState()); });
        dismount();
        at(() -> cmd(String.format("fill %d %d %d %d %d %d minecraft:air", X0 + 16, G - 3, (int) z - 7, X0 + 60, G - 1, (int) z + 7)));
        at(() -> cmd(String.format("fill %d %d %d %d %d %d minecraft:dirt", X0 + 16, G - 3, (int) z - 7, X0 + 60, G - 2, (int) z + 7)));
        at(() -> cmd(String.format("fill %d %d %d %d %d %d minecraft:grass_block", X0 + 16, G - 1, (int) z - 7, X0 + 60, G - 1, (int) z + 7)));
    }

    /** Q413 bank lean on the client: the model's roll (mcedgeBank, what the renderer draws) while the vehicle turns each way;
     *  motorcycle on the ground, plane and helicopter in the air; screenshots from behind. */
    void bank() {
        int z = 1500;
        for (String id : new String[] {"motosiklet", "ucak", "helikopter"}) {
            final int zz = z; z += 40;
            float cam = id.equals("motosiklet") ? 5 : id.equals("ucak") ? 14 : 12;
            spawn(id, X0 + 6, G, zz, cam);
            at(() -> cmd("data merge entity @e[type=tasit:" + id + ",limit=1,sort=nearest] {RideFuel:4000}"));
            if (id.equals("ucak")) { at(() -> hand("minecraft:air")); svBoardAt(new V(id, 0, 0, 2, true, cam), 0); } else mount();
            float[] peak = {0, 0};
            Act sample = () -> { float b = bankOf(); peak[0] = Math.max(peak[0], b); peak[1] = Math.min(peak[1], b); };
            if (id.equals("motosiklet")) { at(() -> { look(-90, 5); markStart("drive"); keys(true, false); hud(false); mc().options.setCameraType(CameraType.THIRD_PERSON_BACK); }); hold(50, sample); }
            else if (id.equals("ucak")) {
                at(() -> { look(-90, 0); markStart("takeoff roll"); keys(true, false); hud(false); mc().options.setCameraType(CameraType.THIRD_PERSON_BACK); });
                hold(70, () -> {});
                at(() -> look(-90, -25));
                hold(60, sample);
                at(() -> look(-90, 0));
                hold(30, sample);
            } else {
                at(() -> { look(-90, -30); markStart("lift off"); keys(true, false); hud(false); mc().options.setCameraType(CameraType.THIRD_PERSON_BACK); });
                hold(80, sample);
                at(() -> look(-90, 0));
                hold(20, sample);
            }
            // A sharp turn each way: the look yaw snaps 90 degrees, the vehicle follows at its turn rate (the lean is about the turn rate).
            at(() -> { peak[0] = 0; peak[1] = 0; log(id + " bank before the turn " + f(bankOf()) + " " + clientState()); look(0, mc().player.getXRot()); });
            hold(6, sample);
            at(() -> { log(id + " bank turning to the right: now " + f(bankOf()) + " peak +" + f(peak[0]) + " / " + f(peak[1]) + " vehicle yaw " + f(vehicle.getYRot())); shot("bank_" + id + "_1"); });
            hold(20, sample);
            at(() -> { log(id + " bank after the first turn: peak +" + f(peak[0]) + " / " + f(peak[1]) + " now " + f(bankOf())); peak[0] = 0; peak[1] = 0; look(-180, mc().player.getXRot()); });
            hold(8, sample);
            at(() -> { log(id + " bank turning to the left: now " + f(bankOf()) + " peak +" + f(peak[0]) + " / " + f(peak[1]) + " vehicle yaw " + f(vehicle.getYRot())); shot("bank_" + id + "_2"); });
            hold(24, sample);
            at(() -> log(id + " bank after the second turn: peak +" + f(peak[0]) + " / " + f(peak[1])));
            at(() -> { keys(false, false); look(vehicle.getYRot(), 0); });
            hold(30, () -> {});
            at(() -> log(id + " bank after straightening " + f(bankOf())));
            at(() -> { hud(true); mc().options.setCameraType(CameraType.FIRST_PERSON); });
            if (id.equals("motosiklet")) dismount();
        }
        at(() -> { log("bank done"); cmd("kill @e[type=!minecraft:player]"); });
        wait(20);
        at(() -> mc().stop());
    }

    float bankOf() {
        try {
            for (Class<?> c = vehicle.getClass(); c != null; c = c.getSuperclass()) {
                try { java.lang.reflect.Field fl = c.getDeclaredField("mcedgeBank"); fl.setAccessible(true); return fl.getFloat(vehicle); } catch (NoSuchFieldException ex) { }
            }
        } catch (Exception ex) { log("bank read " + ex); }
        return Float.NaN;
    }

    /** Q413 towing on the client: the tractor's hitch key (H) takes the trailer behind it, the trailer follows through a turn
     *  (client positions: hitch gap and per-tick jumps, as drawn), the key lets it go; screenshots from behind. */
    void tow() {
        int z = 1300;
        Entity[] trailer = {null};
        double[] worstGap = {0}, worstJump = {0}, last = {Double.NaN, 0};
        at(() -> {
            vid = "traktor";
            cmd("kill @e[type=!minecraft:player]");
            cmd("gamemode creative @p");
            cmd(String.format("fill %d %d %d %d %d %d minecraft:air", X0 - 10, G, z - 10, X0 + 90, G + 6, z + 40));
            cmd(String.format("fill %d %d %d %d %d %d minecraft:grass_block", X0 - 10, G - 1, z - 10, X0 + 90, G - 1, z + 40));
            cmd(String.format(Locale.ROOT, "summon tasit:traktor %d %d %.1f {Rotation:[-90f,0f],RideFuel:4000}", X0 + 6, G, z + 0.5));
            cmd(String.format(Locale.ROOT, "summon tasit:romork %.2f %d %.1f {Rotation:[-90f,0f]}", X0 + 6 - 1.45 - 2.625 - 0.5, G, z + 0.5));
            cmd(String.format(Locale.ROOT, "tp @p %d %d %.1f -90 25", X0, G, z - 2.5));
        });
        wait(20);
        at(() -> { vehicle = find("traktor"); trailer[0] = find("romork"); });
        svBoardAt(new V("traktor", 0, 0, 1, true, 7), 0);
        Act key = () -> { for (var m : mc().options.keyMappings) if (m.getName().equals("key.tasit.romork_tusu")) m.setDown(true); };
        Act keyUp = () -> { for (var m : mc().options.keyMappings) if (m.getName().equals("key.tasit.romork_tusu")) m.setDown(false); };
        Class<?> veh = modClass("com.legendnoobe.tasit.entity.TasitModVehicles");
        at(key); wait(3); at(keyUp); wait(8);
        at(() -> log("tow hitch key: client trailerOf(tractor) " + call(veh, "trailerOf", vehicle) + ", server " + call(veh, "trailerOf", server(vehicle)) + " | " + clientState()));
        Act measure = () -> {
            Entity t = vehicle, r = trailer[0];
            double ty = Math.toRadians(t.getYRot()), ry = Math.toRadians(r.getYRot());
            double gx = (t.getX() - 1.45 * -Math.sin(ty)) - (r.getX() + 2.625 * -Math.sin(ry)), gz = (t.getZ() - 1.45 * Math.cos(ty)) - (r.getZ() + 2.625 * Math.cos(ry));
            worstGap[0] = Math.max(worstGap[0], Math.hypot(gx, gz));
            if (!Double.isNaN(last[0])) worstJump[0] = Math.max(worstJump[0], Math.abs(Math.hypot(r.getX() - last[0], r.getZ() - last[1]) - Math.hypot(t.getX() - t.xo, t.getZ() - t.zo)));
            last[0] = r.getX(); last[1] = r.getZ();
            if (local % 4 == 0) { Entity st = server(t), sr = server(r); log("tow srv t" + local + " tractor " + (st == null ? "-" : f(st.getX() - X0) + "," + f(st.getZ() - z)) + " trailer " + (sr == null ? "-" : f(sr.getX() - X0) + "," + f(sr.getZ() - z) + " tower " + call(sr, "mcedgeTower"))); }
            if (local % 20 == 0) log("tow t" + local + " tractor " + f(t.getX() - X0) + "," + f(t.getZ() - z) + " yaw " + f(t.getYRot()) + " trailer " + f(r.getX() - X0) + "," + f(r.getZ() - z) + " yaw " + f(r.getYRot()) + " hitch gap " + f(Math.hypot(gx, gz)));
        };
        at(() -> { look(-90, 15); markStart("tow"); keys(true, false); hud(false); mc().options.setCameraType(CameraType.THIRD_PERSON_BACK); });
        hold(60, measure);
        at(() -> look(-45, 15));
        hold(20, measure);
        at(() -> shot("tow_romork_donus"));
        hold(60, measure);
        at(() -> { keys(false, false); markEnd("tow"); });
        hold(30, measure);
        at(() -> { shot("tow_romork_durus"); hud(true);
            log("tow client: worst hitch gap " + f(worstGap[0]) + " (client positions), worst per-tick step difference trailer vs tractor " + f(worstJump[0]) + (worstGap[0] < 0.3 ? " -> OK follows" : " -> GAP")); });
        at(key); wait(3); at(keyUp); wait(8);
        at(() -> log("tow hitch key again: client trailerOf(tractor) " + call(veh, "trailerOf", vehicle) + " | " + clientState()));
        at(() -> mc().options.setCameraType(CameraType.FIRST_PERSON));
        dismount();
    }

    void survival(String subset) {
        boolean all = subset.isEmpty();
        java.util.function.Predicate<String> w = id -> all || (',' + subset + ',').contains(',' + id + ',');
        at(() -> { cmd("gamemode survival @p"); cmd("effect give @p minecraft:saturation infinite 0 true"); cmd("effect give @p minecraft:resistance infinite 4 true"); cmd("gamerule fall_damage false"); cmd("gamerule mob_drops true"); });
        wait(20);
        if (w.test("craft")) for (String[] r : RECIPES) craft(r);
        int lane = 0;
        for (V v : Q28) { final int l = lane++; if (w.test(v.id())) sv(v, l); }
        if (w.test("tow")) tow();
        if (w.test("water")) { int zz = 1100; for (String id : new String[] {"otobus", "tir", "araba", "ucak", "helikopter"}) { waterDrive(id, zz, 12); zz += 20; } }
        at(() -> { cmd("gamemode creative @p"); log("survival done"); cmd("kill @e[type=!minecraft:player]"); });
        wait(20);
        at(() -> mc().stop());
    }

    /** Roof landing on a vehicle that stands on farmland (sits 1/16 low), tick by tick; drops when killed through a hull part. */
    void dbg() {
        for (String id : new String[] {"traktor", "otobus"}) {
            final int z = id.equals("traktor") ? 1300 : 1320;
            at(() -> {
                vid = id;
                cmd("kill @e[type=!minecraft:player]");
                cmd("gamemode survival @p");
                cmd(String.format("tp @p %d %d %d", X0 - 4, G, z));
            });
            wait(30);
            at(() -> {
                cmd(String.format("fill %d %d %d %d %d %d minecraft:farmland", X0, G - 1, z - 4, X0 + 12, G - 1, z + 4));
                cmd(String.format(Locale.ROOT, "summon tasit:%s %d %.4f %d {Rotation:[-90f,0f]}", id, X0 + 6, G - 0.0625, z));
            });
            wait(40);
            at(() -> { vehicle = find(id); cmd(String.format(Locale.ROOT, "tp @p %.2f %.2f %.2f -90 20", vehicle.getX(), vehicle.getBoundingBox().maxY + 1.2, vehicle.getZ())); });
            hold(30, () -> {
                Entity sv = server(vehicle), sp = level().getPlayerByUUID(mc().player.getUUID());
                log("dbg " + id + " t" + local + " client player y " + f(mc().player.getY() - G) + " onGround " + mc().player.onGround() + " inside " + f(inside()) + " | server player y " + f(sp.getY() - G)
                    + " | vehicle client y " + f(vehicle.getY() - G) + " box " + f(vehicle.getBoundingBox().minY - G) + ".." + f(vehicle.getBoundingBox().maxY - G) + " server y " + f(sv.getY() - G) + " box top " + f(sv.getBoundingBox().maxY - G)
                    + " block below " + level().getBlockState(sv.blockPosition().below()).getBlock() + " at " + level().getBlockState(sv.blockPosition()).getBlock());
            });
        }
        // Drops: kill a plane through its wing (a hull part) and a bus through its main box.
        for (String id : new String[] {"ucak", "otobus"}) {
            final int z = id.equals("ucak") ? 1340 : 1360;
            at(() -> {
                vid = id;
                cmd("kill @e[type=!minecraft:player]");
                cmd(String.format("tp @p %d %d %d", X0 - 4, G, z));
                cmd(String.format(Locale.ROOT, "summon tasit:%s %d %d %d {Rotation:[-90f,0f]}", id, X0 + 6, G, z));
                cmd("clear @p");
                hand("minecraft:netherite_axe");
            });
            wait(20);
            at(() -> { vehicle = find(id); svAim(new V(id, 0, 0, 1, false, 0), id.equals("ucak") ? 0.5 : 0, 1, 1.0); });
            wait(5);
            int[] hits = {0};
            hold(300, () -> { if (local % 21 == 0 && vehicle.isAlive() && !((LivingEntity) vehicle).isDeadOrDying()) { var hit = mc().player.raycastHitResult(1.0F, mc().player);
                if (hit instanceof EntityHitResult eh) { mc().gameMode.attack(mc().player, eh.getEntity()); hits[0]++; if (hits[0] == 1) log("dbg " + id + " hitting " + eh.getEntity().getClass().getSimpleName()); } } });
            at(() -> log("dbg " + id + " killed after " + hits[0] + " hits, drops: " + level().getEntities((Entity) null, new AABB(X0 - 10, G - 3, z - 12, X0 + 20, G + 6, z + 12), e -> e instanceof net.minecraft.world.entity.item.ItemEntity).stream().map(e -> ((net.minecraft.world.entity.item.ItemEntity) e).getItem().toString()).toList()
                + ", eggs in inventory: " + level().getPlayerByUUID(mc().player.getUUID()).getInventory().countItem(net.minecraft.core.registries.BuiltInRegistries.ITEM.getValue(net.minecraft.resources.Identifier.parse("tasit:" + id + "_spawn_egg")))));
        }
        at(() -> { cmd("gamemode creative @p"); log("dbg done"); });
        wait(10);
        at(() -> mc().stop());
    }

    // ---------------------------------------------------------------- Q28 rotation check (2026-12-08)
    /** Yaw of the hull: the direction from the vehicle to its first hull part (forward parts), in Minecraft yaw degrees. */
    static String hullYaw(Entity v) {
        Object parts = call(v, "getParts");
        if (!(parts instanceof Entity[] ps) || ps.length == 0) return "-";
        Entity p = ps[0];
        double dx = p.getX() - v.getX(), dz = p.getZ() - v.getZ();
        return f(Math.toDegrees(Math.atan2(-dx, dz)));
    }

    /** Server and client yaw, body yaw and hull direction of the vehicle under test. */
    void rotReport(String what, float expect) {
        Entity c = vehicle, s = server(vehicle);
        if (c == null || s == null) { log("rot " + what + ": vehicle missing (client " + c + ", server " + s + ")"); return; }
        LivingEntity lc = (LivingEntity) c, ls = (LivingEntity) s;
        boolean ok = Math.abs(net.minecraft.util.Mth.wrapDegrees(c.getYRot() - expect)) < 1 && Math.abs(net.minecraft.util.Mth.wrapDegrees(s.getYRot() - expect)) < 1
            && Math.abs(net.minecraft.util.Mth.wrapDegrees(lc.yBodyRot - expect)) < 1;
        log("rot " + vid + " " + what + ": expect " + f(expect) + " | server yRot " + f(s.getYRot()) + " body " + f(ls.yBodyRot) + " head " + f(ls.yHeadRot) + " hull " + hullYaw(s)
            + " | client yRot " + f(c.getYRot()) + " body " + f(lc.yBodyRot) + " head " + f(lc.yHeadRot) + " hull " + hullYaw(c) + " riders " + s.getPassengers().size() + (ok ? " -> OK" : " -> WRONG"));
    }

    void rotSummon(String id, double z, float yaw, int riders, boolean nearFirst) {
        at(() -> {
            vid = id;
            cmd("kill @e[type=!minecraft:player]");
            if (nearFirst) cmd(String.format(Locale.ROOT, "tp @p %d %d %.1f -90 25", X0 - 6, G, z));
            else {
                cmd(String.format(Locale.ROOT, "forceload add %d %d", X0 + 6, (int) z));
                cmd(String.format(Locale.ROOT, "tp @p %d %d %.1f -90 25", X0 - 200, G, z));
            }
            cmd(String.format(Locale.ROOT, "summon tasit:%s %d %d %.1f {Rotation:[%.1ff,0f]}", id, X0 + 6, G, z, yaw));
        });
        wait(5);
        if (riders > 0) {
            at(() -> { for (int i = 0; i < riders; i++) cmd(String.format(Locale.ROOT, "summon minecraft:mannequin %d %d %.1f {Tags:[\"yolcu\",\"yolcu%d\"],Rotation:[0f,0f]}", X0 + 9, G, z + 3, i)); });
            wait(3);
            at(() -> { for (int i = 0; i < riders; i++) cmd("ride @e[tag=yolcu" + i + ",limit=1] mount @e[type=tasit:" + id + ",limit=1,sort=nearest]"); });
        }
        if (!nearFirst) { wait(20); at(() -> cmd(String.format(Locale.ROOT, "tp @p %d %d %.1f -90 25", X0 - 6, G, z))); }
        wait(30);
        at(() -> { vehicle = find(id); rotReport("summon yaw " + yaw + (riders > 0 ? " + " + riders + " mannequins" : "") + (nearFirst ? "" : " (player far at summon)"), yaw); });
        wait(60);
        at(() -> rotReport("3 s later", yaw));
    }

    /** Summon at several rotations (with and without mannequin riders, player near and far), tp turn, and placing from the egg. */
    void rot() {
        float[] yaws = {-90, 0, 45, 180, 135};
        int z = 400;
        for (String id : new String[] {"otobus", "tir", "araba"}) {
            for (float y : yaws) { rotSummon(id, z, y, 0, true); z += 14; }
            rotSummon(id, z, -90, 0, false); z += 14;
            rotSummon(id, z, -90, id.equals("otobus") ? 6 : 1, true); z += 14;
            final int zz = z - 14;
            at(() -> cmd(String.format(Locale.ROOT, "tp @e[type=tasit:%s,limit=1,sort=nearest] %d %d %d 90 0", id, X0 + 6, G, zz)));
            wait(30);
            at(() -> rotReport("after tp to yaw 90 (riders on)", 90));
        }
        // Placing from the item in survival: the vehicle should face where the player looks.
        for (float look : new float[] {-90, 30, 180}) {
            final int zz = z;
            at(() -> {
                cmd("kill @e[type=!minecraft:player]");
                cmd("gamemode survival @p");
                cmd(String.format(Locale.ROOT, "tp @p %d %d %d %.1f 45", X0, G, zz, look));
                hand("tasit:otobus_spawn_egg");
                vid = "otobus";
            });
            wait(10);
            at(() -> {
                Vec3 eye = mc().player.getEyePosition(), l = mc().player.getLookAngle();
                Vec3 hitAt = eye.add(l.scale((eye.y - G) / -l.y));
                BlockPos below = BlockPos.containing(hitAt.x, G - 1, hitAt.z);
                var r = mc().gameMode.useItemOn(mc().player, InteractionHand.MAIN_HAND, new net.minecraft.world.phys.BlockHitResult(new Vec3(hitAt.x, G, hitAt.z), net.minecraft.core.Direction.UP, below, false));
                log("rot egg place looking " + look + " at " + below.toShortString() + " -> " + r.getClass().getSimpleName() + " eggs left " + mc().player.getMainHandItem().getCount());
            });
            wait(30);
            at(() -> { vehicle = find("otobus"); rotReport("placed from egg, player look " + look, look); });
            z += 14;
        }
        at(() -> { cmd("gamemode creative @p"); log("rot done"); cmd("kill @e[type=!minecraft:player]"); });
        wait(20);
        at(() -> mc().stop());
    }

    // ---------------------------------------------------------------- Q28 multiplayer sanity (dedicated server, 2026-12-08)
    /** Commands from the client (the test player is op on the test server). */
    static void mcmd(String c) { mc().player.connection.sendCommand(c); }
    String hudLine() {
        
        return hudText("HudHizYazi") + " | " + hudText("HudYakitYazi") + " | " + hudText("HudKoltukYazi") + " | " + clientState();
    }
    String clientSeat() { return vehicle == null ? "-" : String.valueOf(call(vehicle, "mcedgeSeatOf", mc().player)); }

    /** Stands `side` blocks off the east-facing vehicle's left (north) side at `f` forward, looking at height h there (tp, the server moves the player). */
    void mpStandAim(double f, double side, double h) {
        at(() -> {
            double tx = vehicle.getX() + f, tz = vehicle.getZ();
            mcmd(String.format(Locale.ROOT, "tp @s %.2f %.2f %.2f facing %.2f %.2f %.2f", tx, vehicle.getY(), tz - side, tx, vehicle.getY() + h, tz));
        });
        wait(8);
    }

    void mpKey() {
        at(() -> { for (var m : mc().options.keyMappings) if (m.getName().equals("key.tasit.koltuk_tusu")) m.setDown(true); });
        wait(3);
        at(() -> { for (var m : mc().options.keyMappings) if (m.getName().equals("key.tasit.koltuk_tusu")) m.setDown(false); });
        wait(8);
    }

    void mpPlace(String id, int z) {
        at(() -> {
            vid = id;
            keys(false, false);
            mcmd("clear @s");
            mcmd("give @s tasit:" + id + "_spawn_egg 1");
            mcmd(String.format(Locale.ROOT, "tp @s %d %d %d -90 25", X0, G, z));
        });
        wait(15);
        at(() -> {
            mc().player.getInventory().setSelectedSlot(0);
            Vec3 eye = mc().player.getEyePosition(), l = mc().player.getLookAngle();
            Vec3 hitAt = eye.add(l.scale((eye.y - G) / -l.y));
            BlockPos below = BlockPos.containing(hitAt.x, G - 1, hitAt.z);
            var r = mc().gameMode.useItemOn(mc().player, InteractionHand.MAIN_HAND, new net.minecraft.world.phys.BlockHitResult(new Vec3(hitAt.x, G, hitAt.z), net.minecraft.core.Direction.UP, below, false));
            log("mp " + id + " place from egg -> " + r.getClass().getSimpleName());
        });
        wait(25);
        at(() -> { if (find(id) == null) { log("mp " + id + " not placed yet (player at " + f(mc().player.getX()) + "," + f(mc().player.getY()) + "," + f(mc().player.getZ()) + ", eggs " + countOf("tasit:" + id + "_spawn_egg") + "), clicking again");
            Vec3 eye = mc().player.getEyePosition(), l = mc().player.getLookAngle(); Vec3 hitAt = eye.add(l.scale((eye.y - G) / -l.y));
            mc().gameMode.useItemOn(mc().player, InteractionHand.MAIN_HAND, new net.minecraft.world.phys.BlockHitResult(new Vec3(hitAt.x, G, hitAt.z), net.minecraft.core.Direction.UP, BlockPos.containing(hitAt.x, G - 1, hitAt.z), false)); } });
        wait(25);
        at(() -> { vehicle = find(id); log("mp " + id + " placed " + pos(vehicle) + " client yaw " + (vehicle == null ? "-" : f(vehicle.getYRot())) + " (looked -90), eggs left " + countOf("tasit:" + id + "_spawn_egg")); });
    }

    void mpBoard(String what) {
        at(() -> { mcmd("item replace entity @s weapon.mainhand with minecraft:air"); });
        wait(3);
        at(() -> { Vec3 s0 = (Vec3) seatPos(0); Vec3 c = vehicle.position(); mcmd(String.format(Locale.ROOT, "tp @s %.2f %.2f %.2f facing %.2f %.2f %.2f", s0.x, (double) G, c.z - (vid.equals("ucak") ? 4.8 : 3.0), s0.x, s0.y + 0.6, s0.z)); });
        wait(8);
        at(() -> clickAim(what));
        wait(10);
        at(() -> log("mp " + vid + " boarded passenger=" + mc().player.isPassenger() + " client seat " + clientSeat() + " hud: " + hudLine()));
    }

    void mpDrive(int ticks, float pitch) {
        at(() -> { look(-90, pitch); markStart("mp drive"); keys(true, false); hud(false); mc().options.setCameraType(CameraType.THIRD_PERSON_BACK); cameraDistance = 12; });
        hold(ticks, () -> maxY = Math.max(maxY, vehicle.getY()));
        at(() -> { log("mp " + vid + " drive end " + pos(vehicle) + " moved " + f(Math.hypot(vehicle.getX() - mark.x, vehicle.getZ() - mark.z)) + " blocks in " + f(ticks / 20.0) + " s, max dy " + f(maxY - mark.y) + ", hud: " + hudLine()); shot("mp_" + vid + "_hud"); });
    }

    void mpDismount() {
        at(() -> { keys(false, false); shift = true; });
        wait(6);
        at(() -> { shift = false; });
        wait(6);
        at(() -> log("mp " + vid + " dismounted passenger=" + mc().player.isPassenger() + " player " + f(mc().player.getX()) + "," + f(mc().player.getY()) + "," + f(mc().player.getZ()) + " (" + f(mc().player.getY() - vehicle.getY()) + " above the vehicle base)"));
    }

    /** Dedicated server sanity with one client: place, fuel, board, drive, HUD sync, seat key, mob riders, truck GUI fuel, plane flight, break; then stops the server. */
    void mp() {
        wait(100);
        at(() -> {
            log("mp joined " + (mc().getCurrentServer() == null ? "?" : mc().getCurrentServer().ip) + " integrated=" + (mc().getSingleplayerServer() != null));
            mcmd("gamemode survival"); mcmd("effect give @s minecraft:saturation infinite 0 true"); mcmd("effect give @s minecraft:resistance infinite 4 true");
            mcmd("gamerule mob_drops true"); mcmd("gamerule fall_damage false"); mcmd("time set 6000"); mcmd("weather clear"); mcmd("gamerule advance_time false");
        });
        wait(20);
        // Bus: place, fuel, board, drive, HUD, seat key, mannequin riders, dismount, break.
        mpPlace("otobus", 0);
        at(() -> mcmd("item replace entity @s weapon.mainhand with tasit:benzin_bidonu 2"));
        mpStandAim(-3.0, 3.0, 1.0);
        at(() -> clickAim("bus rear with a fuel can"));
        wait(8);
        at(() -> log("mp otobus cans left " + mc().player.getMainHandItem().getCount()));
        mpBoard("bus driver seat");
        mpDrive(50, 15);
        at(() -> { keys(false, false); look(-90, 15); });
        wait(20);
        at(() -> { Vec3 s = (Vec3) seatPos(1); Vec3 eye = mc().player.getEyePosition(); lookAt(eye.x, eye.y - 1.62, eye.z, s.x, s.y + 0.6, s.z); });
        wait(5);
        mpKey();
        at(() -> log("mp otobus key G looking at seat 2: client seat " + clientSeat() + " hud: " + hudLine()));
        at(() -> { Vec3 s = (Vec3) seatPos(0); Vec3 eye = mc().player.getEyePosition(); lookAt(eye.x, eye.y - 1.62, eye.z, s.x, s.y + 0.6, s.z); });
        wait(5);
        mpKey();
        at(() -> log("mp otobus key G looking at the driver seat: client seat " + clientSeat() + " hud: " + hudLine()));
        at(() -> { for (int i = 0; i < 4; i++) mcmd(String.format(Locale.ROOT, "summon minecraft:mannequin %.1f %d %.1f {Tags:[\"mp\",\"mp%d\"],Rotation:[0f,0f]}", vehicle.getX() + 3, G, vehicle.getZ() + 4, i)); });
        wait(5);
        at(() -> { for (int i = 0; i < 4; i++) mcmd("ride @e[tag=mp" + i + ",limit=1] mount @e[type=tasit:otobus,limit=1,sort=nearest]"); });
        wait(20);
        at(() -> { look(-90, 10); keys(true, false); markStart("mp drive with riders"); });
        hold(30, () -> {});
        at(() -> { keys(false, false); log("mp otobus with mannequins: client passengers " + vehicle.getPassengers().size() + ", client yaw " + f(vehicle.getYRot()) + " body " + f(((LivingEntity) vehicle).yBodyRot)
            + ", riders' seats " + vehicle.getPassengers().stream().map(r -> String.valueOf(call(vehicle, "mcedgeSeatOf", r))).toList() + ", moved " + f(Math.hypot(vehicle.getX() - mark.x, vehicle.getZ() - mark.z)) + ", hud: " + hudLine()); shot("mp_otobus_yolcular"); });
        wait(10);
        mpDismount();
        at(() -> { mcmd("kill @e[type=minecraft:mannequin]"); mcmd("item replace entity @s weapon.mainhand with minecraft:netherite_axe"); });
        mpStandAim(0, 3.0, 1.0);
        int[] hits = {0};
        hold(400, () -> {
            if (vehicle == null || !vehicle.isAlive() || ((LivingEntity) vehicle).isDeadOrDying()) return;
            if (local % 25 == 12) mcmd(String.format(Locale.ROOT, "tp @s %.2f %.2f %.2f facing %.2f %.2f %.2f", vehicle.getX(), vehicle.getY(), vehicle.getZ() - 3.0, vehicle.getX(), vehicle.getY() + 1.0, vehicle.getZ()));
            if (local % 25 == 0) { var hit = mc().player.raycastHitResult(1.0F, mc().player); if (hit instanceof EntityHitResult eh) { mc().gameMode.attack(mc().player, eh.getEntity()); hits[0]++; } }
        });
        at(() -> { log("mp otobus after " + hits[0] + " axe hits: alive " + (vehicle != null && vehicle.isAlive() && !((LivingEntity) vehicle).isDeadOrDying())); mcmd(String.format(Locale.ROOT, "tp @s %.2f %d %.2f", vehicle.getX(), G, vehicle.getZ())); });
        wait(40);
        at(() -> log("mp otobus egg picked up: " + countOf("tasit:otobus_spawn_egg")));
        // Truck: fuel through its cargo GUI.
        mpPlace("tir", 40);
        at(() -> mcmd("item replace entity @s weapon.mainhand with tasit:benzin_bidonu 2"));
        mpStandAim(0, 3.0, 1.0);
        at(() -> shift = true);
        wait(6);
        at(() -> clickAim("truck with sneak (GUI)"));
        wait(10);
        at(() -> {
            shift = false;
            var screen = mc().gui.screen();
            log("mp tir gui " + (screen == null ? "none" : screen.getClass().getSimpleName()) + " slots " + mc().player.containerMenu.slots.size());
            int hotbar0 = mc().player.containerMenu.slots.size() - 9 + mc().player.getInventory().getSelectedSlot();
            mc().gameMode.handleContainerInput(mc().player.containerMenu.containerId, hotbar0, 0, ContainerInput.QUICK_MOVE, mc().player);
        });
        wait(8);
        at(() -> { log("mp tir cargo slot 0 = " + mc().player.containerMenu.slots.get(0).getItem()); mc().player.closeContainer(); });
        wait(5);
        mpBoard("truck driver seat");
        mpDrive(50, 15);
        mpDismount();
        // Plane: take off, climb, land.
        mpPlace("ucak", 80);
        at(() -> mcmd("item replace entity @s weapon.mainhand with tasit:benzin_bidonu 2"));
        at(() -> { Vec3 s0 = (Vec3) seatPos(0); Vec3 c = vehicle.position(); mcmd(String.format(Locale.ROOT, "tp @s %.2f %.2f %.2f facing %.2f %.2f %.2f", s0.x, (double) G, c.z - 4.8, s0.x, s0.y + 0.6, s0.z)); });
        wait(8);
        at(() -> clickAim("plane wing with a fuel can"));
        wait(8);
        mpBoard("plane seat");
        mpDrive(70, 0);
        at(() -> { look(-90, -25); markStart("mp climb"); });
        hold(60, () -> maxY = Math.max(maxY, vehicle.getY()));
        at(() -> { keys(false, false); log("mp ucak climbed to dy " + f(vehicle.getY() - mark.y) + " client " + pos(vehicle) + " hud: " + hudLine()); shot("mp_ucak_ucus"); look(-90, 20); });
        hold(240, () -> {});
        at(() -> log("mp ucak landed onGround=" + vehicle.onGround() + " " + pos(vehicle) + " player health " + f(mc().player.getHealth())));
        mpDismount();
        at(() -> {
            log("mp done, stopping the server");
            mcmd("kill @e[type=!minecraft:player]");
            mcmd("stop");
            new Thread(() -> { try { Thread.sleep(4000); } catch (InterruptedException e) { } mc().execute(() -> mc().stop()); }).start();
        });
        wait(200);
    }

    void plan() {
        if (only.equals("mp")) { mp(); return; }
        at(() -> {
            log("start, only=" + only);
            cmd("gamemode creative @p");
            cmd("gamerule advance_time false");
            cmd("time set 6000");
            cmd("weather clear");
            cmd("gamerule block_drops true"); // the episode 2 world it was copied from has block drops off
            cmd("gamerule doMobSpawning false");
            cmd(String.format("tp @p %d %d 0", X0, G));
            hud(true);
        });
        wait(60);
        at(() -> {
            // Track walls: a 1 block high wall across the car lane (z -3..3) and the truck lane (z 17..23).
            cmd(String.format("fill %d %d -3 %d %d 3 minecraft:stone_bricks", X0 + 30, G, X0 + 31, G));
            cmd(String.format("fill %d %d 17 %d %d 23 minecraft:stone_bricks", X0 + 30, G, X0 + 31, G));
            // Wheat field (ripe), 7 cells wide, for the combine; water for hydration is not needed for the test.
            cmd(String.format("fill %d %d -33 %d %d -27 minecraft:farmland", X0 + 12, G - 1, X0 + 32, G - 1));
            cmd(String.format("fill %d %d -33 %d %d -27 minecraft:wheat[age=7]", X0 + 12, G, X0 + 32, G));
            // Lake for the boat.
            cmd(String.format("fill %d %d 50 %d %d 82 minecraft:water", X0 + 8, G - 3, X0 + 74, G - 1));
        });
        wait(40);

        if (only.startsWith("q28")) q28(only.contains(":") ? only.substring(only.indexOf(':') + 1) : "");
        if (only.equals("rot")) rot();
        if (only.equals("bank")) bank();
        if (only.equals("dbg")) dbg();
        if (only.startsWith("sv")) survival(only.contains(":") ? only.substring(only.indexOf(':') + 1) : "");
        if (only.equals("tani")) {
            diagnose("tir", -4.25, 6.06, 1.5, 14);
            diagnose("otobus", -4.75, 4.69, 1.5, 12);
            diagnose("ucak", -2.88, 3.31, 0.8, 14);
            diagnose("bicerdover", -3.0, 2.75, 1.5, 12);
            diagnose("tekne", -2.81, 2.44, 0.6, 6);
            diagnose("araba", -2.19, 2.25, 0.8, 6);
        }

        if (want("araba")) {
            spawn("araba", X0 + 6, G, 0, 6);
            mount();
            noFuelCheck();
            dismount();
            loadFuelByHand("tasit:benzin_bidonu");
            mount();
            drive(60, 30, 20, "araba_surus", CameraType.THIRD_PERSON_BACK);
            seats(4, "araba_koltuklar");
            dismount();
        }
        if (want("motosiklet")) {
            spawn("motosiklet", X0 + 6, G, 0, 4);
            loadFuelByHand("minecraft:coal");
            mount();
            drive(60, 30, 20, "motosiklet_surus", CameraType.THIRD_PERSON_BACK);
            seats(2, "motosiklet_koltuklar");
            dismount();
        }
        if (want("otobus")) {
            spawn("otobus", X0 + 6, G, 20, 12);
            loadFuelByHand("tasit:benzin_bidonu");
            mount();
            drive(60, 30, 15, "otobus_surus", CameraType.THIRD_PERSON_BACK);
            dismount();
            // Full bus for the footage on open grass (the drive ends near the lake).
            spawn("otobus", X0 + 6, G, -95, 12);
            loadFuelByHand("tasit:benzin_bidonu");
            mount();
            seats(8, "otobus_koltuklar");
            dismount();
        }
        if (want("tir")) {
            spawn("tir", X0 + 6, G, 20, 14);
            mount();
            noFuelCheck();
            dismount();
            // Sneak + right click opens the cargo GUI; the fuel cans go in with a shift-click from the hotbar.
            at(() -> { hand("tasit:benzin_bidonu 8"); look(-90, 25); shift = true; });
            wait(6);
            at(() -> use(vehicle));
            wait(10);
            at(() -> {
                shift = false;
                var screen = mc().gui.screen();
                log("tir gui screen=" + (screen == null ? "none" : screen.getClass().getName()) + " menu slots " + mc().player.containerMenu.slots.size());
                int hotbar0 = mc().player.containerMenu.slots.size() - 9 + mc().player.getInventory().getSelectedSlot();
                mc().gameMode.handleContainerInput(mc().player.containerMenu.containerId, hotbar0, 0, ContainerInput.QUICK_MOVE, mc().player);
                hud(false);
            });
            wait(10);
            at(() -> { log("tir cargo slot 0 = " + mc().player.containerMenu.slots.get(0).getItem()); shot("tir_yuk_gui"); });
            at(() -> { mc().player.closeContainer(); hud(true); });
            wait(5);
            mount();
            drive(80, 30, 15, "tir_surus", CameraType.THIRD_PERSON_BACK);
            seats(2, "tir_koltuklar");
            dismount();
        }
        if (want("traktor")) {
            spawn("traktor", X0 + 6, G, -60, 6);
            at(() -> {
                int grass = count(X0 + 4, X0 + 40, -62, -58, "minecraft:grass_block", G - 1);
                log("traktor before: grass in lane " + grass + ", farmland " + count(X0 + 4, X0 + 40, -62, -58, "minecraft:farmland", G - 1));
            });
            mount();
            drive(100, 0, 25, "traktor_surus", CameraType.THIRD_PERSON_BACK);
            at(() -> log("traktor after: farmland in lane " + count(X0 + 4, X0 + 40, -62, -58, "minecraft:farmland", G - 1)));
            at(() -> { cmd(String.format(Locale.ROOT, "tp @p %.1f %d %.1f 0 60", vehicle.getX() - 6, G + 6, vehicle.getZ())); });
            dismount();
            at(() -> { cmd(String.format(Locale.ROOT, "tp @p %.1f %d %.1f -90 50", vehicle.getX() - 9, G + 7, vehicle.getZ())); });
            wait(15);
            at(() -> shot("traktor_tarla"));
            at(() -> { cmd(String.format(Locale.ROOT, "tp @p %.1f %d %.1f -90 25", vehicle.getX() - 3.5, G, vehicle.getZ())); hand("minecraft:air"); shift = true; });
            wait(8);
            at(() -> use(vehicle));
            wait(10);
            at(() -> { shift = false; var s = mc().gui.screen(); log("traktor gui screen=" + (s == null ? "none" : s.getClass().getName())); hud(false); });
            wait(5);
            at(() -> shot("traktor_gui"));
            at(() -> { mc().player.closeContainer(); hud(true); });
            heroWithDriver();
        }
        if (want("bicerdover")) {
            spawn("bicerdover", X0 + 7, G, -30, 12);
            at(() -> log("bicerdover field before: ripe " + count(X0 + 12, X0 + 32, -33, -27, "minecraft:wheat", 7) + ", age0 " + count(X0 + 12, X0 + 32, -33, -27, "minecraft:wheat", 0)
                + ", wheat in inventory " + mc().player.getInventory().countItem(net.minecraft.world.item.Items.WHEAT)));
            mount();
            at(() -> { look(-90, 30); markStart("harvest"); keys(true, false); mc().options.setCameraType(CameraType.THIRD_PERSON_BACK); });
            hold(70, () -> {});
            at(() -> shot("bicerdover_hasat"));
            hold(90, () -> {});
            at(() -> { keys(false, false); markEnd("harvest"); });
            wait(30);
            at(() -> {
                long drops = level().getEntities((Entity) null, new AABB(X0, G - 2, -40, X0 + 50, G + 4, -20), e -> e instanceof net.minecraft.world.entity.item.ItemEntity).size();
                log("bicerdover field after: ripe " + count(X0 + 12, X0 + 32, -33, -27, "minecraft:wheat", 7) + ", replanted age0 " + count(X0 + 12, X0 + 32, -33, -27, "minecraft:wheat", 0)
                    + ", wheat in inventory " + mc().player.getInventory().countItem(net.minecraft.world.item.Items.WHEAT)
                    + ", seeds in inventory " + mc().player.getInventory().countItem(net.minecraft.world.item.Items.WHEAT_SEEDS) + ", item entities left " + drops);
                mc().options.setCameraType(CameraType.FIRST_PERSON);
            });
            dismount();
            at(() -> cmd(String.format(Locale.ROOT, "tp @p %d %d %d -90 45", X0 + 6, G + 8, -30)));
            wait(15);
            at(() -> shot("bicerdover_tarla"));
            heroWithDriver();
        }
        if (want("tekne")) {
            spawn("tekne", X0 + 14, G - 1, 66, 6);
            wait(40);
            at(() -> log("tekne floating after 2 s: " + pos(vehicle) + " inWater=" + server(vehicle).isInWater() + " (water top is y " + (G - 0.11) + ")"));
            at(() -> { mc().player.getAbilities().flying = true; cmd(String.format(Locale.ROOT, "tp @p %d %d 66 -90 25", X0 + 10, G + 1)); });
            wait(5);
            mount();
            drive(80, 30, 15, "tekne_surus", CameraType.THIRD_PERSON_BACK);
            at(() -> log("tekne after driving: " + pos(vehicle) + " player passenger=" + mc().player.isPassenger()));
            dismount();
            // Full boat for the footage: a fresh boat in the middle of the lake (open water on every side).
            spawn("tekne", X0 + 40, G - 1, 66, 6);
            at(() -> { mc().player.getAbilities().flying = true; cmd(String.format(Locale.ROOT, "tp @p %d %d 66 -90 25", X0 + 37, G + 1)); });
            wait(10);
            mount();
            seats(4, "tekne_koltuklar");
            dismount();
            // Land check: the boat barely moves on grass.
            spawn("tekne", X0 + 6, G, -10, 6);
            mount();
            at(() -> { look(-90, 10); markStart("on land"); keys(true, false); });
            hold(40, () -> {});
            at(() -> { keys(false, false); markEnd("on land"); });
            dismount();
        }
        if (want("ucak")) {
            spawn("ucak", X0 + 6, G, 90, 14);
            mount();
            noFuelCheck();
            dismount();
            loadFuelByHand("tasit:benzin_bidonu");
            mount();
            at(() -> { look(-90, 0); markStart("takeoff roll"); keys(true, false); mc().options.setCameraType(CameraType.THIRD_PERSON_BACK); });
            hold(70, () -> {});
            at(() -> { markEnd("takeoff roll"); log("ucak onGround=" + vehicle.onGround()); look(-90, -25); markStart("climb"); });
            hold(60, () -> maxY = Math.max(maxY, vehicle.getY()));
            at(() -> { markEnd("climb"); shot("ucak_kalkis"); look(-90, 0); markStart("cruise"); });
            hold(60, () -> maxY = Math.max(maxY, vehicle.getY()));
            at(() -> { markEnd("cruise"); shot("ucak_ucus"); look(-90, 0); });
            hold(40, () -> mc().player.setYRot(mc().player.getYRot() + 90f / 40));
            at(() -> { log("ucak turned: vehicle yaw " + f(vehicle.getYRot())); keys(false, false); look(0, 18); markStart("descent"); });
            hold(240, () -> { if (vehicle.onGround() && fwd == false && !back) { back = true; log("ucak touchdown " + pos(vehicle)); } });
            at(() -> { markEnd("descent+landing"); keys(false, false); log("ucak landed onGround=" + vehicle.onGround() + " player passenger=" + mc().player.isPassenger()); shot("ucak_inis"); });
            seats(2, "ucak_koltuklar");
            dismount();
        }
        if (want("helikopter")) {
            spawn("helikopter", X0 + 6, G, 120, 8);
            loadFuelByHand("tasit:benzin_bidonu");
            mount();
            at(() -> { look(-90, -30); markStart("lift off"); keys(true, false); mc().options.setCameraType(CameraType.THIRD_PERSON_BACK); });
            hold(80, () -> maxY = Math.max(maxY, vehicle.getY()));
            at(() -> { markEnd("lift off"); shot("helikopter_ucus"); look(-90, 20); keys(false, false); markStart("descent"); });
            hold(200, () -> {});
            at(() -> { markEnd("descent"); log("helikopter onGround=" + vehicle.onGround()); });
            seats(2, "helikopter_koltuklar");
            dismount();
        }
        at(() -> { log("done"); cmd("kill @e[type=!minecraft:player]"); });
        wait(20);
        at(() -> mc().stop());
    }

    /** Blocks of an id in a box at height y, or crops at an age (wheat: value is the age, y = G). */
    int count(int x0, int x1, int z0, int z1, String id, int yOrAge) {
        ServerLevel l = level();
        int n = 0;
        boolean wheat = id.equals("minecraft:wheat");
        int y = wheat ? G : yOrAge;
        for (int x = x0; x <= x1; x++) for (int z = z0; z <= z1; z++) {
            BlockState s = l.getBlockState(new BlockPos(x, y, z));
            if (!BuiltInRegistries.BLOCK.getKey(s.getBlock()).toString().equals(id)) continue;
            if (wheat && s.getValue(net.minecraft.world.level.block.CropBlock.AGE) != yOrAge) continue;
            n++;
        }
        return n;
    }

    @SubscribeEvent
    public void onCameraDistance(CalculateDetachedCameraDistanceEvent event) {
        lastCameraDistance = event.getDistance();
    }

    @SubscribeEvent
    public void tick(ClientTickEvent.Post event) {
        Minecraft mc = mc();
        if (mc.player == null || mc.getSingleplayerServer() == null && !only.equals("mp")) return;
        mc.options.pauseOnLostFocus = false;
        if (mc.player.input != input) mc.player.input = input;
        ticks++;
        if (ticks < 40) return;
        if (!planned) { planned = true; plan(); log("plan: " + steps.size() + " steps"); }
        if (index >= steps.size()) return;
        Step s = steps.get(index);
        try {
            if (local == 0 && s.start() != null) s.start().run();
            if (s.each() != null) s.each().run();
        } catch (Throwable ex) {
            log("step " + index + " failed: " + ex);
            ex.printStackTrace();
        }
        if (++local >= s.ticks()) { index++; local = 0; }
    }
}
