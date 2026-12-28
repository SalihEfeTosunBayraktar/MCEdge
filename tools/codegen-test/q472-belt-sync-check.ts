// Q472: do client and server agree about the stacks on belts? The generated ItemCarrier and FlowBlock (26.3 text) are compiled
// against small stand-ins for the few game classes they use and run without the game: a server world and a client world that
// gets the server's updates late and with jitter, ticks its belts in another order and hands stacks on by itself. Counts items,
// stacks shown twice or left over on the client, and updates sent. Needs a JDK (MCEdge's own or `javac` on the path), no Gradle.
// usage: node tools/codegen-test/q472-belt-sync-check.ts [seeds]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const dir = makeTempDir("mcedge-q472s-");
const save = (path: string, text: string) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); };
save("mcedge.json", JSON.stringify({ schemaVersion: 2, mod: { id: "belts", name: "Belts", version: "0.1.0", package: "belts", authors: [], description: "", license: "MIT", website: "", credits: "", logo: "", dependencies: [], addons: ["item_transport"] } }));
save("textures/block.png", "");
writeFileSync(join(dir, "textures/block.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
save("elements/blocks/belt.json", JSON.stringify({ ...newElement(typeRegistry().byId.get("block")!, "belt"), name: "Belt", texture: "textures/block.png", connectedPattern: "Path", transportItems: true }));
const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", "neoforge-26.3", "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
assert.equal(out.status, 0, out.stdout + out.stderr);
for (const name of ["ItemCarrier", "FlowBlock"]) save(`sim/belts/block/path/${name}.java`, readFileSync(join(dir, `out/neoforge-26.3/src/main/java/belts/block/path/${name}.java`), "utf8"));

const type = (name: string, body: string, head = "class") => {
  const at = name.lastIndexOf(".");
  save(`sim/${name.replaceAll(".", "/")}.java`, `package ${name.slice(0, at)};\npublic ${head.replace("$", name.slice(at + 1)).replace(/^(class|interface|enum)$/, `$1 ${name.slice(at + 1)}`)} {\n${body}\n}\n`);
};
type("net.minecraft.util.StringRepresentable", "String getSerializedName();", "interface");
type("net.minecraft.core.Direction", `DOWN(0, -1, 0), UP(0, 1, 0), NORTH(0, 0, -1), SOUTH(0, 0, 1), WEST(-1, 0, 0), EAST(1, 0, 0);
public enum Axis { X, Y, Z; public boolean isHorizontal() { return this != Y; } }
public enum Plane implements Iterable<Direction> { HORIZONTAL; public java.util.Iterator<Direction> iterator() { return java.util.List.of(NORTH, EAST, SOUTH, WEST).iterator(); } }
final int x, y, z;
Direction(int x, int y, int z) { this.x = x; this.y = y; this.z = z; }
public int getStepX() { return x; } public int getStepY() { return y; } public int getStepZ() { return z; }
public Axis getAxis() { return x != 0 ? Axis.X : y != 0 ? Axis.Y : Axis.Z; }
public Direction getOpposite() { return switch (this) { case DOWN -> UP; case UP -> DOWN; case NORTH -> SOUTH; case SOUTH -> NORTH; case WEST -> EAST; case EAST -> WEST; }; }
public Direction getClockWise() { return switch (this) { case NORTH -> EAST; case EAST -> SOUTH; case SOUTH -> WEST; default -> NORTH; }; }
public Direction getCounterClockWise() { return getClockWise().getOpposite(); }`, "enum");
type("net.minecraft.core.BlockPos", `public int getX() { return x; } public int getY() { return y; } public int getZ() { return z; }
public BlockPos relative(Direction d) { return new BlockPos(x + d.getStepX(), y + d.getStepY(), z + d.getStepZ()); }
public BlockPos offset(int a, int b, int c) { return new BlockPos(x + a, y + b, z + c); } public BlockPos above() { return relative(Direction.UP); } public BlockPos below() { return below(1); } public BlockPos below(int n) { return new BlockPos(x, y - n, z); }`, "record $(int x, int y, int z)");
type("net.minecraft.world.item.ItemStack", `public static final ItemStack EMPTY = new ItemStack(0); int count; public ItemStack(int count) { this.count = count; }
public boolean isEmpty() { return count <= 0; } public int getCount() { return count; } public void setCount(int n) { count = n; } public int getMaxStackSize() { return 64; } public ItemStack copy() { return new ItemStack(count); }`);
type("net.minecraft.world.Container", "net.minecraft.world.item.ItemStack getItem(int slot); void setItem(int slot, net.minecraft.world.item.ItemStack stack); default int getMaxStackSize() { return 64; }", "interface");
type("net.minecraft.world.level.block.entity.BlockEntity", "");
type("net.minecraft.world.level.block.Block", "");
type("net.minecraft.world.level.block.HorizontalDirectionalBlock", "public static final net.minecraft.world.level.block.state.properties.EnumProperty<net.minecraft.core.Direction> FACING = net.minecraft.world.level.block.state.properties.EnumProperty.create(\"facing\", net.minecraft.core.Direction.class);");
type("net.minecraft.world.level.block.state.properties.EnumProperty", "public static <E extends Enum<E>> EnumProperty<E> create(String name, Class<E> type) { return new EnumProperty<>(); }", "class $<E>");
type("net.minecraft.world.level.block.state.properties.BooleanProperty", "public static BooleanProperty create(String name) { return new BooleanProperty(); }", "class $ extends EnumProperty<Boolean>");
type("net.minecraft.world.level.block.state.BlockState", `public boolean hasProperty(Object p) { return values.containsKey(p); }
private final net.minecraft.world.level.block.Block block; private final java.util.Map<Object, Object> values;
public BlockState(net.minecraft.world.level.block.Block block, java.util.Map<Object, Object> values) { this.block = block; this.values = values; }
public net.minecraft.world.level.block.Block getBlock() { return block; }
@SuppressWarnings("unchecked") public <E> E getValue(net.minecraft.world.level.block.state.properties.EnumProperty<E> p) { return (E) values.get(p); }
public <E> BlockState setValue(net.minecraft.world.level.block.state.properties.EnumProperty<E> p, E value) { var map = new java.util.HashMap<>(values); map.put(p, value); return new BlockState(block, map); }
public Shape getCollisionShape(Object world, Object pos) { return new Shape(); }
public static class Shape { public boolean isEmpty() { return true; } }`);
type("net.minecraft.world.level.BlockGetter", "net.minecraft.world.level.block.state.BlockState getBlockState(net.minecraft.core.BlockPos pos);", "interface");
type("net.minecraft.world.phys.Vec3", "public final double x = 0, y = 0, z = 0;");
type("net.minecraft.world.entity.Entity", `public double getX() { return 0; } public double getY() { return 0; } public double getZ() { return 0; }
public boolean isRemoved() { return false; } public void discard() {} public boolean isPassenger() { return false; } public boolean isSpectator() { return false; } public boolean isShiftKeyDown() { return false; }
public net.minecraft.world.phys.Vec3 getDeltaMovement() { return new net.minecraft.world.phys.Vec3(); } public void setDeltaMovement(double x, double y, double z) {}`);
type("net.minecraft.world.entity.LivingEntity", "", "class $ extends Entity");
type("net.minecraft.world.entity.player.Player", "public Abilities getAbilities() { return new Abilities(); } public static class Abilities { public boolean flying; }", "class $ extends net.minecraft.world.entity.LivingEntity");
type("net.minecraft.world.entity.item.ItemEntity", `private net.minecraft.world.item.ItemStack item; public ItemEntity(Object world, double x, double y, double z, net.minecraft.world.item.ItemStack stack) { item = stack; }
public net.minecraft.world.item.ItemStack getItem() { return item; } public void setItem(net.minecraft.world.item.ItemStack stack) { item = stack; }`, "class $ extends net.minecraft.world.entity.Entity");
type("net.neoforged.neoforge.capabilities.Capabilities", "public static class Item { public static final Object BLOCK = new Object(); }");
type("net.neoforged.neoforge.transfer.item.ItemUtil", `public static net.minecraft.world.item.ItemStack insertItemReturnRemaining(Object handler, net.minecraft.world.item.ItemStack stack, boolean simulate, Object transaction) {
return ((sim.Sim.Chest) handler).take(stack); }`);
type("net.minecraft.world.level.Level", `static final net.minecraft.world.level.block.state.BlockState AIR = new net.minecraft.world.level.block.state.BlockState(new net.minecraft.world.level.block.Block(), java.util.Map.of());
public final java.util.Map<net.minecraft.core.BlockPos, net.minecraft.world.level.block.state.BlockState> states = new java.util.HashMap<>();
public final java.util.Map<net.minecraft.core.BlockPos, net.minecraft.world.level.block.entity.BlockEntity> entities = new java.util.HashMap<>();
public final java.util.LinkedHashSet<net.minecraft.core.BlockPos> updated = new java.util.LinkedHashSet<>();
public final boolean client; public long time;
public Level(boolean client) { this.client = client; }
public boolean isClientSide() { return client; } public boolean isLoaded(net.minecraft.core.BlockPos pos) { return true; } public long getGameTime() { return time; }
public net.minecraft.world.level.block.state.BlockState getBlockState(net.minecraft.core.BlockPos pos) { return states.getOrDefault(pos, AIR); }
public net.minecraft.world.level.block.entity.BlockEntity getBlockEntity(net.minecraft.core.BlockPos pos) { return entities.get(pos); }
public boolean hasNeighborSignal(net.minecraft.core.BlockPos pos) { return false; }
public void sendBlockUpdated(net.minecraft.core.BlockPos pos, Object a, Object b, int flags) { updated.add(pos); }
public void blockEntityChanged(net.minecraft.core.BlockPos pos) {} public boolean addFreshEntity(Object entity) { return true; }
public boolean setBlock(net.minecraft.core.BlockPos pos, net.minecraft.world.level.block.state.BlockState state, int flags) { states.put(pos, state); return true; }
public Object getCapability(Object type, net.minecraft.core.BlockPos pos, net.minecraft.core.Direction side) { return entities.get(pos) instanceof sim.Sim.Chest chest ? chest : null; }`, "class $ implements BlockGetter");
save("sim/sim/Sim.java", `package sim;
import belts.block.path.*; import net.minecraft.core.*; import net.minecraft.world.item.ItemStack; import net.minecraft.world.level.Level; import net.minecraft.world.level.block.*; import net.minecraft.world.level.block.entity.BlockEntity; import net.minecraft.world.level.block.state.BlockState; import java.util.*;
public class Sim {
  static class BeltBlock extends Block implements FlowBlock {}
  static final BeltBlock BELT = new BeltBlock();
  static class Belt extends BlockEntity implements net.minecraft.world.Container, ItemCarrier.Holder {
    ItemStack[] items = new ItemStack[4]; final ItemCarrier carrier;
    Belt(int[] outputs) { Arrays.fill(items, ItemStack.EMPTY); carrier = new ItemCarrier(4, SPEED, outputs, false, 0); }
    public ItemStack getItem(int i) { return items[i]; }
    public void setItem(int i, ItemStack s) { items[i] = s; carrier.touch(); }
    public ItemCarrier carrier() { return carrier; }
  }
  /** Shut from time to time, so that belts jam. */
  public static class Chest extends BlockEntity { int count; boolean shut; public ItemStack take(ItemStack s) { if (shut) return s; count += s.getCount(); return ItemStack.EMPTY; } }
  record Update(BlockPos pos, ItemStack[] items, int[] saved, int[] sent) {}
  static float SPEED;
  static Level[] worlds; static List<BlockPos> belts;
  static void belt(int x, int y, int z, Direction d, int... outputs) {
    BlockPos p = new BlockPos(x, y, z); belts.add(p);
    for (Level w : worlds) { w.states.put(p, new BlockState(BELT, Map.of(HorizontalDirectionalBlock.FACING, d, FlowBlock.SHAPE, FlowBlock.Shape.STRAIGHT))); w.entities.put(p, new Belt(outputs.length == 0 ? new int[] {0} : outputs)); }
  }
  static void chest(int x, int y, int z) { worlds[0].entities.put(new BlockPos(x, y, z), new Chest()); }
  public static void main(String[] args) {
    for (long seed = 1; seed <= Long.parseLong(args[0]); seed++) {
      Random random = new Random(seed);
      SPEED = new float[] {0.075F, 0.1F, 0.25F, 0.5F}[(int) (seed % 4)];
      Level server = new Level(false), client = new Level(true); worlds = new Level[] {server, client}; belts = new ArrayList<>();
      // A line with a corner, a slope up and down, a merge from the side, a splitter and three chests; a loop beside it.
      for (int x = 0; x < 6; x++) belt(x, 0, 0, Direction.EAST);
      belt(6, 0, 0, Direction.SOUTH); belt(6, 0, 1, Direction.SOUTH); belt(6, 0, 2, Direction.EAST); belt(7, 0, 2, Direction.EAST); belt(8, 1, 2, Direction.EAST); belt(9, 0, 2, Direction.EAST);
      for (int x = 10; x < 16; x++) belt(x, 0, 2, Direction.EAST);
      belt(12, 0, 0, Direction.SOUTH); belt(12, 0, 1, Direction.SOUTH);
      belt(16, 0, 2, Direction.EAST, 0, 1, 2); belt(17, 0, 2, Direction.EAST); chest(18, 0, 2); belt(16, 0, 1, Direction.NORTH); chest(16, 0, 0); chest(16, 0, 3);
      belt(0, 0, 9, Direction.EAST); belt(1, 0, 9, Direction.SOUTH); belt(1, 0, 10, Direction.WEST); belt(0, 0, 10, Direction.NORTH);
      for (Level w : worlds) for (BlockPos p : belts) w.states.put(p, FlowBlock.connect(w.getBlockState(p), w, p));
      List<BlockPos> order = new ArrayList<>(belts); Collections.shuffle(order, random);
      List<BlockPos> other = new ArrayList<>(belts); Collections.shuffle(other, random);
      server.time = 1000 + random.nextInt(200); client.time = server.time;
      ArrayDeque<List<Update>> wire = new ArrayDeque<>();
      Map<Integer, Integer> stale = new HashMap<>(), twins = new HashMap<>();
      long put = 0, updates = 0, twice = 0, longest = 0, jumps = 0, steps = 0, handovers = 0, wrong = 0, shown = 0;
      int ticks = 4000;
      Map<Integer, BlockPos> places = new HashMap<>();
      for (int t = 0; t < ticks; t++) {
        // What changed is sent before the blocks tick again, as in the game.
        List<Update> bundle = new ArrayList<>();
        for (BlockPos p : server.updated) { Belt b = (Belt) server.entities.get(p); ItemStack[] copy = b.items.clone(); for (int i = 0; i < 4; i++) copy[i] = copy[i].isEmpty() ? ItemStack.EMPTY : copy[i].copy(); bundle.add(new Update(p, copy, b.carrier.save(), b.carrier.sent(false))); }
        updates += bundle.size(); server.updated.clear(); wire.add(bundle);
        server.time++;
        boolean feeding = t < ticks - 1500;
        for (BlockPos p : List.of(belts.get(0), new BlockPos(12, 0, 0), new BlockPos(0, 0, 9))) if (feeding && random.nextInt(8) == 0 && (p.z() != 9 || put < 40)) {
          Belt b = (Belt) server.entities.get(p);
          for (int i = 0; i < 4; i++) if (b.carrier.takes(b, server.getBlockState(p), i, server.getBlockState(p).getValue(HorizontalDirectionalBlock.FACING).getOpposite())) { int n = 1 + random.nextInt(64); b.setItem(i, new ItemStack(n)); put += n; break; }
        }
        if (random.nextInt(200) == 0 || !feeding) for (BlockEntity e : server.entities.values()) if (e instanceof Chest c) c.shut = feeding && random.nextInt(3) == 0;
        for (BlockPos p : order) { Belt b = (Belt) server.entities.get(p); b.carrier.tick(server, p, server.getBlockState(p), b); }
        long there = 0; Map<Integer, BlockPos> real = new HashMap<>();
        for (BlockEntity e : server.entities.values()) if (e instanceof Chest c) there += c.count;
        for (BlockPos p : belts) { Belt b = (Belt) server.entities.get(p); int[] ids = b.carrier.sent(false); for (int i = 0; i < 4; i++) if (!b.items[i].isEmpty()) { there += b.items[i].getCount(); real.put(ids[i + 1], p); BlockPos was = places.get(ids[i + 1]); if (was != null && !was.equals(p)) handovers++; } }
        places = real;
        if (there != put) throw new AssertionError("seed " + seed + " tick " + t + ": " + put + " items put in, " + there + " there");
        // Nothing, one or two ticks' worth of updates arrive before the client ticks, once or twice or not at all.
        int late = 1 + random.nextInt(3);
        boolean lag = random.nextInt(20) == 0;
        while (wire.size() > late) for (Update u : wire.poll()) {
          Belt b = (Belt) client.entities.get(u.pos()); List<ItemStack> old = Arrays.asList(b.items); b.items = u.items(); b.carrier.receive(client, u.pos(), b, old, u.saved(), u.sent());
        }
        // Where stacks are drawn at the end of a tick is where they are at the start of the next.
        Map<Integer, float[]> drawn = new HashMap<>(); look(client, drawn, 1.0F);
        int clientTicks = lag ? 0 : 1;
        for (int n = lag ? random.nextInt(3) : 1; n > 0; n--) { client.time++; for (BlockPos p : other) { Belt b = (Belt) client.entities.get(p); b.carrier.tick(client, p, client.getBlockState(p), b); } }
        if (clientTicks == 1) { Map<Integer, float[]> now = new HashMap<>(); look(client, now, 0.0F);
          for (int id : now.keySet()) if (drawn.containsKey(id)) { float[] a = drawn.get(id), b = now.get(id); steps++; if (Math.hypot(Math.hypot(a[0] - b[0], a[1] - b[1]), a[2] - b[2]) > 0.02 + SPEED) { jumps++; if (System.getenv("WHY") != null) System.err.println("jump " + SPEED + " " + Arrays.toString(a) + " " + Arrays.toString(b)); } } }
        Map<Integer, BlockPos> seen = new HashMap<>(); Set<Integer> bad = new HashSet<>(), doubled = new HashSet<>();
        for (BlockPos p : belts) { Belt b = (Belt) client.entities.get(p); int[] ids = b.carrier.sent(false); for (int i = 0; i < 4; i++) if (!b.items[i].isEmpty() && seen.put(ids[i + 1], p) != null) doubled.add(ids[i + 1]); }
        // For a moment a stack may be at the end of one block and at the start of the next.
        twins.keySet().retainAll(doubled); for (int id : doubled) if (twins.merge(id, 1, Integer::sum) > 5) twice++;
        shown += seen.size();
        // A stack only one side has, or on another block than the next or the last.
        for (int id : seen.keySet()) if (!real.containsKey(id)) bad.add(id); else { BlockPos a = real.get(id), c = seen.get(id); if (Math.abs(a.x() - c.x()) + Math.abs(a.z() - c.z()) > 2) bad.add(id); }
        for (int id : real.keySet()) if (!seen.containsKey(id)) bad.add(id);
        stale.keySet().retainAll(bad); for (int id : bad) { int n = stale.merge(id, 1, Integer::sum); longest = Math.max(longest, n); if (n > 5) { wrong++; if (n == 6 && System.getenv("WHY") != null) System.err.println(SPEED + " " + t + " " + id + " server " + real.get(id) + " client " + seen.get(id)); } }
      }
      if (!places.keySet().stream().allMatch(id -> placeOf(id) != null)) throw new AssertionError("seed " + seed + ": the two sides end differently");
      System.out.println(seed + " " + SPEED + " " + put + " " + handovers + " " + updates + " " + twice + " " + wrong + " " + shown + " " + longest + " " + jumps + " " + steps);
    }
  }
  static void look(Level world, Map<Integer, float[]> into, float partial) {
    for (BlockPos p : belts) { Belt b = (Belt) world.entities.get(p); int[] ids = b.carrier.sent(false);
      for (int i = 0; i < 4; i++) { float[] at = new float[5]; if (!b.items[i].isEmpty() && b.carrier.place(world.getBlockState(p), i, partial, at)) { at[0] += p.x(); at[1] += p.y(); at[2] += p.z(); into.put(ids[i + 1], at); } } }
  }
  static BlockPos placeOf(int id) { for (BlockPos p : belts) for (int i : ((Belt) worlds[1].entities.get(p)).carrier.sent(false)) if (i == id) return p; return null; }
}
`);

const tools = process.env.MCEDGE_TOOLCHAINS ?? join(ROOT, ".toolchains");
const jdk = existsSync(tools) ? readdirSync(tools).find((d) => /^jdk-2/.test(d)) : undefined;
const java = (tool: string) => (jdk ? join(tools, jdk, "bin", tool) : tool);
const files = (at: string): string[] => readdirSync(at, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(at, e.name)) : [join(at, e.name)]));
const run = (tool: string, args: string[]) => {
  const r = spawnSync(java(tool), args, { cwd: join(dir, "sim"), encoding: "utf8", windowsHide: true, maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, `${tool}: ${r.error ?? ""}${r.stdout}${r.stderr}`.slice(0, 4000));
  return r.stdout;
};
run("javac", ["-d", join(dir, "classes"), ...files(join(dir, "sim"))]);
const rows = run("java", ["-cp", join(dir, "classes"), "sim.Sim", process.argv[2] ?? "40"]).trim().split("\n").map((l) => l.trim().split(" ").map(Number));
const sum = (i: number) => rows.reduce((n, r) => n + r[i], 0);
console.log(`${rows.length} runs: ${sum(2)} items, ${sum(3)} hand-overs, ${sum(4)} updates sent, shown twice ${sum(5)}, wrong for more than 5 ticks ${sum(6)} of ${sum(7)} (longest ${Math.max(...rows.map((r) => r[8]))} ticks), drawn elsewhere than a tick before ${sum(9)} of ${sum(10)}`);
assert.ok(sum(5) < sum(7) / 1000, "stacks are not shown twice");
assert.ok(sum(6) < sum(7) / 200, "client and server agree about where the stacks are");
assert.ok(sum(9) < sum(10) / 100, "stacks move without jumps");
assert.ok(sum(4) < sum(3), "fewer updates than hand-overs");
console.log("q472-belt-sync-check OK");
