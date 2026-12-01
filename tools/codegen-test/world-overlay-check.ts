// Q355: overlays drawn above players and entities: the same widgets, conditions and texts as a HUD overlay, read for the
// entity they stand over. Generated code on every engine (no Gradle); `--compile [engine...]` also compiles it with Gradle.
// usage: node tools/codegen-test/world-overlay-check.ts [--compile neoforge-26.3 fabric-1.21.5]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { overheadBox, overheadHead } from "../../src/elements/overlayLayout.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const compileAt = process.argv.indexOf("--compile");
const compiled = compileAt < 0 ? [] : process.argv.slice(compileAt + 1);

assert.deepEqual(overheadBox({ components: [{ kind: "image", x: 10, y: 20, width: 120, height: 30 }, { kind: "label", x: 500, y: 2 }] }), { x: 10, y: 20, width: 120, height: 30 });
assert.deepEqual(overheadHead({ worldScale: 1, worldOffset: 0, components: [{ kind: "image", x: 10, y: 20, width: 120, height: 30 }] }), { x: 60, y: 52, size: 20 });

const MOD = "cards";
const dir = makeTempDir("mcedge-q355-");
const pkg = "dev.mcedge.cards";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Cards", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q355", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/card.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
const program = (blocks: unknown[]) => ({ format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] });
const java = (code: string, deps: string) => ["1.16.5", "1.21.5", "26.3"].map((gen) => ({ block: "java_code", fields: { code, deps, imports: "", gen } }));
write("procedure", "is_rich", { title: "is_rich", returnType: "logic", globalTrigger: "no_ext_trigger", program: program(java("if (entity != null) return true;", "entity")) });
write("procedure", "job", { title: "job", returnType: "string", globalTrigger: "no_ext_trigger", program: program(java('if (entity != sourceentity) return "Baker";', "entity sourceentity")) });
write("procedure", "level", { title: "level", returnType: "number", globalTrigger: "no_ext_trigger", program: program(java("if (entity != null) return 1;", "entity")) });
const components = [
  { kind: "image", name: "bg", x: 100, y: 50, width: 120, height: 30, image: "textures/card.png" },
  { kind: "image", name: "badge", x: 104, y: 54, width: 16, height: 16, image: "textures/card.png", condition: "is_rich" },
  { kind: "state_image", name: "rank", x: 200, y: 54, width: 16, height: 16, stateProcedure: "level", states: [{ image: "textures/card.png" }, { image: "textures/card.png" }] },
  { kind: "label", name: "job", x: 160, y: 56, text: "Job", textProcedure: "job", color: "#ffcc00", align: "center", textScale: 0.5 },
  { kind: "label", name: "title", x: 124, y: 70, text: "Citizen", background: "#000000" },
];
write("overlay", "playerinfo", { overlayTarget: "AboveEntity", worldTarget: "Players", worldLookAt: true, worldDistance: 8, worldScale: 0.5, displayCondition: "is_rich", components });
write("overlay", "cow_card", { overlayTarget: "AboveEntity", worldTarget: "Entity", worldEntity: "minecraft:cow", components: [components[4]] });
write("overlay", "hud", { components: [components[0]] });

const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines()) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const root = join(dir, "out", e.id);
  const read = (path: string) => readFileSync(join(root, base, path), "utf8");
  const world = read("client/CardsModWorldOverlays.java");
  assert.match(world, /distance <= 64\.?0?D && entity instanceof [\w.]+Player\w* && entity != viewer && entity == looked && [\w.]*IsRichProcedure\.execute\(entity\)\) playerinfo\(/, `${e.id}: who it is drawn over`);
  assert.match(world, /ENTITY_TYPE\.getKey\(entity\.getType\(\)\)\.toString\(\)\.equals\("minecraft:cow"\)/, `${e.id}: one entity type`);
  assert.match(world, /JobProcedure\.execute\(entity, viewer\)/, `${e.id}: texts read the entity and the viewer`);
  assert.match(world, /if \([\w.]*IsRichProcedure\.execute\(entity\)\) \{\s*quad\(/, `${e.id}: a widget's condition`);
  assert.match(world, /int state = Math\.max\(0, Math\.min\(1,/, `${e.id}: state image`);
  assert.match(world, /pose\.translate\(-160\.?0?F, -80\.?0?F, 0\.0F\)/, `${e.id}: the bottom middle of the card over the head`);
  const hud = read("client/CardsModOverlays.java");
  assert.ok(/void hud\(/.test(hud) && !/playerinfo|cow_card/.test(hud), `${e.id}: the HUD class keeps only HUD overlays`);
  assert.ok(existsSync(join(root, `src/main/resources/assets/${MOD}/textures/screens/playerinfo_0.png`)), `${e.id}: textures`);
  console.log(`${e.id}: generated code OK`);
  if (compiled.includes(e.id)) {
    const run = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id], { cwd: ROOT, encoding: "utf8", windowsHide: true });
    const log = join(root, "build/mcedge-build.log");
    assert.equal(run.status, 0, `${e.id}: compile failed\n${existsSync(log) ? readFileSync(log, "utf8").slice(-6000) : run.stdout + run.stderr}`);
    console.log(`${e.id}: compiled`);
  }
}
console.log(`world-overlay-check OK (${dir})`);
