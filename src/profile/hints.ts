import { join } from "node:path";
import type { Element } from "../elements/model.ts";
import { typeRegistry } from "../elements/registry.ts";
import { pngSize } from "../ir/guiImages.ts";
import type { ModProject } from "../ir/types.ts";
import { asProgram, walkNodes, type BlockNode, type ProcedureIR } from "../procedures/model.ts";
import { procedureFieldUses, programOf } from "../procedures/project.ts";
import { projectPngs } from "../resources/projectPngs.ts";
import LIMITS from "../../config/profile.json" with { type: "json" };
import type { ProfileReport } from "./report.ts";

/**
 * One thing worth a look (Q384), as data: `id` names the text (profile.hint.<id> of the UI strings), `values` fill it, `target`
 * is the element to open. Hints point at a place; nothing is changed by them.
 */
export interface Hint {
  id: string;
  level: "high" | "medium" | "low";
  target?: string;
  /** Block path inside a procedure. */
  block?: string;
  values: Record<string, string | number>;
  /** Where it comes from: the project's files, or the numbers of a run. */
  from: "project" | "run";
}

/** Blocks that look at every entity around or run a command: cheap once, dear every tick. */
const SEARCHES = /^(for_each_entity|world_nearest_entity|world_nearest_entity_in_box|world_nearest_player|world_entity_count)$/;
const COMMANDS = /^(\w+_)?run_command$/;
const PER_FRAME = /overlay_display|overlay_condition|gui_widget|item_glow|entity_model_transparent|animation_condition/;
const TICK = /tick/;

interface Found { path: string; block: string; procedure: string; range?: number }

/** The matching blocks of a procedure and of the procedures it calls, with where they are. */
function find(id: string, programs: ReadonlyMap<string, ProcedureIR>, match: RegExp, seen = new Set<string>()): Found[] {
  const ir = programs.get(id);
  if (!ir || seen.has(id)) return [];
  seen.add(id);
  const out: Found[] = [];
  for (const { node, path, stack } of walkNodes(ir)) {
    if (node.disabled || ir.stacks[stack].blocks[0]?.block !== "start") continue;
    if (match.test(node.block)) out.push({ path, block: node.block, procedure: id, ...rangeOf(node) });
    if (node.block.startsWith("call_procedure")) out.push(...find(String(node.fields?.procedure ?? ""), programs, match, seen));
  }
  return out;
}
function rangeOf(node: BlockNode): { range?: number } {
  const value = node.inputs?.range;
  const number = typeof value === "number" ? value : undefined;
  return number === undefined ? {} : { range: number };
}

/** What runs a procedure often: global tick triggers and element fields with a tick trigger; or every frame on the client. */
function frequentRuns(project: ModProject): { procedure: string; by: string; perFrame: boolean }[] {
  const runs: { procedure: string; by: string; perFrame: boolean }[] = [];
  for (const p of project.elements.procedure ?? []) {
    const trigger = String(p.globalTrigger ?? "");
    if (/_ticks$/.test(trigger)) runs.push({ procedure: p.id, by: trigger, perFrame: false });
  }
  for (const use of procedureFieldUses(project, typeRegistry().byId)) {
    const perFrame = use.side === "client" && PER_FRAME.test(use.trigger);
    if (perFrame || TICK.test(use.trigger)) runs.push({ procedure: use.procedureId, by: `${use.typeId}/${use.elementId}.${use.fieldKey}`, perFrame });
  }
  return runs;
}

