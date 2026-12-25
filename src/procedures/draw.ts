import type { Gen } from "./javaNames.ts";

/** Area of a texture drawn on the screen; every value is a Java expression. `region` is its size in the texture, when it is stretched. */
export interface Blit {
  graphics?: string;
  texture: string;
  x: string | number;
  y: string | number;
  u?: string;
  v?: string;
  width: string | number;
  height: string | number;
  region?: [string | number, string | number];
  sheet: [string | number, string | number];
  /** ARGB int the texture is multiplied with. */
  color?: string;
}

/**
 * Statement drawing a texture on GuiGraphics (1.21.1 and later). Since 1.21.2 the pipeline blends and takes a colour;
 * on 1.21.1 blending is render state and the colour is the shader colour.
 */
export function blit(gen: Gen, { graphics = "g", texture, x, y, u = "0.0F", v = "0.0F", width, height, region, sheet, color }: Blit): string {
  const [uw, vh] = region ?? [width, height];
  if (gen === "1.21.1") {
    const draw = `com.mojang.blaze3d.systems.RenderSystem.enableBlend(); ${graphics}.blit(${texture}, ${x}, ${y}, ${width}, ${height}, ${u}, ${v}, ${uw}, ${vh}, ${sheet[0]}, ${sheet[1]});`;
    if (!color) return `{ ${draw} }`;
    const part = (shift: number) => `((${color}) >> ${shift} & 255) / 255.0F`;
    return `{ ${graphics}.setColor(${part(16)}, ${part(8)}, ${part(0)}, ${part(24)}); ${draw} ${graphics}.setColor(1.0F, 1.0F, 1.0F, 1.0F); }`;
  }
  const pipeline = gen === "26.3" ? "net.minecraft.client.renderer.RenderPipelines.GUI_TEXTURED" : "net.minecraft.client.renderer.RenderType::guiTextured";
  return `${graphics}.blit(${pipeline}, ${texture}, ${x}, ${y}, ${u}, ${v}, ${width}, ${height}, ${region ? `${uw}, ${vh}, ` : ""}${sheet[0]}, ${sheet[1]}${color ? `, ${color}` : ""});`;
}
