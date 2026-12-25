import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { renameInto } from "../engines/toolchains.ts";
import { MOD_ID_PATTERN } from "../ir/modId.ts";
import { loadProject } from "../ir/storage.ts";
import { convertBbmodel } from "./blockbench.ts";
import { elementsNaming } from "./resourceUse.ts";
import { unzipToFolder, zipFolder } from "./zip.ts";
import { insidePath } from "../fsSafe.ts";
import { UserError } from "../userError.ts";
import { forgetFontSettings } from "./fonts.ts";

/**
 * Project resources besides textures, shared by the app (Resources view, menus) and the MCP server:
 *   sounds/<name>.ogg          sound events "<modid>:<name>"
 *   models/<name>.json|java|obj (+ .mtl), .bbmodel   custom models named "<name>"; an imported .bbmodel becomes <name>.json
 *   structures/<name>.nbt      structure templates "<modid>:<name>"
 *   fonts/<name>.ttf|otf|png   fonts "<modid>:<name>" (Q359, src/resources/fontTypes.ts)
 */
export type ResourceKind = "sound" | "model" | "structure" | "font";

export const RESOURCE_FOLDERS: Record<ResourceKind, string> = { sound: "sounds", model: "models", structure: "structures", font: "fonts" };
const ACCEPTED: Record<ResourceKind, string[]> = { sound: [".ogg"], model: [".bbmodel", ".json", ".java", ".obj", ".mtl"], structure: [".nbt"], font: [".ttf", ".otf", ".png"] };
const LISTED: Record<ResourceKind, RegExp> = { sound: /\.ogg$/, model: /\.(json|java|obj|bbmodel)$/, structure: /\.nbt$/, font: /\.(ttf|otf|png)$/ };
/** Never put into a workspace export: generated projects, build output, caches, version control. */
const EXPORT_SKIP = new Set(["out", "build", ".gradle", "run", ".git", "node_modules", "dist"]);

export const resourceExtensions = (kind: ResourceKind) => ACCEPTED[kind].map((e) => e.slice(1));

/** File names of imported resources follow resource-location rules: lower case, digits, underscores. */
export const resourceName = (name: string) => name.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || "resource";

/** Project-relative paths of a kind's files. */
export function listResources(dir: string, kind: ResourceKind): string[] {
  const folder = join(dir, RESOURCE_FOLDERS[kind]);
  return existsSync(folder) ? readdirSync(folder).filter((n) => LISTED[kind].test(n)).sort().map((n) => `${RESOURCE_FOLDERS[kind]}/${n}`) : [];
}

/**
 * Resources > Import entity model (Q408): a .bbmodel is kept as it is, as models/<name>.bbmodel, an entity model that
 * living entities and projectiles read (not converted to a JSON block model). Its textures go to textures/entity: the
 * embedded ones, else the files the project names next to it. The first texture is <name>.png, more are <name>_<n>.png;
 * a texture file already in the project is kept (it may have been painted on since).
 */
function importEntityModel(dir: string, file: string, name: string, imported: string[], warnings: string[]): void {
  const text = readFileSync(file, "utf8");
  let bb: { elements?: { type?: string }[]; textures?: { name?: string; path?: string; source?: string }[] };
  try { bb = JSON.parse(text); } catch { throw new UserError("error.resource.notBbmodel", { file: basename(file) }); }
  const label = basename(file);
  if (!(bb.elements ?? []).some((el) => !el.type || el.type === "cube")) warnings.push(`${label}: the model has no cubes`);
  if (existsSync(join(dir, "models", `${name}.java`))) warnings.push(`${label}: models/${name}.java has the same name and is read first; remove it to use the .bbmodel`);
  copyFileSync(file, join(dir, "models", `${name}.bbmodel`));
  imported.push(`models/${name}.bbmodel`);
  const folder = join(dir, "textures", "entity");
  (bb.textures ?? []).forEach((tex, i) => {
    const match = /^data:image\/png;base64,(.+)$/.exec(tex.source ?? "");
    const sibling = [tex.path, join(dirname(file), basename(tex.path ?? tex.name ?? ""))].find((p) => p && existsSync(p) && statSync(p).isFile());
    const bytes = match ? Buffer.from(match[1], "base64") : sibling ? readFileSync(sibling) : undefined;
    if (!bytes) return void warnings.push(`${label}: texture ${tex.name ?? i} is not embedded and its file is not found; save the model from Blockbench with embedded textures`);
    const target = `textures/entity/${i === 0 ? name : `${name}_${i}`}.png`;
    if (existsSync(join(dir, target))) return void warnings.push(`${label}: ${target} already exists and is kept`);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(dir, target), bytes);
    imported.push(target);
  });
  if ((bb.textures ?? []).length > 1) warnings.push(`${label}: an entity uses one texture; ${name}.png is the first, the others are kept as ${name}_<n>.png`);
}

/**
 * Copies files into the project (converting .bbmodel into a JSON block model, or keeping it as an entity model with
 * `entity`); returns the project paths written and conversion warnings.
 */
