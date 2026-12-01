// Q308: Fabric parity. Fabric 1.21.5 brews the mod's brewing recipes (any item into any item) through <Mod>Brewing and
// three common mixins (PotionBrewing, the stand's bottle slot, the stand's hopper input); both Fabric engines hide effects
// with renderStatusInHUD / renderStatusInInventory off through two client mixins that list only those effects; energy
// blocks keep a Team Reborn Energy storage, registered in EnergyStorage.SIDED and bundled into the jar, and a project
// without energy blocks does not get the library. Part 2: fluid overlay, beacon tint, enchanting power, piglin currency,
// search tab, honey cure, fluid density, and on 26.x hasPostProcess and the TRANSLUCENT texture flag. No Gradle. Run tools/codegen-test/make.ts first when spec.ts changed.
// usage: node tools/codegen-test/fabric-parity-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { engineCoverage } from "../../src/engines/coverage.ts";
import { listEngines } from "../../src/engines/registry.ts";

const T = import.meta.dirname;
const ROOT = join(T, "../..");
const walk = (d: string): string[] => (existsSync(d) ? readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)])) : []);
const generate = (project: string, engine: string) => {
  const r = spawnSync("node", ["src/cli.ts", "build", project, "--target", engine, "--no-gradle"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(r.status, 0, `${engine}: generate failed\n${r.stdout}${r.stderr}`);
  return { out: join(project, "out", engine), log: `${r.stdout}${r.stderr}` };
};
const java = (out: string, name: string) => {
  const file = walk(join(out, "src/main/java")).find((f) => f.endsWith(`${name}.java`));
  return file ? readFileSync(file, "utf8") : "";
};

for (const engine of ["fabric-1.21.5", "fabric-26.3"]) {
  const { out, log } = generate(join(T, "project"), engine);
  const mixins = JSON.parse(readFileSync(join(out, "src/main/resources/wavethree.mixins.json"), "utf8"));
  const cov = engineCoverage(listEngines().find((e) => e.id === engine)!);

  // Brewing: 1.21.5 through MCEdge's mixins, 26.3 data driven (recipe JSON).
  assert.equal(cov.recipe.recipeType, true, `${engine}: every recipe type is generated`);
  for (const f of ["brewingInputStack", "brewingIngredientStack", "brewingReturnStack"]) assert.equal(cov.recipe[f], true, `${engine}: ${f} declared`);
  assert.ok(!/recipe\/brew_/.test(log), `${engine}: no brewing recipe skipped or warned\n${log}`);
  const brewing = java(out, "WavethreeModBrewing");
  if (engine === "fabric-1.21.5") {
    assert.equal((brewing.match(/new Mix\(/g) ?? []).length, 2, `${engine}: both brewing recipes in WavethreeModBrewing`);
    assert.ok(brewing.includes('"minecraft:glass_bottle"') && brewing.includes('"wavethree:ruby"') && brewing.includes('"minecraft:experience_bottle"'), `${engine}: item recipe`);
    assert.ok(brewing.includes("TagKey.create(net.minecraft.core.registries.Registries.ITEM, net.minecraft.resources.ResourceLocation.parse(\"minecraft:coals\"))"), `${engine}: tag reagent`);
    for (const id of ["BrewingMixesMixin", "BrewingBottleSlotMixin", "BrewingStandInputMixin"]) {
      assert.ok(mixins.mixins.includes(id) && !mixins.client.includes(id), `${engine}: ${id} is a common mixin`);
      assert.ok(java(out, id).includes("dev.mcedge.wavethree.init.WavethreeModBrewing."), `${engine}: ${id} asks WavethreeModBrewing`);
    }
    const potionBrewing = java(out, "BrewingMixesMixin");
    for (const m of ["isIngredient(Lnet/minecraft/world/item/ItemStack;)Z", "hasMix(Lnet/minecraft/world/item/ItemStack;Lnet/minecraft/world/item/ItemStack;)Z",
      "mix(Lnet/minecraft/world/item/ItemStack;Lnet/minecraft/world/item/ItemStack;)Lnet/minecraft/world/item/ItemStack;"]) assert.ok(potionBrewing.includes(`method = "${m}"`), `${engine}: PotionBrewing.${m}`);
  } else {
    assert.equal(brewing, "", `${engine}: no brewing class (26.x brews from recipe JSON)`);
    const recipes = walk(join(out, "src/main/resources/data/wavethree/recipe")).filter((f) => /brew_(ruby_bottle|coal_potion)\.json$/.test(f));
    assert.equal(recipes.length, 2, `${engine}: brewing recipe JSON`);
    assert.ok(!mixins.mixins.some((id: string) => id.startsWith("Brewing")), `${engine}: no brewing mixins`);
  }

  // Potion render flags: hidden_effect is hidden in both places, hook_effect (defaults) in neither.
  assert.equal(cov.potion_effect.renderStatusInHUD, true, `${engine}: renderStatusInHUD declared`);
  assert.equal(cov.potion_effect.renderStatusInInventory, true, `${engine}: renderStatusInInventory declared`);
  const v26 = engine === "fabric-26.3";
  const places: [string, string, string][] = [
    ["EffectHudVisibilityMixin", v26 ? "net.minecraft.client.gui.Hud" : "net.minecraft.client.gui.Gui", v26 ? "extractEffects(Lnet/minecraft/client/gui/GuiGraphicsExtractor;Lnet/minecraft/client/DeltaTracker;)V" : "renderEffects(Lnet/minecraft/client/gui/GuiGraphics;Lnet/minecraft/client/DeltaTracker;)V"],
    ["EffectInventoryVisibilityMixin", "net.minecraft.client.gui.screens.inventory.EffectsInInventory", v26 ? "extractRenderState(Lnet/minecraft/client/gui/GuiGraphicsExtractor;II)V" : "renderEffects(Lnet/minecraft/client/gui/GuiGraphics;II)V"],
  ];
  for (const [id, target, method] of places) {
    const code = java(out, id);
    assert.ok(mixins.client.includes(id) && !mixins.mixins.includes(id), `${engine}: ${id} is a client mixin`);
    assert.ok(code.includes(`Mixin(${target}.class)`) && code.includes(`method = "${method}"`), `${engine}: ${id} targets ${target}.${method}`);
    assert.ok(code.includes("WavethreeModMobEffects.HIDDEN_EFFECT") && !code.includes("HOOK_EFFECT"), `${engine}: ${id} hides hidden_effect only`);
  }

  // Energy: Team Reborn Energy storage, lookup registration, bundled library.
  const tank = java(out, "RubyTankBlockEntity");
  assert.ok(tank.includes("team.reborn.energy.api.base.SimpleEnergyStorage(1000L, 200L, 100L)") && tank.includes("this.amount = 50L;"), `${engine}: ruby_tank storage with its limits and start`);
  assert.ok(tank.includes("protected void onFinalCommit()") && tank.includes("Transaction.openOuter()"), `${engine}: changes sync, procedures move in a transaction`);
  assert.ok(/team\.reborn\.energy\.api\.EnergyStorage\.SIDED\.registerForBlockEntity\(\(entity, side\) -> entity\.energyStorage\(\), [\w.]+\.RUBY_TANK\)/.test(java(out, "WavethreeMod")), `${engine}: EnergyStorage.SIDED registration`);
  const version = engine === "fabric-1.21.5" ? "4.2.0" : "5.0.0";
  const gradle = readFileSync(join(out, "build.gradle"), "utf8");
  assert.ok(gradle.includes(`include ${v26 ? "implementation" : "modImplementation"}('teamreborn:energy:${version}')`), `${engine}: Team Reborn Energy ${version} bundled`);

  // Finding 4, part 2: declared on both engines, and what each field generates.
  for (const [type, fields] of Object.entries({ block: ["displayFluidOverlay", "beaconColorModifier", "enchantPowerBonus"], item: ["isPiglinCurrency"],
    creative_tab: ["showSearch"], potion_effect: ["isCuredbyHoney"], fluid: ["density"] })) {
    for (const f of fields) assert.equal((cov as Record<string, Record<string, boolean>>)[type][f], true, `${engine}: ${type}.${f} declared`);
  }
  const mod = java(out, "WavethreeMod"), client = java(out, "WavethreeModClient"), parity = java(out, "ParityBlockBlock");
  const resources = join(out, "src/main/resources");
  const tag = (file: string) => JSON.parse(readFileSync(join(resources, file), "utf8")).values as string[];
  assert.ok(client.includes(v26 ? "FluidRenderingRegistry.setBlockTransparency(" : "FluidRenderHandlerRegistry.INSTANCE.setBlockTransparency(") && client.includes("wavethree:parity_block"), `${engine}: fluid overlay next to parity_block`);
  assert.ok(parity.includes("WavethreeModBlockHooks.BeaconTint") && parity.includes(`return ${0xff33cc66 | 0};`), `${engine}: parity_block tints the beam 0xFF33CC66`);
  assert.ok(mixins.mixins.includes("BeaconTintMixin") && java(out, "BeaconTintMixin").includes('target = "Lnet/minecraft/world/item/DyeColor;getTextureDiffuseColor()I"'), `${engine}: beacon mixin`);
  assert.ok(tag("data/minecraft/tags/block/enchantment_power_provider.json").includes("wavethree:parity_block"), `${engine}: parity_block counts as a bookshelf`);
  if (v26) {
    assert.ok(parity.includes("public float getProvidedEnchantmentPower(") && parity.includes("return 2.5F;"), `${engine}: power through Fabric API's FabricBlock`);
    assert.ok(!mixins.mixins.includes("EnchantPowerMixin") && !parity.includes("EnchantPower {"), `${engine}: no enchant power mixin`);
  } else {
    assert.ok(parity.includes("WavethreeModBlockHooks.EnchantPower") && parity.includes("return 2.5F;"), `${engine}: parity_block power 2.5`);
    assert.ok(mixins.mixins.includes("EnchantPowerMixin") && java(out, "EnchantPowerMixin").includes('method = "method_17411('), `${engine}: enchant power mixin on the slotsChanged lambda`);
  }
  assert.ok(tag("data/wavethree/tags/item/piglin_currency.json").includes("wavethree:currency_gem") && mixins.mixins.includes("PiglinCurrencyMixin")
    && java(out, "PiglinCurrencyMixin").includes('method = "isBarterCurrency(Lnet/minecraft/world/item/ItemStack;)Z"'), `${engine}: piglin currency tag and mixin`);
  assert.ok(mod.includes('backgroundTexture(CreativeModeTab.createTextureLocation("item_search"))') && mixins.client.includes("CreativeTabSearchMixin")
    && java(out, "CreativeTabSearchMixin").includes("tab == dev.mcedge.wavethree.WavethreeMod.SEARCH_TAB"), `${engine}: search tab background and client mixin`);
  assert.ok(/DefaultItemComponentEvents\.MODIFY\.register[\s\S]*Items\.HONEY_BOTTLE[\s\S]*RemoveStatusEffectsConsumeEffect\([\w.]*HIDDEN_EFFECT/.test(mod), `${engine}: honey removes hidden_effect`);
  assert.ok(mod.includes("public boolean isLighterThanAir("), `${engine}: fluid density through the transfer API attributes`);
  const legacy = java(out, "LegacyPropsBlockBlock");
  assert.ok(legacy.includes(v26 ? ".postProcess((s, w, p) -> p)" : ".hasPostProcess((s, w, p) -> true)"), `${engine}: hasPostProcess`);
  const model = readFileSync(join(resources, "assets/wavethree/models/block/parity_block.json"), "utf8");
  assert.equal(model.includes('"force_translucent": true'), v26, `${engine}: TRANSLUCENT forces translucency per texture on 26.x only`);

  const hello = generate(join(ROOT, "examples/hello"), engine);
  assert.ok(!readFileSync(join(hello.out, "build.gradle"), "utf8").includes("teamreborn"), `${engine}: no energy library without energy blocks`);
  console.log(`${engine}: brewing, effect visibility, energy and finding 4 part 2 OK`);
}
console.log("fabric-parity-check OK");
