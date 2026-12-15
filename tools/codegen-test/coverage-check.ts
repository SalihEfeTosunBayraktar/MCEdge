// KUYRUK 140: layer.json "generates" must list every field the generator uses, or the editor and the MCP coverage tool
// badge it "not generated". For each engine this changes one field of a project at a time (in every element of the
// type that shows it) and generates again without Gradle: a field that changes the output but is not declared is
// reported, and the check fails. List fields are probed too (KUYRUK 306): an undeclared list is tested by adding a default row,
// and every undeclared sub-field ("tabs.label") by changing it in the rows (a default row is added when the list is empty).
// Fields the project does not show, and field types it cannot change (textures, layouts, nested lists), are counted as not exercised.
// usage: node tools/codegen-test/coverage-check.ts [project dir] [engine ids] [--declared]   (engine ids may come first)
// Without a project dir it builds its own fixture from tools/codegen-test/spec.ts (make.ts into a temp folder, with the committed
// models/ and textures/ of tools/codegen-test/project), so it never depends on a stale local project.
// --declared also reports the opposite drift (informational, exit code unchanged): a declared field whose change leaves the
// output identical, i.e. a declaration that may be false (a field only some values, rows or other fields make effective is a false alarm).
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { typeFields, visibility, type Element, type FieldDef } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { engineCoverage } from "../../src/engines/coverage.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { generateTarget } from "../../src/generator/generate.ts";
import { MANIFEST } from "../../src/generator/output.ts";
import { TYPE_MODULES } from "../../src/generator/typeModule.ts";
import { loadProject } from "../../src/ir/storage.ts";
import type { ModProject } from "../../src/ir/types.ts";
import { makeTempDir } from "../test-temp.ts";

const args = process.argv.slice(2);
const declaredMode = args.includes("--declared");
// An argument that names an engine selects it; the first other one is the project dir.
const engineIds = new Set(listEngines().map((e) => e.id));
const positional = args.filter((a) => a !== "--declared");
const engineArgs = positional.filter((a) => engineIds.has(a));
const projectArg = positional.find((a) => !engineIds.has(a));
/** A fresh project built from spec.ts (plus the committed models and textures), in a temp folder removed on exit. */
function buildFixture(): string {
  const dir = makeTempDir("mcedge-cov-fixture-");
  for (const kept of ["models", "textures"]) {
    const from = join(import.meta.dirname, "project", kept);
    if (existsSync(from)) cpSync(from, join(dir, kept), { recursive: true });
  }
  const made = spawnSync(process.execPath, [join(import.meta.dirname, "make.ts"), dir], { encoding: "utf8" });
  if (made.status !== 0) throw new Error(`make.ts failed: ${made.stderr || made.stdout}`);
  return dir;
}
const projectDir = projectArg ?? buildFixture();
console.log(`project ${projectDir}`);
const project = loadProject(projectDir);
const registry = typeRegistry();
const procedures = (project.elements.procedure ?? []).map((p) => p.id);

/** Another value of the field, or undefined when its type is not changed by this check. */
function changed(field: FieldDef, value: unknown): unknown {
  switch (field.type) {
    case "boolean": return !value;
    case "integer": case "number": {
      const n = Number(value ?? 0), step = field.step ?? (field.type === "integer" ? 1 : 0.5);
      return field.max !== undefined && n + step > field.max ? n - step : n + step;
    }
    case "text": case "multiline": return `${String(value ?? "")}x`;
    case "color": return value === "#123456" ? "#654321" : "#123456";
    case "select": return field.options?.find((o) => o.value !== value)?.value;
    case "procedure": return procedures.find((id) => id !== value);
    case "item": case "block": return value === "minecraft:dirt" ? "minecraft:stone" : "minecraft:dirt";
    case "range": case "vector": return Array.isArray(value) ? value.map((v, i) => (i === 0 ? Number(v) + 1 : v)) : undefined;
    default: return undefined;
  }
}

/** Generated files and their hashes. */
function generate(p: ModProject, engineId: string): Map<string, string> {
  const engine = listEngines().find((e) => e.id === engineId)!;
  const out = makeTempDir("mcedge-cov-");
  try {
    generateTarget(p, projectDir, engine, out);
    const files = new Map<string, string>();
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        // The incremental-write manifest records mtimes by design; it is bookkeeping, not generated output (Q472).
        else if (name !== MANIFEST) files.set(relative(out, path), createHash("sha1").update(readFileSync(path)).digest("hex"));
      }
    };
    walk(out);
    return files;
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

const same = (a: Map<string, string>, b: Map<string, string>) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);

