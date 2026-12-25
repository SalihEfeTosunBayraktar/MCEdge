import type { Element } from "../elements/model.ts";
import { beClass, bigSlots, typeExpr } from "./blockInventory.ts";
import { list, pascal } from "./java.ts";
import { procedureBuild } from "./procedures.ts";
import type { GenEnv, JavaSourceFile } from "./typeModule.ts";

/**
 * Display slots (Q368): inventory slots of a block drawn in the world, on its top or its front. Positions are in
 * pixels for the block facing north and turn with it; the item is centred there. Right-clicking a slot puts the held
 * item in, an empty hand takes one out, sneaking takes all. The block entity holds the places and the clicks and sends
 * its items to watching clients; a block entity renderer draws them.
 */

interface Row { slot: number; x: number; y: number; z: number; size: number; front: boolean; count: boolean }

/** The display slots of a block with an inventory; rows naming a slot it does not have are left out. */
export function displayRows(block: Record<string, unknown>): Row[] {
  if (block.hasInventory !== true || Number(block.renderType) === 4) return [];
  const size = Number(block.inventorySize) || 0;
  const num = (value: unknown, fallback: number) => (Number.isFinite(Number(value ?? NaN)) ? Number(value) : fallback);
  return list<Record<string, unknown>>(block.displaySlots)
    .map((r) => ({ slot: num(r.slot, 0), x: num(r.x, 8), y: num(r.y, 16.5), z: num(r.z, 8), size: num(r.size, 0.5), front: r.face === "Front", count: r.showCount === true }))
    .filter((r) => Number.isInteger(r.slot) && r.slot >= 0 && r.slot < size);
}

/** Warns about rows that cannot be drawn. */
export function checkDisplay(env: GenEnv, block: Element): void {
  const given = list(block.displaySlots).length;
  if (!given || block.hasInventory !== true) return;
  const warn = (text: string) => procedureBuild(env).warnings.push(`block/${block.id}: ${text}`);
  if (Number(block.renderType) === 4) warn("a block drawn with a Java model has no display slots; they are left out");
  else if (displayRows(block).length < given) warn(`display slots past the inventory (${block.inventorySize} slots) are left out`);
}

