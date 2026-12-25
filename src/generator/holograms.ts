import { resolve } from "node:path";
import type { Element } from "../elements/model.ts";
import { HOLOGRAM_PIXEL_BLOCKS, hologramLayout, hologramLineKey } from "../elements/hologramLayout.ts";
import { timingJson } from "../elements/transitions.ts";
import type { ProcEnv, Segment } from "../procedures/compile.ts";
import type { JavaSource } from "../procedures/runtime.ts";
import { bubbleColor } from "../elements/bubbleLayout.ts";
import { drawingMethods, framesJson, projectImage, renderNames, storeNames, type BubbleImage } from "./bubbles.ts";
import { fontIdOf, fontStyleJava } from "./fonts.ts";
import type { GenEnv } from "./typeModule.ts";
import { registryGet } from "../procedures/nbt.ts";

/**
 * Holograms (Q288): lines of text, icons and item models floating at a block or above an entity, one data-driven path
 * for every engine, built like the status bubbles (src/generator/bubbles.ts).
 *
 * Data: every hologram element becomes one entry of assets/<modid>/holograms.json, its icons copied under
 * textures/hologram/. Text lines carry their lang key (hologram.<modid>.<id>.<line>, src/generator/types/hologram.ts).
 *
 * Server: <Mod>Holograms keeps the placed holograms by name (a block position or an entity, line texts a procedure set,
 * end tick) and sends each dimension's clients its holograms when they change and once a second.
 *
 * Client: <Mod>HologramRender draws them in the world after the entities: forge-1.16.5 RenderWorldLastEvent, NeoForge
 * 1.21.5 RenderLevelStageEvent (after entities), NeoForge 26.3 SubmitCustomGeometryEvent, Fabric 1.21.5
 * WorldRenderEvents.AFTER_ENTITIES, Fabric 26.3 LevelRenderEvents.COLLECT_SUBMITS.
 */

/** Where the mod's holograms.json sits under src/main/resources. */
export const hologramDataPath = (modId: string) => `assets/${modId}/holograms.json`;

/** Hologram outputs of a project: icon images to write under the mod's textures/, holograms.json and unreadable images. */
export function hologramOutputs(env: GenEnv): { images: { to: string; bytes: Buffer }[]; json?: string; problems: string[] } {
  const elements: Element[] = env.generated.hologram ?? [];
  if (!elements.length) return { images: [], problems: [] };
  const images: { to: string; bytes: Buffer }[] = [];
  const problems: string[] = [];
  const holograms: Record<string, unknown> = {};
  for (const hologram of elements) {
    const layout = hologramLayout(hologram);
    const lines = layout.lines.map((line, index) => {
      const base = { kind: line.kind, top: line.top, height: line.height };
      if (line.kind === "text") return { ...base, key: hologramLineKey(env.modId, hologram.id, index), text: line.text };
      if (line.kind === "item") return { ...base, item: line.item };
      let image: BubbleImage | undefined;
      if (line.icon) {
        const to = `hologram/${hologram.id}_${index + 1}`;
        try {
          const read = projectImage(resolve(env.projectDir, line.icon), env.modId, to);
          images.push({ to, bytes: read.bytes });
          image = read.image;
        } catch (e) {
          problems.push(`hologram/${hologram.id}: ${line.icon}: ${(e as Error).message}`);
        }
      }
      return { ...base, texture: image?.id ?? "", ...framesJson("", image) };
    });
    const values = hologram as Record<string, unknown>;
    holograms[hologram.id] = {
      lines, height: layout.height, color: bubbleColor(values.textColor), shadow: values.textShadow === true, background: values.textBackground !== false,
      scale: layout.scale, facing: layout.facing, rotation: layout.rotation, offset: layout.offset, view: layout.viewDistance, timing: timingJson(layout.timing),
      font: fontIdOf(env, values.font) ?? "",
    };
  }
  return { images, json: `${JSON.stringify({ holograms }, null, 2)}\n`, problems };
}

