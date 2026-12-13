import type { Element } from "../elements/model.ts";
import { str } from "./java.ts";
import { projectModelKind } from "./models.ts";
import { procedureBuild } from "./procedures.ts";
import type { GenEnv } from "./typeModule.ts";

/**
 * Connected furniture (Q368): a plain block that changes its look with the same block beside it.
 *
 * Table: a leg on every outer corner only, in any layout (block states leg_nw, leg_ne, leg_se, leg_sw). Sofa: follows
 * its facing like stairs do (shape: straight, inner and outer corners) and has an arm on every open end (arm_left,
 * arm_right). Both are drawn as multipart: the block's own model, turned with its facing, plus the parts. A part is a
 * project model when one is chosen, else a built-in one with the block's textures, as the block itself is while its
 * model type is a full cube.
 *
 * Cable (Q449): pipes, cables and fences-like blocks. The block's own model is the centre; six boolean states (north, east,
 * south, west, up, down) say which neighbours it reaches and an arm model (drawn toward the north, turned for the others)
 * is added for each. A neighbour counts when it takes energy (an energy capability on the face toward the cable), takes
 * items (item capability) or is the same block, as the block's fields choose. The states are worked out when the block
 * is placed and whenever a neighbour changes its shape update (the capability needs a real level, so a block read while
 * the world is generated is left unconnected).
 *
 * Models are drawn for a block facing north (the sofa's back to the south): the leg on the north west corner, the inner
 * corner with its second back on the west, the outer corner with its second front on the west.
 */
export type Pattern = "Table" | "Sofa" | "Cable";

const CORNERS: [string, string, string][] = [["leg_nw", "north", "west"], ["leg_ne", "north", "east"], ["leg_se", "south", "east"], ["leg_sw", "south", "west"]];
const SHAPES = ["straight", "inner_left", "inner_right", "outer_left", "outer_right"];
const YAW: [string, number][] = [["north", 0], ["east", 90], ["south", 180], ["west", 270]];
/** Model parts and the fields naming their project models. */
const PARTS: Record<Pattern, Record<string, string>> = {
  Table: { leg: "connectedLegModel" },
  Sofa: { inner: "connectedInnerModel", outer: "connectedOuterModel", arm_left: "connectedLeftArmModel", arm_right: "connectedRightArmModel" },
  Cable: { arm: "connectedArmModel" },
};
/** A cable's directions: blockstate turns (x for up and down, y around) and the arm box of each, in state bit order. */
const REACH: { name: string; x?: number; y?: number; box: B }[] = [
  { name: "north", box: [5, 5, 0, 11, 11, 5] }, { name: "east", y: 90, box: [11, 5, 5, 16, 11, 11] }, { name: "south", y: 180, box: [5, 5, 11, 11, 11, 16] },
  { name: "west", y: 270, box: [0, 5, 5, 5, 11, 11] }, { name: "up", x: 270, box: [5, 11, 5, 11, 16, 11] }, { name: "down", x: 90, box: [5, 0, 5, 11, 5, 11] },
];

type B = [number, number, number, number, number, number];
/** Boxes of the built-in models, facing north. */
const BOXES: Record<string, B[]> = {
  table: [[0, 13, 0, 16, 16, 16]],
  leg: [[1, 0, 1, 4, 13, 4]],
  seat: [[0, 0, 0, 16, 8, 16], [0, 8, 12, 16, 16, 16]],
  inner: [[0, 0, 0, 16, 8, 16], [0, 8, 12, 16, 16, 16], [0, 8, 0, 4, 16, 12]],
  outer: [[0, 0, 0, 16, 8, 16], [12, 8, 12, 16, 16, 16]],
  arm_left: [[0, 8, 0, 2, 12, 12]],
  arm_right: [[14, 8, 0, 16, 12, 12]],
  core: [[5, 5, 5, 11, 11, 11]],
  arm: [[5, 5, 0, 11, 11, 5]],
};
/** Model part and extra turn of each sofa shape. */
const SOFA_SHAPE: Record<string, [string, number]> = { straight: ["", 0], inner_left: ["inner", 0], inner_right: ["inner", 270], outer_left: ["outer", 0], outer_right: ["outer", 90] };

/** A box turned clockwise (seen from above). */
const turn = ([x1, y1, z1, x2, y2, z2]: B, quarters: number): B => (quarters % 4 ? turn([16 - z2, y1, x1, 16 - z1, y2, x2], (quarters % 4) - 1) : [x1, y1, z1, x2, y2, z2]);

