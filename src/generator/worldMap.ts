import type { Element } from "../elements/model.ts";
import { MARKER_ICONS, MARKER_PIXELS, worldMapStyle } from "../elements/worldMapLayout.ts";
import { rlExpr, type ProcEnv, type Segment } from "../procedures/compile.ts";
import { nbt } from "../procedures/nbt.ts";
import type { JavaSource } from "../procedures/runtime.ts";
import { WORLD_MAP_LISTENERS } from "../procedures/triggers.ts";
import texts from "../../config/world-map.json" with { type: "json" };
import { bubbleTick, storeNames } from "./bubbles.ts";
import { str } from "./java.ts";
import { writePng } from "./png.ts";
import type { GenEnv } from "./typeModule.ts";
import { keyCode } from "./types/key_binding.ts";
import { worldMapClientSources } from "./worldMapClient.ts";
import { worldMapColumnsSource, worldMapPainterSource } from "./worldMapPainter.ts";

/**
 * The world map (Q518): a minimap, a large map a key opens and waypoints, one runtime for every engine. It is written only
 * for a project with a world_map element or a procedure using its blocks or trigger.
 *
 * Server: WorldMap keeps the waypoints in the overworld's saved data (each player's own and given ones, the ones everybody
 * has, and which of those a player hid), notes where a player died, sends each player their list when it changes and checks
 * every request of a client. It sends the world's own id too, under which clients keep their picture.
 *
 * Picture: WorldMapPainter holds the rules (colours, shading, layers under a roof, tiles) without any game class, and
 * WorldMapColumns reads a level's chunks for it. Only clients paint, from the chunks they have (worldMapClient.ts).
 */

export interface WorldMapSettings {
  element?: Element;
  minimap: boolean;
  openKey: number;
  toggleKey: number;
  revealRadius: number;
  playerWaypoints: boolean;
  deathPoint: boolean;
}

/** The settings of the project's map; without an element only what procedures open and give is there. */
export function worldMapSettings(env: GenEnv): WorldMapSettings {
  const element = env.generated.world_map?.[0];
  const minimap = element !== undefined && worldMapStyle(element).minimap;
  const radius = Math.round(Number(element?.revealRadius ?? 8));
  return {
    element, minimap,
    openKey: keyCode(element ? str(element.openKey) || "M" : "NONE", env.mc), toggleKey: keyCode(minimap ? str(element?.toggleKey) || "NONE" : "NONE", env.mc),
    revealRadius: Number.isFinite(radius) ? Math.max(1, Math.min(32, radius)) : 8,
    playerWaypoints: element !== undefined && element.playerWaypoints !== false, deathPoint: element !== undefined && element.deathPoint !== false,
  };
}

/** Whether the mod needs the map runtime: a world map element, its blocks, or the waypoint clicked trigger. */
export function worldMapUsed(env: GenEnv, sources: string[], triggers: string[]): boolean {
  return (env.generated.world_map?.length ?? 0) > 0 || sources.some((s) => s.includes(".procedures.WorldMap.")) || triggers.some((t) => t.includes(WORLD_MAP_LISTENERS));
}

/** The runtime's packets: a player's waypoints (and "open the map"), and what a client asks. */
export const worldMapSegments = (env: ProcEnv): Segment[] => [
  { name: "WorldMapSync", path: "world_map", direction: "toClient", method: "receive", owner: `${env.pkg}.procedures.client.WorldMapClient`, fields: [{ name: "data", type: "tag" }] },
  { name: "WorldMapAction", path: "world_map_action", direction: "toServer", sender: true, method: "receive", owner: `${env.pkg}.procedures.WorldMap`, fields: [{ name: "data", type: "tag" }] },
];

/** Server hook: the runtime's tick. */
export const worldMapTick = (env: ProcEnv): string => bubbleTick(env, `${env.pkg}.procedures.WorldMap`);