/** Members of the block entity: the places, the slot a click points at and the click itself. */
export function displayMembers(env: GenEnv, block: Record<string, unknown>): string {
  const rows = displayRows(block);
  if (!rows.length) return "";
  const legacy = env.mc === "1.16.5";
  const Stack = legacy ? "net.minecraft.item.ItemStack" : "net.minecraft.world.item.ItemStack";
  const Player = legacy ? "net.minecraft.entity.player.PlayerEntity" : "net.minecraft.world.entity.player.Player";
  const Hit = legacy ? "net.minecraft.util.math.BlockRayTraceResult" : "net.minecraft.world.phys.BlockHitResult";
  const Vec = legacy ? "net.minecraft.util.math.vector.Vector3d" : "net.minecraft.world.phys.Vec3";
  const Dir = legacy ? "net.minecraft.util.Direction" : "net.minecraft.core.Direction";
  const S = legacy ? "net.minecraft.block.BlockState" : "net.minecraft.world.level.block.state.BlockState";
  const P = legacy ? "net.minecraft.state.properties.BlockStateProperties" : "net.minecraft.world.level.block.state.properties.BlockStateProperties";
  const Block = legacy ? "net.minecraft.block.Block" : "net.minecraft.world.level.block.Block";
  const same = (a: string, b: string) => (legacy ? `${Stack}.isSame(${a}, ${b}) && ${Stack}.tagMatches(${a}, ${b})` : `${Stack}.isSameItemSameComponents(${a}, ${b})`);
  const client = legacy ? "this.level.isClientSide" : "this.level.isClientSide()";
  return `
    /** Slots drawn in the world: slot, x, y, z in blocks (facing north), size, 1 on the front or 0 on the top, 1 with a count. */
    public static final double[][] DISPLAY = {${rows.map((r) => `{${r.slot}, ${r.x / 16}, ${r.y / 16}, ${r.z / 16}, ${r.size}, ${r.front ? 1 : 0}, ${r.count ? 1 : 0}}`).join(", ")}};

    /** Quarter turns of the block from facing north, clockwise. */
    public static int quarters(${S} state) {
        float yaw = state.hasProperty(${P}.HORIZONTAL_FACING) ? state.getValue(${P}.HORIZONTAL_FACING).toYRot()
            : state.hasProperty(${P}.FACING) && state.getValue(${P}.FACING).getAxis().isHorizontal() ? state.getValue(${P}.FACING).toYRot() : 180.0F;
        return Math.round((yaw + 180.0F) / 90.0F) & 3;
    }

    /** The display row a click points at, or -1. */
    public int displayAt(${Hit} hit) {
        ${Vec} at = hit.getLocation().subtract(this.worldPosition.getX(), this.worldPosition.getY(), this.worldPosition.getZ());
        ${Dir} face = hit.getDirection();
        double x = at.x, y = at.y, z = at.z;
        for (int i = quarters(this.getBlockState()); i > 0; i--) {
            double turned = z;
            z = 1.0D - x;
            x = turned;
            if (face.getAxis().isHorizontal()) face = face.getCounterClockWise();
        }
        // A face inside the block belongs to a recess: any slot may be meant.
        double depth = face.getAxis() == ${Dir}.Axis.X ? x : face.getAxis() == ${Dir}.Axis.Y ? y : z;
        boolean recess = depth > 0.001D && depth < 0.999D;
        int found = -1;
        double nearest = Double.MAX_VALUE;
        for (int i = 0; i < DISPLAY.length; i++) {
            double[] row = DISPLAY[i];
            boolean front = row[5] == 1;
            if (face != (front ? ${Dir}.NORTH : ${Dir}.UP) && !recess) continue;
            double dx = x - row[1], dy = front ? y - row[2] : z - row[3];
            double distance = dx * dx + dy * dy;
            if (distance < nearest) {
                nearest = distance;
                found = i;
            }
        }
        return found;
    }

    /** A right click on a display slot: puts the held item in or takes out; false when the click does nothing here. */
    public boolean useDisplay(${Player} player, ${Hit} hit) {
        int row = this.displayAt(hit);
        if (row < 0 || this.level == null) return false;
        int slot = (int) DISPLAY[row][0];
        ${Stack} held = player.getMainHandItem();
        ${Stack} stored = this.getItem(slot);
        if (held.isEmpty()) {
            if (stored.isEmpty()) return false;
            if (${client}) return true;
            // Sneaking takes all, a stack at a time, as long as the inventory has room.
            for (int left = player.isShiftKeyDown() ? stored.getCount() : 1; left > 0;) {
                ${Stack} taken = this.removeItem(slot, left);
                left -= taken.getCount();
                player.${legacy ? "inventory" : "getInventory()"}.add(taken);
                if (taken.isEmpty()) continue;
                ${Block}.popResource(this.level, this.worldPosition.above(), taken);
                break;
            }
            return true;
        }
        if (!this.canPlaceItem(slot, held) || !stored.isEmpty() && !(${same("stored", "held")})) return false;
        int count = Math.min(held.getCount(), ${bigSlots(block) ? "this.limit(held)" : "Math.min(this.getMaxStackSize(), held.getMaxStackSize())"} - stored.getCount());
        if (count <= 0 || ${client}) return true;
        ${Stack} placed = held.copy();
        placed.setCount(stored.getCount() + count);
        this.setItem(slot, placed);
        if (!player.${legacy ? "abilities" : "getAbilities()"}.instabuild) held.shrink(count);
        return true;
    }

    /** Watching clients draw the items, so they get every change. */
    @Override
    public void setChanged() {
        super.setChanged();
        if (this.level != null && !${client}) this.level.sendBlockUpdated(this.worldPosition, this.getBlockState(), this.getBlockState(), 2);
    }
`;
}