/** The block with its pattern's rotation, or without a pattern when it cannot have one. */
export function connectedBlock(env: GenEnv, block: Element, oneCell: boolean, scaled: boolean): { block: Element; pattern?: Pattern } {
  const pattern = str(block.connectedPattern);
  if (pattern !== "Table" && pattern !== "Sofa" && pattern !== "Cable") return { block };
  const warn = (text: string) => procedureBuild(env).warnings.push(`block/${block.id}: ${text}`);
  if (str(block.blockBase) !== "" || Number(block.renderType) === 4 || scaled || !oneCell) {
    warn("connected furniture needs a plain block of one cell, unscaled and without a Java model; the pattern is left out");
    return { block };
  }
  const rotation = Number(block.rotationMode);
  const wanted = pattern === "Cable" ? 0 : rotation === 1 || rotation === 3 ? rotation : pattern === "Sofa" ? 1 : 0;
  const pitch = wanted !== 0 && block.enablePitch === true;
  if (wanted !== rotation || pitch) {
    if (rotation !== 0) warn(pattern === "Cable" ? "a connected cable does not turn; its rotation is left out" : "connected furniture stands on the floor and faces horizontally; its other rotations are left out");
    return { block: { ...block, rotationMode: wanted, enablePitch: false }, pattern };
  }
  return { block, pattern };
}

/** Whether the block itself is drawn with the pattern's built-in model. */
export const builtInFurniture = (pattern: Pattern | undefined, render: number) => pattern !== undefined && [10, 11, 110].includes(render);

/** Fields, default state, state definition entries and members (the `connect` method the block's states go through). */
export function patternCode(env: GenEnv, pattern: Pattern, block?: Element): { fields: string[]; defaults: string[]; stateProps: string[]; members: string[] } {
  const legacy = env.mc === "1.16.5";
  const P = legacy ? "net.minecraft.state" : "net.minecraft.world.level.block.state.properties";
  const S = legacy ? "net.minecraft.block.BlockState" : "net.minecraft.world.level.block.state.BlockState";
  const Getter = legacy ? "net.minecraft.world.IBlockReader" : "net.minecraft.world.level.BlockGetter";
  const Pos = legacy ? "net.minecraft.util.math.BlockPos" : "net.minecraft.core.BlockPos";
  const Dir = legacy ? "net.minecraft.util.Direction" : "net.minecraft.core.Direction";
  const SR = legacy ? "net.minecraft.util.IStringSerializable" : "net.minecraft.util.StringRepresentable";
  const bool = (name: string) => `public static final ${P}.BooleanProperty ${name.toUpperCase()} = ${P}.BooleanProperty.create("${name}");`;
  if (pattern === "Cable") return cableCode(env, block, bool);
  if (pattern === "Table") {
    const names = CORNERS.map(([name]) => name.toUpperCase());
    return {
      fields: CORNERS.map(([name]) => bool(name)),
      defaults: names.map((n) => `.setValue(${n}, true)`),
      stateProps: names,
      members: [`
    /** The state with a leg on each corner that no same block touches. */
    private ${S} connect(${S} state, ${Getter} world, ${Pos} pos) {
        if (state.getBlock() != this) return state;
${YAW.map(([d]) => `        boolean ${d} = world.getBlockState(pos.${d}()).getBlock() == this;`).join("\n")}
        return state${CORNERS.map(([name, a, b]) => `.setValue(${name.toUpperCase()}, !${a} && !${b})`).join("")};
    }
`],
    };
  }
  return {
    fields: [`public static final ${P}.EnumProperty<SofaShape> SHAPE = ${P}.EnumProperty.create("shape", SofaShape.class);`, bool("arm_left"), bool("arm_right")],
    defaults: [".setValue(SHAPE, SofaShape.STRAIGHT)", ".setValue(ARM_LEFT, true)", ".setValue(ARM_RIGHT, true)"],
    stateProps: ["SHAPE", "ARM_LEFT", "ARM_RIGHT"],
    members: [`
    /** Corner shapes: an inner corner has a second back on that side, an outer corner a second front. */
    public enum SofaShape implements ${SR} {
        ${SHAPES.map((s) => `${s.toUpperCase()}("${s}")`).join(", ")};

        private final String name;

        SofaShape(String name) {
            this.name = name;
        }

        @Override
        public String getSerializedName() {
            return this.name;
        }
    }

    /** The state with its corner shape and an arm on each end that nothing continues. */
    private ${S} connect(${S} state, ${Getter} world, ${Pos} pos) {
        if (state.getBlock() != this) return state;
        ${Dir} front = state.getValue(FACING);
        SofaShape shape = corner(world, pos, front);
        return state.setValue(SHAPE, shape)
            .setValue(ARM_LEFT, shape != SofaShape.INNER_LEFT && shape != SofaShape.OUTER_LEFT && !joins(world, pos, front.getCounterClockWise(), front))
            .setValue(ARM_RIGHT, shape != SofaShape.INNER_RIGHT && shape != SofaShape.OUTER_RIGHT && !joins(world, pos, front.getClockWise(), front));
    }

    private SofaShape corner(${Getter} world, ${Pos} pos, ${Dir} front) {
        ${S} behind = world.getBlockState(pos.relative(front.getOpposite()));
        if (behind.getBlock() == this && behind.getValue(FACING).getAxis() != front.getAxis() && !inRow(world, pos.relative(behind.getValue(FACING)), front)) {
            return behind.getValue(FACING) == front.getCounterClockWise() ? SofaShape.OUTER_LEFT : SofaShape.OUTER_RIGHT;
        }
        ${S} before = world.getBlockState(pos.relative(front));
        if (before.getBlock() == this && before.getValue(FACING).getAxis() != front.getAxis() && !inRow(world, pos.relative(before.getValue(FACING).getOpposite()), front)) {
            return before.getValue(FACING) == front.getClockWise() ? SofaShape.INNER_LEFT : SofaShape.INNER_RIGHT;
        }
        return SofaShape.STRAIGHT;
    }

    private boolean inRow(${Getter} world, ${Pos} pos, ${Dir} front) {
        ${S} state = world.getBlockState(pos);
        return state.getBlock() == this && state.getValue(FACING) == front;
    }

    /** Whether the sofa goes on towards the side: the same row, or a corner that turns into it. */
    private boolean joins(${Getter} world, ${Pos} pos, ${Dir} side, ${Dir} front) {
        ${S} state = world.getBlockState(pos.relative(side));
        if (state.getBlock() != this) return false;
        ${Dir} facing = state.getValue(FACING);
        if (facing == front) return true;
        SofaShape shape = corner(world, pos.relative(side), facing);
        if (facing == side.getOpposite()) return shape == SofaShape.INNER_LEFT || shape == SofaShape.INNER_RIGHT;
        return facing == side && (shape == SofaShape.OUTER_LEFT || shape == SofaShape.OUTER_RIGHT);
    }
`],
  };
}

