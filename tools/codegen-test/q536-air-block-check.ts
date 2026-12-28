// Q536: minecraft:air is a block a field can name (a dimension's sea fluid), so the block picker lists it and does not
// warn about it; as an item or entity it stays out (an empty slot is "None").
// usage: node tools/codegen-test/q536-air-block-check.ts
import assert from "node:assert/strict";
import { vanillaCatalog } from "../../src/resources/vanillaAssets.ts";

for (const minecraft of ["1.21.1", undefined]) {
  const ids = (kind: "item" | "block" | "entity") => vanillaCatalog(kind, minecraft).ids;
  assert.ok(ids("block").includes("minecraft:air"), `blocks list air (${minecraft})`);
  assert.ok(!ids("block").includes("minecraft:cave_air") && !ids("block").includes("minecraft:void_air"), "the other airs stay out");
  assert.ok(!ids("item").includes("minecraft:air") && !ids("entity").includes("minecraft:air"), "air is no item or entity choice");
}
console.log("q536 air block ok");
