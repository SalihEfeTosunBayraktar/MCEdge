// Q518: the world map: minimap, large map and waypoints.
// No Gradle: a second element is refused; every engine gets the runtime with the element's settings, a project without the
// element, its blocks and its trigger gets nothing; the painting rules (surface, water depth, north shading, void, layers
// under a roof, walls), tile index, edge clamp, zoom limit, minimap place, colour order and files run in plain Java (JDK 21)
// against known numbers, and against src/elements/worldMapLayout.ts, which the editor's preview uses.
// `--run [engine...]` builds the mod (Gradle, client classes too) and runs a headless dedicated server per engine: blocks,
// hiding, limits, the point of the last death, what a client may and may not ask, the trigger, the same after a restart; and
// it paints real chunks of the overworld, the Nether, the End and own dimensions with and without a roof into PNG files.
// Not verified (needs a game client and an eye): everything drawn on screen, keys, mouse, uploads, the client's files.
// usage: node tools/codegen-test/q518-world-map-check.ts [--run [neoforge-26.3 ...]]   (UPDATE_EVIDENCE=1: PNG files to design/518)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { clampToEdge, minimapBox, pixelOf, tileOf, worldMapStyle, zoomLimit } from "../../src/elements/worldMapLayout.ts";
import { ANCHORS, anchorParts } from "../../src/elements/overlayLayout.ts";
import { keyCode } from "../../src/generator/types/key_binding.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { arena, b, blockProject, call, dep, depNumber, get, read, runEngines, set, wait } from "./block-kit.ts";

const ROOT = join(import.meta.dirname, "../..");
const text = (name: string) => ({ name, type: "string", scope: "global_map", initial: "" });
const p = blockProject("mapq", ["wrong", "has", "gone", "clicks", "clickx", text("clicked"), text("said")]);
const probe = (what: string) => ["1.16.5", "1.21.1", "1.21.5", "26.3"].map((gen) => b("java_code", {}, { gen, loader: "any", imports: "", deps: "world entity", code: `dev.mcedge.mapq.procedures.MapProbe.run(${JSON.stringify(what)}, world, entity);` }));
const point = (waypoint: string, name: string, x: number, icon = "dot", color = "#FFD700") => b("waypoint_set", { entity: dep(), waypoint, name, x, y: 70, z: -5.5, color }, { icon });
const everyone = (waypoint: string, name: string, x: number) => b("waypoint_set_all", { waypoint, name, x, y: 64, z: 9, color: "00ff00" }, { icon: "chest" });

const element = { anchor: "bottom_left", offsetX: 8, offsetY: 10, size: 80, zoom: "2", frameColor: "#8a6a3a", openKey: "J", toggleKey: "N", displayCondition: "may_see", revealRadius: 5 };
p.write("world_map", "atlas", element);
const dimension = (worldGenType: string) => ({ worldGenType, biomesInDimension: [{ biome: "minecraft:plains" }], enablePortal: false, enableIgniter: false });
p.write("dimension", "deep", dimension("Nether like gen"));
p.write("dimension", "sunny", dimension("Normal world gen"));
p.procedure("may_see", [b("return_logic", { value: true })], { returnType: "logic" });
p.procedure("given", [point("camp", "Camp", 10.9, "flag", "#FF0000"), everyone("shop", "Shop", 100), ...probe("given"),
  b("if", { cond: b("waypoint_exists", { entity: dep(), waypoint: "shop" }), then: [set("has", 1)] }), b("if", { cond: b("waypoint_exists", { entity: dep(), waypoint: "nowhere" }), then: [set("has", 2)] })]);
p.procedure("moved", [point("camp", "Base", -3, "star", "nonsense"), b("waypoint_show", { entity: dep(), waypoint: "camp", visible: false }), b("waypoint_show", { entity: dep(), waypoint: "shop", visible: false }), ...probe("moved"),
  b("waypoint_show", { entity: dep(), waypoint: "camp", visible: true }), ...probe("shown"), b("map_open", { entity: dep() })]);
p.procedure("removed", [b("waypoint_remove", { entity: dep(), waypoint: "camp" }), b("waypoint_remove_all", { waypoint: "shop" }), ...probe("removed"), everyone("shop", "Shop", 100), ...probe("again"),
  b("if", { cond: b("waypoint_exists", { entity: dep(), waypoint: "camp" }), then: [set("gone", 1)] })]);
