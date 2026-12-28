import type { Element } from "../elements/model.ts";
import { BUBBLE_PIXEL_BLOCKS, OVER_HEAD, OVER_NAME } from "../elements/bubbleLayout.ts";
import { HOLOGRAM_PIXEL_BLOCKS } from "../elements/hologramLayout.ts";
import { overheadBox } from "../elements/overlayLayout.ts";
import { drawingMethods, renderNames } from "./bubbles.ts";
import { withFont } from "./fonts.ts";
import { worldRenderHook } from "./holograms.ts";
import { jfloat, jstr, list, str } from "./java.ts";
import { procedureBuild, procedureCallById } from "./procedures.ts";
import { modClassName } from "./registries.ts";
import { frameIndexExpr } from "./textureAnimations.ts";
import type { ElementContext, GenEnv, JavaSourceFile } from "./typeModule.ts";
import { barColor } from "../elements/barWidget.ts";
import { BAR_PART, BAR_STATE, barQuads, hasBar, overlayBarNumbers } from "./bars.ts";
import { drawnTexture, imageStates, labelAlign, labelBackground, stateExpression, stateTextures, textScaleOf, zOf, type GuiWidget } from "./types/gui.ts";

/**
 * Overlays above players and entities (Q355, overlayTarget "AboveEntity"): the overlay's widgets drawn in the world,
 * facing the camera, one canvas pixel as big as a name tag's font pixel at scale 1. The bottom middle of the widgets'
 * box (src/elements/overlayLayout.ts overheadBox) sits over the head, above the name tag when it shows and above a
 * status bubble when one does. Conditions and text procedures run on the client for every entity drawn, with that
 * entity as `entity` and the local player as `sourceentity`.
 */

