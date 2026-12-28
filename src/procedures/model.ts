/**
 * Procedure IR: a typed block tree stored as JSON inside a procedure element (and in every `blockly` field).
 * No file system access here, so the editor, the generator and the MCP server share it.
 *
 *   {
 *     "format": 1,
 *     "variables": [{ "name": "count", "type": "number" }],
 *     "stacks": [{ "x": 20, "y": 20, "blocks": [
 *       { "block": "start" },
 *       { "block": "entity_send_chat", "inputs": { "entity": { "block": "dep_entity", "fields": { "dep": "entity" } }, "text": "Hello" } },
 *       { "block": "if", "inputs": { "cond": { "block": "logic_boolean", "fields": { "value": "true" } }, "then": [ ... ] } }
 *     ] }]
 *   }
 *
 * A stack is a chain of statement blocks, or a single value block lying loose on the canvas. Only the stack
 * starting with "start" runs; the others are kept as drafts. Inputs hold a value block, a statement list (an
 * array) or a JSON literal: a number, string or boolean stands for an editable number, text or logic literal.
 */

export const IR_FORMAT = 1;

/** Types of values flowing between blocks; the editor only connects matching types. */
export const VALUE_TYPES = [
  "number", "logic", "text", "entity", "itemstack", "blockstate", "direction", "damagesource", "actionresult", "list", "vector",
] as const;
export type ValueType = (typeof VALUE_TYPES)[number];

/** Where a block can run: the logical server, the client, or either. */
export type Side = "server" | "client" | "both";

/** Types a local variable may have. */
export const LOCAL_TYPES = ["number", "logic", "text", "entity", "itemstack", "blockstate", "direction", "list"] as const;
export type LocalType = (typeof LOCAL_TYPES)[number];

export interface LocalVariable {
  name: string;
  type: LocalType;
}

export type Literal = number | string | boolean;
export type InputValue = BlockNode | BlockNode[] | Literal;

export interface BlockNode {
  block: string;
  fields?: Record<string, Literal>;
  inputs?: Record<string, InputValue>;
  collapsed?: boolean;
  disabled?: boolean;
  comment?: string;
}

export interface Stack {
  x: number;
  y: number;
  blocks: BlockNode[];
}

export interface ProcedureIR {
  format: typeof IR_FORMAT;
  variables: LocalVariable[];
  stacks: Stack[];
}

export const emptyProgram = (withStart = true): ProcedureIR => ({
  format: IR_FORMAT,
  variables: [],
  stacks: withStart ? [{ x: 40, y: 40, blocks: [{ block: "start" }] }] : [],
});

/** Reads a stored field value as IR; older stores ("" or MCreator XML) become an empty program. */
export function asProgram(value: unknown, withStart = true): ProcedureIR {
  if (value && typeof value === "object" && !Array.isArray(value) && (value as ProcedureIR).format === IR_FORMAT) {
    const ir = value as ProcedureIR;
    return { format: IR_FORMAT, variables: Array.isArray(ir.variables) ? ir.variables : [], stacks: Array.isArray(ir.stacks) ? ir.stacks : [] };
  }
  return emptyProgram(withStart);
}

/** The value a logic_boolean field holds, in any letter case; undefined when it is neither true nor false (Q485). */
export function booleanField(value: unknown): boolean | undefined {
  const text = String(value ?? "true").trim().toLowerCase();
  return text === "true" ? true : text === "false" ? false : undefined;
}

export const isNode = (value: unknown): value is BlockNode =>
  !!value && typeof value === "object" && !Array.isArray(value) && typeof (value as BlockNode).block === "string";

/** Names of a node's inputs its block does not have: no code is made for them (Q536). */
export const unknownInputs = (node: BlockNode, def: { inputs?: { name: string }[] }): string[] =>
  Object.keys(node.inputs ?? {}).filter((name) => !def.inputs?.some((input) => input.name === name));

/** The stack that runs: the one starting with the start block. */
export function mainStack(ir: ProcedureIR): Stack | undefined {
  return ir.stacks.find((s) => s.blocks[0]?.block === "start");
}

/**
 * Every block node of a program, depth first, with its path ("stacks[0].blocks[2].inputs.then[1]"). Iterative with an
 * explicit stack: a recursive generator re-yields every node through each level above it, and validation walks all
 * 770 programs of a big project several times (Q280). The order is the recursive one.
 */
export function* walkNodes(ir: ProcedureIR): Generator<Walked> {
  // Q464: the project the MCP server shares is frozen, so a frozen program cannot change and its walk is kept (validate, summary, generation walk every program many times).
  // asProgram wraps the stored stacks in a new object each time, so the cache is keyed by the stacks array.
  if (!Object.isFrozen(ir.stacks)) return yield* walkFresh(ir);
  let list = walked.get(ir.stacks);
  if (!list) walked.set(ir.stacks, (list = [...walkFresh(ir)]));
  yield* list;
}