export const HOLOGRAM_SEGMENT = "HologramSync";
const hologramsClass = (env: ProcEnv) => `${env.pkg}.procedures.${env.modClass}Holograms`;
const renderClass = (env: ProcEnv) => `${env.pkg}.procedures.client.${env.modClass}HologramRender`;

/** Whether procedure sources call <Mod>Holograms (hologram blocks). */
export const usesHolograms = (env: ProcEnv, sources: string[]) => sources.some((s) => s.includes(`${env.modClass}Holograms.`));

/** The packet carrying a dimension's holograms. */
export const hologramSegment = (env: ProcEnv): Segment =>
  ({ name: HOLOGRAM_SEGMENT, path: "holograms", direction: "toClient", fields: [{ name: "data", type: "text" }], method: "receive", owner: hologramsClass(env) });

/** Server tick listener statement for the mod's procedure registration. */
export function hologramTick(env: ProcEnv): string {
  const tick = `${hologramsClass(env)}.tick`;
  if (env.loader === "neoforge") return `net.neoforged.neoforge.common.NeoForge.EVENT_BUS.addListener(net.neoforged.neoforge.event.tick.ServerTickEvent.Post.class, event -> ${tick}(event.getServer()));`;
  if (env.loader === "forge") return `net.minecraftforge.common.MinecraftForge.EVENT_BUS.addListener(net.minecraftforge.eventbus.api.EventPriority.NORMAL, false, net.minecraftforge.event.TickEvent.ServerTickEvent.class, event -> {
if (event.phase == net.minecraftforge.event.TickEvent.Phase.END) ${tick}(net.minecraftforge.fml.server.ServerLifecycleHooks.getCurrentServer());
});`;
  return `net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents.END_SERVER_TICK.register(${hologramsClass(env)}::tick);`;
}

/** Client init statement registering the world renderer. */
export const hologramClientInit = (env: ProcEnv): string[] => [`${renderClass(env)}.register();`];