for (const what of ["limits", "asked", "click", "died", "kept", "surface", "nether", "end", "deep", "sunny"]) p.procedure(`look_${what}`, probe(what));
p.procedure("kill", [b("entity_kill", { entity: dep() })]);
p.procedure("on_click", [set("clicks", b("math_arithmetic", { a: get("clicks"), b: 1 }, { op: "ADD" })), set("clickx", depNumber("x")), b("global_text_set", { value: b("dep_text", {}, { dep: "waypoint" }) }, { var: "clicked" })], { globalTrigger: "map_waypoint_clicked" });

// ---- the project's rules ----
{
  const problems = () => validateProject(loadProject(p.dir), p.dir).filter((i) => i.path.includes("world_map"));
  assert.deepEqual(problems(), []);
  p.write("world_map", "second", {});
  assert.deepEqual(problems().map((i) => i.code), ["worldMapTwice"]);
  rmSync(join(p.dir, "elements/world_maps/second.json"));
  p.write("world_map", "atlas", { ...element, size: 500, revealRadius: 0 });
  assert.deepEqual(problems().map((i) => i.code).sort(), ["atLeast", "atMost"]);
  p.write("world_map", "atlas", element);
  console.log("one element, its numbers in range: OK");
}

/** The probe of a server run: reads the store next to WorldMap, sends requests as a client would and paints chunks. */
function probeSource(engine: string): string {
  const legacy = engine.endsWith("1.16.5"), v26 = engine.endsWith("26.3"), plain = legacy || engine.endsWith("1.21.1");
  const Level = legacy ? "net.minecraft.world.World" : "net.minecraft.world.level.Level", ServerLevel = legacy ? "net.minecraft.world.server.ServerWorld" : "net.minecraft.server.level.ServerLevel";
  const Player = legacy ? "net.minecraft.entity.player.ServerPlayerEntity" : "net.minecraft.server.level.ServerPlayer", Tag = legacy ? "net.minecraft.nbt.CompoundNBT" : "net.minecraft.nbt.CompoundTag";
  const Chunk = legacy ? "net.minecraft.world.chunk.Chunk" : "net.minecraft.world.level.chunk.LevelChunk";
  const levelOf = legacy ? "(net.minecraft.world.server.ServerWorld) player.level" : `(${ServerLevel}) player.level()`;
  const compound = (tag: string, key: string) => `${tag}.${plain ? "getCompound" : "getCompoundOrEmpty"}(${key})`;
  return `package dev.mcedge.mapq.procedures;

public class MapProbe {
    static final StringBuilder WRONG = new StringBuilder();
    static int wrong;

    static void check(boolean ok, String what) {
        if (ok) return;
        wrong++;
        WRONG.append(what).append("; ");
    }

    static java.util.Map<String, WorldMap.Waypoint> list(${Player} player) throws Exception {
        java.lang.reflect.Method data = WorldMap.class.getDeclaredMethod("data", net.minecraft.server.MinecraftServer.class);
        data.setAccessible(true);
        ${Tag} tag = WorldMap.list((WorldMap.Data) data.invoke(null, (${levelOf}).getServer()), player);
        check(java.util.UUID.fromString(${plain ? 'tag.getString("world")' : 'tag.getStringOr("world", "")'}).toString().length() == 36, "world id");
        return WorldMap.readAll(${compound("tag", '"points"')});
    }

    static ${Tag} tag(String kind, String id) {
        ${Tag} tag = new ${Tag}();
        tag.putString("kind", kind);
        tag.putString("id", id);
        return tag;
    }

    static ${Tag} look(${Tag} tag, String name, int color, int icon) {
        tag.putString("name", name);
        tag.putInt("color", color);
        tag.putInt("icon", icon);
        return tag;
    }

    static ${Tag} place(${Tag} tag, int x, int y, int z) {
        tag.putInt("x", x);
        tag.putInt("y", y);
        tag.putInt("z", z);
        return tag;
    }

    static void ask(${Player} player, ${Tag} tag) {
        WorldMap.receive(${levelOf}, player, tag);
    }

    /** Forgets how many requests came in this second. */
    static void calm() throws Exception {
        java.lang.reflect.Field requests = WorldMap.class.getDeclaredField("REQUESTS");
        requests.setAccessible(true);
        ((java.util.Map<?, ?>) requests.get(null)).clear();
    }

    static String text(WorldMap.Waypoint w) {
        return w == null ? "none" : w.id + "|" + w.name + "|" + w.x + "," + w.y + "," + w.z + "|" + w.dimension + "|" + Integer.toHexString(w.color) + "|" + WorldMap.ICONS[w.icon] + "|" + w.source + (w.hidden ? "|hidden" : "") + (w.shared ? "|shared" : "");
    }

    static void same(WorldMap.Waypoint w, String expected) {
        check(text(w).equals(expected), text(w) + " is not " + expected);
    }

    public static void run(String what, Object world, Object entity) {
        wrong = 0;
        WRONG.setLength(0);
        String said = "";
        try {
            said = steps(what, (${ServerLevel}) world, (${Player}) entity);
        } catch (Throwable e) {
            java.io.StringWriter out = new java.io.StringWriter();
            e.printStackTrace(new java.io.PrintWriter(out));
            check(false, out.toString());
        }
        MapqModVariables.set_wrong((${ServerLevel}) world, wrong);
        MapqModVariables.set_said((${ServerLevel}) world, wrong > 0 ? WRONG.toString() : said);
    }

    static String steps(String what, ${ServerLevel} level, ${Player} player) throws Exception {
        String here = "minecraft:overworld";
        java.util.Map<String, WorldMap.Waypoint> points = list(player);
        switch (what) {
            case "given":
                same(points.get("camp"), "camp|Camp|10,70,-6|" + here + "|ff0000|flag|1");
                same(points.get("shop"), "shop|Shop|100,64,9|" + here + "|ff00|chest|1|shared");
                check(points.size() == 2, "two");
                break;
            case "moved":
                same(points.get("camp"), "camp|Base|-3,70,-6|" + here + "|ffd700|star|1|hidden");
                same(points.get("shop"), "shop|Shop|100,64,9|" + here + "|ff00|chest|1|hidden|shared");
                check(points.size() == 2, "still two");
                break;
            case "shown":
                check(!points.get("camp").hidden && points.get("shop").hidden, "only the shop is hidden");
                break;
            case "removed":
                check(points.isEmpty(), "none left");
                break;
            case "again":
                check(points.size() == 1 && !points.get("shop").hidden, "given again: shown again");
                break;
            case "limits": {
                for (int i = 0; i < 70; i++) WorldMap.set(player, "g" + i, "G", i, 0, 0, "", "nothing");
                for (int i = 0; i < 140; i++) WorldMap.setAll(level, "s" + i, "S", i, 0, 0, null, null);
                points = list(player);
                int given = 0, shared = 0;
                for (WorldMap.Waypoint w : points.values()) {
                    if (w.shared) shared++;
                    else given++;
                }
                check(given == 64 && shared == 128, "64 and 128, not " + given + " and " + shared);
                check(!WorldMap.exists(player, "g64") && WorldMap.exists(player, "g63") && !WorldMap.exists(player, "s127") && WorldMap.exists(player, "s126"), "the first ones stay");
                WorldMap.set(player, "g63", "New", 5, 0, 0, "", "");
                check(list(player).get("g63").name.equals("New"), "a known one still moves at the limit");
                // An own one goes before everybody's of the same id.
                WorldMap.remove(player, "g0");
                WorldMap.set(player, "s0", "Mine", 5, 0, 0, "", "");
                check(list(player).get("s0").name.equals("Mine") && !list(player).get("s0").shared, "own first");
                WorldMap.remove(player, "s0");
                check(list(player).get("s0").shared, "then everybody's");
                WorldMap.set(player, "", "Empty", 0, 0, 0, "", "");
                WorldMap.set(player, null, "Null", 0, 0, 0, "", "");
                WorldMap.set(player, new String(new char[60]).replace('\\0', 'x'), "Long", 0, 0, 0, "", "");
                WorldMap.set(player, "g1", null, Double.NaN, 1.0E300, -1.0E300, null, null);
                same(list(player).get("g1"), "g1||0,4096,-30000000|" + here + "|ffd700|dot|1");
                check(list(player).size() == 63 + 128, "bad ids add nothing: " + list(player).size());
                for (int i = 0; i < 70; i++) WorldMap.remove(player, "g" + i);
                for (int i = 0; i < 140; i++) WorldMap.removeAll(level, "s" + i);
                check(list(player).size() == 1, "only the shop again");
                break;
            }
            case "asked": {
                calm();
                WorldMap.set(player, "gift", "Gift", 1, 2, 3, "", "");
                ask(player, null);
                ask(player, new ${Tag}());
                ask(player, tag("burn", "gift"));
                ask(player, place(look(tag("add", "gift"), " Ho\\u00a7me\\n and a name that is much too long to keep", 0x7F123456, 99), 12, 65, -3));
                points = list(player);
                same(points.get("own_1"), "own_1|Home and a name that is much too|12,65,-3|" + here + "|123456|exclamation|0");
                check(points.size() == 3, "one added: " + points.size());
                ask(player, place(look(tag("add", ""), "Far", 0, 0), 30000001, 0, 0));
                ask(player, place(look(tag("add", ""), "Far", 0, 0), 0, 0, Integer.MIN_VALUE));
                check(list(player).size() == 3, "outside the world");
                // What the mod gave, and what is not there, cannot be changed.
                ask(player, look(tag("edit", "gift"), "Stolen", 0, 0));
                ask(player, look(tag("edit", "shop"), "Stolen", 0, 0));
                ask(player, look(tag("edit", "nowhere"), "Stolen", 0, 0));
                ask(player, tag("delete", "gift"));
                ask(player, tag("delete", "shop"));
                ask(player, tag("delete", "nowhere"));
                points = list(player);
                check(points.size() == 3 && points.get("gift").name.equals("Gift") && points.get("shop").name.equals("Shop"), "gifts stay");
                // An edit changes how it looks, not where it is.
                ask(player, place(look(tag("edit", "own_1"), "House", 0xFF, 1), 9999, 9999, 9999));
                same(list(player).get("own_1"), "own_1|House|12,65,-3|" + here + "|ff|flag|0");
                ${Tag} hide = tag("hide", "shop");
                hide.putBoolean("hidden", true);
                ask(player, hide);
                check(list(player).get("shop").hidden, "hidden by the player");
                // Values of the wrong kind.
                ${Tag} odd = new ${Tag}();
                odd.putInt("kind", 3);
                odd.putInt("id", 3);
                ask(player, odd);
                odd = tag("add", "");
                odd.putString("x", "far");
                odd.putInt("name", 5);
                ask(player, odd);
                same(list(player).get("own_2"), "own_2|0, 0|0,0,0|" + here + "|0|dot|0");
                ask(player, tag("delete", "own_2"));
                check(list(player).size() == 3, "deleted");
                // Too many in a second: the first 20 count.
                calm();
                for (int i = 0; i < 30; i++) ask(player, place(look(tag("add", ""), "Many", 0, 0), i, 0, 0));
                check(list(player).size() == 23, "20 of 30: " + list(player).size());
                for (int i = 0; i < 10; i++) {
                    calm();
                    for (int k = 0; k < 20; k++) ask(player, place(look(tag("add", ""), "Many", 0, 0), i, 0, 0));
                }
                int own = 0;
                for (WorldMap.Waypoint w : list(player).values()) if (w.source == WorldMap.PLAYER) own++;
                check(own == 64, "64 own: " + own);
                for (String id : list(player).keySet()) {
                    calm();
                    if (!id.equals("own_1")) ask(player, tag("delete", id));
                }
                check(list(player).keySet().toString().equals("[gift, own_1, shop]"), list(player).keySet().toString());
                calm();
                break;
            }
            case "click":
                calm();
                ask(player, tag("click", "nowhere"));
                ask(player, tag("click", "own_1"));
                ask(player, tag("click", "shop"));
                break;
            case "died":
                same(points.get("death"), "death||" + (int) Math.floor(player.getX()) + "," + (int) Math.floor(player.getY()) + "," + (int) Math.floor(player.getZ()) + "|" + here + "|e04040|skull|2");
                calm();
                ask(player, look(tag("edit", "death"), "Not me", 0, 0));
                same(list(player).get("death"), text(points.get("death")));
                break;
            case "kept": {
                check(points.keySet().toString().equals("[gift, own_1, death, shop]"), points.keySet().toString());
                same(points.get("own_1"), "own_1|House|12,65,-3|" + here + "|ff|flag|0");
                check(points.get("shop").hidden && points.get("death").source == WorldMap.DEATH, "the shop is still hidden");
                ask(player, tag("delete", "death"));
                check(!list(player).containsKey("death"), "a player may delete the last death");
                ask(player, place(look(tag("add", ""), "Next", 0, 0), 1, 1, 1));
                check(list(player).containsKey("own_85") || list(player).size() == 4, "the next number goes on: " + list(player).keySet());
                break;
            }
            default:
                return paint(what, level);
        }
        return points.size() + " points";
    }

    // ---- painting ----

    static String paint(String what, ${ServerLevel} level) throws Exception {
        String id = what.equals("surface") ? "minecraft:overworld" : what.equals("nether") ? "minecraft:the_nether" : what.equals("end") ? "minecraft:the_end" : "mapq:" + what;
        ${ServerLevel} at = null;
        for (${ServerLevel} one : level.getServer().getAllLevels()) if (one.dimension().${v26 ? "identifier" : "location"}().toString().equals(id)) at = one;
        check(at != null, "no dimension " + id);
        boolean roofed = WorldMapColumns.roofed(at), end = what.equals("end");
        check(roofed == (what.equals("nether") || what.equals("deep")), "roof");
        int n = 10, from = end ? 1 : 0, side = n * 16, walls = 0, clear = 0, flat = 0, shaded = 0, land = 0;
        int[] all = new int[side * side], pixels = new int[256];
        short[] heights = new short[side * side], part = new short[256];
        int feet = 70, lowest = Integer.MAX_VALUE, highest = Integer.MIN_VALUE;
        long nanos = 0;
        for (int cz = 0; cz < n; cz++) {
            for (int cx = 0; cx < n; cx++) {
                ${Chunk} chunk = at.getChunk(from + cx, cz);
                long began = System.nanoTime();
                WorldMapColumns blocks = new WorldMapColumns(at, chunk);
                if (roofed) WorldMapPainter.layer(blocks, from + cx, cz, feet, pixels, part);
                else WorldMapPainter.surface(blocks, from + cx, cz, pixels, part);
                nanos += System.nanoTime() - began;
                for (int i = 0; i < 256; i++) {
                    int to = (cz * 16 + i / 16) * side + cx * 16 + i % 16;
                    all[to] = pixels[i];
                    heights[to] = part[i];
                    if (pixels[i] >>> 24 == 0xFF) land++;
                    if (pixels[i] == 0) clear++;
                    else if (part[i] == WorldMapPainter.NO_HEIGHT) walls++;
                    else {
                        lowest = Math.min(lowest, part[i]);
                        highest = Math.max(highest, part[i]);
                    }
                }
            }
        }
        java.awt.image.BufferedImage image = new java.awt.image.BufferedImage(side, side, java.awt.image.BufferedImage.TYPE_INT_ARGB);
        for (int i = 0; i < all.length; i++) {
            int color = WorldMapPainter.shade(all[i], heights[i], i < side ? WorldMapPainter.NO_HEIGHT : heights[i - side]);
            check((color == 0) == (all[i] == 0), "a clear pixel");
            image.setRGB(i % side, i / side, color);
            if (all[i] != 0 && i >= side && heights[i] != WorldMapPainter.NO_HEIGHT && heights[i - side] != WorldMapPainter.NO_HEIGHT) {
                if (heights[i] == heights[i - side]) flat++;
                else shaded++;
            }
        }
        new java.io.File("map").mkdirs();
        javax.imageio.ImageIO.write(image, "png", new java.io.File("map/" + what + ".png"));
        if (roofed) check(walls > 500 && lowest >= 0 && highest <= feet + WorldMapPainter.HEADROOM && clear < 50, "layer: " + walls + " walls, " + clear + " clear, " + lowest + ".." + highest);
        else check(walls == 0, "no walls under the sky");
        if (end) check(clear > 1000 && clear < all.length - 1000, "the void stays clear: " + clear);
        else if (!roofed) check(clear == 0, "no hole: " + clear);
        // A new world can start in the middle of an ocean, which is flat.
        check((shaded > 50 || land < 1000) && flat > 100, "shaded " + shaded + ", flat " + flat + ", land " + land);
        return id + " y " + lowest + ".." + highest + ", walls " + walls + ", clear " + clear + ", " + nanos / 1000 / n / n + " us a chunk";
    }
}
`;
}