export function importResources(dir: string, kind: ResourceKind, files: string[], options: { entity?: boolean } = {}): { imported: string[]; warnings: string[] } {
  const folder = join(dir, RESOURCE_FOLDERS[kind]);
  mkdirSync(folder, { recursive: true });
  const imported: string[] = [];
  const warnings: string[] = [];
  for (const file of files) {
    const ext = extname(file).toLowerCase();
    if (!ACCEPTED[kind].includes(ext)) throw new UserError("error.resource.kind", { file: basename(file), kind, accepted: ACCEPTED[kind].join(", ") });
    const name = resourceName(basename(file, extname(file)));
    if (options.entity) {
      if (kind !== "model" || ext !== ".bbmodel") throw new UserError("error.resource.notBbmodel", { file: basename(file) });
      importEntityModel(dir, file, name, imported, warnings);
    } else if (ext === ".bbmodel") {
      const converted = convertBbmodel(readFileSync(file, "utf8"), name, loadProject(dir).mod.id);
      for (const [path, bytes] of converted.textures) {
        mkdirSync(join(dir, "textures", "block"), { recursive: true });
        writeFileSync(join(dir, path), bytes);
        imported.push(path);
      }
      writeFileSync(join(folder, `${name}.json`), JSON.stringify(converted.model, null, 2) + "\n");
      warnings.push(...converted.warnings.map((w) => `${basename(file)}: ${w}`));
      imported.push(`${RESOURCE_FOLDERS[kind]}/${name}.json`);
    } else {
      // One font per name (Q359): a font imported again in another format replaces the old file.
      if (kind === "font") for (const other of ACCEPTED.font) if (other !== ext) rmSync(join(folder, `${name}${other}`), { force: true });
      copyFileSync(file, join(folder, `${name}${ext}`));
      imported.push(`${RESOURCE_FOLDERS[kind]}/${name}${ext}`);
    }
  }
  return { imported, warnings };
}

/** Why an imported resource cannot be deleted (an element names it, or a sound event plays it); undefined when it can go. */
export function resourceBlocker(dir: string, path: string): string | undefined {
  const name = basename(path, extname(path));
  if (elementsNaming(loadProject(dir).elements)(name)) return `resource in use: ${path}`;
  // A sound file a listed sound event plays stays until the event lets go of it (KUYRUK 132).
  const events = existsSync(join(dir, "sound_events.json")) ? JSON.parse(readFileSync(join(dir, "sound_events.json"), "utf8")) as Record<string, { files?: string[] }> : {};
  const player = path.startsWith("sounds/") ? Object.entries(events).find(([event, e]) => event !== name && (e.files ?? []).includes(name)) : undefined;
  return player ? `resource in use: ${path} is a file of sound event "${player[0]}"` : undefined;
}

/** Deletes an imported resource; refused while an element names it ("<modid>:<name>" or "<name>"). */
export function deleteResource(dir: string, path: string): void {
  if (!/^(sounds|models|structures|fonts)\/[^/\\]+$/.test(path)) throw new UserError("error.resource.notOne", { path });
  const blocker = resourceBlocker(dir, path);
  if (blocker) throw new Error(blocker);
  const file = insidePath(dir, path, "path outside project", false);
  rmSync(file);
  // An OBJ model's material file goes with it.
  const mtl = file.replace(/\.obj$/, ".mtl");
  if (mtl !== file && existsSync(mtl)) rmSync(mtl);
  // A font's settings go with it (Q359).
  if (path.startsWith("fonts/")) forgetFontSettings(dir, basename(path, extname(path)));
}

/** Zips the project under a folder named after the mod id, without generated folders; returns the file count. */
export function exportWorkspace(dir: string, file: string): number {
  return zipFolder(dir, file, loadProject(dir).mod.id, (rel, isDir) => isDir && !rel.includes("/") && EXPORT_SKIP.has(rel));
}

/**
 * File > Import project from ZIP (KUYRUK 135): extracts a workspace export (File > Export workspace, or any zip holding
 * a project's mcedge.json at the top or one folder down) into a new folder under `parent`, named like the zip's
 * project folder; returns that folder. An existing folder of that name is never replaced.
 */
export async function importWorkspace(zip: string, parent: string): Promise<string> {
  mkdirSync(parent, { recursive: true });
  const temp = mkdtempSync(join(parent, ".mcedge-import-"));
  try {
    unzipToFolder(zip, temp);
    const inner = existsSync(join(temp, "mcedge.json")) ? temp
      : readdirSync(temp).map((n) => join(temp, n)).find((p) => statSync(p).isDirectory() && existsSync(join(p, "mcedge.json")));
    if (!inner) throw new UserError("error.zip.noProject", { zip: basename(zip) });
    const name = inner === temp ? loadProject(temp).mod.id : basename(inner);
    // The zip's own mod id becomes a folder name: a valid mod id only (no separators, "..", drive or UNC).
    if (inner === temp && !MOD_ID_PATTERN.test(name)) throw new UserError("error.zip.badModId", { zip: basename(zip), id: JSON.stringify(name) });
    const target = insidePath(parent, name, `${basename(zip)}: project folder ${JSON.stringify(name)} outside ${parent}`, false);
    if (existsSync(target)) throw new UserError("error.zip.folderExists", { target });
    await renameInto(inner, target);
    return target;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

/** Build & run > Clear Gradle caches (KUYRUK 135): the build output and Gradle state of each engine's generated project, made again on the next build. */
export function clearGradleCaches(dir: string): string[] {
  const out = join(dir, "out");
  if (!existsSync(out)) return [];
  const removed: string[] = [];
  for (const engine of readdirSync(out)) {
    for (const folder of ["build", ".gradle"]) {
      const path = join(out, engine, folder);
      if (!existsSync(path)) continue;
      rmSync(path, { recursive: true, force: true });
      removed.push(`out/${engine}/${folder}`);
    }
  }
  return removed;
}