/**
 * A block of a walk. Its path is put together when it is read: the kept walks of a big project held 135 000 pieces of
 * path text, 2.5 MB, that nobody looks at again (Q526).
 */
class Walked {
  readonly node: BlockNode;
  readonly stack: number;
  private readonly parent: Walked | undefined;
  private readonly input: string;
  private readonly index: number;
  constructor(node: BlockNode, stack: number, parent: Walked | undefined, input: string, index: number) {
    this.node = node;
    this.stack = stack;
    this.parent = parent;
    this.input = input;
    this.index = index;
  }
  get path(): string {
    if (!this.parent) return `stacks[${this.stack}].blocks[${this.index}]`;
    return `${this.parent.path}.inputs.${this.input}${this.index < 0 ? "" : `[${this.index}]`}`;
  }
}
const walked = new WeakMap<object, Walked[]>();

function* walkFresh(ir: ProcedureIR): Generator<Walked> {
  const work: Walked[] = [];
  // Pushed backwards, so popping gives stack 0, block 0 first.
  for (let s = ir.stacks.length - 1; s >= 0; s--) {
    const blocks = ir.stacks[s].blocks ?? [];
    for (let i = blocks.length - 1; i >= 0; i--) work.push(new Walked(blocks[i], s, undefined, "", i));
  }
  while (work.length) {
    const at = work.pop()!;
    const { node, stack } = at;
    if (!isNode(node)) continue;
    yield at;
    const inputs = Object.entries(node.inputs ?? {});
    for (let n = inputs.length - 1; n >= 0; n--) {
      const [name, value] = inputs[n];
      if (Array.isArray(value)) for (let i = value.length - 1; i >= 0; i--) work.push(new Walked(value[i], stack, at, name, i));
      else if (isNode(value)) work.push(new Walked(value, stack, at, name, -1));
    }
  }
}

/** Number of blocks of a program (literals count as one block, as in the editor). */
export function countBlocks(ir: ProcedureIR): number {
  let count = 0;
  for (const { node } of walkNodes(ir)) {
    count++;
    for (const value of Object.values(node.inputs ?? {})) if (!Array.isArray(value) && !isNode(value)) count++;
  }
  return count;
}

/**
 * Dependencies: values a procedure receives from whatever runs it (the trigger, the element field or the
 * calling procedure). Blocks name the ones they need; the procedure's parameters are the union (MCreator's model).
 * Order here is the parameter order of generated procedures.
 */
export const DEPENDENCIES = {
  world: { type: "world" },
  x: { type: "number" },
  y: { type: "number" },
  z: { type: "number" },
  entity: { type: "entity" },
  sourceentity: { type: "entity" },
  immediatesourceentity: { type: "entity" },
  itemstack: { type: "itemstack" },
  blockstate: { type: "blockstate" },
  oldState: { type: "blockstate" },
  direction: { type: "direction" },
  damagesource: { type: "damagesource" },
  amount: { type: "number" },
  distance: { type: "number" },
  time: { type: "number" },
  slot: { type: "number" },
  hitX: { type: "number" },
  hitY: { type: "number" },
  hitZ: { type: "number" },
  moving: { type: "logic" },
  text: { type: "text" },
  command: { type: "text" },
  // Radial menus (Q227): the chosen slice, for the slice chosen trigger and slice procedures.
  menu: { type: "text" },
  tab: { type: "text" },
  slice: { type: "text" },
  // The world map (Q518): the clicked waypoint's id.
  waypoint: { type: "text" },
  // Particle rotation (Q394): the particle's motion, spin and age, for the rotation provider.
  speedX: { type: "number" },
  speedY: { type: "number" },
  speedZ: { type: "number" },
  angularVelocity: { type: "number" },
  angularAcceleration: { type: "number" },
  age: { type: "number" },
  arguments: { type: "commandcontext" },
} as const satisfies Record<string, { type: ValueType | "world" | "commandcontext" }>;
export type Dependency = keyof typeof DEPENDENCIES;
export const DEPENDENCY_NAMES = Object.keys(DEPENDENCIES) as Dependency[];
export const isDependency = (name: string): name is Dependency => name in DEPENDENCIES;

/** Dependencies of a value type, for the "dependency" getter blocks. */
export function dependenciesOfType(type: ValueType): Dependency[] {
  return DEPENDENCY_NAMES.filter((d) => DEPENDENCIES[d].type === type);
}

/** Sorts dependency names into parameter order and drops unknown ones. */
export function sortDependencies(deps: Iterable<string>): Dependency[] {
  const set = new Set(deps);
  return DEPENDENCY_NAMES.filter((d) => set.has(d));
}

/** Procedure return types (type.json "returnType" values) mapped to value types. */
export const RETURN_TYPES: Record<string, ValueType | undefined> = {
  none: undefined, logic: "logic", number: "number", string: "text", itemstack: "itemstack", blockstate: "blockstate",
  entity: "entity", direction: "direction", damagesource: "damagesource", actionresulttype: "actionresult", vector: "vector",
};

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const isIdentifier = (name: string) => IDENTIFIER.test(name);
