import texts from "../../config/hologram-sign.json" with { type: "json" };
import type { Element } from "../elements/model.ts";
import { HOLOGRAM_PIXEL_BLOCKS } from "../elements/hologramLayout.ts";
import type { ProcEnv, Segment } from "../procedures/compile.ts";
import type { JavaSource } from "../procedures/runtime.ts";
import { displayRows } from "./blockDisplay.ts";
import { typeExpr } from "./blockInventory.ts";
import { drawingMethods, renderNames } from "./bubbles.ts";
import { fontStyleJava } from "./fonts.ts";
import { jfloat, jstr, str } from "./java.ts";
import { procedureBuild } from "./procedures.ts";
import type { GenEnv } from "./typeModule.ts";

/**
 * Hologram signs (Q373): a plain block with floating text that players edit in the world. The block entity holds the
 * text, color, size, height and facing (<Mod>HologramSigns.Sign) and sends them to watching clients. A right click asks
 * the client to open the editing screen; its packet is checked on the server (building allowed, in reach, the block is
 * a hologram sign) and clamped. One block entity renderer draws every sign the way holograms are drawn.
 */

const FACINGS = ["Billboard", "Vertical", "Fixed"];
export const LINE_LENGTH = 60;
const MAX_LINES = 6;

/** Whether the block is an editable hologram sign. */
export const isHologramSign = (block: Record<string, unknown>) =>
  block.hologramSign === true && (block.blockBase ?? "") === "" && Number(block.renderType) !== 4 && displayRows(block).length === 0;

/** Warns about a sign option that cannot be used. */
export function checkHologramSign(env: GenEnv, block: Element): void {
  if (block.hologramSign === true && !isHologramSign(block)) {
    procedureBuild(env).warnings.push(`block/${block.id}: a hologram sign is a plain block without a Java model or display slots; its text is left out`);
  }
}

const signBlocks = (env: GenEnv) => (env.generated.block ?? []).filter(isHologramSign);
export const usesHologramSigns = (env: GenEnv) => signBlocks(env).length > 0;

export const signsClass = (env: { pkg: string; modClass: string }) => `${env.pkg}.procedures.${env.modClass}HologramSigns`;
const screenClass = (env: ProcEnv) => `${env.pkg}.procedures.client.${env.modClass}HologramSignScreen`;
const rendererClass = (env: ProcEnv) => `${env.pkg}.procedures.client.${env.modClass}HologramSignRenderer`;

/** en_us texts of the editing screen. */
export const signLang = (env: GenEnv): Record<string, string> => Object.fromEntries(Object.entries(texts).map(([key, text]) => [`hologram_sign.${env.modId}.${key}`, text]));

const POS = [{ name: "x", type: "number" as const }, { name: "y", type: "number" as const }, { name: "z", type: "number" as const }];
export const signSegments = (env: ProcEnv): Segment[] => [
  { name: "HologramSignOpen", path: "hologram_sign_open", direction: "toClient", fields: POS, method: "open", owner: screenClass(env) },
  { name: "HologramSignEdit", path: "hologram_sign_edit", direction: "toServer", sender: true, method: "edit", owner: signsClass(env),
    fields: [...POS, { name: "text", type: "text" }, { name: "color", type: "number" }, { name: "rainbow", type: "logic" }, { name: "background", type: "logic" }, { name: "scale", type: "number" }, { name: "height", type: "number" }, { name: "facing", type: "number" }] },
];