/** The six connection states of a cable and the code that works them out from the neighbours. */
function cableCode(env: GenEnv, block: Element | undefined, bool: (name: string) => string): { fields: string[]; defaults: string[]; stateProps: string[]; members: string[] } {
  const legacy = env.mc === "1.16.5";
  const S = legacy ? "net.minecraft.block.BlockState" : "net.minecraft.world.level.block.state.BlockState";
  const Getter = legacy ? "net.minecraft.world.IBlockReader" : "net.minecraft.world.level.BlockGetter";
  const Pos = legacy ? "net.minecraft.util.math.BlockPos" : "net.minecraft.core.BlockPos";
  const Dir = legacy ? "net.minecraft.util.Direction" : "net.minecraft.core.Direction";
  const names = REACH.map((r) => r.name.toUpperCase());
  const yes = (key: string, fallback: boolean) => (block?.[key] === undefined ? fallback : block[key] === true);
  const checks: string[] = [];
  if (yes("connectedEnergy", true)) checks.push(legacy ? "net.minecraftforge.energy.CapabilityEnergy.ENERGY"
    : env.loader === "fabric" ? "team.reborn.energy.api.EnergyStorage.SIDED"
      : `net.neoforged.neoforge.capabilities.Capabilities.${env.mc === "26.3" ? "Energy" : "EnergyStorage"}.BLOCK`);
  if (yes("connectedItems", false)) checks.push(legacy ? "net.minecraftforge.items.CapabilityItemHandler.ITEM_HANDLER_CAPABILITY"
    : env.loader === "fabric" ? "net.fabricmc.fabric.api.transfer.v1.item.ItemStorage.SIDED"
      : `net.neoforged.neoforge.capabilities.Capabilities.${env.mc === "26.3" ? "Item" : "ItemHandler"}.BLOCK`);
  const body = legacy
    ? `net.minecraft.tileentity.TileEntity entity = world.getBlockEntity(other);
        return entity != null && ${checks.length ? `(${checks.map((c) => `entity.getCapability(${c}, face).isPresent()`).join(" || ")})` : "false"};`
    : `if (!(world instanceof net.minecraft.world.level.Level level)) return false;
        return ${checks.length ? checks.map((c) => (env.loader === "fabric" ? `${c}.find(level, other, face) != null` : `level.getCapability(${c}, other, face) != null`)).join(" || ") : "false"};`;
  return {
    fields: REACH.map((r) => bool(r.name)),
    defaults: names.map((n) => `.setValue(${n}, false)`),
    stateProps: names,
    members: [`
    /** The state with an arm toward each neighbour this block reaches. */
    private ${S} connect(${S} state, ${Getter} world, ${Pos} pos) {
        if (state.getBlock() != this) return state;
        return state${REACH.map((r) => `.setValue(${r.name.toUpperCase()}, joins(world, pos, ${Dir}.${r.name.toUpperCase()}))`).join("")};
    }

    private boolean joins(${Getter} world, ${Pos} pos, ${Dir} side) {
        ${Pos} other = pos.relative(side);
        ${Dir} face = side.getOpposite();${yes("connectedSame", true) ? `
        if (world.getBlockState(other).getBlock() == this) return true;` : ""}
        ${body}
    }
`],
  };
}