// ---- generated code ----
let painter = "";
for (const e of listEngines()) {
  p.write("custom_element", "map_probe", { code: probeSource(e.id) });
  const { text: said, java } = p.generate(e.id);
  assert.ok(!/world_map|waypoint|map_/.test(said), `${e.id}: ${said}`);
  assert.match(java("procedures/WorldMap"), /PLAYER_WAYPOINTS = true, DEATH_POINT = true/);
  const client = java("procedures/client/WorldMapClient");
  assert.ok(client.includes("HAS_MINIMAP = true") && client.includes(`, ${keyCode("J", e.minecraft)}, `) && client.includes(`, ${keyCode("N", e.minecraft)}, `) && /static int zoom = 2;/.test(client), `${e.id}: keys and zoom`);
  assert.match(client, /return dev\.mcedge\.mapq\.procedures\.MaySeeProcedure\.execute\(\);/, `${e.id}: display condition`);
  assert.match(java("procedures/client/WorldMapHud"), /FRAME = 0xFF8A6A3A;[\s\S]*minimapBox\(0, 2, 8, 10, 80, true,/, `${e.id}: place`);
  assert.match(java("procedures/client/WorldMapTiles"), /RADIUS = 5;/);
  const res = join(p.dir, "out", e.id, "src/main/resources/assets/mapq");
  assert.equal(readdirSync(join(res, "textures/map")).length, 7, `${e.id}: icons and arrow`);
  const lang = JSON.parse(readFileSync(join(res, "lang/en_us.json"), "utf8"));
  assert.equal(lang["map.mapq.key.open"], "Open the map");
  const same = java("procedures/WorldMapPainter");
  if (painter) assert.equal(same, painter, `${e.id}: the painter is the same on every engine`);
  painter = same;
  console.log(`${e.id}: generated code OK`);
}
{
  const plain = blockProject("plainq", []);
  plain.procedure("nothing", [b("entity_heal", { entity: dep(), amount: 1 })]);
  plain.generate("neoforge-26.3");
  const files = readdirSync(join(plain.dir, "out/neoforge-26.3/src/main"), { recursive: true }).map(String);
  assert.deepEqual(files.filter((f) => /WorldMap|textures.map/.test(f)), []);
  // The blocks alone: the runtime without a minimap or a key, and a warning.
  plain.procedure("nothing", [b("map_open", { entity: dep() })]);
  const { text: said, java } = plain.generate("neoforge-26.3");
  assert.match(said, /need a World map element/);
  assert.ok(java("procedures/client/WorldMapClient").includes("HAS_MINIMAP = false") && !java("procedures/client/WorldMapClient").includes("KeyMapping("));
  console.log("without the element: nothing; its blocks alone: a warning, no keys: OK");
}

// ---- the picture's rules, in plain Java ----
const jdk = join(process.env.MCEDGE_TOOLCHAINS ?? join(ROOT, ".toolchains"), "jdk-21.0.12.1+1/bin");
if (!existsSync(join(jdk, "javac.exe"))) console.log(`picture rules skipped: no ${jdk}`);
else {
  const src = join(p.dir, "plain");
  const put = (path: string, code: string) => { mkdirSync(dirname(join(src, path)), { recursive: true }); writeFileSync(join(src, path), code); return join(src, path); };
  const blocks = [-600, -257, -256, -1, 0, 255, 256, 1000], screens = [[320, 240], [427, 240], [640, 360], [1280, 720], [3440, 1440], [100, 60]];
  const points = [[0, 0], [10, -3], [40, 0], [100, 50], [-30, -90], [-41, 41], [1e6, -2]];
  const files = [put("WorldMapPainter.java", painter), put("Check.java", `import dev.mcedge.mapq.procedures.WorldMapPainter;
public class Check {
    static final int GRASS = 0x7FB238, STONE = 0x707070, WATER = 0x4040FF;
    /** A small world: \`h\` gives each column's ground, water up to \`sea\`, glass (no colour) on top of x = 5, nothing at x = 9; \`roof\`: rock with a cave. */
    static class World implements WorldMapPainter.Blocks {
        final int sea; final boolean roof;
        World(int sea, boolean roof) { this.sea = sea; this.roof = roof; }
        int ground(int x, int z) { return 60 + (z == 3 ? 4 : z == 6 ? -2 : 0) - (x == 7 ? 8 : x == 8 ? 20 : 0); }
        public int minY() { return -64; }
        public int top(int x, int z) { return x == 9 ? minY() - 1 : Math.max(sea, ground(x, z)) + (x == 5 ? 3 : 0); }
        public int color(int x, int y, int z) {
            if (roof) return solid(x, y, z) ? STONE : y <= 32 ? 0xFF0000 : -1;
            if (x == 9) return -1;
            return y <= ground(x, z) ? GRASS : y <= sea ? WATER : -1;
        }
        public boolean solid(int x, int y, int z) {
            if (!roof) return y <= ground(x, z);
            // Rock everywhere but a hall over x 0..7 from its floor (y 39, a step of 2 at x 4 and up, a pit to the lava at x 6) to y 50.
            if (x >= 8 || y > 50) return true;
            return y <= (x == 6 ? 20 : x >= 4 ? 41 : 39);
        }
    }
    static void show(String name, Object value) { System.out.println(name + "=" + value); }
    static String hex(int c) { return Integer.toHexString(c); }
    public static void main(String[] args) throws Exception {
        int[] px = new int[256]; short[] h = new short[256];
        WorldMapPainter.surface(new World(0, false), 0, 0, px, h);
        StringBuilder out = new StringBuilder();
        // Down column x = 1: flat, flat, flat, a ridge (z 3), after it, flat, a dip (z 6), after it.
        for (int z = 0; z < 8; z++) out.append(hex(WorldMapPainter.shade(px[z * 16 + 1], h[z * 16 + 1], z == 0 ? WorldMapPainter.NO_HEIGHT : h[z * 16 - 15]))).append(' ');
        show("ridge", out.toString().trim());
        show("under glass", hex(px[5]) + " " + h[5]);
        show("void", hex(px[9]) + " " + h[9] + " " + WorldMapPainter.shade(px[9], h[9], (short) 60));
        WorldMapPainter.surface(new World(63, false), -1, -1, px, h);
        show("negative chunk", hex(px[0]) + " " + h[0]);
        WorldMapPainter.surface(new World(63, false), 0, 0, px, h);
        // Water 3, 11 and 23 deep; as high as the land beside it, and not shaded by it.
        show("water", hex(px[1]) + " " + hex(px[7]) + " " + hex(px[8]) + " " + h[1] + " " + hex(WorldMapPainter.shade(px[1], h[1], (short) 99)));
        WorldMapPainter.surface(new World(68, false), 0, 0, px, h);
        show("water 8 deep", hex(px[1]));
        WorldMapPainter.layer(new World(0, true), 0, 0, 40, px, h);
        show("hall", hex(px[1]) + " " + h[1] + " " + h[4] + " pit " + hex(px[6]) + " " + h[6] + " wall " + hex(px[8]) + " " + h[8] + " " + hex(WorldMapPainter.shade(px[8], h[8], (short) 40)));
        WorldMapPainter.layer(new World(0, true), 0, 0, 60, px, h);
        show("in the rock above", hex(px[1]) + " " + h[1]);
        show("shade", hex(WorldMapPainter.shade(0xFF000000 | 0xFFFFFF, (short) 5, (short) 4)) + " " + hex(WorldMapPainter.shade(0xFFFFFFFF, (short) 4, (short) 4)) + " " + hex(WorldMapPainter.shade(0xFFFFFFFF, (short) 3, (short) 4)) + " " + hex(WorldMapPainter.shade(0xFFFFFFFF, (short) 3, WorldMapPainter.NO_HEIGHT)));
        show("abgr", hex(WorldMapPainter.swapRedBlue(0xFF112233)) + " " + hex(WorldMapPainter.swapRedBlue(WorldMapPainter.swapRedBlue(0x80FEDCBA))));
        show("layers", WorldMapPainter.layerOf(33, 0, false) + " " + WorldMapPainter.layerOf(-1, 0, false) + " " + WorldMapPainter.layerOf(50, 2, true) + " " + WorldMapPainter.layerOf(52, 2, true) + " " + WorldMapPainter.layerOf(28, 2, true) + " " + WorldMapPainter.layerOf(27, 2, true));
        out = new StringBuilder();
        for (int b : new int[] { ${blocks} }) out.append(WorldMapPainter.tile(b)).append(':').append(WorldMapPainter.pixel(b)).append(' ');
        show("tiles", out.toString().trim());
        out = new StringBuilder();
        for (double[] at : new double[][] { ${points.map(([x, y]) => `{ ${x}, ${y} }`).join(", ")} }) { double[] c = WorldMapPainter.clampToEdge(at[0], at[1], 40); out.append(Math.round(c[0] * 1000)).append(',').append(Math.round(c[1] * 1000)).append(' '); }
        show("edge", out.toString().trim());
        out = new StringBuilder();
        for (int[] s : new int[][] { ${screens.map(([w, h]) => `{ ${w}, ${h} }`).join(", ")} }) {
            out.append(WorldMapPainter.zoomLimit(s[0], s[1])).append(' ');
            for (int v = 0; v < 3; v++) for (int a = 0; a < 3; a++) out.append(java.util.Arrays.toString(WorldMapPainter.minimapBox(a, v, 6, 7, 96, v != 1, s[0], s[1])).replace(" ", "")).append(' ');
        }
        show("boxes", out.toString().trim());
        // A tile's file: the same back; cut, changed or foreign bytes are refused and leave it empty.
        int[] pixels = new int[65536], back = new int[65536]; short[] heights = new short[65536], up = new short[65536];
        for (int i = 0; i < 65536; i++) { pixels[i] = i * 7919; heights[i] = (short) (i % 384 - 64); }
        byte[] file = WorldMapPainter.encode(pixels, heights);
        show("file", WorldMapPainter.decode(file, back, up) + " " + (java.util.Arrays.equals(pixels, back) && java.util.Arrays.equals(heights, up)));
        byte[] cut = java.util.Arrays.copyOf(file, file.length / 2), bad = file.clone();
        bad[file.length / 2] ^= 0x55;
        out = new StringBuilder();
        for (byte[] broken : new byte[][] { cut, bad, new byte[0], "not a tile".getBytes() }) { java.util.Arrays.fill(back, 5); out.append(WorldMapPainter.decode(broken, back, up)).append(back[0]).append(back[65535]).append(up[3] == WorldMapPainter.NO_HEIGHT).append(' '); }
        show("broken", out.toString().trim());
    }
}
`)];
  const compiled = spawnSync(join(jdk, "javac.exe"), ["-d", join(src, "out"), ...files], { encoding: "utf8", windowsHide: true });
  assert.equal(compiled.status, 0, compiled.stderr);
  const ran = spawnSync(join(jdk, "java.exe"), ["-cp", join(src, "out"), "Check"], { encoding: "utf8", windowsHide: true });
  assert.equal(ran.status, 0, ran.stderr);
  const got = Object.fromEntries(ran.stdout.trim().split(/\r?\n/).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  const times = (c: number, f: number) => [16, 8, 0].map((s) => Math.floor((((c >> s) & 255) * f) / 255)).reduce((a, v) => a * 256 + v, 0).toString(16).padStart(6, "0");
  const grass = (f: number) => `ff${times(0x7fb238, f)}`;
  assert.equal(got.ridge, [220, 220, 220, 255, 180, 220, 180, 255].map(grass).join(" "));
  assert.equal(got["under glass"], "ff7fb238 60");
  assert.equal(got.void, "0 -32768 0");
  assert.equal(got["negative chunk"], "fe4040ff 63");
  assert.equal(got.water, `fe4040ff fe${times(0x4040ff, 180)} fe${times(0x4040ff, 180)} 63 ff4040ff`);
  assert.equal(got["water 8 deep"], `fe${times(0x4040ff, 220)}`);
  assert.equal(got.hall, `ff707070 39 41 pit ffff0000 32 wall fe${times(0x707070, 90)} -32768 ff${times(0x707070, 90)}`);
  assert.equal(got["in the rock above"], `fe${times(0x707070, 90)} -32768`);
  assert.equal(got.shade, "ffffffff ffdcdcdc ffb4b4b4 ffdcdcdc");
  assert.equal(got.abgr, "ff332211 80fedcba");
  assert.equal(got.layers, "2 -1 2 3 2 1");
  assert.equal(got.tiles, blocks.map((n) => `${tileOf(n)}:${pixelOf(n)}`).join(" "));
  const thousandth = (n: number) => String(Math.floor(n * 1000 + 0.5)).replace(/^-0$/, "0");
  assert.equal(got.edge, points.map(([x, y]) => clampToEdge(x, y, 40)).map((c) => `${thousandth(c.x)},${thousandth(c.y)}`).join(" "));
  const boxes = screens.flatMap(([w, h]) => [String(zoomLimit(w, h)), ...ANCHORS.map((anchor) => {
    const { h: across, v } = anchorParts(anchor);
    const at = minimapBox({ ...worldMapStyle({}), anchor, offsetX: 6, offsetY: 7, size: 96, showCoordinates: v !== 1 }, w, h);
    assert.ok(across >= 0);
    return `[${at.x},${at.y},${at.size}]`;
  })]);
  assert.equal(got.boxes, boxes.join(" "));
  assert.equal(got.file, "true true");
  assert.equal(got.broken, Array(4).fill("false00true").join(" "));
  console.log("picture rules in plain Java, the same as the editor's: OK");
}

// ---- servers ----
const what = (name: string) => (["given", "moved", "removed"].includes(name) ? name : `look_${name}`);
const engines = runEngines();
const probed = (name: string) => [call(what(name), { player: "Tester" }), { label: `${name}: said`, op: "read", what: "var", name: "said" }, read(`${name}: wrong`, "wrong", 0)];
for (const engine of engines) {
  await p.run([engine], "q518", () => {
    p.write("custom_element", "map_probe", { code: probeSource(engine) });
    return [
      ...arena(), ...probed("given"), read("exists", "has", 1), ...probed("moved"), ...probed("removed"), read("removed one does not exist", "gone", 0), ...probed("limits"), ...probed("asked"), ...probed("click"),
      read("clicks that count", "clicks", 2), read("the trigger's place", "clickx", 100), read("the trigger's waypoint", "clicked", "shop"),
      ...["surface", "nether", "end", "deep", "sunny"].flatMap(probed),
      call("kill", { player: "Tester" }), wait(3), ...probed("died"), { op: "command", command: "save-all" }, wait(5),
    ];
  }, () => [...arena().slice(-1), ...probed("kept")]);
  const pictures = join(p.dir, "out", engine, "run/map");
  if (process.env.UPDATE_EVIDENCE && existsSync(pictures)) {
    mkdirSync(join(ROOT, "design/518"), { recursive: true });
    for (const file of readdirSync(pictures)) copyFileSync(join(pictures, file), join(ROOT, "design/518", `map-${engine}-${file}`));
  }
}
if (engines.length) console.log("SERVER PASS (no game client was started)");
