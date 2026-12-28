import { barColor, barDirection, barMaximum, barValue, BAR_SIZE } from "../elements/barWidget.ts";
import { blit } from "../procedures/draw.ts";
import { idExpr, jfloat, jstr, list, str } from "./java.ts";
import { BAR_PROCEDURES, buildWarning, procedureBuild, procedureCallById } from "./procedures.ts";
import { frameIndexExpr } from "./textureAnimations.ts";
import type { ElementContext, GenEnv } from "./typeModule.ts";
import type { DrawnTexture, GuiWidget } from "./types/gui.ts";

/**
 * The bar widget (Q516): a rectangle filled as far as its value reaches towards its maximum, with a colour or with the
 * part of a texture it covers (cropped, not squeezed), over an optional track. Both numbers are read every frame on the
 * client. Used by the GUI screens, the HUD overlays and the overlays above entities.
 */

const size = (value: unknown, fallback: number) => (value !== undefined && value !== "" && value !== null && Number.isFinite(Number(value)) ? Math.max(1, Math.round(Number(value))) : fallback);
export const barSize = (w: GuiWidget) => ({ width: size(w.width, BAR_SIZE.width), height: size(w.height, BAR_SIZE.height) });

/** The bar's value and maximum as Java double expressions: `call` makes a number procedure's call, without one the widget's own numbers. */
export function barNumbers(w: GuiWidget, call: (key: (typeof BAR_PROCEDURES)[number]) => string | undefined): { value: string; max: string } {
  return { value: call("valueProcedure") ?? `${barValue(w)}D`, max: call("maxProcedure") ?? `${barMaximum(w)}D` };
}

/** An overlay's bar numbers. Nothing sends an overlay a number from the server, so a procedure that needs it is left out with a warning. */
export function overlayBarNumbers(env: GenEnv, w: GuiWidget, deps: Parameters<typeof procedureCallById>[2], where: string): { value: string; max: string } {
  return barNumbers(w, (key) => {
    const id = str(w[key]);
    if (!id) return undefined;
    if (procedureBuild(env).scope.procedures.get(id)?.home !== "server") return procedureCallById(env, id, deps, where, "number");
    buildWarning(env, `${where}: a bar's procedure "${id}" has blocks that run on the server, which an overlay cannot read; keep the number in a synced variable. The bar's own number is shown`);
    return undefined;
  });
}

/** Whether one of these overlays has a bar. */
export const hasBar = (overlays: ElementContext[]) => overlays.some((o) => list<GuiWidget>(o.components).some((w) => w.kind === "bar"));

/** A number the server sent for a GUI's bar. */
export const BAR_NUMBER = `    /** A number the server sent, not a number until it arrives. */
    private static double barNumber(String text) {
        return text.isEmpty() ? Double.NaN : Double.parseDouble(text);
    }`;

/** The static method every class with a bar has; `state` keeps a smooth bar's shown part and when it was last drawn. */
export const BAR_PART = `    /** The filled part of a bar, 0 to 1. With \`state\` (shown part, time) it glides to the value in real time, whatever the frame rate. */
    private static float barPart(double value, double max, double[] state) {
        if (Double.isNaN(value) || Double.isNaN(max)) return 0.0F;
        double part = max > 0.0D ? Math.max(0.0D, Math.min(1.0D, value / max)) : 0.0D;
        if (state == null) return (float) part;
        double now = System.currentTimeMillis();
        double passed = Math.max(0.0D, now - state[1]);
        // A bar just come into view shows its value at once.
        if (state[0] < 0.0D || passed > 500.0D) state[0] = part;
        else state[0] += (part - state[0]) * (1.0D - Math.exp(-passed / 100.0D));
        if (Math.abs(part - state[0]) < 0.001D) state[0] = part;
        state[1] = now;
        return (float) state[0];
    }`;
/** A smooth bar's starting state: nothing shown yet. */
export const BAR_STATE = "new double[] {-1.0D, 0.0D}";

/** Rectangle of the filled part in a W x H bar at x, y, and where it starts in the texture; `part` is its length. */
function filled(w: GuiWidget, x: string, y: string, W: number | string, H: number | string) {
  switch (barDirection(w)) {
    case "right": return { x, y, x1: `${x} + part`, y1: `${y} + ${H}`, w: "part", h: String(H), u: "0", v: "0" };
    case "left": return { x: `${x} + ${W} - part`, y, x1: `${x} + ${W}`, y1: `${y} + ${H}`, w: "part", h: String(H), u: `${W} - part`, v: "0" };
    case "down": return { x, y, x1: `${x} + ${W}`, y1: `${y} + part`, w: String(W), h: "part", u: "0", v: "0" };
    case "up": return { x, y: `${y} + ${H} - part`, x1: `${x} + ${W}`, y1: `${y} + ${H}`, w: String(W), h: "part", u: "0", v: `${H} - part` };
  }
}
const across = (w: GuiWidget) => barDirection(w) === "right" || barDirection(w) === "left";