export function hologramsSource(env: ProcEnv): JavaSource {
  const cls = `${env.modClass}Holograms`;
  const network = `${env.pkg}.procedures.${env.modClass}Network`;
  const F = fontStyleJava(env.gen);
  const N = storeNames(env);
  const T = `${env.pkg}.procedures.${env.modClass}Transitions`;
  const level = (e: string) => (env.gen === "1.16.5" ? `${e}.level` : `${e}.level()`);
  return {
    path: `${env.pkg.replaceAll(".", "/")}/procedures/${cls}.java`,
    code: `package ${env.pkg}.procedures;

/**
 * Generated by MCEdge: holograms (Q288), lines of text, icons and items at a block or above an entity. The server keeps
 * the placed ones by name until their time runs out, they are removed, or their entity is gone; each dimension's clients
 * get its holograms when they change and once a second. How each hologram looks is data: assets/${env.modId}/holograms.json.
 */
public final class ${cls} {
    private ${cls}() {}

    /** One line of a hologram, sizes in hologram pixels (a name tag's font pixel at scale 1). */
    public static final class Line {
        public final String kind, key, text, texture, item;
        public final int top, height;
        /** Frames an animated icon plays (its .png.mcmeta). */
        public final ${T}.Frames frames;

        Line(com.google.gson.JsonObject o) {
            kind = Style.text(o, "kind"); key = Style.text(o, "key"); text = Style.text(o, "text"); texture = Style.text(o, "texture"); item = Style.text(o, "item");
            top = o.has("top") ? o.get("top").getAsInt() : 0; height = o.has("height") ? o.get("height").getAsInt() : 10;
            frames = ${T}.Frames.of(o, "");
        }
    }

    /** The look of one hologram: an entry of holograms.json. */
    public static final class Style {
        public final java.util.List<Line> lines = new java.util.ArrayList<>();
        public final int height, color, view;
        public final boolean shadow, background;
        public final float scale, rotation, offset;
        /** The font of the text lines (Q359). */
        public final ${F.style} font;
        /** 0: faces the camera, 1: turns toward it upright, 2: fixed at \`rotation\`. */
        public final int facing;
        /** How it shows and hides (Q228); \`duration\` is its active time. */
        public final ${T}.Timing timing;
        public final int duration;

        Style(com.google.gson.JsonObject o) {
            for (com.google.gson.JsonElement line : o.getAsJsonArray("lines")) lines.add(new Line(line.getAsJsonObject()));
            height = o.get("height").getAsInt(); color = o.get("color").getAsInt(); view = o.get("view").getAsInt();
            shadow = o.get("shadow").getAsBoolean(); background = o.get("background").getAsBoolean();
            scale = o.get("scale").getAsFloat(); rotation = o.get("rotation").getAsFloat(); offset = o.get("offset").getAsFloat();
            String f = text(o, "facing");
            facing = f.equals("vertical") ? 1 : f.equals("fixed") ? 2 : 0;
            String fontId = text(o, "font");
            font = ${F.of("fontId")};
            timing = new ${T}.Timing(o.has("timing") ? o.getAsJsonObject("timing") : null);
            duration = timing.active;
        }

        static String text(com.google.gson.JsonObject o, String key) {
            return o.has(key) ? o.get(key).getAsString() : "";
        }
    }

    private static java.util.Map<String, Style> styles;

    /** The holograms of holograms.json, read once (from the mod's own jar, on the server and on the client). */
    private static synchronized java.util.Map<String, Style> styles() {
        if (styles != null) return styles;
        styles = new java.util.HashMap<>();
        try (java.io.InputStream in = ${cls}.class.getResourceAsStream(${JSON.stringify(`/${hologramDataPath(env.modId)}`)})) {
            if (in == null) throw new java.io.FileNotFoundException(${JSON.stringify(hologramDataPath(env.modId))});
            com.google.gson.JsonObject root = ${N.parse}(new java.io.InputStreamReader(in, java.nio.charset.StandardCharsets.UTF_8)).getAsJsonObject();
            for (java.util.Map.Entry<String, com.google.gson.JsonElement> entry : root.getAsJsonObject("holograms").entrySet()) styles.put(entry.getKey(), new Style(entry.getValue().getAsJsonObject()));
        } catch (Exception e) {
            ${N.logger}.error("Holograms could not be read", e);
        }
        return styles;
    }

    /** The look of hologram element \`id\`, null when the mod has none by that id. */
    public static Style style(String id) {
        return styles().get(id);
    }

    private static final class Placed {
        final String style;
        final ${N.ServerLevel} level;
        final double x, y, z;
        /** Entity it follows, -1: stays at x, y, z. */
        final int entity;
        /** Line texts a procedure set, by line index. */
        final java.util.Map<Integer, String> lines = new java.util.TreeMap<>();
        /** Server tick it ends at, -1: until removed. */
        final long until;

        Placed(String style, ${N.ServerLevel} level, double x, double y, double z, int entity, long until) {
            this.style = style;
            this.level = level;
            this.x = x;
            this.y = y;
            this.z = z;
            this.entity = entity;
            this.until = until;
        }
    }

    /** The placed holograms by name. */
    private static final java.util.Map<String, Placed> PLACED = new java.util.LinkedHashMap<>();
    private static net.minecraft.server.MinecraftServer server;
    private static boolean changed;
    private static int ticks;

    /**
     * Places hologram element \`hologram\` named \`name\` (empty: the element id) over the block at x, y, z, replacing one of
     * that name; \`duration\` ticks, 0: until removed, below 0: the hologram's own active time.
     */
    public static void place(Object world, String name, String hologram, double x, double y, double z, double duration) {
        if (!(world instanceof ${N.ServerLevel})) return;
        ${N.ServerLevel} level = (${N.ServerLevel}) world;
        put(name, hologram, level, Math.floor(x), Math.floor(y), Math.floor(z), -1, duration);
    }

    /** Places a hologram that follows \`entity\`, above its head. */
    public static void attach(${N.Entity} entity, String name, String hologram, double duration) {
        if (entity == null || !(${level("entity")} instanceof ${N.ServerLevel})) return;
        put(name, hologram, (${N.ServerLevel}) ${level("entity")}, 0, 0, 0, entity.getId(), duration);
    }

    private static void put(String name, String hologram, ${N.ServerLevel} level, double x, double y, double z, int entity, double duration) {
        Style style = hologram == null ? null : style(hologram);
        if (style == null) return;
        String key = name == null || name.isEmpty() ? hologram : name;
        long ticks = duration < 0 ? style.duration : (long) duration;
        long now = level.getServer().getTickCount();
        server = level.getServer();
        PLACED.put(key, new Placed(hologram, level, x, y, z, entity, ticks > 0 ? now + ticks : -1L));
        changed = true;
    }

    /** Sets line \`line\` (1 is the top) of hologram \`name\` to \`text\` (a lang key shows its translation); other lines keep theirs. */
    public static void setLine(String name, double line, String text) {
        Placed placed = name == null ? null : PLACED.get(name);
        Style style = placed == null ? null : style(placed.style);
        int index = (int) line - 1;
        if (style == null || index < 0 || index >= style.lines.size()) return;
        placed.lines.put(index, clean(text));
        changed = true;
    }

    /** Removes hologram \`name\`; it plays its disappear transition on the clients. */
    public static void remove(String name) {
        if (name != null && PLACED.remove(name) != null) changed = true;
    }

    /** The separators of the packet cannot be in a line. */
    private static String clean(String text) {
        return text == null ? "" : text.replace(FIELD, ' ').replace(RECORD, ' ').replace(GROUP, ' ');
    }

    private static final char FIELD = '\\u001f', RECORD = '\\u001e', GROUP = '\\u001d';

    /** End of every server tick: drops ended holograms and those whose entity is gone, and sends each dimension's. */
    public static void tick(net.minecraft.server.MinecraftServer current) {
        if (current == null) return;
        // A new server (another world in singleplayer) starts without the last one's holograms.
        if (server != current) {
            server = current;
            if (!PLACED.isEmpty()) changed = true;
            PLACED.clear();
        }
        long now = current.getTickCount();
        java.util.Iterator<Placed> it = PLACED.values().iterator();
        while (it.hasNext()) {
            Placed placed = it.next();
            ${N.Entity} entity = placed.entity < 0 ? null : placed.level.getEntity(placed.entity);
            if (placed.until >= 0 && now >= placed.until || placed.entity >= 0 && (entity == null || !entity.isAlive())) {
                it.remove();
                changed = true;
            }
        }
        ticks++;
        if (!changed && ticks % 20 != 0) return;
        boolean send = changed;
        changed = false;
        for (${N.ServerLevel} level : current.getAllLevels()) {
            StringBuilder data = new StringBuilder();
            for (java.util.Map.Entry<String, Placed> entry : PLACED.entrySet()) {
                Placed placed = entry.getValue();
                if (placed.level != level) continue;
                StringBuilder lines = new StringBuilder();
                for (java.util.Map.Entry<Integer, String> line : placed.lines.entrySet()) lines.append(line.getKey()).append(GROUP).append(line.getValue()).append(GROUP);
                data.append(clean(entry.getKey())).append(FIELD).append(placed.style).append(FIELD).append(placed.x).append(FIELD).append(placed.y).append(FIELD).append(placed.z)
                    .append(FIELD).append(placed.entity).append(FIELD).append(lines).append(RECORD);
            }
            if (send || data.length() > 0) ${network}.toClients(level, new ${network}.${HOLOGRAM_SEGMENT}(data.toString()));
        }
    }

    /** Client side: a hologram in the client's dimension. */
    public static final class Shown {
        public final String style;
        public final double x, y, z;
        public final int entity;
        public final java.util.Map<Integer, String> lines;
        /** Client game time it appeared, or started to go when \`leaving\`. */
        public final long since;
        /** Client game time it appeared (kept while it leaves: a once-playing icon does not restart). */
        public final long born;
        /** Removed on the server: drawn while its disappear transition plays. */
        public final boolean leaving;
        private final String record;

        Shown(String record, String style, double x, double y, double z, int entity, java.util.Map<Integer, String> lines, long since, long born, boolean leaving) {
            this.record = record;
            this.style = style;
            this.x = x;
            this.y = y;
            this.z = z;
            this.entity = entity;
            this.lines = lines;
            this.since = since;
            this.born = born;
            this.leaving = leaving;
        }
    }

    // Client side: the holograms of the client's dimension, by name.
    private static final java.util.Map<String, Shown> SHOWN = new java.util.LinkedHashMap<>();

    /** Client side: the holograms of the dimension, records "<name> <style> <x> <y> <z> <entity> <lines>". */
    public static void receive(${N.Level} level, String data) {
        long now = level.getGameTime();
        java.util.Map<String, Shown> next = new java.util.LinkedHashMap<>();
        for (String part : data.split(String.valueOf(RECORD))) {
            String[] fields = part.split(String.valueOf(FIELD), -1);
            if (fields.length < 7) continue;
            try {
                Shown old = SHOWN.get(fields[0]);
                // A hologram placed again (new style or spot) appears again; changed lines do not restart it.
                String spot = fields[1] + FIELD + fields[2] + FIELD + fields[3] + FIELD + fields[4] + FIELD + fields[5];
                java.util.Map<Integer, String> lines = new java.util.HashMap<>();
                String[] pairs = fields[6].split(String.valueOf(GROUP), -1);
                for (int i = 0; i + 1 < pairs.length; i += 2) lines.put(Integer.parseInt(pairs[i]), pairs[i + 1]);
                boolean same = old != null && !old.leaving && old.record.equals(spot);
                next.put(fields[0], new Shown(spot, fields[1], Double.parseDouble(fields[2]), Double.parseDouble(fields[3]), Double.parseDouble(fields[4]), Integer.parseInt(fields[5]), lines,
                    same ? old.since : now, same ? old.born : now, false));
            } catch (NumberFormatException e) {
                // A malformed entry is skipped.
            }
        }
        // Holograms that went play their disappear transition first.
        for (java.util.Map.Entry<String, Shown> entry : SHOWN.entrySet()) {
            Shown old = entry.getValue();
            Style style = style(old.style);
            int length = style == null ? 0 : style.timing.disappear.length();
            if (next.containsKey(entry.getKey()) || length == 0) continue;
            if (!old.leaving) next.put(entry.getKey(), new Shown(old.record, old.style, old.x, old.y, old.z, old.entity, old.lines, now, old.born, true));
            else if (now - old.since < length) next.put(entry.getKey(), old);
        }
        SHOWN.clear();
        SHOWN.putAll(next);
    }

    /** Client side: the holograms shown, by name. */
    public static java.util.Collection<Shown> shown() {
        return SHOWN.values();
    }

    /** {alpha, scale, offset} of a hologram at client time \`time\` (game time plus partial tick), from its appear or disappear transition (Q228). */
    public static float[] state(Shown shown, Style style, float time) {
        return shown.leaving ? style.timing.leaving(time - shown.since) : style.timing.appearing(time - shown.since);
    }
}
`,
  };
}