/** The texts of the map screen in a language of config/world-map.json, as lang entries of the mod. */
export function worldMapTexts(modId: string, code: string): Record<string, string> {
  const language = (texts as unknown as Record<string, Record<string, string>>)[code === "en_us" ? "en" : code.split("_")[0]];
  return Object.fromEntries(Object.entries(typeof language === "object" ? language : {}).map(([key, text]) => [`map.${modId}.${key}`, text]));
}

/** The marker pictures and the player's arrow, to write under the mod's textures/. */
export function worldMapImages(): { to: string; bytes: Buffer }[] {
  return Object.entries(MARKER_PIXELS).map(([name, rows]) => {
    const data = Buffer.alloc(9 * 9 * 4);
    rows.forEach((row, y) => [...row].forEach((c, x) => {
      if (c !== ".") data.set(c === "o" ? [255, 255, 255, 255] : [16, 16, 16, 255], (y * 9 + x) * 4);
    }));
    return { to: `map/${name}`, bytes: writePng({ width: 9, height: 9, data }) };
  });
}

/** Java names both sides use. */
export function mapNames(env: ProcEnv) {
  const legacy = env.gen === "1.16.5";
  const Tag = legacy ? "net.minecraft.nbt.CompoundNBT" : "net.minecraft.nbt.CompoundTag";
  const plain = legacy || env.gen === "1.21.1";
  const n = (tag: string) => (legacy ? {
    int: (k: string) => `${tag}.getInt(${k})`, string: (k: string) => `${tag}.getString(${k})`, boolean: (k: string) => `${tag}.getBoolean(${k})`, compound: (k: string) => `${tag}.getCompound(${k})`,
  } : nbt(env.gen, tag));
  return {
    ...storeNames(env), legacy, v26: env.gen === "26.3", plain, Tag, get: n,
    Player: legacy ? "net.minecraft.entity.player.PlayerEntity" : "net.minecraft.world.entity.player.Player",
    /** The id of a level's dimension as text. */
    dimension: (level: string) => `${level}.dimension().${env.gen === "26.3" ? "identifier" : "location"}().toString()`,
    keys: plain ? "getAllKeys" : "keySet",
  };
}

/** The saved data class around a Store, per generation. */
function savedData(env: ProcEnv): string {
  const id = `${env.modId}_world_map`;
  if (env.gen === "1.16.5") {
    return `    public static final class Data extends net.minecraft.world.storage.WorldSavedData {
        final Store store = new Store();

        public Data() {
            super(${JSON.stringify(id)});
        }

        @Override
        public void load(net.minecraft.nbt.CompoundNBT tag) {
            store.read(tag);
        }

        @Override
        public net.minecraft.nbt.CompoundNBT save(net.minecraft.nbt.CompoundNBT tag) {
            return tag.merge(store.write());
        }
    }

    private static Data data(net.minecraft.server.MinecraftServer server) {
        return server.overworld().getDataStorage().computeIfAbsent(Data::new, ${JSON.stringify(id)});
    }`;
  }
  const saved = "net.minecraft.world.level.saveddata";
  const type = env.gen === "1.21.1"
    ? `        @Override
        public net.minecraft.nbt.CompoundTag save(net.minecraft.nbt.CompoundTag tag, net.minecraft.core.HolderLookup.Provider registries) {
            return tag.merge(store.write());
        }

        static final ${saved}.SavedData.Factory<Data> TYPE = new ${saved}.SavedData.Factory<>(() -> new Data(), (tag, registries) -> new Data(tag), null);`
    : `        static final com.mojang.serialization.Codec<Data> CODEC = net.minecraft.nbt.CompoundTag.CODEC.xmap(Data::new, data -> data.store.write());
        static final ${saved}.SavedDataType<Data> TYPE = new ${saved}.SavedDataType<>(${env.gen === "26.3" ? rlExpr(env, `${env.modId}:world_map`) : JSON.stringify(id)}, () -> new Data(), CODEC, null);`;
  return `    public static final class Data extends ${saved}.SavedData {
        final Store store = new Store();

        public Data() {}

        public Data(net.minecraft.nbt.CompoundTag tag) {
            store.read(tag);
        }

${type}
    }

    private static Data data(net.minecraft.server.MinecraftServer server) {
        return server.overworld().getDataStorage().computeIfAbsent(${env.gen === "1.21.1" ? `Data.TYPE, ${JSON.stringify(id)}` : "Data.TYPE"});
    }`;
}

