// Q388: the advancement trigger select generates each vanilla criterion in the version's own format, and an advancement
// of an older project (no `trigger`, a stale `triggerxml`) stays the impossible custom trigger. Generated files on every
// engine (no Gradle, no game).
// usage: node tools/codegen-test/advancement-triggers-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const MOD = "trig";
const dir = makeTempDir("mcedge-q388-");
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: MOD, name: "Trig", version: "0.1.0", package: "dev.mcedge.trig", authors: ["MCEdge"], description: "Q388", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const type = typeRegistry().byId.get("advancement")!;
const write = (id: string, values: Record<string, unknown>, bare = false) => {
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  const base = { ...newElement(type, id), achievementName: id, achievementDescription: id, achievementIcon: "minecraft:stone", disableDisplay: true, ...values };
  if (bare) {
    delete (base as any).trigger;
    (base as any).triggerxml = "<xml></xml>";
  }
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify(base, null, 2));
};
write("old_project", {}, true);
write("hoard", { trigger: "inventory_changed", triggerItem: "minecraft:stone", triggerCount: 3 });
write("logs", { trigger: "inventory_changed", triggerItem: "#minecraft:logs" });
write("eat", { trigger: "consume_item", triggerItem: "minecraft:apple" });
write("kill", { trigger: "player_killed_entity", triggerEntity: "minecraft:zombie" });
write("biome", { trigger: "location", triggerBiome: "minecraft:plains" });
write("nether", { trigger: "changed_dimension", triggerDimension: "minecraft:the_nether" });
write("place", { trigger: "placed_block", triggerBlock: "minecraft:stone" });
write("bed", { trigger: "slept_in_bed" });
write("anyitem", { trigger: "consume_item", triggerItem: "" });

const entity = (mc: string, type: string) => mc === "26.3"
  ? { type: "minecraft:entity_properties", entity: "this", predicate: { "minecraft:entity_type": type } }
  : [{ condition: "minecraft:entity_properties", entity: "this", predicate: { type } }];

for (const e of listEngines()) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const mc = e.minecraft;
  const legacy = mc === "1.16.5";
  const folder = legacy ? "advancements" : "advancement";
  const criteria = (id: string) => JSON.parse(readFileSync(join(dir, "out", e.id, "src/main/resources/data", MOD, folder, `${id}.json`), "utf8")).criteria;
  const only = (id: string) => Object.values(criteria(id)) as any[];
  const at = `${e.id}:`;

  assert.deepEqual(criteria("old_project"), { custom: { trigger: "minecraft:impossible" } }, `${at} an old advancement stays custom`);
  assert.deepEqual(only("hoard"), [{ trigger: "minecraft:inventory_changed", conditions: { items: [legacy ? { item: "minecraft:stone", count: { min: 3 } } : { items: "minecraft:stone", count: { min: 3 } }] } }], `${at} inventory_changed`);
  assert.deepEqual(only("logs")[0].conditions.items, [legacy ? { tag: "minecraft:logs" } : { items: "#minecraft:logs" }], `${at} item tag`);
  assert.deepEqual(only("eat"), [{ trigger: "minecraft:consume_item", conditions: { item: legacy ? { item: "minecraft:apple" } : { items: "minecraft:apple" } } }], `${at} consume_item`);
  assert.deepEqual(only("kill"), [{ trigger: "minecraft:player_killed_entity", conditions: { entity: entity(mc, "minecraft:zombie") } }], `${at} player_killed_entity`);
  const inBiome = mc === "26.3"
    ? { type: "minecraft:entity_properties", entity: "this", predicate: { "minecraft:location": { biomes: "minecraft:plains" } } }
    : [{ condition: "minecraft:entity_properties", entity: "this", predicate: { location: { biomes: "minecraft:plains" } } }];
  assert.deepEqual(only("biome"), [{ trigger: "minecraft:location", conditions: legacy ? { location: { biome: "minecraft:plains" } } : { player: inBiome } }], `${at} location`);
  assert.deepEqual(only("nether"), [{ trigger: "minecraft:changed_dimension", conditions: { to: "minecraft:the_nether" } }], `${at} changed_dimension`);
  assert.deepEqual(only("place"), [{ trigger: "minecraft:placed_block", conditions: legacy ? { block: "minecraft:stone" } : { location: mc === "26.3" ? { type: "minecraft:match_block", blocks: "minecraft:stone" } : [{ condition: "minecraft:block_state_property", block: "minecraft:stone" }] } }], `${at} placed_block`);
  assert.deepEqual(only("bed"), [{ trigger: "minecraft:slept_in_bed" }], `${at} slept_in_bed`);
  assert.deepEqual(only("anyitem"), [{ trigger: "minecraft:consume_item" }], `${at} an empty parameter means any`);
  console.log(`${e.id} OK`);
}
console.log("advancement-triggers-check OK");
