import type { Element } from "../elements/model.ts";
import { idExpr, jfloat, pascal, qualify, str } from "./java.ts";
import { hasSkyTextures } from "./dimensionSkybox.ts";
import type { GenEnv, JavaSourceFile } from "./typeModule.ts";

/**
 * Sky, clouds and fog of a dimension on 1.16.5 and 1.21.5 (Q309), where they are client dimension effects: a
 * DimensionRenderInfo / DimensionSpecialEffects subclass registered under the dimension's id, which its dimension type
 * names as its effects. The sky kind and the clouds always come from the element; fog color, thick fog and the
 * sunrise come from the element with custom effects, else from the copied vanilla dimension. 26.x describes all of
 * this in the dimension type (dimension.ts). Custom skybox, sun and moon textures: dimensionSkybox.ts.
 */

const effectsClass = (dim: Element) => `${pascal(String(dim.id))}DimensionEffects`;

/** Effects id the dimension type names: the dimension's own on 1.16.5 and 1.21.5, a vanilla one on 26.x. */
export function effectsId(env: GenEnv, dim: Element): string {
  return env.mc === "26.3" ? "" : qualify(env, String(dim.id));
}

/** Effects classes and their client registrations (1.16.5 and 1.21.5). */
export function skyRuntime(env: GenEnv, dims: Element[]): { sources: JavaSourceFile[]; clientInit: string[] } {
  if (env.mc === "26.3" || !dims.length) return { sources: [], clientInit: [] };
  const pkg = env.project.mod.package;
  const owner = (dim: Element) => `${pkg}.client.${effectsClass(dim)}`;
  const clientInit = dims.map((dim) => {
    const id = idExpr(env, effectsId(env, dim));
    if (env.mc === "1.16.5") return `${owner(dim)}.register();`;
    if (env.loader === "fabric") return `net.fabricmc.fabric.api.client.rendering.v1.DimensionRenderingRegistry.registerDimensionEffects(${id}, new ${owner(dim)}());`;
    return `modBus.addListener(net.neoforged.neoforge.client.event.RegisterDimensionSpecialEffectsEvent.class, event -> event.register(${id}, new ${owner(dim)}()));`;
  });
  return { sources: dims.map((dim) => effectsSource(env, dim)), clientInit };
}

function effectsSource(env: GenEnv, dim: Element): JavaSourceFile {
  const legacy = env.mc === "1.16.5";
  const pkg = env.project.mod.package;
  const cls = effectsClass(dim);
  const base = legacy ? "net.minecraft.client.world.DimensionRenderInfo" : "net.minecraft.client.renderer.DimensionSpecialEffects";
  const Vec = legacy ? "net.minecraft.util.math.vector.Vector3d" : "net.minecraft.world.phys.Vec3";
  const custom = dim.useCustomEffects === true;
  const copied = custom ? "overworld" : str(dim.defaultEffects) || "overworld";
  const vanilla = legacy
    ? { overworld: "Overworld", the_nether: "Nether", the_end: "End" }[copied] ?? "Overworld"
    : { overworld: "OverworldEffects", the_nether: "NetherEffects", the_end: "EndEffects" }[copied] ?? "OverworldEffects";
  const old = env.mc === "1.21.1";
  const normal = legacy || old ? "NORMAL" : "OVERWORLD";
  const sky = { NORMAL: normal, NONE: "NONE", END: "END" }[str(dim.skyType)] ?? normal;
  const skyType = legacy ? `${base}.FogType.${sky}` : `${base}.SkyType.${sky}`;
  const clouds = dim.hasClouds === true ? jfloat(dim.cloudHeight) : "Float.NaN";
  const hex = str(dim.airColor).replace("#", "").slice(-6);
  const rgb = /^[0-9a-fA-F]{6}$/.test(hex) ? [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) : undefined;
  const fog = custom
    ? `        ${Vec} fog = ${rgb ? `new ${Vec}(${rgb.map((c) => `${Math.round(c * 1e4) / 1e4}D`).join(", ")})` : "color"};
        return ${dim.sunHeightAffectsFog === true ? "fog.multiply(brightness * 0.94F + 0.06F, brightness * 0.94F + 0.06F, brightness * 0.91F + 0.09F)" : "fog"};`
    : "        return VANILLA.getBrightnessDependentFogColor(color, brightness);";
  const foggy = custom ? String(dim.hasFog === true) : "VANILLA.isFoggyAt(x, z)";
  const sunrise = legacy || old
    ? `    @Override
    public float[] getSunriseColor(float time, float partialTicks) {
        return VANILLA.getSunriseColor(time, partialTicks);
    }`
    : `    @Override
    public boolean isSunriseOrSunset(float time) {
        return VANILLA.isSunriseOrSunset(time);
    }

    @Override
    public int getSunriseOrSunsetColor(float time) {
        return VANILLA.getSunriseOrSunsetColor(time);
    }`;
  const skies = hasSkyTextures(env, dim);
  const renderSky = skies && !legacy && env.loader !== "fabric" ? `
    @Override
    public boolean renderSky(net.minecraft.client.multiplayer.ClientLevel level, int ticks, float partialTick, org.joml.Matrix4f modelView, net.minecraft.client.Camera camera, org.joml.Matrix4f projection, ${old ? "boolean foggy, " : ""}Runnable setupFog) {
        return ${pkg}.client.DimensionSkies.render(level, partialTick, ${old ? "modelView, camera, projection, foggy, " : ""}setupFog);
    }
` : "";
  const register = legacy ? `
    /** Puts these effects in the game's table under the id the dimension type names (1.16.5 has no event for it). */
    public static void register() {
        it.unimi.dsi.fastutil.objects.Object2ObjectMap<net.minecraft.util.ResourceLocation, ${base}> effects = net.minecraftforge.fml.common.ObfuscationReflectionHelper.getPrivateValue(${base}.class, null, "field_239208_a_");
        effects.put(${idExpr(env, effectsId(env, dim))}, new ${cls}());
    }
` : "";
  const code = `package ${pkg}.client;

/** Generated by MCEdge. Sky, clouds and fog of dimension ${dim.id}. */
public final class ${cls} extends ${base} {
    /** The vanilla effects this dimension copies what it does not set itself from. */
    private static final ${base} VANILLA = new ${base}.${vanilla}();

    public ${cls}() {
        super(${clouds}, VANILLA.hasGround(), ${skyType}, VANILLA.forceBrightLightmap(), VANILLA.constantAmbientLight());${legacy && skies ? `
        setSkyRenderHandler(${pkg}.client.DimensionSkies::render);` : ""}
    }
${renderSky}${register}
    @Override
    public ${Vec} getBrightnessDependentFogColor(${Vec} color, float brightness) {
${fog}
    }

    @Override
    public boolean isFoggyAt(int x, int z) {
        return ${foggy};
    }

${sunrise}
}
`;
  return { path: `${pkg.replaceAll(".", "/")}/client/${cls}.java`, code };
}