function storeSource(env: ProcEnv, settings: WorldMapSettings): JavaSource {
  const N = mapNames(env);
  const network = `${env.pkg}.procedures.${env.modClass}Network`;
  const tag = N.get("tag");
  const k = JSON.stringify;
  return {
    path: `${env.pkg.replaceAll(".", "/")}/procedures/WorldMap.java`,
    code: `package ${env.pkg}.procedures;

/**
 * Generated by MCEdge: the waypoints of the world map (Q518). The server owns them: they are saved with the world, each
 * player is sent their own list when it changes, and what a client asks is checked here. The picture of the map is made by
 * each client (client/WorldMapTiles).
 */
public final class WorldMap {
    private WorldMap() {}

    /** Who made a waypoint: the player, the mod (procedures) or the player's last death. */
    public static final int PLAYER = 0, MOD = 1, DEATH = 2;
    public static final int MAX_OWN = 64, MAX_GIVEN = 64, MAX_SHARED = 128, MAX_ID = 48, MAX_NAME = 32;
    public static final String DEATH_ID = "death";
    public static final String[] ICONS = { ${MARKER_ICONS.map((i) => k(i)).join(", ")} };
    /** Settings of the World map element. */
    public static final boolean PLAYER_WAYPOINTS = ${settings.playerWaypoints}, DEATH_POINT = ${settings.deathPoint};
    private static final int DEFAULT_COLOR = 0xFFD700, DEATH_COLOR = 0xE04040;
    /** Requests a client may send in REQUEST_TICKS ticks; the rest are dropped. */
    private static final int MAX_REQUESTS = 20, REQUEST_TICKS = 20;

    /** Called after a player clicked a waypoint on the large map. */
    public interface Listener {
        void clicked(${N.ServerPlayer} player, String waypoint, double x, double y, double z);
    }

    public static final java.util.List<Listener> LISTENERS = new java.util.ArrayList<>();

    public static final class Waypoint {
        public final String id;
        public String name = "", dimension = "";
        public int x, y, z, color, icon, source;
        public boolean hidden;
        /** Given to everyone (only set in the list a client gets). */
        public boolean shared;

        public Waypoint(String id) {
            this.id = id;
        }

        ${N.Tag} write() {
            ${N.Tag} tag = new ${N.Tag}();
            tag.putString("id", id);
            tag.putString("name", name);
            tag.putString("dim", dimension);
            tag.putInt("x", x);
            tag.putInt("y", y);
            tag.putInt("z", z);
            tag.putInt("color", color);
            tag.putInt("icon", icon);
            tag.putInt("source", source);
            tag.putBoolean("hidden", hidden);
            tag.putBoolean("shared", shared);
            return tag;
        }

        static Waypoint read(${N.Tag} tag) {
            Waypoint point = new Waypoint(${tag.string(k("id"))});
            point.name = ${tag.string(k("name"))};
            point.dimension = ${tag.string(k("dim"))};
            point.x = ${tag.int(k("x"))};
            point.y = ${tag.int(k("y"))};
            point.z = ${tag.int(k("z"))};
            point.color = ${tag.int(k("color"))} & 0xFFFFFF;
            point.icon = Math.max(0, Math.min(ICONS.length - 1, ${tag.int(k("icon"))}));
            point.source = ${tag.int(k("source"))};
            point.hidden = ${tag.boolean(k("hidden"))};
            point.shared = ${tag.boolean(k("shared"))};
            return point;
        }
    }

    /** Waypoints as a numbered compound, in their order. */
    static ${N.Tag} writeAll(java.util.Collection<Waypoint> points) {
        ${N.Tag} tag = new ${N.Tag}();
        int n = 0;
        for (Waypoint point : points) tag.put(String.valueOf(n++), point.write());
        tag.putInt("n", n);
        return tag;
    }

    /** The waypoints of writeAll, by id. */
    public static java.util.LinkedHashMap<String, Waypoint> readAll(${N.Tag} tag) {
        java.util.LinkedHashMap<String, Waypoint> points = new java.util.LinkedHashMap<>();
        int n = Math.min(${tag.int(k("n"))}, MAX_OWN + MAX_GIVEN + MAX_SHARED + 1);
        for (int i = 0; i < n; i++) {
            Waypoint point = Waypoint.read(${tag.compound("String.valueOf(i)")});
            if (!point.id.isEmpty()) points.put(point.id, point);
        }
        return points;
    }

    /** One player's waypoints and the ids of everybody's they hid. */
    static final class Own {
        java.util.LinkedHashMap<String, Waypoint> points = new java.util.LinkedHashMap<>();
        final java.util.LinkedHashSet<String> hidden = new java.util.LinkedHashSet<>();
        /** Number of the next waypoint the player adds. */
        int next = 1;
    }

    /** Everything that is saved. */
    static final class Store {
        /** Id of this world: clients keep its picture under it. */
        String world = java.util.UUID.randomUUID().toString();
        java.util.LinkedHashMap<String, Waypoint> shared = new java.util.LinkedHashMap<>();
        final java.util.Map<String, Own> players = new java.util.LinkedHashMap<>();
        boolean isNew = true;

        Own own(${N.ServerPlayer} player) {
            return players.computeIfAbsent(player.getUUID().toString(), id -> new Own());
        }

        ${N.Tag} write() {
            ${N.Tag} tag = new ${N.Tag}();
            tag.putString("world", world);
            tag.put("shared", writeAll(shared.values()));
            ${N.Tag} all = new ${N.Tag}();
            for (java.util.Map.Entry<String, Own> entry : players.entrySet()) {
                ${N.Tag} own = new ${N.Tag}();
                own.put("points", writeAll(entry.getValue().points.values()));
                own.putString("hidden", String.join("\\n", entry.getValue().hidden));
                own.putInt("next", entry.getValue().next);
                all.put(entry.getKey(), own);
            }
            tag.put("players", all);
            return tag;
        }

        void read(${N.Tag} tag) {
            String saved = ${tag.string(k("world"))};
            if (!saved.isEmpty()) world = saved;
            isNew = saved.isEmpty();
            shared = readAll(${tag.compound(k("shared"))});
            ${N.Tag} all = ${tag.compound(k("players"))};
            for (String id : all.${N.keys}()) {
                ${N.Tag} saves = ${N.get("all").compound("id")};
                Own own = new Own();
                own.points = readAll(${N.get("saves").compound(k("points"))});
                for (String hidden : ${N.get("saves").string(k("hidden"))}.split("\\n")) if (!hidden.isEmpty()) own.hidden.add(hidden);
                own.next = Math.max(1, ${N.get("saves").int(k("next"))});
                players.put(id, own);
            }
        }
    }

${savedData(env)}

    // ---- procedures ----

    /** Adds or updates waypoint \`id\` of a player, in the dimension they are in. */
    public static void set(${N.Entity} entity, String id, String name, double x, double y, double z, String color, String icon) {
        if (!(entity instanceof ${N.ServerPlayer}) || !validId(id)) return;
        ${N.ServerPlayer} player = (${N.ServerPlayer}) entity;
        if (${N.server} == null) return;
        Data data = data(${N.server});
        Own own = data.store.own(player);
        Waypoint point = own.points.get(id);
        if (point == null) {
            if (count(own, MOD) >= MAX_GIVEN) {
                once("given", "A player has " + MAX_GIVEN + " waypoints from this mod already; more are ignored");
                return;
            }
            point = new Waypoint(id);
            point.source = MOD;
            own.points.put(id, point);
        }
        place(point, name, x, y, z, ${N.dimension(N.level)}, color(color), icon(icon));
        data.setDirty();
        CHANGED.add(player.getUUID());
    }

    /** Adds or updates waypoint \`id\` everybody has, in the dimension of \`world\`. */
    public static void setAll(Object world, String id, String name, double x, double y, double z, String color, String icon) {
        if (!(world instanceof ${N.ServerLevel}) || !validId(id)) return;
        ${N.ServerLevel} level = (${N.ServerLevel}) world;
        Data data = data(level.getServer());
        Waypoint point = data.store.shared.get(id);
        if (point == null) {
            if (data.store.shared.size() >= MAX_SHARED) {
                once("shared", "There are " + MAX_SHARED + " waypoints for everyone already; more are ignored");
                return;
            }
            point = new Waypoint(id);
            point.source = MOD;
            data.store.shared.put(id, point);
        }
        place(point, name, x, y, z, ${N.dimension("level")}, color(color), icon(icon));
        data.setDirty();
        everybodyChanged = true;
    }

    public static void remove(${N.Entity} entity, String id) {
        if (!(entity instanceof ${N.ServerPlayer})) return;
        ${N.ServerPlayer} player = (${N.ServerPlayer}) entity;
        if (${N.server} == null) return;
        Data data = data(${N.server});
        if (data.store.own(player).points.remove(id) == null) return;
        data.setDirty();
        CHANGED.add(player.getUUID());
    }

    public static void removeAll(Object world, String id) {
        if (!(world instanceof ${N.ServerLevel})) return;
        Data data = data(((${N.ServerLevel}) world).getServer());
        if (data.store.shared.remove(id) == null) return;
        // The same id given again later is shown to everyone again.
        for (Own own : data.store.players.values()) own.hidden.remove(id);
        data.setDirty();
        everybodyChanged = true;
    }

    /** Shows or hides a waypoint for one player, their own or everybody's. */
    public static void show(${N.Entity} entity, String id, boolean visible) {
        if (!(entity instanceof ${N.ServerPlayer})) return;
        ${N.ServerPlayer} player = (${N.ServerPlayer}) entity;
        if (${N.server} == null) return;
        Data data = data(${N.server});
        Own own = data.store.own(player);
        Waypoint point = own.points.get(id);
        if (point != null) point.hidden = !visible;
        else if (data.store.shared.containsKey(id)) {
            if (visible) own.hidden.remove(id);
            else own.hidden.add(id);
        } else return;
        data.setDirty();
        CHANGED.add(player.getUUID());
    }

    /** Whether a player has waypoint \`id\`: their own, or everybody's. */
    public static boolean exists(${N.Entity} entity, String id) {
        if (!(entity instanceof ${N.ServerPlayer})) return false;
        ${N.ServerPlayer} player = (${N.ServerPlayer}) entity;
        return ${N.server} != null && find(data(${N.server}).store, player, id) != null;
    }

    /** Opens the large map on a player's screen. */
    public static void open(${N.Entity} entity) {
        if (!(entity instanceof ${N.ServerPlayer}) || ((${N.ServerPlayer}) entity).connection == null) return;
        ${N.Tag} tag = new ${N.Tag}();
        tag.putBoolean("open", true);
        ${network}.toPlayer(entity, new ${network}.WorldMapSync(tag));
    }

    // ---- clients ----

    private static final java.util.Map<java.util.UUID, int[]> REQUESTS = new java.util.HashMap<>();

    /**
     * What a client asks, by "kind": "add", "edit", "delete" or "hide" a waypoint, or "click" one. Only the id and the
     * player's own words come from the client; positions of existing waypoints, the dimension and rights are the server's.
     */
    public static void receive(${N.Level} level, ${N.Player} sender, ${N.Tag} tag) {
        if (tag == null || !(sender instanceof ${N.ServerPlayer})) return;
        ${N.ServerPlayer} player = (${N.ServerPlayer}) sender;
        if (${N.server} == null) return;
        int now = ${N.server}.getTickCount();
        int[] window = REQUESTS.computeIfAbsent(player.getUUID(), id -> new int[] { now, 0 });
        if (now - window[0] >= REQUEST_TICKS || now < window[0]) {
            window[0] = now;
            window[1] = 0;
        }
        if (++window[1] > MAX_REQUESTS) return;
        String kind = ${tag.string(k("kind"))}, id = ${tag.string(k("id"))};
        Data data = data(${N.server});
        Own own = data.store.own(player);
        Waypoint point = own.points.get(id);
        switch (kind) {
            case "add": {
                int x = ${tag.int(k("x"))}, z = ${tag.int(k("z"))};
                if (!PLAYER_WAYPOINTS || count(own, PLAYER) >= MAX_OWN || Math.abs((long) x) > 30000000L || Math.abs((long) z) > 30000000L) return;
                String fresh;
                do fresh = "own_" + own.next++; while (own.points.containsKey(fresh));
                point = new Waypoint(fresh);
                place(point, ${tag.string(k("name"))}, x, ${tag.int(k("y"))}, z, ${N.dimension(N.level)}, ${tag.int(k("color"))} & 0xFFFFFF, ${tag.int(k("icon"))});
                if (point.name.isEmpty()) point.name = x + ", " + z;
                own.points.put(fresh, point);
                break;
            }
            case "edit":
                if (!PLAYER_WAYPOINTS || point == null || point.source != PLAYER) return;
                place(point, ${tag.string(k("name"))}, point.x, point.y, point.z, point.dimension, ${tag.int(k("color"))} & 0xFFFFFF, ${tag.int(k("icon"))});
                if (point.name.isEmpty()) point.name = point.x + ", " + point.z;
                break;
            case "delete":
                if (point == null || point.source == MOD) return;
                own.points.remove(id);
                break;
            case "hide":
                show(player, id, !${tag.boolean(k("hidden"))});
                return;
            case "click":
                point = find(data.store, player, id);
                if (point == null || !point.dimension.equals(${N.dimension(N.level)})) return;
                for (Listener listener : LISTENERS) listener.clicked(player, id, point.x, point.y, point.z);
                return;
            default:
                return;
        }
        data.setDirty();
        CHANGED.add(player.getUUID());
    }

    // ---- sending ----

    /** Players whose list changed since the last tick. */
    private static final java.util.Set<java.util.UUID> CHANGED = new java.util.HashSet<>();
    private static boolean everybodyChanged;
    /** The connection each player's list was sent on: a new one (a join) gets it again. */
    private static final java.util.Map<java.util.UUID, Object> SENT = new java.util.HashMap<>();
    /** Players whose death was noted, until they are alive again. */
    private static final java.util.Set<java.util.UUID> DEAD = new java.util.HashSet<>();

    /** Every server tick: notes deaths and sends the lists that changed, at most one to a player. */
    public static void tick(net.minecraft.server.MinecraftServer server) {
        if (server == null) return;
        java.util.List<${N.ServerPlayer}> players = server.getPlayerList().getPlayers();
        if (players.isEmpty() && SENT.isEmpty()) return;
        java.util.Set<java.util.UUID> here = new java.util.HashSet<>();
        for (${N.ServerPlayer} player : players) {
            java.util.UUID id = player.getUUID();
            here.add(id);
            if (!player.isDeadOrDying()) DEAD.remove(id);
            else if (DEAD.add(id) && DEATH_POINT) died(data(server), player);
            if (player.connection == null || SENT.get(id) == player.connection && !everybodyChanged && !CHANGED.contains(id)) continue;
            SENT.put(id, player.connection);
            ${network}.toPlayer(player, new ${network}.WorldMapSync(list(data(server), player)));
        }
        CHANGED.clear();
        everybodyChanged = false;
        SENT.keySet().retainAll(here);
        DEAD.retainAll(here);
        REQUESTS.keySet().retainAll(here);
    }

    private static void died(Data data, ${N.ServerPlayer} player) {
        Own own = data.store.own(player);
        // At the end of the list: the newest.
        own.points.remove(DEATH_ID);
        Waypoint point = new Waypoint(DEATH_ID);
        place(point, "", player.getX(), player.getY(), player.getZ(), ${N.dimension(N.level)}, DEATH_COLOR, icon("skull"));
        point.source = DEATH;
        own.points.put(DEATH_ID, point);
        data.setDirty();
        CHANGED.add(player.getUUID());
    }

    /** What one player's client gets: this world's id and every waypoint they have; an own one goes before everybody's of the same id. */
    static ${N.Tag} list(Data data, ${N.ServerPlayer} player) {
        if (data.store.isNew) {
            // The world's id has to be the same next time.
            data.store.isNew = false;
            data.setDirty();
        }
        Own own = data.store.own(player);
        java.util.List<Waypoint> all = new java.util.ArrayList<>(own.points.values());
        for (Waypoint shared : data.store.shared.values()) {
            if (own.points.containsKey(shared.id)) continue;
            Waypoint point = Waypoint.read(shared.write());
            point.shared = true;
            point.hidden = own.hidden.contains(shared.id);
            all.add(point);
        }
        ${N.Tag} tag = new ${N.Tag}();
        tag.putString("world", data.store.world);
        tag.put("points", writeAll(all));
        return tag;
    }

    // ---- rules ----

    private static Waypoint find(Store store, ${N.ServerPlayer} player, String id) {
        Waypoint point = store.own(player).points.get(id);
        return point != null ? point : store.shared.get(id);
    }

    private static int count(Own own, int source) {
        int n = 0;
        for (Waypoint point : own.points.values()) if (point.source == source) n++;
        return n;
    }

    private static void place(Waypoint point, String name, double x, double y, double z, String dimension, int color, int icon) {
        point.name = name(name);
        point.x = whole(x, 30000000);
        point.y = whole(y, 4096);
        point.z = whole(z, 30000000);
        point.dimension = dimension;
        point.color = color;
        point.icon = Math.max(0, Math.min(ICONS.length - 1, icon));
    }

    private static boolean validId(String id) {
        if (id != null && !id.isEmpty() && id.length() <= MAX_ID && id.indexOf('\\n') < 0) return true;
        once("id", "A waypoint id must have 1 to " + MAX_ID + " characters: " + id);
        return false;
    }

    /** At most MAX_NAME characters, without control characters and colour codes. */
    static String name(String name) {
        if (name == null) return "";
        name = name.trim();
        StringBuilder clean = new StringBuilder();
        for (int i = 0; i < name.length() && clean.length() < MAX_NAME; i++) {
            char c = name.charAt(i);
            if (c >= ' ' && c != 127 && c != '\\u00a7') clean.append(c);
        }
        return clean.toString().trim();
    }

    private static int whole(double value, int limit) {
        return Double.isNaN(value) ? 0 : (int) Math.max(-limit, Math.min(limit, Math.floor(value)));
    }

    /** "#RRGGBB" as a number; gold for anything else. */
    static int color(String color) {
        try {
            String hex = color == null ? "" : color.trim().replace("#", "");
            return hex.length() == 6 ? Integer.parseInt(hex, 16) & 0xFFFFFF : DEFAULT_COLOR;
        } catch (NumberFormatException e) {
            return DEFAULT_COLOR;
        }
    }

    private static int icon(String icon) {
        return Math.max(0, java.util.Arrays.asList(ICONS).indexOf(icon));
    }

    private static final java.util.Set<String> SAID = new java.util.HashSet<>();

    private static void once(String what, String message) {
        if (SAID.add(what)) ${N.logger}.warn(message);
    }
}
`,
  };
}

/** The map runtime's sources; \`condition\` is the client expression of the display condition, over \`player\`. */
export function worldMapSources(env: GenEnv, penv: ProcEnv, condition: string | undefined): JavaSource[] {
  const settings = worldMapSettings(env);
  return [storeSource(penv, settings), worldMapPainterSource(penv), worldMapColumnsSource(penv), ...worldMapClientSources(env, penv, settings, condition)];
}
