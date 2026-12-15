import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { listEngines, type Engine } from "../engines/registry.ts";
import type { ModProject } from "../ir/types.ts";
import { generatedElements } from "./generate.ts";
import { generateFresh, lineDiff, lockedElements } from "./lockedCode.ts";
import { outputExists, writeOutput } from "./output.ts";

/**
 * Code edits (Q411): small, anchored changes to generated code that survive regeneration, so a few changed lines or a
 * few added methods no longer need a full-file lock (locked-code/, KUYRUK 131). An element's edits live in
 * code-edits/<type>/<id>.json, versioned with the project. Each edit names a generated file (relative to the engine's
 * out folder) and is one of:
 *   - replace: `find` is generated text that must occur exactly `count` times (default 1); every occurrence becomes
 *     `replace`. The find text is the anchor: the rest of the file keeps following the generator.
 *   - append: `append` is code added at the end of the class body, before the file's last closing brace (the hook
 *     point every generated Java/Kotlin class has).
 * Every edit is matched against the freshly generated file. When an anchor is no longer generated (or generated a
 * different number of times, or two edits overlap), that edit is a conflict and none of that element's edits to that
 * file are applied: the file stays as generated and the conflict is reported with the nearest generated text, never a
 * half-patched file. Files of a fully locked element come from locked-code/ and are left alone.
 */
export const EDITS_DIR = "code-edits";

export interface CodeEdit {
  /** Generated file, relative to the engine's out folder ("src/main/java/com/x/entity/CarEntity.java"). */
  file: string;
  /** Engines it applies on; every engine that generates the file when omitted. */
  engines?: string[];
  find?: string;
  replace?: string;
  /** How often `find` must occur in the generated file (default 1). */
  count?: number;
  append?: string;
  note?: string;
}

export type CodeEditStatus = "applied" | "conflict" | "locked" | "absent";
export type ConflictReason = "notFound" | "count" | "overlap" | "noClassEnd" | "missing" | "withheld";

export interface CodeEditResult {
  /** "type/id" of the element the edit belongs to. */
  element: string;
  /** Index of the edit in the element's list. */
  index: number;
  engine: string;
  file: string;
  /** applied; conflict (not applied, see reason); locked (the file comes from locked-code/); absent (the engine does not generate the file). */
  status: CodeEditStatus;
  reason?: ConflictReason;
  expected?: number;
  found?: number;
  /** For a replace whose anchor is gone: the generated text nearest to it (1-based line), as a diff of anchor and now. */
  near?: { line: number; lost: { line: number; text: string }[]; added: { line: number; text: string }[] };
}

const editsFile = (dir: string, type: string, id: string) => join(dir, EDITS_DIR, type, `${id}.json`);

/** The edits of one element (none when it has no file). */
export function readCodeEdits(dir: string, type: string, id: string): CodeEdit[] {
  const file = editsFile(dir, type, id);
  if (!existsSync(file)) return [];
  const data = JSON.parse(readFileSync(file, "utf8")) as { edits?: CodeEdit[] };
  return data.edits ?? [];
}

/** Elements with code edits, as "type/id". */
export function codeEditElements(dir: string): { type: string; id: string }[] {
  const root = join(dir, EDITS_DIR);
  if (!existsSync(root)) return [];
  const out: { type: string; id: string }[] = [];
  for (const type of readdirSync(root).sort()) {
    if (!statSync(join(root, type)).isDirectory()) continue;
    for (const name of readdirSync(join(root, type)).sort()) if (name.endsWith(".json")) out.push({ type, id: name.slice(0, -".json".length) });
  }
  return out;
}