/** Statement of the block's right-click methods that handles a display slot and returns; "" without display slots. */
export function displayUse(env: GenEnv, block: Element, player: string, result: string): string {
  if (!displayRows(block).length) return "";
  const be = `${env.project.mod.package}.block.entity.${beClass(block)}`;
  return env.mc === "1.16.5"
    ? `if (world.getBlockEntity(pos) instanceof ${be} && ((${be}) world.getBlockEntity(pos)).useDisplay(${player}, hit)) return ${result};`
    : `if (hand == net.minecraft.world.InteractionHand.MAIN_HAND && world.getBlockEntity(pos) instanceof ${be} entity && entity.useDisplay(${player}, hit)) return ${result};`;
}

const FULL_BRIGHT = 15728880;

/** Block entity renderers of the blocks with display slots, and their registration. */
export function displayOutputs(env: GenEnv): { sources: JavaSourceFile[]; clientInit: string[] } {
  const blocks = (env.generated.block ?? []).filter((b) => displayRows(b).length > 0);
  const pkg = `${env.project.mod.package}.client`;
  const cls = (b: Element) => `${pascal(b.id)}DisplayRenderer`;
  return {
    sources: blocks.map((b) => ({ path: `${pkg.replaceAll(".", "/")}/${cls(b)}.java`, code: rendererSource(env, b, pkg, cls(b)) })),
    clientInit: blocks.map((b) => {
      const type = typeExpr(env, b);
      const R = `${pkg}.${cls(b)}`;
      if (env.mc === "1.16.5") return `modBus.addListener((net.minecraftforge.fml.event.lifecycle.FMLClientSetupEvent event) -> net.minecraftforge.fml.client.registry.ClientRegistry.bindTileEntityRenderer(${type}, ${R}::new));`;
      if (env.loader === "neoforge") return `modBus.addListener(net.neoforged.neoforge.client.event.EntityRenderersEvent.RegisterRenderers.class, event -> event.registerBlockEntityRenderer(${type}, ${R}::new));`;
      return `net.minecraft.client.renderer.blockentity.BlockEntityRenderers.register(${type}, ${R}::new);`;
    }),
  };
}

