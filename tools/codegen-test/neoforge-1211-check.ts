// What only the neoforge-1.21.1 engine writes differently (no Gradle), next to neoforge-1.21.5 whose code it shares:
//  - leaves with a chosen particle drop it from `animateTick`, together with a client tick procedure of the same block;
//  - signs: the item takes its properties first, the wall sign takes its drops and name from the standing sign;
//  - the energy tooltip adds to a list, a click on a display slot returns an ItemInteractionResult;
//  - values the game got after 1.21.1 are not generated, and the biome's dry foliage colour counts as "not in this version".
// usage: node tools/codegen-test/neoforge-1211-check.ts
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { engineCoverage, versionUnavailable } from "../../src/engines/coverage.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { generateTarget } from "../../src/generator/generate.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const MOD = "older";
const dir = makeTempDir("mcedge-1211-");
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Older", version: "0.1.0", package: "dev.mcedge.older", authors: ["MCEdge"], description: "", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }));
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/plain.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
const texture = "textures/plain.png";
const leaves = { texture, blockBase: "Leaves", leavesParticleType: "minecraft:heart", leavesParticleChance: 0.2 };
write("procedure", "shimmer", { title: "shimmer", returnType: "none", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }] }] } });
write("block", "heart_leaves", { ...leaves, name: "Heart Leaves" });
write("block", "busy_leaves", { ...leaves, name: "Busy Leaves", onRandomUpdateEvent: "shimmer" });
write("block", "plain_leaves", { ...leaves, name: "Plain Leaves", leavesParticleType: "" });
write("block", "notice", { texture, name: "Notice", blockBase: "Sign", signEntityTexture: texture });
write("block", "rack", { texture, name: "Rack", hasInventory: true, inventorySize: 1, displaySlots: [{ slot: 0, face: "Top", x: 8, y: 16, z: 8, scale: 0.5, showCount: true }] });
write("item", "cell", { texture, name: "Cell", hasEnergyStorage: true, energyCapacity: 1000, energyShowBar: true });
write("hologram", "board", { lines: [{ kind: "text", text: "Shop" }] });
write("procedure", "open_shop", { title: "open_shop", returnType: "none", program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, { block: "hologram_place", fields: { hologram: "board" }, inputs: { name: "shop", x: 0, y: 64, z: 0, duration: 0 } }] }] } });
write("overlay", "card", { overlayTarget: "AboveEntity", worldTarget: "Entity", worldEntity: "minecraft:cow", components: [{ kind: "label", name: "a", x: 0, y: 0, text: "Cow", color: "#FFFFFF", background: "#000000", backgroundOpacity: 50 }] });

const engine = (id: string) => listEngines().find((e) => e.id === id)!;
const older = engine("neoforge-1.21.1"), newer = engine("neoforge-1.21.5");
const sources = (id: string) => {
  const out = makeTempDir(`mcedge-1211-${id}-`);
  const { warnings } = generateTarget(loadProject(dir), dir, engine(id), out);
  assert.deepEqual(warnings, [], `${id}: no warnings`);
  return (file: string) => readFileSync(join(out, "src/main/java/dev/mcedge/older", file), "utf8");
};
const old = sources(older.id), modern = sources(newer.id);

for (const name of ["HeartLeaves", "BusyLeaves"]) {
  const source = old(`block/${name}Block.java`);
  assert.equal(source.split("void animateTick(").length, 2, `${name}: one animateTick`);
  assert.match(source, /nextFloat\(\) < 0\.2F && [\s\S]*spawnParticleBelow\(world, pos, random, net\.minecraft\.core\.particles\.ParticleTypes\.HEART\)/, `${name}: the particle falls`);
}
assert.match(old("block/BusyLeavesBlock.java"), /ShimmerProcedure\.execute\(/, "the block's own client tick procedure still runs");
assert.ok(!old("block/PlainLeavesBlock.java").includes("animateTick"), "no particle chosen, none falls");
assert.ok(!modern("block/HeartLeavesBlock.java").includes("animateTick"), "1.21.5 leaves drop particles by themselves");

const sign = old("block/NoticeBlock.java");
assert.match(sign, /super\(properties[^;]*, block, /, "sign item: properties first");
assert.match(sign, /\.lootFrom\(/, "the wall sign drops what the standing one does");
assert.match(sign, /String getDescriptionId\(\)/, "and has its name");
assert.match(modern("block/NoticeBlock.java"), /overrideLootTable/, "1.21.5 keeps its own way");

assert.match(old("block/RackBlock.java"), /ItemInteractionResult useItemOn\(/, "display slot click");
assert.ok(!old("client/RackDisplayRenderer.java").includes("Vec3 camera"), "block entity renderers have no camera argument");
for (const file of ["procedures/client/OlderModHologramRender.java", "client/OlderModWorldOverlays.java"]) {
  // The font of 1.21.1 draws a background nearer than its text, which hid letters; 1.21.5 draws it behind.
  assert.match(old(file), /backdrop\(pose, buffers, [^;]*background, [^;]*;\s*font\.drawInBatch\([^;]*DisplayMode\.NORMAL, 0, /, `${file}: the background is drawn first, behind the text`);
  assert.ok(!modern(file).includes("backdrop("), `${file}: 1.21.5 draws it with the text`);
}
assert.match(old("item/CellItem.java"), /tooltip\.add\(/, "energy tooltip");

const covered = engineCoverage(older), before = engineCoverage(newer);
const lost = (type: string, key: string) => {
  const now = covered[type][key], then = before[type][key];
  assert.ok(Array.isArray(now), `${type}.${key} is limited`);
  return Array.isArray(then) ? then.filter((v) => !now.includes(v)) : [];
};
assert.deepEqual(lost("block", "soundOnStep").sort(), ["CACTUS_FLOWER", "CREAKING_HEART", "IRON", "LEAF_LITTER", "RESIN", "RESIN_BRICKS", "SPAWNER"], "sounds of later updates");
assert.deepEqual(lost("item", "animation"), ["bundle"], "use animation of a later update");
assert.deepEqual(lost("overlay", "overlayTarget"), ["TestBlockEdit", "TestInstanceBlockEdit"], "screens of a later update");
assert.ok(!(covered.block.tintType as unknown[]).includes("Dry foliage"), "tint of a later update");
assert.ok(!(covered.item["attributeModifiers.equipmentSlot"] as unknown[]).includes("saddle"), "slot of a later update");
assert.deepEqual(versionUnavailable(older), { biome: ["dryFoliageColor"] });
// Every field neoforge-1.21.5 generates is generated here, or listed as missing in the game version.
for (const [type, fields] of Object.entries(before)) for (const key of Object.keys(fields)) {
  assert.ok(covered[type]?.[key] !== undefined || versionUnavailable(older)[type]?.includes(key), `${type}.${key} is generated`);
}
console.log("PASS: neoforge-1.21.1's own code and its limits");