/** The world render hook per engine: calls draw(pose, buffers) once a frame with the pose at the camera. */
export function worldRenderHook(env: ProcEnv, cls: string): string {
  if (env.gen === "1.16.5") {
    return `    public static void register() {
        net.minecraftforge.common.MinecraftForge.EVENT_BUS.addListener(net.minecraftforge.eventbus.api.EventPriority.NORMAL, false, net.minecraftforge.client.event.RenderWorldLastEvent.class, ${cls}::render);
    }

    /** After the world is drawn; its matrix stack carries the camera's rotation. */
    private static void render(net.minecraftforge.client.event.RenderWorldLastEvent event) {
        net.minecraft.client.renderer.IRenderTypeBuffer.Impl buffers = net.minecraft.client.Minecraft.getInstance().renderBuffers().bufferSource();
        draw(event.getMatrixStack(), buffers);
        buffers.endBatch();
    }`;
  }
  if (env.gen.startsWith("1.21")) {
    const register = env.loader === "fabric"
      ? "net.fabricmc.fabric.api.client.rendering.v1.WorldRenderEvents.AFTER_ENTITIES.register(context -> render());"
      : `net.neoforged.neoforge.common.NeoForge.EVENT_BUS.addListener(net.neoforged.neoforge.client.event.RenderLevelStageEvent.class, event -> {
            if (event.getStage() == net.neoforged.neoforge.client.event.RenderLevelStageEvent.Stage.AFTER_ENTITIES) render();
        });`;
    return `    public static void register() {
        ${register}
    }

    /** After the entities are drawn: the pose starts at the camera (its rotation is in the model-view matrix). */
    private static void render() {
        net.minecraft.client.renderer.MultiBufferSource.BufferSource buffers = net.minecraft.client.Minecraft.getInstance().renderBuffers().bufferSource();
        draw(new com.mojang.blaze3d.vertex.PoseStack(), buffers);
        buffers.endBatch();
    }`;
  }
  const register = env.loader === "fabric"
    ? "net.fabricmc.fabric.api.client.rendering.v1.level.LevelRenderEvents.COLLECT_SUBMITS.register(context -> draw(context.poseStack(), context.submitNodeCollector()));"
    : "net.neoforged.neoforge.common.NeoForge.EVENT_BUS.addListener(net.neoforged.neoforge.client.event.SubmitCustomGeometryEvent.class, event -> draw(event.getPoseStack(), event.getSubmitNodeCollector()));";
  return `    /** With the level's other geometry: the pose starts at the camera (its rotation is in the model-view matrix). */
    public static void register() {
        ${register}
    }`;
}