/** Hints that need no run: procedures that do dear things every tick or frame, and oversized textures. */
export function projectHints(project: ModProject, dir: string): Hint[] {
  const hints: Hint[] = [];
  const programs = new Map((project.elements.procedure ?? []).map((p: Element) => [p.id, programOf(p)]));
  const told = new Set<string>();
  const tell = (hint: Hint) => {
    const key = `${hint.id}|${hint.target}|${hint.block ?? ""}|${hint.values.by ?? ""}`;
    if (!told.has(key)) (told.add(key), hints.push(hint));
  };
  for (const run of frequentRuns(project)) {
    for (const f of find(run.procedure, programs, SEARCHES)) {
      const wide = (f.range ?? 0) >= LIMITS.wideSearch;
      tell({ id: run.perFrame ? "searchEveryFrame" : "searchEveryTick", level: run.perFrame || wide ? "high" : "medium", from: "project", target: `procedure/${f.procedure}`, block: f.path, values: { by: run.by, block: f.block, range: f.range ?? "?" } });
    }
    for (const f of find(run.procedure, programs, COMMANDS)) tell({ id: "commandEveryTick", level: "medium", from: "project", target: `procedure/${f.procedure}`, block: f.path, values: { by: run.by, block: f.block } });
    if (run.perFrame) continue;
    const blocks = [...walkNodes(programs.get(run.procedure) ?? asProgram(undefined))].length;
    if (blocks >= LIMITS.bigTickProcedure) tell({ id: "bigTickProcedure", level: "low", from: "project", target: `procedure/${run.procedure}`, values: { by: run.by, blocks } });
  }
  let pixels = 0;
  for (const path of projectPngs(dir)) {
    let size;
    try {
      size = pngSize(join(dir, path));
    } catch {
      continue;
    }
    if (!size) continue;
    pixels += size.width * size.height;
    // An animation strip is tall on purpose: its frame counts, not its height.
    const frame = size.height % size.width === 0 ? size.width : Math.max(size.width, size.height);
    if (frame > LIMITS.largeTexture) tell({ id: "largeTexture", level: frame >= LIMITS.largeTexture * 2 ? "medium" : "low", from: "project", target: path, values: { width: size.width, height: size.height, mb: mb(size.width * size.height) } });
  }
  if (mb(pixels) > LIMITS.textureMemoryMb) hints.push({ id: "textureMemory", level: "medium", from: "project", values: { mb: mb(pixels), limit: LIMITS.textureMemoryMb } });
  return sorted(hints);
}
/** Uncompressed RGBA, as the game keeps it. */
const mb = (pixels: number) => Math.round((pixels * 4) / 1024 ** 2 * 10) / 10;

/** Hints from the numbers of a run. */
export function runHints(report: Omit<ProfileReport, "hints">): Hint[] {
  const hints: Hint[] = [];
  const add = (id: string, level: Hint["level"], values: Hint["values"], target?: string, block?: string) =>
    hints.push({ id, level, from: "run", values, ...(target ? { target } : {}), ...(block ? { block } : {}) });
  if (report.samples < LIMITS.fewSamples) add("fewSamples", "low", { samples: report.samples });
  else {
    for (const e of report.elements) {
      if (e.pct < LIMITS.elementPct) break;
      const block = report.blocks.find((b) => b.element === e.element);
      add("elementShare", e.pct >= LIMITS.elementPct * 3 ? "high" : "medium", { element: e.element, pct: e.pct }, e.element, block?.block);
    }
  }
  if (report.ticks) {
    const worst = report.ticks.p99 ?? report.ticks.worst;
    if (report.ticks.mspt > LIMITS.tickMs) add("slowTicks", "high", { mspt: report.ticks.mspt, tps: report.ticks.tps });
    else if (worst > LIMITS.tickMs) add("tickSpikes", "medium", { ms: worst, mspt: report.ticks.mspt });
  }
  if (report.frames) {
    if (report.frames.low1Fps < LIMITS.lowFps) add("lowFps", report.frames.fps < LIMITS.lowFps ? "high" : "medium", { fps: report.frames.fps, low: report.frames.low1Fps });
    if (report.frames.stutters > report.seconds / 10) add("stutters", "medium", { count: report.frames.stutters, worst: report.frames.worstMs });
  }
  if (report.gc.longestMs > LIMITS.gcPauseMs) add("gcPause", "medium", { ms: report.gc.longestMs, count: report.gc.count });
  for (const e of report.allocation.elements) {
    if (e.mbPerSecond >= LIMITS.elementAllocMb) add("elementAllocation", "medium", { element: e.element, mb: e.mbPerSecond }, e.element);
  }
  if (report.waits.ms > report.seconds * LIMITS.waitMsPerSecond) add("lockWaits", "medium", { ms: report.waits.ms, count: report.waits.count });
  return sorted(hints);
}

const ORDER = { high: 0, medium: 1, low: 2 };
const sorted = (hints: Hint[]) => hints.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
