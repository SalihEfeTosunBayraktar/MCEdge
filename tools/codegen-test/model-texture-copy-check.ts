// Q370: every texture a project block model names is copied, however the model is reached: the block's own model, the models
// of multipart state rows, and parents of those (plain or "<modid>:block/<name>"). Vanilla and other-namespace references are
// left alone and a missing project texture is a warning. Generates a temp project on every engine (no Gradle).
// usage: node tools/codegen-test/model-texture-copy-check.ts
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const REPO = join(import.meta.dirname, "../..");
const dir = makeTempDir("q370-");
const project = join(dir, "p");
cpSync(join(REPO, "examples/hello"), project, { recursive: true });
let failed = false;
const check = (ok: boolean, what: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed = true; };

const MOD = "hellomcedge";
mkdirSync(join(project, "models"), { recursive: true });
mkdirSync(join(project, "textures/block"), { recursive: true });
for (const t of ["sofa_fabric", "sofa_wood", "sofa_metal", "sofa_cushion", "sofa_sprite", "sofa_path", "sofa_locked"]) cpSync(join(project, "textures/ruby_block.png"), join(project, `textures/block/${t}.png`));
const box = { from: [0, 0, 0], to: [16, 8, 16], faces: { north: { texture: "#fabric" }, up: { texture: "#extra" } } };
const write = (name: string, json: object) => writeFileSync(join(project, "models", `${name}.json`), JSON.stringify(json));
write("sofa_base", { textures: { fabric: `${MOD}:block/sofa_fabric`, particle: "minecraft:block/stone", extra: `${MOD}:block/sofa_cushion` }, elements: [box] });
write("sofa_arm", { parent: "sofa_base", textures: { wood: "block/sofa_wood", path: "textures/block/sofa_path" } });
write("sofa_leg", { parent: `${MOD}:block/sofa_base`, textures: { metal: `${MOD}:block/sofa_metal`, sprite: { sprite: `${MOD}:block/sofa_sprite`, force_translucent: true }, gone: `${MOD}:block/sofa_missing` } });
const blockFile = join(project, "elements/blocks/sofa.json");
const sofa = JSON.parse(readFileSync(join(project, "elements/blocks/ruby_block.json"), "utf8"));
Object.assign(sofa, {
  id: "sofa", name: "Sofa", renderType: 2, customModelName: "sofa_arm", multipartModel: true, hasTransparency: true, transparencyType: "CUTOUT",
  customProperties: [{ name: "arm", type: "logic", value: "false" }, { name: "leg", type: "logic", value: "false" }],
  states: [
    { stateMap: { arm: "true" }, textureTop: "", textureLeft: "", textureFront: "", textureRight: "", textureBack: "", particleTexture: "", hasCustomBoundingBox: false, texture: "textures/ruby_block.png", renderType: 2, customModelName: "sofa_leg" },
  ],
});
writeFileSync(blockFile, JSON.stringify(sofa, null, 2));

const findModel = (dir: string, name: string): { textures: Record<string, unknown> } =>
  JSON.parse(readFileSync(join(dir, (readdirSync(dir, { recursive: true }) as string[]).find((f) => basename(f) === `${name}.json`)!), "utf8"));

// A locked model the user edited by hand: its texture is not named anywhere else in the project.
const LOCKED_MODEL = `src/main/resources/assets/${MOD}/models/block/sofa_hand.json`;
const lockedText = JSON.stringify({ textures: { a: `${MOD}:block/sofa_locked`, b: `${MOD}:block/sofa_locked_gone`, c: "minecraft:block/stone", d: "#a" }, elements: [box] });

for (const engine of listEngines()) {
  const lockedFile = join(project, "locked-code/block/sofa", engine.id, LOCKED_MODEL);
  mkdirSync(dirname(lockedFile), { recursive: true });
  writeFileSync(lockedFile, lockedText);
  const gen = spawnSync("node", ["src/cli.ts", "build", project, "--target", engine.id, "--no-gradle"], { cwd: REPO, encoding: "utf8" });
  if (gen.status !== 0) { check(false, `${engine.id}: generate\n${gen.stderr}${gen.stdout}`); continue; }
  const textures = join(project, "out", engine.id, "src/main/resources/assets", MOD, "textures");
  for (const [name, via] of [["sofa_fabric", "block model"], ["sofa_cushion", "block model"], ["sofa_wood", "row model, parent"], ["sofa_metal", "row model, namespaced parent"], ["sofa_sprite", "object-form texture"], ["sofa_path", "textures/ path form"]] as const) {
    const hit = [`block/${name}.png`, `block/custom/${name}.png`].some((f) => existsSync(join(textures, f)));
    check(hit, `${engine.id}: ${name} copied (${via})`);
  }
  check(!existsSync(join(textures, "block/custom/stone.png")), `${engine.id}: a vanilla texture is not copied`);
  const out = `${gen.stdout}${gen.stderr}`;
  check(existsSync(join(textures, "block/sofa_locked.png")), `${engine.id}: texture of a locked model copied`);
  check(/sofa_locked_gone/.test(out), `${engine.id}: a locked model's missing texture is reported`);
  check(readFileSync(join(project, "out", engine.id, LOCKED_MODEL), "utf8") === lockedText, `${engine.id}: the locked model is unchanged`);
  const leg = findModel(join(project, "out", engine.id, `src/main/resources/assets/${MOD}/models`), "sofa_leg");
  check((typeof leg.textures.sprite === "string") === (engine.minecraft !== "26.3"), `${engine.id}: object-form texture only where the game reads it`);
  check(/sofa_missing/.test(out), `${engine.id}: the missing texture is reported`);
}
console.log(failed ? "FAIL" : "PASS");
process.exit(failed ? 1 : 0);
