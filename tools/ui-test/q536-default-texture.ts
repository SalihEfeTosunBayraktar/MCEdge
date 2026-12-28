/**
 * Q536: a new element's required texture starts as a project texture of the field's kind (or one outside any folder),
 * never as whatever sorts first: a new block, sign or portal took an armor layer.
 *   node tools/ui-test/q536-default-texture.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import en from "../../config/ui-strings/en.json" with { type: "json" };
import { assert, exampleProject, run, type App } from "./cdp.ts";
import { PIXEL } from "./fixtures.ts";

const add = (project: string, path: string) => {
  mkdirSync(dirname(join(project, path)), { recursive: true });
  writeFileSync(join(project, path), PIXEL);
};

async function create(app: App, project: string, type: string, file: string): Promise<Record<string, unknown>> {
  await app.key("n", 2); // Ctrl+N: the editor of the last new element has no New button.
  await app.waitFor(`!!document.querySelector(".addpop .popsearch input")`);
  await app.setValue(".addpop .popsearch input", type);
  await app.click(`.addpop .ptype[data-type="${type}"]`);
  await app.waitFor(`!!document.querySelector(".addpop .popform")`);
  await app.setValue(".addpop .popform input", `q536 ${type}`);
  await app.click(".addpop .popform .abtn.primary");
  const path = join(project, "elements", file, `q536_${type}.json`);
  for (let i = 0; i < 100 && !existsSync(path); i++) await app.sleep(100);
  return JSON.parse(readFileSync(path, "utf8"));
}

const sorted = exampleProject();
for (const path of ["textures/armor/aaa_layer_1.png", "textures/block/stone.png", "textures/entity/sign.png", "textures/item/gem.png"]) add(sorted, path);
await run(async (app) => {
  await app.waitFor(`document.querySelector(".tile")`, 30000);
  const block = await create(app, sorted, "block", "blocks");
  assert(block.texture === "textures/block/stone.png", `a block starts with a block texture (${block.texture})`);
  assert(block.signEntityTexture === "textures/entity/sign.png", `a sign's entity texture is an entity texture (${block.signEntityTexture})`);
  const dimension = await create(app, sorted, "dimension", "dimensions");
  assert(dimension.portalTexture === "textures/block/stone.png", `a portal starts with a block texture (${dimension.portalTexture})`);
  assert(dimension.texture === "textures/item/gem.png", `a portal igniter starts with an item texture (${dimension.texture})`);
}, { project: sorted, language: "en", width: 1500, height: 950 });

// No block folder: a texture outside any folder still fills the field, the armor layer does not.
const flat = exampleProject();
add(flat, "textures/armor/aaa_layer_1.png");
await run(async (app) => {
  await app.waitFor(`document.querySelector(".tile")`, 30000);
  const block = await create(app, flat, "block", "blocks");
  assert(typeof block.texture === "string" && /^textures\/[^/]+\.png$/.test(block.texture), `a block starts with a texture outside any folder (${block.texture})`);
  assert(block.signEntityTexture === block.texture, `so does the sign's (${block.signEntityTexture})`);
}, { project: flat, language: "en", width: 1500, height: 950 });