const engines = engineArgs.length ? engineArgs : listEngines().map((e) => e.id);
let missing = 0;
const log = console.log;
for (const engineId of engines) {
  const coverage = engineCoverage(listEngines().find((e) => e.id === engineId)!);
  console.log = () => {};
  const base = generate(project, engineId);
  const again = generate(project, engineId);
  console.log = log;
  if (!same(base, again)) throw new Error(`${engineId}: two generations of the same project differ`);
  const found: string[] = [];
  const idle: string[] = [];
  let exercised = 0, unexercised = 0;
  for (const [typeId, elements] of Object.entries(project.elements)) {
    const type = registry.byId.get(typeId);
    if (!type || !TYPE_MODULES.has(typeId) || !coverage[typeId]) continue;
    const fields = typeFields(type);
    /** Generates with every element changed by `mutate` (undefined = leave it) and says whether the output differs from `from`. */
    const probe = (label: string, mutate: (element: Element) => Element | undefined, from: Map<string, string> = base): boolean | undefined => {
      let touched = false;
      const next = elements.map((element) => {
        const result = mutate(element);
        if (!result) return element;
        touched = true;
        return result;
      });
      if (!touched) return undefined;
      console.log = () => {};
      try { return !same(from, generate({ ...project, elements: { ...project.elements, [typeId]: next } }, engineId)); }
      catch (error) { console.log = log; found.push(`${label} (changing it fails generation: ${(error as Error).message.split("\n")[0]})`); return undefined; }
      finally { console.log = log; }
    };
    for (const field of fields) {
      const declared = coverage[typeId][field.key] !== undefined;
      if (field.type === "list" && field.fields?.length) {
        const subs = field.fields;
        // A row of the list: sub-field defaults, then the given changes.
        const row = () => Object.fromEntries(subs.map((f) => [f.key, f.default]));
        const shows = (element: Element) => visibility({ fields, values: element })(field.key);
        const withRows = (element: Element, make: (rows: Record<string, unknown>[]) => Record<string, unknown>[]) =>
          ({ ...element, [field.key]: make(Array.isArray(element[field.key]) ? (element[field.key] as Record<string, unknown>[]) : []) }) as Element;
        let listGenerated = declared;
        if (!declared) {
          // The list itself: one more default row.
          const differs = probe(`${typeId}.${field.key}`, (e) => (shows(e) ? withRows(e, (rows) => [...rows, row()]) : undefined));
          if (differs === undefined) { unexercised++; continue; }
          exercised++;
          if (differs) { found.push(`${typeId}.${field.key}`); listGenerated = true; }
        }
        if (!listGenerated) continue;
        // Sub-fields: the reference has a default row in every element that shows the list, the variant changes one sub-field of every row.
        const ownRows = (e: Element) => withRows(e, (rows) => (rows.length ? rows : [row()]));
        let ref: Map<string, string> | undefined;
        console.log = () => {};
        try { ref = generate({ ...project, elements: { ...project.elements, [typeId]: elements.map((e) => (shows(e) ? ownRows(e) : e)) } }, engineId); }
        catch { ref = undefined; }
        finally { console.log = log; }
        if (!ref) { unexercised += subs.length; continue; }
        for (const sub of subs) {
          if (coverage[typeId][`${field.key}.${sub.key}`] !== undefined) continue;
          const differs = probe(`${typeId}.${field.key}.${sub.key}`, (e) => {
            if (!shows(e) || changed(sub, sub.default) === undefined) return undefined;
            return withRows(e, (rows) => (rows.length ? rows : [row()]).map((r) => ({ ...r, [sub.key]: changed(sub, r[sub.key]) })));
          }, ref);
          if (differs === undefined) { unexercised++; continue; }
          exercised++;
          if (differs) found.push(`${typeId}.${field.key}.${sub.key}`);
        }
        continue;
      }
      if (declared) {
        // Opposite drift (--declared): a declared scalar whose change leaves the output identical.
        if (!declaredMode || field.type === "list") continue;
        const differs = probe(`${typeId}.${field.key}`, (e) => {
          if (!visibility({ fields, values: e })(field.key)) return undefined;
          const value = changed(field, e[field.key]);
          return value === undefined ? undefined : ({ ...e, [field.key]: value } as Element);
        });
        if (differs === false) idle.push(`${typeId}.${field.key}`);
        continue;
      }
      // Every element of the type that shows the field gets another value.
      const differs = probe(`${typeId}.${field.key}`, (element) => {
        if (!visibility({ fields, values: element })(field.key)) return undefined;
        const value = changed(field, element[field.key]);
        return value === undefined ? undefined : ({ ...element, [field.key]: value } as Element);
      });
      if (differs === undefined) { unexercised++; continue; }
      exercised++;
      if (differs) found.push(`${typeId}.${field.key}`);
    }
  }
  missing += found.length;
  console.log(`${engineId}: ${exercised} undeclared fields changed, ${unexercised} not exercised; generated but not declared: ${found.length ? found.join(", ") : "none"}`);
  if (declaredMode) console.log(`${engineId}: declared but the output did not change (${idle.length}): ${idle.join(", ") || "none"}`);
}
process.exit(missing ? 1 : 0);