/** The blockstate file: the block's own variants as multipart cases, with the pattern's parts. */
export function patternBlockstate(pattern: Pattern, base: Record<string, unknown>, model: string): Record<string, unknown> {
  const turned = (name: string, y: number) => ({ model: name, ...(y % 360 ? { y: y % 360 } : {}) });
  if (pattern === "Cable") {
    const variants = Object.entries((base.variants ?? {}) as Record<string, unknown>);
    return { multipart: [
      ...variants.map(([key, apply]) => (key ? { when: Object.fromEntries(key.split(",").map((kv) => kv.split("="))), apply } : { apply })),
      ...REACH.map((r) => ({ when: { [r.name]: "true" }, apply: { model: `${model}_arm`, ...(r.x ? { x: r.x } : {}), ...(r.y ? { y: r.y } : {}) } })),
    ] };
  }
  if (pattern === "Table") {
    const variants = Object.entries((base.variants ?? {}) as Record<string, unknown>);
    return { multipart: [
      ...variants.map(([key, apply]) => (key ? { when: Object.fromEntries(key.split(",").map((kv) => kv.split("="))), apply } : { apply })),
      ...CORNERS.map(([name], i) => ({ when: { [name]: "true" }, apply: turned(`${model}_leg`, i * 90) })),
    ] };
  }
  return { multipart: YAW.flatMap(([facing, y]) => [
    ...SHAPES.map((shape) => ({ when: { facing, shape }, apply: turned(SOFA_SHAPE[shape][0] ? `${model}_${SOFA_SHAPE[shape][0]}` : model, y + SOFA_SHAPE[shape][1]) })),
    ...["arm_left", "arm_right"].map((arm) => ({ when: { facing, [arm]: "true" }, apply: turned(`${model}_${arm}`, y) })),
  ]) };
}

/** A built-in furniture model of boxes; `textures` names one texture per face and the particle. */
function boxModel(boxes: B[], textures: Record<string, string>): Record<string, unknown> {
  const faces = Object.fromEntries(["up", "down", "north", "south", "east", "west"].map((face) => [face, { texture: `#${face}` }]));
  return { parent: "minecraft:block/block", textures, elements: boxes.map((b) => ({ from: b.slice(0, 3), to: b.slice(3), faces })) };
}

/**
 * The pattern's models beside the block's own, and the built-in block and item models when the block has no model of
 * its own. `custom` makes the model of a part drawn with a project model.
 */
export function patternModels(env: GenEnv, pattern: Pattern, block: Element, builtIn: boolean, textures: Record<string, string>, custom: (name: string, kind: "json" | "obj") => unknown): { name: string; json: unknown }[] {
  const out: { name: string; json: unknown }[] = [];
  const id = block.id;
  for (const [part, field] of Object.entries(PARTS[pattern])) {
    const name = str(block[field]);
    const kind = name ? projectModelKind(env, name) : undefined;
    if (name && !kind) procedureBuild(env).warnings.push(`block/${id}: model "${name}" is not a project JSON or OBJ model; the built-in ${part.replace("_", " ")} is used`);
    out.push({ name: `${id}_${part}`, json: (kind && custom(name, kind)) || boxModel(BOXES[part], textures) });
  }
  if (builtIn) {
    const own = pattern === "Table" ? "table" : pattern === "Cable" ? "core" : "seat";
    const extra = pattern === "Table" ? CORNERS.map((_, i) => turn(BOXES.leg[0], i)) : pattern === "Cable" ? [turn(BOXES.arm[0], 1), turn(BOXES.arm[0], 3)] : [...BOXES.arm_left, ...BOXES.arm_right];
    out.push({ name: id, json: boxModel(BOXES[own], textures) }, { name: `${id}_inventory`, json: boxModel([...BOXES[own], ...extra], textures) });
  }
  return out;
}