function rendererSource(env: GenEnv, block: Element, pkg: string, cls: string): string {
  const legacy = env.mc === "1.16.5";
  const BE = `${env.project.mod.package}.block.entity.${beClass(block)}`;
  const Dir = legacy ? "net.minecraft.util.Direction" : "net.minecraft.core.Direction";
  const Pos = legacy ? "net.minecraft.util.math.BlockPos" : "net.minecraft.core.BlockPos";
  const Pose = legacy ? "com.mojang.blaze3d.matrix.MatrixStack" : "com.mojang.blaze3d.vertex.PoseStack";
  const Font = legacy ? "net.minecraft.client.gui.FontRenderer" : "net.minecraft.client.gui.Font";
  const mc = "net.minecraft.client.Minecraft.getInstance()";
  const turnBy = (axis: string, degrees: string) => legacy ? `pose.mulPose(net.minecraft.util.math.vector.Vector3f.${axis}.rotationDegrees(${degrees}));`
    : `pose.${env.mc === "26.3" ? "rotate" : "mulPose"}(com.mojang.math.Axis.${axis}.rotationDegrees(${degrees}));`;
  const head = `package ${pkg};

/** Generated by MCEdge: draws the display slots of ${block.id}. */
`;
  const light = (level: string, pos: string) => legacy ? `net.minecraft.client.renderer.WorldRenderer.getLightColor(${level}, ${pos})`
    : env.mc === "26.3" ? `net.minecraft.util.LightCoordsUtil.getLightCoords(${level}, ${pos})` : `net.minecraft.client.renderer.LevelRenderer.getLightColor(${level}, ${pos})`;
  const helpers = `    private static final ${Dir}[] FACING = {${Dir}.NORTH, ${Dir}.EAST, ${Dir}.SOUTH, ${Dir}.WEST};

    /** The open space a row is seen from, which lights its item. */
    private static ${Pos} lit(${Pos} pos, double[] row, int quarters) {
        return row[5] == 1 ? pos.relative(FACING[quarters]) : pos.above();
    }

    /** To a row's place, its front (or, lying on the top, its upper side) towards -Z. */
    private static void place(${Pose} pose, double[] row, int quarters) {
        pose.translate(0.5D, 0.0D, 0.5D);
        ${turnBy("YP", "-90.0F * quarters")}
        pose.translate(row[1] - 0.5D, row[2], row[3] - 0.5D);
        if (row[5] == 0) ${turnBy("XP", "90.0F")}
    }

    /** To the lower edge of a row's item, for its count. */
    private static void placeCount(${Pose} pose, double[] row) {
        float scale = (float) row[4] / 32.0F;
        pose.translate(0.0D, -0.3D * row[4], -0.27D * row[4]);
        ${turnBy("YP", "180.0F")}
        pose.scale(scale, -scale, scale);
    }
`;
  if (env.mc === "26.3") {
    const S = "net.minecraft.client.renderer.item.ItemStackRenderState";
    return `${head}public class ${cls} implements net.minecraft.client.renderer.blockentity.BlockEntityRenderer<${BE}, ${cls}.State> {
${helpers}
    /** The items, counts and light of the rows. */
    public static class State extends net.minecraft.client.renderer.blockentity.state.BlockEntityRenderState {
        int quarters;
        final ${S}[] items = new ${S}[${BE}.DISPLAY.length];
        final int[] counts = new int[${BE}.DISPLAY.length];
        final int[] light = new int[${BE}.DISPLAY.length];
    }

    public ${cls}(net.minecraft.client.renderer.blockentity.BlockEntityRendererProvider.Context context) {
    }

    @Override
    public State createRenderState() {
        return new State();
    }

    @Override
    public void extractRenderState(${BE} blockEntity, State state, float partialTicks, net.minecraft.world.phys.Vec3 camera, net.minecraft.client.renderer.feature.ModelFeatureRenderer.CrumblingOverlay breakProgress) {
        net.minecraft.client.renderer.blockentity.BlockEntityRenderer.super.extractRenderState(blockEntity, state, partialTicks, camera, breakProgress);
        state.quarters = ${BE}.quarters(blockEntity.getBlockState());
        for (int i = 0; i < ${BE}.DISPLAY.length; i++) {
            double[] row = ${BE}.DISPLAY[i];
            net.minecraft.world.item.ItemStack stack = blockEntity.getItem((int) row[0]);
            state.counts[i] = stack.getCount();
            state.items[i] = new ${S}();
            ${mc}.getItemModelResolver().updateForTopItem(state.items[i], stack, net.minecraft.world.item.ItemDisplayContext.FIXED, blockEntity.getLevel(), null, i);
            state.light[i] = blockEntity.getLevel() == null ? state.lightCoords : ${light("blockEntity.getLevel()", "lit(blockEntity.getBlockPos(), row, state.quarters)")};
        }
    }

    @Override
    public void submit(State state, ${Pose} pose, net.minecraft.client.renderer.SubmitNodeCollector collector, net.minecraft.client.renderer.state.level.CameraRenderState camera) {
        ${Font} font = ${mc}.font;
        for (int i = 0; i < ${BE}.DISPLAY.length; i++) {
            if (state.counts[i] == 0) continue;
            double[] row = ${BE}.DISPLAY[i];
            pose.pushPose();
            place(pose, row, state.quarters);
            pose.pushPose();
            pose.scale((float) row[4], (float) row[4], (float) row[4]);
            state.items[i].submit(pose, collector, state.light[i], net.minecraft.client.renderer.texture.OverlayTexture.NO_OVERLAY, 0);
            pose.popPose();
            if (row[6] == 1 && state.counts[i] > 1) {
                placeCount(pose, row);
                net.minecraft.network.chat.Component text = net.minecraft.network.chat.Component.literal(String.valueOf(state.counts[i]));
                collector.submitText(pose, -font.width(text) / 2.0F, 0.0F, text.getVisualOrderText(), false, ${Font}.DisplayMode.POLYGON_OFFSET, ${FULL_BRIGHT}, -1, 0, 0);
            }
            pose.popPose();
        }
    }
}
`;
  }
  const Stack = legacy ? "net.minecraft.item.ItemStack" : "net.minecraft.world.item.ItemStack";
  const buffers = legacy ? "net.minecraft.client.renderer.IRenderTypeBuffer" : "net.minecraft.client.renderer.MultiBufferSource";
  const draw = legacy
    ? `${mc}.getItemRenderer().renderStatic(stack, net.minecraft.client.renderer.model.ItemCameraTransforms.TransformType.FIXED, shine, net.minecraft.client.renderer.texture.OverlayTexture.NO_OVERLAY, pose, buffers);`
    : `${mc}.getItemRenderer().renderStatic(stack, net.minecraft.world.item.ItemDisplayContext.FIXED, shine, net.minecraft.client.renderer.texture.OverlayTexture.NO_OVERLAY, pose, buffers, blockEntity.getLevel(), i);`;
  const text = legacy
    ? `font.drawInBatch(text, -font.width(text) / 2.0F, 0.0F, -1, false, pose.last().pose(), buffers, false, 0, ${FULL_BRIGHT});`
    : `font.drawInBatch(text, -font.width(text) / 2.0F, 0.0F, -1, false, pose.last().pose(), buffers, ${Font}.DisplayMode.POLYGON_OFFSET, 0, ${FULL_BRIGHT});`;
  return `${head}public class ${cls} ${legacy ? `extends net.minecraft.client.renderer.tileentity.TileEntityRenderer<${BE}>` : `implements net.minecraft.client.renderer.blockentity.BlockEntityRenderer<${BE}>`} {
${helpers}
    public ${cls}(${legacy ? "net.minecraft.client.renderer.tileentity.TileEntityRendererDispatcher dispatcher" : "net.minecraft.client.renderer.blockentity.BlockEntityRendererProvider.Context context"}) {
${legacy ? "        super(dispatcher);\n" : ""}    }

    @Override
    public void render(${BE} blockEntity, float partialTicks, ${Pose} pose, ${buffers} buffers, int light, int overlay${legacy || env.mc === "1.21.1" ? "" : ", net.minecraft.world.phys.Vec3 camera"}) {
        ${Font} font = ${mc}.font;
        int quarters = ${BE}.quarters(blockEntity.getBlockState());
        for (int i = 0; i < ${BE}.DISPLAY.length; i++) {
            double[] row = ${BE}.DISPLAY[i];
            ${Stack} stack = blockEntity.getItem((int) row[0]);
            if (stack.isEmpty()) continue;
            int shine = blockEntity.getLevel() == null ? light : ${light("blockEntity.getLevel()", "lit(blockEntity.getBlockPos(), row, quarters)")};
            pose.pushPose();
            place(pose, row, quarters);
            pose.pushPose();
            pose.scale((float) row[4], (float) row[4], (float) row[4]);
            ${draw}
            pose.popPose();
            if (row[6] == 1 && stack.getCount() > 1) {
                placeCount(pose, row);
                ${legacy ? "net.minecraft.util.text.ITextComponent text = new net.minecraft.util.text.StringTextComponent" : "net.minecraft.network.chat.Component text = net.minecraft.network.chat.Component.literal"}(String.valueOf(stack.getCount()));
                ${text}
            }
            pose.popPose();
        }
    }
}
`;
}