const int = (value: unknown, fallback: number) => (Number.isFinite(Number(value)) && value !== "" && value !== undefined ? Math.round(Number(value)) : fallback);
const argb = (color: unknown) => `0xFF${(/^#[0-9a-fA-F]{6}$/.test(str(color)) ? str(color).slice(1) : "FFFFFF").toUpperCase()}`;
const num = (value: unknown, fallback: number, min: number, max: number) => {
  const n = Number(value ?? fallback);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export const isWorldOverlay = (overlay: Record<string, unknown>) => overlay.overlayTarget === "AboveEntity";

function javaNames(env: GenEnv) {
  return env.mc === "1.16.5"
    ? { Entity: "net.minecraft.entity.Entity", Living: "net.minecraft.entity.LivingEntity", Player: "net.minecraft.entity.player.PlayerEntity", Vec: "net.minecraft.util.math.vector.Vector3d", Component: "net.minecraft.util.text.ITextComponent", level: "entity.level" }
    : { Entity: "net.minecraft.world.entity.Entity", Living: "net.minecraft.world.entity.LivingEntity", Player: "net.minecraft.world.entity.player.Player", Vec: "net.minecraft.world.phys.Vec3", Component: "net.minecraft.network.chat.Component", level: "entity.level()" };
}

/** Java test that `entity` is one of the overlay's entities. */
function targetTest(env: GenEnv, overlay: ElementContext): string {
  const N = javaNames(env);
  const target = str(overlay.worldTarget) || "Players";
  if (target === "Mobs") return `entity instanceof ${N.Living} && !(entity instanceof ${N.Player})`;
  if (target === "Living") return `entity instanceof ${N.Living}`;
  if (target === "Entity") {
    const id = str(overlay.worldEntity);
    if (!id) {
      procedureBuild(env).warnings.push(`overlay/${overlay.id}: no entity is chosen; it is not drawn`);
      return "false";
    }
    const key = env.mc === "1.16.5" ? "net.minecraft.util.registry.Registry.ENTITY_TYPE.getKey(entity.getType())" : "net.minecraft.core.registries.BuiltInRegistries.ENTITY_TYPE.getKey(entity.getType())";
    return `${key}.toString().equals(${jstr(id.includes(":") ? id : `${env.modId}:${id}`)})`;
  }
  return `entity instanceof ${N.Player}`;
}

function drawMethod(env: GenEnv, overlay: ElementContext): string {
  const penv = procedureBuild(env).env;
  const R = renderNames(penv);
  const N = javaNames(env);
  const legacy = env.mc === "1.16.5";
  const id = String(overlay.id);
  const deps = { x: "entity.getX()", y: "entity.getY()", z: "entity.getZ()", world: N.level, entity: "entity", sourceentity: "viewer" };
  const lines: string[] = [];
  const box = overheadBox(overlay);
  let depth = 0;
  const z = () => `${depth++}.0F * DEPTH`;
  const texture = (path: string) => jstr(`${env.modId}:textures/${path}.png`);
  if (str(overlay.baseTexture)) lines.push(`quad(pose, buffers, ${texture(`screens/${id}`)}, ${jfloat(box.x)}, ${jfloat(box.y)}, ${jfloat(box.x + box.width)}, ${jfloat(box.y + box.height)}, ${z()}, 0.0F, 0.0F, 1.0F, 1.0F, 255);`);
  const ordered = list<GuiWidget>(overlay.components).map((w, i) => ({ w, i })).sort((a, b) => zOf(a.w) - zOf(b.w) || a.i - b.i);
  for (const { w, i } of ordered) {
    const x = int(w.x, 0), y = int(w.y, 0);
    const test = str(w.condition) ? procedureCallById(env, w.condition, deps, `overlay/${id}`, "logic") : undefined;
    const draw = (line: string) => lines.push(test ? `if (${test}) {\n            ${line}\n        }` : line);
    const at = (tex: string, u1: string, v0: string, v1: string) => `quad(pose, buffers, ${tex}, ${jfloat(x)}, ${jfloat(y)}, ${jfloat(x + int(w.width, 16))}, ${jfloat(y + int(w.height, 16))}, ${z()}, 0.0F, ${v0}, ${u1}, ${v1}, 255);`;
    if (w.kind === "label") {
      const dynamic = str(w.textProcedure) ? procedureCallById(env, w.textProcedure, deps, `overlay/${id}`) : undefined;
      if (!dynamic && !str(w.text)) continue;
      const key = jstr(`gui.${env.modId}.${id}.${str(w.name) || `label_${i}`}`);
      const component = legacy
        ? (dynamic ? `new net.minecraft.util.text.StringTextComponent(${dynamic})` : `new net.minecraft.util.text.TranslationTextComponent(${key})`)
        : `${N.Component}.${dynamic ? `literal(${dynamic})` : `translatable(${key})`}`;
      const align = { left: "0.0F", center: "0.5F", right: "1.0F" }[labelAlign(w)];
      draw(`label(pose, buffers, ${withFont(env, component, w.font)}, ${jfloat(x)}, ${jfloat(y)}, ${z()}, ${align}, ${jfloat(textScaleOf(w))}, ${argb(w.color)}, ${labelBackground(w) ?? "0"});`);
    } else if (w.kind === "image" && str(w.image)) {
      draw(at(texture(`screens/${id}_${i}`), "1.0F", "0.0F", "1.0F"));
    } else if (w.kind === "state_image") {
      const drawn = stateTextures(env.projectDir, w, id, i).drawn;
      const front = z();
      const cases = drawn.flatMap((tex, k) => {
        if (!tex) return [];
        const top = tex.still !== undefined ? `${tex.still}.0F` : tex.animation ? `${frameIndexExpr(env, tex.animation, "System.currentTimeMillis()")} * ${tex.fh}.0F` : "0.0F";
        return [`if (state == ${k}) {
                float top = ${top};
                ${at(texture(tex.path), `${tex.fw}.0F / ${tex.tw}.0F`, `top / ${tex.th}.0F`, `(top + ${tex.fh}.0F) / ${tex.th}.0F`).replace(/-?\d+\.0F \* DEPTH/, front)}
            }`];
      });
      if (!cases.length) continue;
      const expression = stateExpression(w, imageStates(w).length, (pid, returns) => procedureCallById(env, pid, deps, `overlay/${id}`, returns));
      draw(`{
            int state = ${expression};
            ${cases.join(" else ")}
        }`);
    } else if (w.kind === "bar") {
      const own = `screens/${id}_${i}`;
      draw(barQuads(env, w, x, y, z, { numbers: overlayBarNumbers(env, w, deps, `overlay/${id}`), state: `${id}${i}Bar.computeIfAbsent(entity, e -> ${BAR_STATE})`,
        ...(labelBackground(w) ? { track: texture(`${own}_track`) } : {}), ...(str(w.image) ? { texture: drawnTexture(env.projectDir, str(w.image), own) } : {}) }, texture(`${own}_fill`)));
    }
  }
  const scale = num(overlay.worldScale, 0.5, 0.05, 8);
  return `    /** ${id}: drawn over \`entity\`, \`viewer\` is the local player; the pose stands at the camera. */
    private static void ${id}(${R.Pose} pose, ${R.Buffers} buffers, ${N.Entity} entity, ${N.Player} viewer, double x, double y, double z) {
        net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
        float k = PIXEL * ${jfloat(scale)};
        pose.pushPose();
        pose.translate(x, y + lift(entity, ${overlay.worldOverBubble !== false}) + ${num(overlay.worldOffset, 0.1, -8, 16)}D, z);
        ${R.rotate}
        // Canvas pixels from here: x right, y down, the bottom middle of the widgets' box at the lift point.
        pose.scale(MIRROR * k, -k, k);
        pose.translate(${jfloat(-(box.x + box.width / 2))}, ${jfloat(-(box.y + box.height))}, 0.0F);
${lines.map((l) => `        ${l}\n`).join("")}        pose.popPose();
    }`;
}

/** The class drawing a project's overlays above entities, and its registration; nothing without one. */
export function worldOverlayOutputs(env: GenEnv, overlays: ElementContext[]): { sources: JavaSourceFile[]; clientInit: string[] } {
  if (!overlays.length) return { sources: [], clientInit: [] };
  const build = procedureBuild(env);
  const penv = build.env;
  const R = renderNames(penv);
  const N = javaNames(env);
  const legacy = env.mc === "1.16.5";
  const v26 = env.mc === "26.3";
  const pkg = `${env.project.mod.package}.client`;
  const cls = `${modClassName(env)}WorldOverlays`;
  const camera = v26 ? "mc.gameRenderer.mainCamera()" : "mc.gameRenderer.getMainCamera()";
  const distance = (o: ElementContext) => num(o.worldDistance, 16, 1, 128);
  const look = Math.max(0, ...overlays.filter((o) => o.worldLookAt === true).map(distance));
  const bubbles = `${penv.pkg}.procedures.${penv.modClass}Bubbles`;
  const clip = legacy
    ? "mc.level.clip(new net.minecraft.util.math.RayTraceContext(eye, end, net.minecraft.util.math.RayTraceContext.BlockMode.VISUAL, net.minecraft.util.math.RayTraceContext.FluidMode.NONE, viewer)).getLocation()"
    : "mc.level.clip(new net.minecraft.world.level.ClipContext(eye, end, net.minecraft.world.level.ClipContext.Block.VISUAL, net.minecraft.world.level.ClipContext.Fluid.NONE, viewer)).getLocation()";
  const draws = overlays.map((o) => {
    const deps = { x: "entity.getX()", y: "entity.getY()", z: "entity.getZ()", world: N.level, entity: "entity", sourceentity: "viewer" };
    const condition = str(o.displayCondition) ? procedureCallById(env, o.displayCondition, deps, `overlay/${o.id}`, "logic") : undefined;
    const tests = [`distance <= ${distance(o) ** 2}D`, targetTest(env, o), ...(o.worldShowSelf === true ? [] : ["entity != viewer"]), ...(o.worldLookAt === true ? ["entity == looked"] : []), ...(condition ? [condition] : [])];
    return `            if (${tests.map((t) => (/&&|\|\|/.test(t) && !t.startsWith("(") ? `(${t})` : t)).join(" && ")}) ${o.id}(pose, buffers, entity, viewer, x, y, z);`;
  });
  const smoothBars = overlays.flatMap((o) => list<GuiWidget>(o.components).flatMap((w, i) => (w.kind === "bar" && w.smooth === true ? [`${o.id}${i}Bar`] : [])));
  const font = legacy ? "net.minecraft.client.gui.FontRenderer" : "net.minecraft.client.gui.Font";
  const drawText = legacy ? "font.drawInBatch(text, 0.0F, 0.0F, color, false, pose.last().pose(), buffers, false, background, FULL_BRIGHT);"
    : v26 ? `buffers.submitText(pose, 0.0F, 0.0F, text.getVisualOrderText(), false, ${font}.DisplayMode.NORMAL, FULL_BRIGHT, color, background, 0);`
      : env.mc === "1.21.1" ? `backdrop(pose, buffers, 0.0F, font.width(text), background, FULL_BRIGHT);
        font.drawInBatch(text, 0.0F, 0.0F, color, false, pose.last().pose(), buffers, ${font}.DisplayMode.NORMAL, 0, FULL_BRIGHT);`
      : `font.drawInBatch(text, 0.0F, 0.0F, color, false, pose.last().pose(), buffers, ${font}.DisplayMode.NORMAL, background, FULL_BRIGHT);`;
  const code = `package ${pkg};

/** Generated by MCEdge: overlays drawn above players and entities (Q355), facing the camera; client only. */
public final class ${cls} {
    private ${cls}() {}

    private static final int FULL_BRIGHT = 15728880;
    /** Blocks per canvas pixel at scale 1 (a name tag's font pixel). */
    private static final float PIXEL = ${HOLOGRAM_PIXEL_BLOCKS}F;
    private static final double OVER_NAME = ${OVER_NAME}D, OVER_HEAD = ${OVER_HEAD}D;
    /** Mirrors x so textures and text read left to right, as the game's name tags do in this version. */
    private static final float MIRROR = ${legacy ? "-1.0F" : "1.0F"};
    /** Canvas pixels between two layers, toward the camera. */
    private static final float DEPTH = ${legacy ? "-0.05F" : "0.05F"}, CAPTION_Z = 0.0F;

${worldRenderHook(penv, cls)}

    /** Draws every overlay over every entity it is for; \`pose\` stands at the camera. */
    private static void draw(${R.Pose} pose, ${R.Buffers} buffers) {
        net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
        ${N.Player} viewer = mc.player;
        if (mc.level == null || viewer == null) return;
        ${legacy ? "net.minecraft.client.renderer.ActiveRenderInfo" : "net.minecraft.client.Camera"} camera = ${camera};
        ${N.Vec} eye = ${v26 ? "camera.position()" : "camera.getPosition()"};
        float partial = ${R.partial};
${look ? "        " + N.Entity + " looked = lookedAt(viewer, partial);\n" : ""}        for (${N.Entity} entity : mc.level.entitiesForRendering()) {
            if (entity.isInvisible() || entity.isDiscrete() || entity == mc.getCameraEntity() && !camera.isDetached()) continue;
            ${N.Vec} at = entity.getPosition(partial);
            double x = at.x() - eye.x(), y = at.y() - eye.y(), z = at.z() - eye.z();
            double distance = x * x + y * y + z * z;
${draws.join("\n")}
        }
    }

    /** Blocks from the entity's feet to where an overlay may start: over the name tag, and over a status bubble. */
    private static double lift(${N.Entity} entity, boolean overBubble) {
        boolean name = entity instanceof ${N.Player} ? ${v26 ? "!net.minecraft.client.Minecraft.getInstance().gui.hud.isHidden()" : "net.minecraft.client.Minecraft.renderNames()"} && entity != net.minecraft.client.Minecraft.getInstance().getCameraEntity() : entity.hasCustomName() && entity.isCustomNameVisible();
        double lift = entity.getBbHeight() + (name ? OVER_NAME : OVER_HEAD);
${build.bubbles ? `        ${bubbles}.Shown bubble = overBubble ? ${bubbles}.shown(entity.getId()) : null;
        ${bubbles}.Style style = bubble == null ? null : ${bubbles}.style(bubble.style);
        if (style != null) lift += style.offset + (style.height * ${BUBBLE_PIXEL_BLOCKS}D + (bubble.text.isEmpty() ? 0.0D : 0.25D * style.captionScale)) * style.scale + OVER_HEAD;
` : ""}        return lift;
    }
${look ? `
    /** The entity the player looks at, up to ${look} blocks away and not behind blocks. */
    private static ${N.Entity} lookedAt(${N.Player} viewer, float partial) {
        net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
        ${N.Vec} eye = viewer.getEyePosition(partial);
        ${N.Vec} end = eye.add(viewer.getViewVector(partial).scale(${look}D));
        end = ${clip};
        ${N.Entity} found = null;
        double nearest = eye.distanceToSqr(end);
        for (${N.Entity} entity : mc.level.entitiesForRendering()) {
            if (entity == viewer || entity.isSpectator()) continue;
            ${N.Vec} hit = entity.getBoundingBox().inflate(0.2D).clip(eye, end).orElse(null);
            if (hit == null || eye.distanceToSqr(hit) > nearest) continue;
            nearest = eye.distanceToSqr(hit);
            found = entity;
        }
        return found;
    }
` : ""}
${overlays.map((o) => drawMethod(env, o)).join("\n\n")}
${hasBar(overlays) ? `
${smoothBars.map((name) => `    /** Smooth bar: the part shown over each entity and when. */
    private static final java.util.Map<${N.Entity}, double[]> ${name} = new java.util.WeakHashMap<>();
`).join("")}
${BAR_PART}
` : ""}
    /** A label with its top at y; \`align\` 0 starts at x, 0.5 is centred on it, 1 ends there. */
    private static void label(${R.Pose} pose, ${R.Buffers} buffers, ${N.Component} text, float x, float y, float z, float align, float size, int color, int background) {
        ${font} font = net.minecraft.client.Minecraft.getInstance().font;
        pose.pushPose();
        pose.translate(x - font.width(text) * align * size, y, z);
        pose.scale(size, size, 1.0F);
        ${drawText}
        pose.popPose();
    }

${drawingMethods(penv)}
}
`;
  return { sources: [{ path: `${pkg.replaceAll(".", "/")}/${cls}.java`, code }], clientInit: [`${pkg}.${cls}.register();`] };
}

/** The one-pixel textures of a bar's colours, its track and (without an image) its fill. */
export function worldBarColors(w: GuiWidget, overlay: string, index: number): { from: string; to: string; fill: [number, number, number, number] }[] {
  const hex = (color: string, at: number) => parseInt(color.slice(at, at + 2), 16);
  const track = labelBackground(w), color = barColor(w);
  return [
    ...(track ? [{ from: "", to: `screens/${overlay}_${index}_track`, fill: [hex(track, 4), hex(track, 6), hex(track, 8), hex(track, 2)] as [number, number, number, number] }] : []),
    ...(str(w.image) ? [] : [{ from: "", to: `screens/${overlay}_${index}_fill`, fill: [hex(color, 1), hex(color, 3), hex(color, 5), 255] as [number, number, number, number] }]),
  ];
}

/** Warns about what an overlay above entities cannot have. */
export function checkWorldOverlay(env: GenEnv, overlay: Element): void {
  if (!isWorldOverlay(overlay as unknown as Record<string, unknown>)) return;
  for (const w of list<GuiWidget>(overlay.components)) {
    if (w.kind === "state_image" && w.restartAnimation === true) procedureBuild(env).warnings.push(`overlay/${overlay.id}: a state image above an entity plays on the game clock, not from when its state began`);
  }
}