/** getShape of the built-in models: one shape per state, made once. */
export function patternShape(env: GenEnv, pattern: Pattern): { fields: string[]; body: string } {
  const legacy = env.mc === "1.16.5";
  const Shape = legacy ? "net.minecraft.util.math.shapes.VoxelShape" : "net.minecraft.world.phys.shapes.VoxelShape";
  const Shapes = legacy ? "net.minecraft.util.math.shapes.VoxelShapes" : "net.minecraft.world.phys.shapes.Shapes";
  const at = (key: string, quarters: number) => {
    const all = BOXES[key].map((b) => `${legacy ? "net.minecraft.block.Block" : "net.minecraft.world.level.block.Block"}.box(${turn(b, quarters).join(", ")})`);
    return all.length === 1 ? all[0] : `${Shapes}.or(${all.join(", ")})`;
  };
  if (pattern === "Cable") {
    const box = (b: B) => `${legacy ? "net.minecraft.block.Block" : "net.minecraft.world.level.block.Block"}.box(${b.join(", ")})`;
    return {
      fields: [`private static final ${Shape}[] BOXES = new ${Shape}[64];`, `static {
        ${Shape}[] arms = {${REACH.map((r) => box(r.box)).join(", ")}};
        for (int reach = 0; reach < 64; reach++) {
            BOXES[reach] = ${box(BOXES.core[0])};
            for (int i = 0; i < 6; i++) if ((reach >> i & 1) != 0) BOXES[reach] = ${Shapes}.or(BOXES[reach], arms[i]);
        }
    }`],
      body: `return BOXES[${REACH.map((r, i) => `(state.getValue(${r.name.toUpperCase()}) ? ${1 << i} : 0)`).join(" + ")}];`,
    };
  }
  if (pattern === "Table") {
    return {
      fields: [`private static final ${Shape}[] BOXES = new ${Shape}[16];`, `static {
        ${Shape}[] legs = {${CORNERS.map((_, i) => at("leg", i)).join(", ")}};
        for (int corners = 0; corners < 16; corners++) {
            BOXES[corners] = ${at("table", 0)};
            for (int i = 0; i < 4; i++) if ((corners >> i & 1) != 0) BOXES[corners] = ${Shapes}.or(BOXES[corners], legs[i]);
        }
    }`],
      body: `return BOXES[${CORNERS.map(([name], i) => `(state.getValue(${name.toUpperCase()}) ? ${1 << i} : 0)`).join(" + ")}];`,
    };
  }
  // Horizontal direction data values: south, west, north, east.
  const quarters = [2, 3, 0, 1];
  return {
    fields: [`private static final ${Shape}[] BOXES = new ${Shape}[80];`, `static {
        ${Shape}[][] seats = {${quarters.map((q) => `{${SHAPES.map((s) => at(SOFA_SHAPE[s][0] || "seat", q + SOFA_SHAPE[s][1] / 90)).join(", ")}}`).join(", ")}};
        ${Shape}[] left = {${quarters.map((q) => at("arm_left", q)).join(", ")}};
        ${Shape}[] right = {${quarters.map((q) => at("arm_right", q)).join(", ")}};
        for (int i = 0; i < 80; i++) {
            BOXES[i] = seats[i >> 2 & 3][i >> 4];
            if ((i & 1) != 0) BOXES[i] = ${Shapes}.or(BOXES[i], left[i >> 2 & 3]);
            if ((i & 2) != 0) BOXES[i] = ${Shapes}.or(BOXES[i], right[i >> 2 & 3]);
        }
    }`],
    body: "return BOXES[(state.getValue(SHAPE).ordinal() << 4) + (state.getValue(FACING).get2DDataValue() << 2) + (state.getValue(ARM_LEFT) ? 1 : 0) + (state.getValue(ARM_RIGHT) ? 2 : 0)];",
  };
}
