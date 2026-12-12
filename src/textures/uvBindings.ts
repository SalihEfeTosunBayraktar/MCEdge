import { projectTexturePath, resolveModel, textureOf, type BlockModelJson, type ModelElement } from "../resources/blockModel.ts";
import { flatFace, jsonModelFaces, type UvMap } from "./uvFaces.ts";

/**
 * Q348: which models draw a texture, as UV maps. Looks at the project's entities (their model, or an extra render layer),
 * blocks (built-in shape by Model type, a custom JSON model, a Java model) and items and tools (flat layer, or a JSON/Java
 * model) and returns one map per user, the first being the one the editor shows. Pure: the disk comes in through `UvIo`.
 */
export interface UvIo {
  modId: string;
  /** Project JSON model models/<name>.json (the caller follows nothing: parents are read through this too), or undefined. */
  json(name: string): BlockModelJson | undefined;
  /** Box-UV map of a Java/.bbmodel project model, or of "Biped"; undefined when the model is unknown. */
  entity(name: string): UvMap | undefined;
  /** Vanilla block models by id ("block/cube"). */
  vanilla: Record<string, BlockModelJson>;
}

type El = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown): El[] => (Array.isArray(v) ? (v as El[]).filter((r) => r && typeof r === "object") : []);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const BUILTIN_ITEM = new Set(["", "Normal", "Tool", "Ranged item"]);

export async function uvMapsFor(elements: Record<string, El[]>, path: string, io: UvIo): Promise<UvMap[]> {
  const maps: UvMap[] = [];
  const add = (source: string, model: string, faces: UvMap["faces"]) => { if (faces.length) maps.push({ source, model, texW: 16, texH: 16, faces }); };
  const addEntity = (source: string, name: string) => {
    const m = io.entity(name);
    if (m?.faces.length) maps.push({ ...m, source });
  };
  /** Faces whose texture variable ends at `path`; textures starting with "@" are project paths already. */
  const faces = (modelElements: ModelElement[], textures: Record<string, string>, base: string) =>
    jsonModelFaces(modelElements, (ref) => {
      const v = textureOf(textures, ref);
      return !!v && (v.startsWith("@") ? v.slice(1) : projectTexturePath(v, io.modId, [path])) === path;
    }, base);
  /** A project JSON model with some of its texture variables set to project paths. */
  const projectModel = async (name: string, override: Record<string, string>, base: string) => {
    const model = await resolveModel(name, io.modId, io.json, io.vanilla);
    return { elements: model.elements, faces: faces(model.elements, { ...model.textures, ...Object.fromEntries(Object.entries(override).map(([k, v]) => [k, `@${v}`])) }, base) };
  };
  const vanilla = (name: string, textures: Record<string, string>) => faces(io.vanilla[name]?.elements ?? [], textures, "block");

  for (const e of elements.living_entity ?? []) {
    const source = `living_entity/${str(e.id)}`;
    if (e.mobModelTexture === path) addEntity(source, str(e.mobModelName) || "Biped");
    for (const row of list(e.modelLayers)) if (row.texture === path && str(row.model) && row.model !== "Default") addEntity(source, str(row.model));
  }

  for (const e of elements.block ?? []) {
    const source = `block/${str(e.id)}`;
    const render = Number(e.renderType) || 10;
    const own = str(e.texture);
    const side = (key: string) => str(e[key]) || own;
    const slots = record(e.customModelTextures);
    if (render === 2) {
      const name = str(e.customModelName);
      const override = Object.fromEntries(Object.entries(slots).filter(([, v]) => typeof v === "string" && v)) as Record<string, string>;
      if (name && io.json(name)) add(source, name, (await projectModel(name, override, "block")).faces);
    } else if (render === 4) {
      if (own === path || Object.values(slots).includes(path)) addEntity(source, str(e.customModelName));
    } else if (render === 12 || render === 120 || render === 13 || render === 15 || render === 150) {
      add(source, "cross", vanilla("block/cross", { cross: `@${own}` }));
    } else if (render !== 3) {
      // Normal cube, single texture, leaves, grass block: the vanilla cube with the block's face textures.
      const single = render === 11 || render === 110;
      const t = (key: string) => `@${single ? own : side(key)}`;
      add(source, "cube", vanilla("block/cube", { down: `@${own}`, up: t("textureTop"), north: t("textureFront"), east: t("textureLeft"), south: t("textureBack"), west: t("textureRight") }));
    }
    if (str(e.itemTexture) === path) add(`${source} (item)`, "item", [flatFace("item")]);
  }

  for (const typeId of ["item", "tool"]) {
    for (const e of elements[typeId] ?? []) {
      const source = `${typeId}/${str(e.id)}`;
      const model = str(e.model);
      if (e.guiTexture === path) add(`${source} (gui)`, "item", [flatFace("item")]);
      if (e.texture !== path) continue;
      if (BUILTIN_ITEM.has(model)) add(source, model || "Normal", [flatFace("item")]);
      else if (io.json(model)) {
        // The item's texture fills layer0 of the model; a model without elements of its own is a flat shape.
        const found = (await projectModel(model, { layer0: path }, "item")).faces;
        add(source, model, found.length ? found : [flatFace("item")]);
      } else addEntity(source, model);
    }
  }
  return maps;
}