/** Item drawing per generation: the item's model as in an inventory slot, \`size\` pixels square, centred at 0, 0. */
function itemMethod(env: ProcEnv): string {
  const R = renderNames(env);
  const head = `    private static void item(${R.Pose} pose, ${R.Buffers} buffers, String id, float size) {
        ${env.gen === "1.16.5" ? "net.minecraft.item.ItemStack" : "net.minecraft.world.item.ItemStack"} stack = ITEMS.computeIfAbsent(id, ${cls(env)}::stack);
        if (stack.isEmpty()) return;
        pose.pushPose();`;
  if (env.gen === "1.16.5") {
    return `${head}
        // The pose is mirrored on this version: a half turn shows the item's front.
        pose.scale(size, -size, -size);
        net.minecraft.client.Minecraft.getInstance().getItemRenderer().renderStatic(stack, net.minecraft.client.renderer.model.ItemCameraTransforms.TransformType.GUI, FULL_BRIGHT, net.minecraft.client.renderer.texture.OverlayTexture.NO_OVERLAY, pose, buffers);
        pose.popPose();
    }

    private static net.minecraft.item.ItemStack stack(String id) {
        try {
            net.minecraft.item.Item item = net.minecraftforge.registries.ForgeRegistries.ITEMS.getValue(new net.minecraft.util.ResourceLocation(id));
            return item == null ? net.minecraft.item.ItemStack.EMPTY : new net.minecraft.item.ItemStack(item);
        } catch (RuntimeException e) {
            return net.minecraft.item.ItemStack.EMPTY;
        }
    }`;
  }
  const id = env.gen === "26.3" ? "net.minecraft.resources.Identifier.parse(id)" : "net.minecraft.resources.ResourceLocation.parse(id)";
  const draw = env.gen === "26.3"
    ? `        net.minecraft.client.renderer.item.ItemStackRenderState state = new net.minecraft.client.renderer.item.ItemStackRenderState();
        net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
        mc.getItemModelResolver().updateForTopItem(state, stack, net.minecraft.world.item.ItemDisplayContext.GUI, mc.level, null, 0);
        state.submit(pose, buffers, FULL_BRIGHT, net.minecraft.client.renderer.texture.OverlayTexture.NO_OVERLAY, 0);`
    : `        net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
        mc.getItemRenderer().renderStatic(stack, net.minecraft.world.item.ItemDisplayContext.GUI, FULL_BRIGHT, net.minecraft.client.renderer.texture.OverlayTexture.NO_OVERLAY, pose, buffers, mc.level, 0);`;
  return `${head}
        pose.scale(size, -size, size);
${draw}
        pose.popPose();
    }

    private static net.minecraft.world.item.ItemStack stack(String id) {
        try {
            return new net.minecraft.world.item.ItemStack(net.minecraft.core.registries.BuiltInRegistries.ITEM.${registryGet(env.gen)}(${id}));
        } catch (RuntimeException e) {
            return net.minecraft.world.item.ItemStack.EMPTY;
        }
    }`;
}

