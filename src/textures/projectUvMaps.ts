import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadProject } from "../ir/storage.ts";
import { loadModel, modelExists } from "../generator/mob/models.ts";
import type { GenEnv } from "../generator/typeModule.ts";
import { ROOT } from "../paths.ts";
import type { BlockModelJson } from "../resources/blockModel.ts";
import { uvMapsFor } from "./uvBindings.ts";
import { biped, modelFaces, type UvMap } from "./uvFaces.ts";

/** config/vanilla-block-models.json, read on the first request (Q348). */
let vanillaBlockModels: Record<string, BlockModelJson> | undefined;

/**
 * Q348/Q391: the UV maps of the models that draw a project texture, read from the project on disk. The first map is the one
 * the texture editor shows (IPC texture:uvMaps) and the MCP tool texture_uv_maps returns.
 */
export function projectUvMaps(dir: string, path: string): Promise<UvMap[]> {
  const project = loadProject(dir);
  const env = { projectDir: dir } as GenEnv;
  const json = (name: string) => {
    try { return JSON.parse(readFileSync(join(dir, "models", `${name}.json`), "utf8")) as BlockModelJson; } catch { return undefined; }
  };
  const entity = (name: string): UvMap | undefined => {
    if (name === "Biped") return biped();
    if (!modelExists(env, name)) return undefined;
    const m = loadModel(env, name);
    return { model: name, texW: m.texW, texH: m.texH, faces: modelFaces(m.parts) };
  };
  vanillaBlockModels ??= JSON.parse(readFileSync(join(ROOT, "config", "vanilla-block-models.json"), "utf8")) as Record<string, BlockModelJson>;
  return uvMapsFor(project.elements as Record<string, Record<string, unknown>[]>, path, { modId: project.mod.id, json, entity, vanilla: vanillaBlockModels });
}