const lineCount = (block: Record<string, unknown>) => Math.min(MAX_LINES, Math.max(1, Math.round(Number(block.hologramLines ?? 4)) || 1));
const colorOf = (value: unknown) => (/^#[0-9a-fA-F]{6}$/.test(String(value ?? "")) ? parseInt(String(value).slice(1), 16) : 0xffffff);

/** The block entity's sign: the interface it implements, its member and its saving. */
export function signEntity(env: GenEnv, block: Record<string, unknown>): { interface: string; member: string; load: string; save: string } | undefined {
  if (!isHologramSign(block)) return undefined;
  const cls = signsClass(procedureBuild(env).env);
  const num = (key: string, fallback: number, min: number, max: number) => {
    const n = Number(block[key] ?? fallback);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const start = `new ${cls}.Sign(${lineCount(block)}, ${jstr(str(block.hologramText))}, ${colorOf(block.hologramColor)}, ${block.hologramRainbow === true}, ${block.hologramBackground !== false}, ${jfloat(num("hologramScale", 1, 0.25, 8))}, ${jfloat(num("hologramHeight", 0.5, -2, 8))}, ${Math.max(0, FACINGS.indexOf(str(block.hologramFacing)))})`;
  return {
    interface: `${cls}.Holder`,
    member: `
    private final ${cls}.Sign hologramSign = ${start};

    @Override
    public ${cls}.Sign hologramSign() {
        return this.hologramSign;
    }
${env.mc === "1.16.5" ? `
    /** The text floats outside the block. */
    @Override
    public net.minecraft.util.math.AxisAlignedBB getRenderBoundingBox() {
        return new net.minecraft.util.math.AxisAlignedBB(this.worldPosition).inflate(12.0D);
    }
` : ""}`,
    load: env.mc === "1.16.5" ? `\n        if (tag.contains("hologram")) this.hologramSign.load(tag.getCompound("hologram"));`
      : env.mc === "26.3" ? `\n        input.read("hologram", net.minecraft.nbt.CompoundTag.CODEC).ifPresent(this.hologramSign::load);`
        : env.mc === "1.21.1" ? `\n        if (tag.contains("hologram")) this.hologramSign.load(tag.getCompound("hologram"));`
          : `\n        tag.getCompound("hologram").ifPresent(this.hologramSign::load);`,
    save: env.mc === "26.3" ? `\n        output.store("hologram", net.minecraft.nbt.CompoundTag.CODEC, this.hologramSign.save());` : `\n        tag.put("hologram", this.hologramSign.save());`,
  };
}

/** Statement of the block's right-click (server side) asking the player's client to open the editing screen. */
export function signOpen(env: GenEnv, block: Element): string {
  if (!isHologramSign(block)) return "";
  const penv = procedureBuild(env).env;
  return `${signsClass(penv)}.open(entity, pos);`;
}

function names(env: ProcEnv) {
  const legacy = env.gen === "1.16.5";
  return legacy
    ? { Level: "net.minecraft.world.World", Player: "net.minecraft.entity.player.PlayerEntity", ServerPlayer: "net.minecraft.entity.player.ServerPlayerEntity", Pos: "net.minecraft.util.math.BlockPos", Tag: "net.minecraft.nbt.CompoundNBT", BE: "net.minecraft.tileentity.TileEntity", State: "net.minecraft.block.BlockState" }
    : { Level: "net.minecraft.world.level.Level", Player: "net.minecraft.world.entity.player.Player", ServerPlayer: "net.minecraft.server.level.ServerPlayer", Pos: "net.minecraft.core.BlockPos", Tag: "net.minecraft.nbt.CompoundTag", BE: "net.minecraft.world.level.block.entity.BlockEntity", State: "net.minecraft.world.level.block.state.BlockState" };
}

/** The data of a sign and its server side. */
export function hologramSignsSource(env: ProcEnv): JavaSource {
  const N = names(env);
  const legacy = env.gen === "1.16.5";
  const cls = `${env.modClass}HologramSigns`;
  const network = `${env.pkg}.procedures.${env.modClass}Network`;
  const get = (type: "String" | "Int" | "Boolean" | "Float", key: string, old: string) => (legacy || env.gen === "1.21.1" ? `tag.contains("${key}") ? tag.get${type}("${key}") : ${old}` : `tag.get${type}Or("${key}", ${old})`);
  return {
    path: `${env.pkg.replaceAll(".", "/")}/procedures/${cls}.java`,
    code: `package ${env.pkg}.procedures;

/** Generated by MCEdge: hologram signs (Q373), floating text players edit; every block entity of one holds a Sign. */
public final class ${cls} {
    private ${cls}() {}

    /** A block entity with a sign. */
    public interface Holder {
        Sign hologramSign();
    }

    /** What a sign shows. */
    public static final class Sign {
        public final int lines;
        /** Lines parted by "\\n". */
        public String text;
        public int color;
        public boolean rainbow, background;
        /** Size, and blocks of the bottom over the block's top. */
        public float scale, height;
        /** 0 faces the camera, 1 upright toward the camera, 2 as the block faces. */
        public int facing;

        public Sign(int lines, String text, int color, boolean rainbow, boolean background, float scale, float height, int facing) {
            this.lines = lines;
            set(text.replace("\\\\n", "\\n"), color, rainbow, background, scale, height, facing);
        }

        /** Takes the values, kept within what a sign may show. */
        public void set(String text, double color, boolean rainbow, boolean background, double scale, double height, double facing) {
            StringBuilder clean = new StringBuilder();
            String[] rows = text.replace("\\r", "").replace("\\u00a7", "").split("\\n", -1);
            for (int i = 0; i < rows.length && i < this.lines; i++) {
                if (i > 0) clean.append('\\n');
                clean.append(rows[i].length() > ${LINE_LENGTH} ? rows[i].substring(0, ${LINE_LENGTH}) : rows[i]);
            }
            this.text = clean.toString();
            this.color = (int) color & 0xFFFFFF;
            this.rainbow = rainbow;
            this.background = background;
            this.scale = (float) clamp(scale, 0.25, 8.0);
            this.height = (float) clamp(height, -2.0, 8.0);
            this.facing = (int) clamp(facing, 0, 2);
        }

        private static double clamp(double value, double min, double max) {
            return value >= min ? Math.min(value, max) : min;
        }

        public ${N.Tag} save() {
            ${N.Tag} tag = new ${N.Tag}();
            tag.putString("text", this.text);
            tag.putInt("color", this.color);
            tag.putBoolean("rainbow", this.rainbow);
            tag.putBoolean("background", this.background);
            tag.putFloat("scale", this.scale);
            tag.putFloat("height", this.height);
            tag.putInt("facing", this.facing);
            return tag;
        }

        public void load(${N.Tag} tag) {
            set(${get("String", "text", "this.text")}, ${get("Int", "color", "this.color")}, ${get("Boolean", "rainbow", "this.rainbow")}, ${get("Boolean", "background", "this.background")},
                ${get("Float", "scale", "this.scale")}, ${get("Float", "height", "this.height")}, ${get("Int", "facing", "this.facing")});
        }
    }

    /** The player's client opens the editing screen, if they may build there. */
    public static void open(${N.Player} player, ${N.Pos} pos) {
        if (player instanceof ${N.ServerPlayer} && mayEdit(${legacy ? "player.level" : "player.level()"}, player, pos)) ${network}.toPlayer(player, new ${network}.HologramSignOpen(pos.getX(), pos.getY(), pos.getZ()));
    }

    private static boolean mayEdit(${N.Level} level, ${N.Player} player, ${N.Pos} pos) {
        return player.mayBuild() && level.isLoaded(pos) && level.mayInteract(player, pos) && player.distanceToSqr(pos.getX() + 0.5D, pos.getY() + 0.5D, pos.getZ() + 0.5D) <= 64.0D
            && level.getBlockEntity(pos) instanceof Holder;
    }

    /** An edit a player sent from the screen; false when they may not edit that sign. */
    public static boolean edit(${N.Level} level, ${N.Player} player, double x, double y, double z, String text, double color, boolean rainbow, boolean background, double scale, double height, double facing) {
        ${N.Pos} pos = new ${N.Pos}((int) x, (int) y, (int) z);
        if (!mayEdit(level, player, pos)) return false;
        ${N.BE} entity = level.getBlockEntity(pos);
        ((Holder) entity).hologramSign().set(text, color, rainbow, background, scale, height, facing);
        entity.setChanged();
        ${N.State} state = level.getBlockState(pos);
        level.sendBlockUpdated(pos, state, state, 2);
        return true;
    }
}
`,
  };
}

/** The client's editing screen: vanilla widgets only. */
export function hologramSignScreenSource(env: ProcEnv): JavaSource {
  const N = names(env);
  const legacy = env.gen === "1.16.5";
  const cls = `${env.modClass}HologramSignScreen`;
  const Signs = signsClass(env);
  const network = `${env.pkg}.procedures.${env.modClass}Network`;
  const Component = legacy ? "net.minecraft.util.text.ITextComponent" : "net.minecraft.network.chat.Component";
  const Text = legacy ? "net.minecraft.client.gui.widget.TextFieldWidget" : "net.minecraft.client.gui.components.EditBox";
  const Button = legacy ? "net.minecraft.client.gui.widget.button.Button" : "net.minecraft.client.gui.components.Button";
  const literal = (t: string) => (legacy ? `new net.minecraft.util.text.StringTextComponent(${t})` : `${Component}.literal(${t})`);
  const translated = (key: string) => (legacy ? `new net.minecraft.util.text.TranslationTextComponent(${key})` : `${Component}.translatable(${key})`);
  const button = (x: string, y: string, w: string, label: string, press: string) => legacy
    ? `this.addButton(new ${Button}(${x}, ${y}, ${w}, 18, ${label}, button -> ${press}))`
    : `this.addRenderableWidget(${Button}.builder(${label}, button -> ${press}).bounds(${x}, ${y}, ${w}, 18).build())`;
  const add = (w: string) => (legacy ? `this.addButton(${w})` : `this.addRenderableWidget(${w})`);
  const show = (screen: string) => (env.gen === "26.3" ? `net.minecraft.client.Minecraft.getInstance().gui.setScreen(${screen});` : `net.minecraft.client.Minecraft.getInstance().setScreen(${screen});`);
  const colored = legacy
    ? `${literal('"\\u25a0"')}.withStyle(net.minecraft.util.text.Style.EMPTY.withColor(net.minecraft.util.text.Color.fromRgb(rgb)))`
    : `${literal('"\\u25a0"')}.withStyle(net.minecraft.network.chat.Style.EMPTY.withColor(rgb))`;
  return {
    path: `${env.pkg.replaceAll(".", "/")}/procedures/client/${cls}.java`,
    code: `package ${env.pkg}.procedures.client;

/** Generated by MCEdge: the screen that edits a hologram sign (Q373). */
public class ${cls} extends net.minecraft.client.gui.${legacy ? "screen" : "screens"}.Screen {
    private static final int[] COLORS = {0xFFFFFF, 0xAAAAAA, 0x555555, 0x000000, 0xFF5555, 0xAA0000, 0xFFAA00, 0xFFFF55, 0x55FF55, 0x00AA00, 0x55FFFF, 0x00AAAA, 0x5555FF, 0x0000AA, 0xFF55FF, 0xAA00AA};
    private final ${N.Pos} pos;
    private final ${Signs}.Sign sign;
    private final String[] rows;
    private int color;
    private boolean rainbow, background;
    private float scale, lift;
    private int facing;
    private ${Text} hex;
    private final java.util.List<${Text}> boxes = new java.util.ArrayList<>();

    /** From the server: opens the screen for the sign at the position. */
    public static void open(${N.Level} level, double x, double y, double z) {
        ${N.Pos} pos = new ${N.Pos}((int) x, (int) y, (int) z);
        ${N.BE} entity = level.getBlockEntity(pos);
        if (entity instanceof ${Signs}.Holder) ${show(`new ${cls}(pos, ((${Signs}.Holder) entity).hologramSign())`)}
    }

    private ${cls}(${N.Pos} pos, ${Signs}.Sign sign) {
        super(${translated(`"hologram_sign.${env.modId}.title"`)});
        this.pos = pos;
        this.sign = sign;
        this.rows = java.util.Arrays.copyOf(sign.text.split("\\n", -1), sign.lines);
        for (int i = 0; i < this.rows.length; i++) if (this.rows[i] == null) this.rows[i] = "";
        this.color = sign.color;
        this.rainbow = sign.rainbow;
        this.background = sign.background;
        this.scale = sign.scale;
        this.lift = sign.height;
        this.facing = sign.facing;
    }

    private static ${legacy ? "net.minecraft.util.text.IFormattableTextComponent" : "net.minecraft.network.chat.MutableComponent"} label(String key) {
        return ${translated(`"hologram_sign.${env.modId}." + key`)};
    }

    private ${Component} flag(String key, boolean on) {
        return label(key).append(on ? ": \\u2714" : ": \\u2718");
    }

    private ${Component} number(String key, float value) {
        return label(key).append(String.format(java.util.Locale.ROOT, ": %.2f", value));
    }

    @Override
    protected void init() {
        this.boxes.clear();
        int left = this.width / 2 - 112;
        int y = Math.max(4, this.height / 2 - (this.rows.length * 20 + 108) / 2);
        for (int i = 0; i < this.rows.length; i++) {
            int row = i;
            ${Text} box = new ${Text}(this.font, left, y, 224, 16, label("line"));
            box.setMaxLength(${LINE_LENGTH});
            box.setValue(this.rows[i]);
            box.setTextColor(0xFF000000 | this.color);
            box.setResponder(text -> this.rows[row] = text);
            this.boxes.add(${add("box")});
            y += 20;
        }
        for (int i = 0; i < COLORS.length; i++) {
            int rgb = COLORS[i];
            ${button("left + i * 14", "y", "14", colored, "this.pick(rgb)")};
        }
        y += 22;
        this.hex = ${add(`new ${Text}(this.font, left, y + 1, 60, 16, label("color"))`)};
        this.hex.setMaxLength(7);
        this.hex.setValue(String.format("#%06X", this.color));
        this.hex.setResponder(text -> {
            if (text.matches("#[0-9a-fA-F]{6}")) this.paint(Integer.parseInt(text.substring(1), 16));
        });
        ${button("left + 64", "y", "78", 'flag("rainbow", this.rainbow)', "{\n            this.rainbow = !this.rainbow;\n            button.setMessage(flag(\"rainbow\", this.rainbow));\n        }")};
        ${button("left + 144", "y", "80", 'flag("background", this.background)', "{\n            this.background = !this.background;\n            button.setMessage(flag(\"background\", this.background));\n        }")};
        y += 22;
        ${Button} size = ${button("left + 18", "y", "74", 'number("size", this.scale)', "this.resetSize(button)")};
        ${button("left", "y", "18", literal('"-"'), "this.resize(size, -0.25F)")};
        ${button("left + 92", "y", "18", literal('"+"'), "this.resize(size, 0.25F)")};
        ${Button} up = ${button("left + 132", "y", "74", 'number("height", this.lift)', "this.resetHeight(button)")};
        ${button("left + 114", "y", "18", literal('"-"'), "this.raise(up, -0.25F)")};
        ${button("left + 206", "y", "18", literal('"+"'), "this.raise(up, 0.25F)")};
        y += 22;
        ${button("left", "y", "224", 'label("facing" + this.facing)', "{\n            this.facing = (this.facing + 1) % 3;\n            button.setMessage(label(\"facing\" + this.facing));\n        }")};
        y += 22;
        ${button("left", "y", "110", translated('"gui.done"'), "this.done()")};
        ${button("left + 114", "y", "110", translated('"gui.cancel"'), "this.onClose()")};
    }

    private void pick(int rgb) {
        this.hex.setValue(String.format("#%06X", rgb));
        this.paint(rgb);
    }

    private void paint(int rgb) {
        this.color = rgb;
        for (${Text} box : this.boxes) box.setTextColor(0xFF000000 | rgb);
    }

    private void resize(${Button} button, float by) {
        this.scale = Math.max(0.25F, Math.min(8.0F, this.scale + by));
        button.setMessage(number("size", this.scale));
    }

    private void resetSize(${Button} button) {
        this.scale = 1.0F;
        this.resize(button, 0.0F);
    }

    private void raise(${Button} button, float by) {
        this.lift = Math.max(-2.0F, Math.min(8.0F, this.lift + by));
        button.setMessage(number("height", this.lift));
    }

    private void resetHeight(${Button} button) {
        this.lift = 0.5F;
        this.raise(button, 0.0F);
    }

    private void done() {
        ${env.pkg}.procedures.client.${env.modClass}NetworkClient.toServer(new ${network}.HologramSignEdit(this.pos.getX(), this.pos.getY(), this.pos.getZ(), String.join("\\n", this.rows), this.color, this.rainbow, this.background, this.scale, this.lift, this.facing));
        this.onClose();
    }

    @Override
    public boolean isPauseScreen() {
        return false;
    }
${legacy ? `
    @Override
    public void render(com.mojang.blaze3d.matrix.MatrixStack pose, int mouseX, int mouseY, float partialTicks) {
        this.renderBackground(pose);
        super.render(pose, mouseX, mouseY, partialTicks);
    }
` : ""}}
`,
  };
}

/** The renderer of every hologram sign. */
export function hologramSignRendererSource(env: ProcEnv): JavaSource {
  const N = names(env);
  const R = renderNames(env);
  const F = fontStyleJava(env.gen);
  const legacy = env.gen === "1.16.5";
  const v26 = env.gen === "26.3";
  const cls = `${env.modClass}HologramSignRenderer`;
  const Signs = signsClass(env);
  const P = legacy ? "net.minecraft.state.properties.BlockStateProperties" : "net.minecraft.world.level.block.state.properties.BlockStateProperties";
  const Vec = legacy ? "net.minecraft.util.math.vector.Vector3d" : "net.minecraft.world.phys.Vec3";
  const rotate = (q: string) => (v26 ? `pose.rotate(${q});` : `pose.mulPose(${q});`);
  const yRotation = (angle: string) => rotate(legacy ? `net.minecraft.util.math.vector.Vector3f.YP.rotation(${angle})` : `new org.joml.Quaternionf().rotationY(${angle})`);
  const draw = `
    private static final int FULL_BRIGHT = 15728880;
    private static final float CAPTION_Z = 0.0F;
    private static final int LINE = 10;

    /** Draws a sign of the block at the position; the pose stands at the block's corner. */
    private static void draw(${R.Pose} pose, ${R.Buffers} buffers, ${Signs}.Sign sign, ${N.Pos} pos, float yaw, float time) {
        if (sign.text.trim().isEmpty()) return;
        net.minecraft.client.Minecraft mc = net.minecraft.client.Minecraft.getInstance();
        ${legacy ? "net.minecraft.client.renderer.ActiveRenderInfo" : "net.minecraft.client.Camera"} camera = ${v26 ? "mc.gameRenderer.mainCamera()" : "mc.gameRenderer.getMainCamera()"};
        ${Vec} eye = ${v26 ? "camera.position()" : "camera.getPosition()"};
        String[] rows = sign.text.split("\\n", -1);
        float k = ${HOLOGRAM_PIXEL_BLOCKS}F * sign.scale;
        pose.pushPose();
        pose.translate(0.5D, 1.0D + sign.height, 0.5D);
        if (sign.facing == 0) {
            ${rotate("camera.rotation()")}
        } else {
            double angle = sign.facing == 1 ? Math.atan2(eye.x() - pos.getX() - 0.5D, eye.z() - pos.getZ() - 0.5D) : Math.toRadians(-yaw);
            ${yRotation(`(float) (angle${legacy ? " + Math.PI" : ""})`)}
        }
        // Pixels from here: x right, y down, the bottom middle at the anchor (mirrored on 1.16.5, as its name tags are).
        pose.scale(${legacy ? "-k" : "k"}, -k, k);
        pose.translate(0.0F, -rows.length * LINE, 0.0F);
        for (int i = 0; i < rows.length; i++) {
            if (rows[i].isEmpty()) continue;
            int color = sign.rainbow ? rainbow(time / 80.0F + i * 0.1F) : sign.color;
            text(pose, buffers, rows[i], ${F.style}.EMPTY, 0.0F, i * LINE + 1.0F, 1.0F, 0xFF000000 | color, false, sign.background ? 0x40000000 : 0, FULL_BRIGHT);
        }
        pose.popPose();
    }

    /** The bright color at a point of the rainbow, 1 being once around. */
    private static int rainbow(float at) {
        float hue = (at - (float) Math.floor(at)) * 6.0F;
        float part = 1.0F - Math.abs(hue % 2.0F - 1.0F);
        float r = hue < 1.0F || hue >= 5.0F ? 1.0F : hue < 2.0F || hue >= 4.0F ? part : 0.0F;
        float g = hue >= 1.0F && hue < 3.0F ? 1.0F : hue < 4.0F ? part : 0.0F;
        float b = hue >= 3.0F && hue < 5.0F ? 1.0F : hue >= 2.0F ? part : 0.0F;
        return (int) (r * 255.0F) << 16 | (int) (g * 255.0F) << 8 | (int) (b * 255.0F);
    }

    /** Where a fixed sign is read from: the block's front, or the south. */
    private static float yaw(${N.State} state) {
        if (state.hasProperty(${P}.HORIZONTAL_FACING)) return state.getValue(${P}.HORIZONTAL_FACING).toYRot();
        if (state.hasProperty(${P}.FACING) && state.getValue(${P}.FACING).getAxis().isHorizontal()) return state.getValue(${P}.FACING).toYRot();
        return 0.0F;
    }

${drawingMethods(env)}
`;
  const time = (be: string) => `${be}.getLevel() == null ? 0.0F : ${be}.getLevel().getGameTime() % 24000L + partialTicks`;
  const box = env.loader === "neoforge" ? `
    /** The text floats outside the block. */
    @Override
    public net.minecraft.world.phys.AABB getRenderBoundingBox(T blockEntity) {
        return new net.minecraft.world.phys.AABB(blockEntity.getBlockPos()).inflate(12.0D);
    }
` : "";
  const head = `package ${env.pkg}.procedures.client;

/** Generated by MCEdge: draws the hologram signs (Q373). */
`;
  let code: string;
  if (v26) {
    code = `${head}public class ${cls}<T extends ${N.BE}> implements net.minecraft.client.renderer.blockentity.BlockEntityRenderer<T, ${cls}.State> {
    /** The sign, its block's front and the time. */
    public static class State extends net.minecraft.client.renderer.blockentity.state.BlockEntityRenderState {
        ${Signs}.Sign sign;
        float yaw, time;
    }

    public ${cls}(net.minecraft.client.renderer.blockentity.BlockEntityRendererProvider.Context context) {
    }

    @Override
    public State createRenderState() {
        return new State();
    }

    @Override
    public void extractRenderState(T blockEntity, State state, float partialTicks, net.minecraft.world.phys.Vec3 camera, net.minecraft.client.renderer.feature.ModelFeatureRenderer.CrumblingOverlay breakProgress) {
        net.minecraft.client.renderer.blockentity.BlockEntityRenderer.super.extractRenderState(blockEntity, state, partialTicks, camera, breakProgress);
        state.sign = ((${Signs}.Holder) blockEntity).hologramSign();
        state.yaw = yaw(blockEntity.getBlockState());
        state.time = ${time("blockEntity")};
    }

    @Override
    public void submit(State state, ${R.Pose} pose, net.minecraft.client.renderer.SubmitNodeCollector collector, net.minecraft.client.renderer.state.level.CameraRenderState camera) {
        draw(pose, collector, state.sign, state.blockPos, state.yaw, state.time);
    }

    @Override
    public boolean shouldRenderOffScreen() {
        return true;
    }
${box}${draw}}
`;
  } else {
    code = `${head}public class ${cls}<T extends ${N.BE}> ${legacy ? "extends net.minecraft.client.renderer.tileentity.TileEntityRenderer<T>" : "implements net.minecraft.client.renderer.blockentity.BlockEntityRenderer<T>"} {
    public ${cls}(${legacy ? "net.minecraft.client.renderer.tileentity.TileEntityRendererDispatcher dispatcher" : "net.minecraft.client.renderer.blockentity.BlockEntityRendererProvider.Context context"}) {
${legacy ? "        super(dispatcher);\n" : ""}    }

    @Override
    public void render(T blockEntity, float partialTicks, ${R.Pose} pose, ${R.Buffers} buffers, int light, int overlay${legacy || env.gen === "1.21.1" ? "" : ", net.minecraft.world.phys.Vec3 camera"}) {
        draw(pose, buffers, ((${Signs}.Holder) blockEntity).hologramSign(), blockEntity.getBlockPos(), yaw(blockEntity.getBlockState()), ${time("blockEntity")});
    }

    @Override
    public boolean shouldRenderOffScreen(T blockEntity) {
        return true;
    }
${box}${draw}}
`;
  }
  return { path: `${env.pkg.replaceAll(".", "/")}/procedures/client/${cls}.java`, code };
}

/** Client init: the renderer of each sign block's block entity. */
export function signClientInit(env: GenEnv, penv: ProcEnv): string[] {
  const R = rendererClass(penv);
  return signBlocks(env).map((b) => {
    const type = typeExpr(env, b);
    if (env.mc === "1.16.5") return `modBus.addListener((net.minecraftforge.fml.event.lifecycle.FMLClientSetupEvent event) -> net.minecraftforge.fml.client.registry.ClientRegistry.bindTileEntityRenderer(${type}, ${R}::new));`;
    if (env.loader === "neoforge") return `modBus.addListener(net.neoforged.neoforge.client.event.EntityRenderersEvent.RegisterRenderers.class, event -> event.registerBlockEntityRenderer(${type}, ${R}::new));`;
    return `net.minecraft.client.renderer.blockentity.BlockEntityRenderers.register(${type}, ${R}::new);`;
  });
}