const cls = (env: ProcEnv) => `${env.modClass}HologramRender`;

/** The client renderer: draws every shown hologram of holograms.json, the same code for every hologram. */
export function hologramRenderSource(env: ProcEnv): JavaSource {
  const H = hologramsClass(env);
  const R = renderNames(env);
  const legacy = env.gen === "1.16.5";
  const v26 = env.gen === "26.3";
  const camera = v26 ? "mc.gameRenderer.mainCamera()" : "mc.gameRenderer.getMainCamera()";
  const cameraPos = v26 ? "camera.position()" : "camera.getPosition()";
  const rotate = (q: string) => (v26 ? `pose.rotate(${q});` : `pose.mulPose(${q});`);
  const yRotation = (angle: string) => rotate(legacy ? `net.minecraft.util.math.vector.Vector3f.YP.rotation(${angle})` : `new org.joml.Quaternionf().rotationY(${angle})`);
  const language = legacy ? "net.minecraft.util.text.LanguageMap" : "net.minecraft.locale.Language";
  return {
    path: `${env.pkg.replaceAll(".", "/")}/procedures/client/${cls(env)}.java`,
    code: `package ${env.pkg}.procedures.client;

/**
 * Generated by MCEdge: draws the holograms (Q288) in the world, every one by the same code from its data
 * (${env.modClass}Holograms.Style, assets/${env.modId}/holograms.json), in hologram pixels: its bottom middle sits
 * \`offset\` blocks over the top of its block or the head of its entity. It appears and goes with its transitions
 * (${env.modClass}Transitions: fade, scale, slide); items do not fade, they show while it is more than half visible.
 */
public final class ${cls(env)} {
    private ${cls(env)}() {}

    private static final int FULL_BRIGHT = 15728880;
    /** Blocks per hologram pixel at scale 1 (name-tag text). */
    private static final float PIXEL = ${HOLOGRAM_PIXEL_BLOCKS}F;
    /** Mirrors x so textures and text read left to right when facing the camera, as the game's name tags do in this version. */
    private static final float MIRROR = ${legacy ? "-1.0F" : "1.0F"};
    /** Depths in pixels toward the camera: icons over nothing, text over its dim background. */
    private static final float ICON_Z = 0.0F, CAPTION_Z = ${legacy ? "-0.01F" : "0.01F"};
    private static final java.util.Map<String, ${legacy ? "net.minecraft.item.ItemStack" : "net.minecraft.world.item.ItemStack"}> ITEMS = new java.util.HashMap<>();

${worldRenderHook(env, cls(env))}

    /** Draws every hologram; \`pose\` stands at the camera. */
    private static void draw(${R.Pose} pose, ${R.Buffers} buffers) {
        net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
        if (mc.level == null) return;
        ${legacy ? "net.minecraft.client.renderer.ActiveRenderInfo" : "net.minecraft.client.Camera"} camera = ${camera};
        ${legacy ? "net.minecraft.util.math.vector.Vector3d" : "net.minecraft.world.phys.Vec3"} eye = ${cameraPos};
        float partial = ${R.partial};
        long gameTime = mc.level.getGameTime();
        for (${H}.Shown shown : ${H}.shown()) {
            ${H}.Style style = ${H}.style(shown.style);
            if (style == null) continue;
            double x = shown.x + 0.5D, y = shown.y + 1.0D, z = shown.z + 0.5D;
            if (shown.entity >= 0) {
                ${legacy ? "net.minecraft.entity.Entity" : "net.minecraft.world.entity.Entity"} entity = mc.level.getEntity(shown.entity);
                if (entity == null) continue;
                ${legacy ? "net.minecraft.util.math.vector.Vector3d" : "net.minecraft.world.phys.Vec3"} at = entity.getPosition(partial);
                x = at.x();
                y = at.y() + entity.getBbHeight();
                z = at.z();
            }
            y += style.offset;
            double dx = x - eye.x(), dy = y - eye.y(), dz = z - eye.z();
            if (dx * dx + dy * dy + dz * dz > (double) style.view * style.view) continue;
            // The appear / disappear transition (Q228): alpha, size and a slide (a fraction of the hologram's height).
            float[] state = ${H}.state(shown, style, gameTime + partial);
            int alpha = Math.round(255.0F * state[0]);
            if (alpha <= 0 || state[1] <= 0.0F) continue;
            float k = PIXEL * style.scale * state[1];
            pose.pushPose();
            pose.translate(dx, dy + state[2] * style.height * PIXEL * style.scale, dz);
            if (style.facing == 0) {
                ${rotate("camera.rotation()")}
            } else {
                // Upright: its front toward the camera, or fixed at its rotation (0: read from the south).
                double angle = style.facing == 1 ? Math.atan2(-dx, -dz) : Math.toRadians(-style.rotation);
                ${yRotation(`(float) (angle${legacy ? " + Math.PI" : ""})`)}
            }
            // Hologram pixels from here: x right, y down, the bottom middle at the anchor.
            pose.scale(MIRROR * k, -k, k);
            pose.translate(0.0F, -style.height, 0.0F);
            for (int i = 0; i < style.lines.size(); i++) {
                ${H}.Line line = style.lines.get(i);
                String override = shown.lines.get(i);
                if (override != null || line.kind.equals("text")) {
                    String text = override != null ? translated(override, override) : translated(line.key, line.text);
                    if (!text.isEmpty() && alpha > 12) text(pose, buffers, text, style.font, 0.0F, line.top + 1.0F, 1.0F, alpha << 24 | style.color, style.shadow, style.background ? Math.round(0x40 * alpha / 255.0F) << 24 : 0, FULL_BRIGHT);
                } else if (line.kind.equals("icon") && !line.texture.isEmpty()) {
                    float[] v = line.frames.v(line.frames.once() ? gameTime - shown.born : gameTime);
                    float half = line.height / 2.0F;
                    quad(pose, buffers, line.texture, -half, line.top, half, line.top + line.height, ICON_Z, 0.0F, v[0], 1.0F, v[1], alpha);
                } else if (line.kind.equals("item") && alpha > 127) {
                    pose.pushPose();
                    pose.translate(0.0F, line.top + line.height / 2.0F, 0.0F);
                    item(pose, buffers, line.item, line.height);
                    pose.popPose();
                }
            }
            pose.popPose();
        }
    }

    /** The translation of lang key \`key\`, else \`fallback\`. */
    private static String translated(String key, String fallback) {
        ${language} language = ${language}.getInstance();
        return !key.isEmpty() && language.has(key) ? language.getOrDefault(key) : fallback;
    }

${itemMethod(env)}

${drawingMethods(env)}
}
`,
  };
}