export interface BarDraw {
  numbers: { value: string; max: string };
  /** Java double[] of a smooth bar. */
  state: string;
  /** Track colour (labelBackground; in the world its texture), none without one. */
  track?: string;
  texture?: DrawnTexture;
}

/** Statement drawing the bar at x, y in GUI pixels (`g`: GUI graphics, 1.16.5: the MatrixStack). `bind` (1.16.5) binds a texture id. */
export function barDraw(env: GenEnv, w: GuiWidget, x: string, y: string, { numbers, state, track, texture }: BarDraw, bind: (id: string) => string): string {
  const legacy = env.mc === "1.16.5";
  const { width: W, height: H } = barSize(w);
  const fill = (a: string, b: string, c: string, d: string, color: string) => `${legacy ? "net.minecraft.client.gui.AbstractGui.fill(g, " : "g.fill("}${a}, ${b}, ${c}, ${d}, ${color});`;
  const r = filled(w, x, y, W, H);
  let draw = fill(r.x, r.y, r.x1, r.y1, `0xFF${barColor(w).slice(1).toUpperCase()}`);
  if (texture) {
    const id = idExpr(env, `${env.modId}:textures/${texture.path}.png`);
    // The sheet is scaled so one frame is as big as the bar; the filled part shows its own piece of it.
    const sheet: [number, number] = [W, Math.round(H * texture.th / texture.fh)];
    const u = `(float) (${r.u})`, v = `(float) (${texture.animation ? `${frameIndexExpr(env, texture.animation, "System.currentTimeMillis()")} * ${H} + ` : ""}${r.v})`;
    draw = legacy ? `${bind(id)}\n                net.minecraft.client.gui.AbstractGui.blit(g, ${r.x}, ${r.y}, ${u}, ${v}, ${r.w}, ${r.h}, ${sheet.join(", ")});`
      : blit(env.mc, { texture: id, x: r.x, y: r.y, u, v, width: r.w, height: r.h, sheet });
  }
  return `{
            int part = Math.round(${across(w) ? W : H} * barPart(${numbers.value}, ${numbers.max}, ${w.smooth === true ? state : "null"}));
            ${track ? `${fill(x, y, `${x} + ${W}`, `${y} + ${H}`, track)}\n            ` : ""}if (part > 0) {
                ${draw}
            }
        }`;
}

/** The bar in the world (overlays above entities), canvas pixels: `quad` draws a texture over a rectangle at a depth. */
export function barQuads(env: GenEnv, w: GuiWidget, x: number, y: number, z: () => string, { numbers, state, track, texture }: BarDraw, fillTexture: string): string {
  const { width: W, height: H } = barSize(w);
  const quad = (tex: string, a: string, b: string, c: string, d: string, uv: string[]) => `quad(pose, buffers, ${tex}, ${a}, ${b}, ${c}, ${d}, ${z()}, ${uv.join(", ")}, 255);`;
  const r = filled(w, jfloat(x), jfloat(y), jfloat(W), jfloat(H));
  const one = ["0.0F", "0.0F", "1.0F", "1.0F"];
  const lines: string[] = [];
  if (track) lines.push(quad(track, jfloat(x), jfloat(y), `${jfloat(x + W)}`, `${jfloat(y + H)}`, one));
  let uv = one, top = "";
  if (texture) {
    // Texture coordinates of the filled part, inside the frame shown.
    const frames = texture.th / texture.fh;
    top = `float top = ${texture.animation ? `${frameIndexExpr(env, texture.animation, "System.currentTimeMillis()")} * 1.0F` : "0.0F"};\n                `;
    const u = (px: string) => `(${px}) / ${jfloat(W)}`, v = (px: string) => `(top + (${px}) / ${jfloat(H)}) / ${jfloat(frames)}`;
    uv = [u(r.u), v(r.v), u(`${r.u} + ${across(w) ? "part" : jfloat(W)}`), v(`${r.v} + ${across(w) ? jfloat(H) : "part"}`)];
  }
  return `{
            float part = ${jfloat(across(w) ? W : H)} * barPart(${numbers.value}, ${numbers.max}, ${w.smooth === true ? state : "null"});
            ${lines.map((l) => `${l}\n            `).join("")}if (part > 0.0F) {
                ${top}${quad(texture ? jstr(`${env.modId}:textures/${texture.path}.png`) : fillTexture, r.x, r.y, r.x1, r.y1, uv)}
            }
        }`;
}
