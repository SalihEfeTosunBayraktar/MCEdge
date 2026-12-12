// Q347: a potion ingredient with a potion type ("minecraft:potion{potion:minecraft:water}") is generated as the loader's
// exact-data ingredient on every engine (Forge 1.16.5 forge:nbt, NeoForge neoforge:components, Fabric fabric:components),
// a plain "minecraft:potion" stays a plain item, and validation reports unknown potions and items that carry no potion.
// No Gradle. Run tools/codegen-test/make.ts first when spec.ts changed.
// usage: node tools/codegen-test/potion-ingredient-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { validateElement, type ElementType } from "../../src/elements/model.ts";

const T = import.meta.dirname;
const ROOT = join(T, "../..");
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));

const water = { "minecraft:potion_contents": { potion: "minecraft:water" } };
for (const engine of ["forge-1.16.5", "neoforge-1.21.5", "neoforge-26.3", "fabric-1.21.5", "fabric-26.3"]) {
  const out = spawnSync("node", ["src/cli.ts", "build", join(T, "project"), "--target", engine, "--no-gradle"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(out.status, 0, `${engine}: generate failed\n${out.stdout}${out.stderr}`);
  const files = walk(join(T, "project/out", engine, "src/main")).map((f) => f.replaceAll("\\", "/"));
  const recipe = (id: string) => JSON.parse(readFileSync(files.find((f) => f.endsWith(`/${id}.json`) && /\/recipes?\//.test(f))!, "utf8"));
  const shapeless = recipe("potion_water_shapeless").ingredients[0];
  const shaped = recipe("potion_water_shaped");
  const smelting = recipe("potion_water_smelting").ingredient;
  const cutting = recipe("potion_brew_cutting").ingredient;
  assert.deepEqual(shaped.pattern, ["A", "B"], `${engine}: shaped pattern`);
  const key = shaped.key.A;
  if (engine === "forge-1.16.5") {
    const exact = { type: "forge:nbt", item: "minecraft:potion", nbt: '{Potion:"minecraft:water"}' };
    for (const ing of [shapeless, key, smelting]) assert.deepEqual(ing, exact, `${engine}: forge:nbt water bottle`);
    assert.deepEqual(cutting, { type: "forge:nbt", item: "minecraft:tipped_arrow", nbt: '{Potion:"wavethree:ruby_brew"}' }, `${engine}: mod potion arrow`);
    assert.deepEqual(shaped.key.B, { item: "minecraft:stick" }, `${engine}: plain item unchanged`);
  } else if (engine.startsWith("neoforge")) {
    const exact = { "neoforge:ingredient_type": "neoforge:components", items: "minecraft:potion", components: water };
    for (const ing of [shapeless, key, smelting]) assert.deepEqual(ing, exact, `${engine}: neoforge:components water bottle`);
    assert.deepEqual(cutting.components, { "minecraft:potion_contents": { potion: "wavethree:ruby_brew" } }, `${engine}: mod potion arrow`);
    assert.equal(shaped.key.B, "minecraft:stick", `${engine}: plain item unchanged`);
  } else {
    const exact = { "fabric:type": "fabric:components", base: "minecraft:potion", components: water };
    for (const ing of [shapeless, key, smelting]) assert.deepEqual(ing, exact, `${engine}: fabric:components water bottle`);
    assert.equal(cutting.base, "minecraft:tipped_arrow", `${engine}: mod potion arrow base`);
    assert.equal(shaped.key.B, "minecraft:stick", `${engine}: plain item unchanged`);
  }
  console.log(`${engine}: ${JSON.stringify(shapeless)}`);
}

// Validation: the potion part must be a known potion and the item a potion item; fields without potionData refuse it.
const type = JSON.parse(readFileSync(join(ROOT, "element-types/recipe/type.json"), "utf8")) as ElementType;
const ctx = { elementIds: (t: string) => new Set(t === "potion_item" ? ["ruby_brew"] : []) };
const codes = (slots: string[], extra: Record<string, unknown> = {}) => validateElement(type, {
  id: "r", recipeType: "Crafting", recipeShapeless: true, craftingBookCategory: "MISC", recipeSlots: [...slots, ...Array(9 - slots.length).fill("")],
  recipeReturnStack: "minecraft:emerald", recipeRetstackSize: 1, name: "", namespace: "mod", group: "", unlockingItems: [], ...extra,
}, ctx).map((i) => `${i.path} ${i.code}`);
assert.deepEqual(codes(["minecraft:potion{potion:minecraft:water}", "minecraft:splash_potion{potion:minecraft:long_swiftness}", "minecraft:tipped_arrow{potion:ruby_brew}", "minecraft:potion"]), []);
assert.deepEqual(codes(["minecraft:potion{potion:minecraft:watr}"]), ["recipeSlots[0] unknownRef"]);
assert.deepEqual(codes(["minecraft:potion{potion:no_such_brew}"]), ["recipeSlots[0] unknownRef"]);
assert.deepEqual(codes(["minecraft:stick{potion:minecraft:water}"]), ["recipeSlots[0] potionItem"]);
assert.deepEqual(codes(["minecraft:stick"], { recipeReturnStack: "minecraft:potion{potion:minecraft:water}" }), ["recipeReturnStack noPotionData"]);
console.log("potion-ingredient-check OK");