/** A problem in an edit as written (not a conflict with generated code), or undefined. */
export function editProblem(edit: CodeEdit): string | undefined {
  if (typeof edit.file !== "string" || !edit.file.trim()) return "file is required";
  if (edit.file.startsWith("/") || /^[a-zA-Z]:/.test(edit.file) || edit.file.includes("\\") || edit.file.split("/").includes("..")) return `file must be a path inside the engine's out folder with / separators: ${edit.file}`;
  const engines = listEngines().map((e) => e.id);
  const unknown = edit.engines?.find((e) => !engines.includes(e));
  if (unknown) return `unknown engine ${unknown}; one of ${engines.join(", ")}`;
  if ((edit.find !== undefined) === (edit.append !== undefined)) return "an edit has either find (with replace) or append";
  if (edit.find !== undefined) {
    if (!edit.find) return "find must not be empty";
    if (typeof edit.replace !== "string") return "replace is required with find (use \"\" to remove the text)";
    if (edit.count !== undefined && (!Number.isInteger(edit.count) || edit.count < 1)) return "count must be a whole number of 1 or more";
  } else if (!edit.append?.trim()) return "append must not be empty";
  return undefined;
}

/** Saves an element's edits (an empty list removes its file). Throws on an edit that is not well formed. */
export function writeCodeEdits(project: ModProject, dir: string, type: string, id: string, edits: CodeEdit[]): void {
  if (!project.elements[type]?.some((e) => e.id === id)) throw new Error(`no ${type} "${id}"`);
  edits.forEach((edit, i) => {
    const problem = editProblem(edit);
    if (problem) throw new Error(`edit ${i}: ${problem}`);
  });
  const file = editsFile(dir, type, id);
  if (!edits.length) {
    rmSync(file, { force: true });
    // Leave no empty folders behind.
    for (const folder of [dirname(file), join(dir, EDITS_DIR)]) if (existsSync(folder) && !readdirSync(folder).length) rmSync(folder, { recursive: true, force: true });
    return;
  }
  const clean = edits.map((e) => Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined)) as unknown as CodeEdit);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ edits: clean }, null, 2)}\n`);
}

const appliesOn = (edit: CodeEdit, engine: string) => !edit.engines || edit.engines.includes(engine);

/** Text with LF line breaks: edits are matched and applied on LF text (a textarea gives LF, and some generated files mix both). */
const lf = (text: string) => text.replace(/\r\n/g, "\n");

function occurrences(text: string, find: string): number[] {
  const at: number[] = [];
  for (let i = text.indexOf(find); i >= 0; i = text.indexOf(find, i + find.length)) at.push(i);
  return at;
}

/** How alike two lines are (0..1): equal trimmed text is 1, otherwise the Dice coefficient of their character pairs. */
function likeness(p: string, q: string): number {
  const x = p.trim();
  const y = q.trim();
  if (x === y) return x ? 1 : 0;
  if (x.length < 2 || y.length < 2) return 0;
  const pairs = new Map<string, number>();
  for (let i = 0; i < x.length - 1; i++) pairs.set(x.slice(i, i + 2), (pairs.get(x.slice(i, i + 2)) ?? 0) + 1);
  let shared = 0;
  for (let i = 0; i < y.length - 1; i++) {
    const n = pairs.get(y.slice(i, i + 2));
    if (n) (shared++, pairs.set(y.slice(i, i + 2), n - 1));
  }
  return (2 * shared) / (x.length + y.length - 2);
}

/**
 * How alike an anchor line is to a generated line: the line itself, or, when the anchor is only part of a line (the tail
 * of a class declaration, say), the stretch of the line most like it.
 */
function partLikeness(anchor: string, line: string): number {
  const a = anchor.trim();
  const t = line.trim();
  let best = likeness(a, t);
  if (a.length < 2 || t.length <= a.length || best === 1) return best;
  for (let i = 0; i + a.length <= t.length; i++) best = Math.max(best, likeness(a, t.slice(i, i + a.length)));
  return best;
}

/**
 * The generated lines nearest to a vanished anchor: the window of its size whose lines are most alike (lines less
 * than half alike count nothing), as a diff of the anchor against it.
 */
function nearest(find: string, text: string): CodeEditResult["near"] {
  const want = find.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let best = -1;
  let score = 0;
  for (let i = 0; i + want.length <= lines.length; i++) {
    let s = 0;
    for (let j = 0; j < want.length; j++) {
      const l = partLikeness(want[j], lines[i + j]);
      if (l >= 0.5) s += l;
    }
    if (s > score) (score = s, best = i);
  }
  if (best < 0) return undefined;
  const diff = lineDiff(want.join("\n"), lines.slice(best, best + want.length).join("\n"));
  return { line: best + 1, lost: diff.lost, added: diff.added.map((l) => ({ ...l, line: best + l.line })) };
}

/** Start of the line that holds the file's last closing brace: where appended members go. */
function classEnd(text: string): number {
  const brace = text.lastIndexOf("}");
  return brace < 0 ? -1 : text.lastIndexOf("\n", brace - 1) + 1;
}

interface Group { element: string; edits: { index: number; edit: CodeEdit }[] }

/**
 * Applies the edits of several elements to one generated file. An element's edits to the file apply together or not
 * at all. Returns the new text (unchanged when nothing applied) and a result per edit.
 */
export function editFile(generated: string, groups: Group[], engine: string, file: string): { text: string; results: CodeEditResult[] } {
  // A file all in CRLF is written back in CRLF; a mixed one comes out in LF.
  const crlf = generated.includes("\r\n") && !/(^|[^\r])\n/.test(generated);
  const text = lf(generated);
  const results: CodeEditResult[] = [];
  const taken: { from: number; to: number; insert: string }[] = [];
  const overlaps = (p: { from: number; to: number }, q: { from: number; to: number }) => p.from < q.to && q.from < p.to;
  for (const group of groups) {
    const planned: { from: number; to: number; insert: string; owner: number }[] = [];
    const mine: CodeEditResult[] = [];
    group.edits.forEach(({ index, edit }, owner) => {
      const result: CodeEditResult = { element: group.element, index, engine, file, status: "applied" };
      mine.push(result);
      if (edit.append !== undefined) {
        const at = classEnd(text);
        if (at < 0) Object.assign(result, { status: "conflict", reason: "noClassEnd" });
        else planned.push({ from: at, to: at, insert: `\n${lf(edit.append).replace(/^\s*\n|\s+$/g, "")}\n`, owner });
        return;
      }
      const find = lf(edit.find!);
      const at = occurrences(text, find);
      const expected = edit.count ?? 1;
      if (at.length !== expected) {
        Object.assign(result, { status: "conflict", reason: at.length ? "count" : "notFound", expected, found: at.length });
        const near = at.length ? undefined : nearest(edit.find!, text);
        if (near) result.near = near;
        return;
      }
      for (const from of at) planned.push({ from, to: from + find.length, insert: lf(edit.replace ?? ""), owner });
    });
    // An edit overlapping another of this element or one already taken from another element is a conflict.
    planned.forEach((p, i) => {
      if (mine[p.owner].status !== "applied") return;
      if (taken.some((q) => overlaps(p, q)) || planned.some((q, j) => j !== i && q.owner !== p.owner && overlaps(p, q))) Object.assign(mine[p.owner], { status: "conflict", reason: "overlap" });
    });
    if (mine.some((r) => r.status === "conflict")) {
      for (const r of mine) if (r.status === "applied") Object.assign(r, { status: "conflict", reason: "withheld" });
    } else taken.push(...planned);
    results.push(...mine);
  }
  if (!taken.length) return { text: generated, results };
  // Splice from the end so earlier offsets stay valid; inserts at one place keep their order (the sort is stable).
  const order = taken.map((t, i) => ({ ...t, i })).sort((p, q) => q.from - p.from || q.i - p.i);
  let out = text;
  for (const t of order) out = out.slice(0, t.from) + t.insert + out.slice(t.to);
  return { text: crlf ? out.replace(/\n/g, "\r\n") : out, results };
}

/** The files of an engine whose locked copy replaces generation (left alone by code edits). */
function lockedFiles(dir: string, generated: Record<string, { id: string }[]>, engine: Engine): Set<string> {
  return new Set(lockedElements(dir).filter((l) => generated[l.type]?.some((e) => e.id === l.id))
    .flatMap((l) => l.engines.find((e) => e.engine === engine.id)?.files ?? []));
}

/**
 * Plans the code edits of all elements on one engine. `read` gives a generated file's text (undefined when the engine
 * does not generate it). Returns the edited files' new texts and a result per edit.
 */
export function planCodeEdits(dir: string, generated: Record<string, { id: string }[]>, engine: Engine, read: (file: string) => string | undefined, only?: { type: string; id: string }): { files: Map<string, string>; results: CodeEditResult[] } {
  const locked = lockedFiles(dir, generated, engine);
  const byFile = new Map<string, Group[]>();
  const results: CodeEditResult[] = [];
  for (const { type, id } of codeEditElements(dir)) {
    if (only && (only.type !== type || only.id !== id)) continue;
    if (!generated[type]?.some((e) => e.id === id)) continue;
    const element = `${type}/${id}`;
    readCodeEdits(dir, type, id).forEach((edit, index) => {
      if (!appliesOn(edit, engine.id)) return;
      const groups = byFile.get(edit.file) ?? byFile.set(edit.file, []).get(edit.file)!;
      const group = groups.find((g) => g.element === element) ?? (groups.push({ element, edits: [] }), groups[groups.length - 1]);
      group.edits.push({ index, edit });
    });
  }
  const files = new Map<string, string>();
  for (const [file, groups] of byFile) {
    const all = groups.flatMap((g) => g.edits.map(({ index, edit }) => ({ element: g.element, index, edit })));
    const text = locked.has(file) ? undefined : read(file);
    if (text === undefined) {
      for (const { element, index, edit } of all) {
        const status: CodeEditStatus = locked.has(file) ? "locked" : edit.engines ? "conflict" : "absent";
        results.push({ element, index, engine: engine.id, file, status, ...(status === "conflict" ? { reason: "missing" as const } : {}) });
      }
      continue;
    }
    const edited = editFile(text, groups, engine.id, file);
    results.push(...edited.results);
    if (edited.text !== text) files.set(file, edited.text);
  }
  return { files, results };
}

/** One line per conflict, for the generation warnings (build log, regenerate_code). */
export function conflictWarning(r: CodeEditResult): string {
  const why = {
    notFound: "its anchor text is no longer generated",
    count: `its anchor text is generated ${r.found} time(s), expected ${r.expected}`,
    overlap: "it overlaps another edit",
    noClassEnd: "the file has no closing brace to add members before",
    missing: "the engine no longer generates the file",
    withheld: "another edit of this element in the file conflicts",
  }[r.reason ?? "notFound"];
  const near = r.near?.added[0] ? ` (now near line ${r.near.line}: ${r.near.added[0].text})` : "";
  return `code edit ${r.index} of ${r.element} in ${r.file} not applied: ${why}${near}`;
}

/** Writes the code edits into a generated engine folder (called by generateTarget before locked code). */
export function applyCodeEdits(dir: string, generated: Record<string, { id: string }[]>, engine: Engine, outDir: string): { edited: string[]; results: CodeEditResult[] } {
  if (!existsSync(join(dir, EDITS_DIR))) return { edited: [], results: [] };
  const { files, results } = planCodeEdits(dir, generated, engine, (file) => (outputExists(join(outDir, file)) ? readFileSync(join(outDir, file), "utf8") : undefined));
  for (const [file, text] of files) writeOutput(join(outDir, file), text);
  return { edited: [...files.keys()], results };
}

/** Results of every element's edits (or one element's) on the given engines, from fresh generation; nothing is written. */
export function codeEditResults(project: ModProject, dir: string, engineIds?: string[], only?: { type: string; id: string }): CodeEditResult[] {
  const elements = codeEditElements(dir).filter((e) => !only || (e.type === only.type && e.id === only.id));
  const wanted = new Set(elements.flatMap(({ type, id }) => readCodeEdits(dir, type, id).flatMap((e) => e.engines ?? listEngines().map((x) => x.id))));
  const results: CodeEditResult[] = [];
  for (const engine of listEngines().filter((e) => wanted.has(e.id) && (!engineIds || engineIds.includes(e.id)))) {
    const { generated } = generatedElements(project, engine);
    const fresh = generateFresh(project, dir, engine);
    results.push(...planCodeEdits(dir, generated, engine, (file) => fresh.get(file)?.toString("utf8"), only).results);
  }
  return results;
}

/**
 * Turns an edited copy of a generated file into anchored edits: each changed run of lines becomes a replace whose find
 * is the generated lines it changes, grown by context lines until it occurs once; lines added just before the class's
 * closing brace become an append (the class-end hook point).
 */
export function captureEdits(fresh: string, edited: string): Omit<CodeEdit, "file" | "engines">[] {
  const base = fresh.replace(/\r\n/g, "\n");
  const a = base.split("\n");
  const b = edited.replace(/\r\n/g, "\n").split("\n");
  // Lines with their line breaks, so finds and replaces are whole lines.
  const withBreaks = (lines: string[]) => lines.map((l, i) => (i < lines.length - 1 ? `${l}\n` : l));
  const A = withBreaks(a);
  const B = withBreaks(b);
  // Changed runs of an LCS line diff: [aFrom, aTo) of the generated file became [bFrom, bTo) of the edited one.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) (endA--, endB--);
  const x = a.slice(start, endA);
  const y = b.slice(start, endB);
  const table = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) table[i][j] = x[i] === y[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const hunks: { aFrom: number; aTo: number; bFrom: number; bTo: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      i++, j++;
      continue;
    }
    const hunk = { aFrom: start + i, aTo: start + i, bFrom: start + j, bTo: start + j };
    while ((i < x.length || j < y.length) && !(i < x.length && j < y.length && x[i] === y[j])) {
      if (j >= y.length || (i < x.length && table[i + 1][j] >= table[i][j + 1])) i++;
      else j++;
    }
    hunk.aTo = start + i;
    hunk.bTo = start + j;
    hunks.push(hunk);
  }
  // An insertion whose first line equals the line after it can slide down a line with the same result; sliding as far
  // as it goes puts members added at the end of a class before the closing brace (the diff may have put them before
  // the last method's own brace).
  hunks.forEach((h, k) => {
    const limit = hunks[k + 1]?.aFrom ?? a.length;
    while (h.aFrom === h.aTo && h.aFrom < limit && h.bFrom < h.bTo && a[h.aFrom] === b[h.bFrom]) (h.aFrom++, h.aTo++, h.bFrom++, h.bTo++);
  });
  const count = (find: string) => occurrences(base, find).length;
  const endLine = (() => {
    const at = classEnd(base);
    return at < 0 ? -1 : base.slice(0, at).split("\n").length - 1;
  })();
  const out: Omit<CodeEdit, "file" | "engines">[] = [];
  let prevTo = 0;
  for (let k = 0; k < hunks.length; k++) {
    let h = hunks[k];
    // Lines added right before the closing brace (only blank lines after it): an append to the class.
    if (h.aFrom === h.aTo && h.aFrom === endLine && a.slice(endLine + 1).every((l) => !l.trim())) {
      const added = b.slice(h.bFrom, h.bTo).join("\n").replace(/^\s*\n|\s+$/g, "");
      if (added.trim()) out.push({ append: added });
      continue;
    }
    // Grow by context (alternately the line above and below, never into the previous edit) until the find is unique;
    // a hunk the context reaches is merged in.
    let lo = h.aFrom;
    let hi = h.aTo;
    let up = true;
    for (;;) {
      const find = A.slice(lo, hi).join("");
      if (find && count(find) === 1) break;
      const canUp = lo > prevTo;
      const canDown = hi < a.length;
      if (!canUp && !canDown) break;
      if ((up && canUp) || !canDown) lo--;
      else hi++;
      up = !up;
      while (hunks[k + 1] && hi > hunks[k + 1].aFrom) {
        const next = hunks.splice(k + 1, 1)[0];
        h = { aFrom: h.aFrom, aTo: next.aTo, bFrom: h.bFrom, bTo: next.bTo };
        hi = Math.max(hi, h.aTo);
      }
    }
    const before = A.slice(lo, h.aFrom).join("");
    const after = A.slice(h.aTo, hi).join("");
    out.push({ find: A.slice(lo, hi).join(""), replace: before + B.slice(h.bFrom, h.bTo).join("") + after });
    prevTo = hi;
  }
  return out;
}

/** What the code edits dialog shows for one element on one engine. */
export interface CodeEditView {
  engine: string;
  /** Engines that generate the element. */
  engines: string[];
  /** Files the element makes or changes on this engine; `shared` ones also exist without it. */
  files: { path: string; shared: boolean; fresh: string; current: string }[];
  edits: CodeEdit[];
  results: CodeEditResult[];
}

/** Text files only: a code edit never targets an image or a sound. */
const isText = (path: string) => /\.(java|kt|json|mcmeta|toml|txt|properties|gradle|cfg)$/.test(path);

/** The element's generated files on an engine, fresh and with its edits applied, and how its edits apply there. */
export function codeEditView(project: ModProject, dir: string, type: string, id: string, engineId?: string): CodeEditView {
  if (!project.elements[type]?.some((e) => e.id === id)) throw new Error(`no ${type} "${id}"`);
  const engines = listEngines().filter((e) => generatedElements(project, e).generated[type]?.some((x) => x.id === id));
  const engine = engines.find((e) => e.id === engineId) ?? engines[0];
  const edits = readCodeEdits(dir, type, id);
  if (!engine) return { engine: engineId ?? "", engines: [], files: [], edits, results: [] };
  const withIt = generateFresh(project, dir, engine);
  const without: ModProject = { ...project, elements: { ...project.elements, [type]: project.elements[type].filter((e) => e.id !== id) } };
  const withoutIt = generateFresh(without, dir, engine);
  const edited = new Set(edits.filter((e) => appliesOn(e, engine.id)).map((e) => e.file));
  const paths = [...withIt.keys()].filter((p) => isText(p) && (edited.has(p) || !withoutIt.get(p)?.equals(withIt.get(p)!)));
  const { generated } = generatedElements(project, engine);
  const { files: changed, results } = planCodeEdits(dir, generated, engine, (file) => withIt.get(file)?.toString("utf8"), { type, id });
  const files = paths.map((path) => {
    const fresh = lf(withIt.get(path)!.toString("utf8"));
    return { path, shared: withoutIt.has(path), fresh, current: lf(changed.get(path) ?? fresh) };
  }).sort((p, q) => Number(p.shared) - Number(q.shared) || Number(!p.path.endsWith(".java")) - Number(!q.path.endsWith(".java")) || p.path.localeCompare(q.path));
  return { engine: engine.id, engines: engines.map((e) => e.id), files, edits, results };
}

/**
 * Saves the edited text of one generated file as the element's edits on that engine: the element's earlier edits of
 * that file on that engine are replaced (an edit that also covers other engines keeps them).
 */
export function saveFileEdits(project: ModProject, dir: string, type: string, id: string, engineId: string, file: string, text: string): CodeEdit[] {
  const engine = listEngines().find((e) => e.id === engineId);
  if (!engine) throw new Error(`unknown engine ${engineId}`);
  const fresh = generateFresh(project, dir, engine).get(file);
  if (!fresh) throw new Error(`${engineId} does not generate ${file}`);
  const kept: CodeEdit[] = [];
  for (const edit of readCodeEdits(dir, type, id)) {
    if (edit.file !== file || !appliesOn(edit, engineId)) kept.push(edit);
    else {
      const others = (edit.engines ?? listEngines().map((e) => e.id)).filter((e) => e !== engineId);
      if (others.length) kept.push({ ...edit, engines: others });
    }
  }
  const captured = captureEdits(fresh.toString("utf8"), text).map((e) => ({ file, engines: [engineId], ...e }));
  const edits = [...kept, ...captured];
  writeCodeEdits(project, dir, type, id, edits);
  return edits;
}
