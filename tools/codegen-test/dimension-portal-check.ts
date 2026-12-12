// Q309: a dimension's portal block, igniter and sky effects on all five engines. Generates the test project (no Gradle)
// and checks the portal, igniter and effects sources, their registrations and resources, and the layer declarations.
// Run tools/codegen-test/make.ts first when spec.ts changed.
// usage: node tools/codegen-test/dimension-portal-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { engineCoverage } from "../../src/engines/coverage.ts";
import { listEngines } from "../../src/engines/registry.ts";

const T = import.meta.dirname;
const ROOT = join(T, "../..");
const ENGINES = ["forge-1.16.5", "neoforge-1.21.5", "neoforge-26.3", "fabric-1.21.5", "fabric-26.3"];
const PORTAL_FIELDS = ["enablePortal", "portalFrame", "portalTexture", "portalUseCondition", "enableIgniter", "igniterName", "igniterUses", "igniterSound", "portalMakeCondition", "whenPortaTriggerlUsed", "onPortalTickUpdate"];
const SKY_FIELDS = ["skyType", "hasClouds", "cloudHeight", "useCustomEffects", "airColor", "sunHeightAffectsFog", "hasFog", "enableCustomSkyboxTextures", "skyboxTextureUp", "enableCustomSunMoonTextures", "sunTexture", "moonTexture"];

const engines = listEngines();
for (const id of ENGINES) {
  const gen = spawnSync("node", ["src/cli.ts", "build", join(T, "project"), "--target", id, "--no-gradle"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(gen.status, 0, `${id}: generate failed\n${gen.stdout}${gen.stderr}`);
  const out = join(T, "project/out", id, "src/main");
  const java = (path: string) => readFileSync(join(out, "java/dev/mcedge/wavethree", path), "utf8");
  const res = (path: string) => join(out, "resources", path);
  const legacy = id === "forge-1.16.5";
  const mc26 = id.endsWith("26.3");

  const portal = java("dimension/RubyRealmPortalBlock.java");
  assert.ok(/public static boolean tryLight\(/.test(portal), `${id}: frame detection`);
  assert.ok(portal.includes("\"minecraft:gold_block\""), `${id}: the frame block`);
  assert.ok(portal.includes("\"wavethree:ruby_realm\""), `${id}: the dimension it leads to`);
  assert.ok(portal.includes("\"minecraft:flame\""), `${id}: portal particles`);
  assert.ok(/AlwaysProcedure\.execute\(/.test(portal), `${id}: can travel condition`);
  assert.ok(/void randomTick\([\s\S]*EntityLogProcedure\.execute/.test(portal), `${id}: portal tick procedure`);
  if (legacy) {
    assert.ok(/implements net\.minecraftforge\.common\.util\.ITeleporter/.test(portal) && /entity\.changeDimension\(target, new Teleporter\(exit\)\)/.test(portal), `${id}: MCEdge's own teleporter`);
  } else {
    assert.ok(/implements net\.minecraft\.world\.level\.block\.Portal/.test(portal) && /entity\.setAsInsidePortal\(this, pos\)/.test(portal), `${id}: the game's Portal interface`);
    assert.ok(/getPortalDestination\(/.test(portal) && /new net\.minecraft\.world\.level\.portal\.TeleportTransition\(/.test(portal), `${id}: destination`);
    assert.equal(/InsideBlockEffectApplier effects, boolean precise/.test(portal), mc26, `${id}: entityInside signature`);
  }

  const igniter = java("dimension/RubyRealmIgniter.java");
  assert.ok(/RubyRealmPortalBlock\.tryLight\(world, pos\)/.test(igniter), `${id}: the igniter lights the portal`);
  assert.ok(/AlwaysProcedure\.execute\(/.test(igniter) && /EntityLogProcedure\.execute\(/.test(igniter), `${id}: make condition and used procedure`);
  assert.ok(igniter.includes("Opens the Ruby Realm"), `${id}: tooltip`);
  // Q343: the use sound is the registered one by id (a mod sound on every engine, 1.16.5 included), not the flint and steel constant.
  assert.ok(igniter.includes("wavethree:ruby_chime") && /SOUND_EVENTS?\.getValue\(/.test(igniter) && !/FLINTANDSTEEL_USE/.test(igniter), `${id}: igniter use sound from the field`);

  const blocks = java("init/WavethreeModPortalBlocks.java");
  const items = java("init/WavethreeModIgniters.java");
  assert.ok(blocks.includes("\"ruby_realm_portal\"") || blocks.includes("wavethree:ruby_realm_portal"), `${id}: portal block registered`);
  assert.ok(/lightLevel\(state -> 11\)/.test(blocks), `${id}: portal light`);
  assert.ok(/durability\(12\)/.test(items) && /Rarity\.RARE/.test(items), `${id}: igniter properties`);
  const mod = java("WavethreeMod.java");
  assert.ok(mod.includes("WavethreeModPortalBlocks") && mod.includes("WavethreeModIgniters"), `${id}: registries initialised`);

  assert.ok(existsSync(res("assets/wavethree/blockstates/ruby_realm_portal.json")), `${id}: blockstate`);
  assert.ok(existsSync(res("assets/wavethree/textures/block/ruby_realm_portal.png")), `${id}: portal texture`);
  assert.ok(existsSync(res("assets/wavethree/textures/item/ruby_realm.png")), `${id}: igniter texture`);
  assert.equal(existsSync(res("assets/wavethree/items/ruby_realm.json")), !legacy, `${id}: item model definition`);
  const lang = readFileSync(res("assets/wavethree/lang/en_us.json"), "utf8");
  assert.ok(lang.includes("\"item.wavethree.ruby_realm\": \"Ruby Key\"") && lang.includes("\"block.wavethree.ruby_realm_portal\""), `${id}: names`);

  const type = JSON.parse(readFileSync(res("data/wavethree/dimension_type/ruby_realm.json"), "utf8"));
  const effectsFile = join(out, "java/dev/mcedge/wavethree/client/RubyRealmDimensionEffects.java");
  if (mc26) {
    assert.ok(!existsSync(effectsFile), `${id}: sky lives in the dimension type`);
    assert.equal(type.attributes["minecraft:visual/fog_color"], "#aa3344", `${id}: fog color attribute`);
  } else {
    assert.equal(type.effects, "wavethree:ruby_realm", `${id}: own effects id`);
    const effects = readFileSync(effectsFile, "utf8");
    assert.ok(/super\(160F,/.test(effects) && /isFoggyAt[\s\S]*return true;/.test(effects) && /0\.6667D, 0\.2D, 0\.2667D/.test(effects), `${id}: clouds, fog, fog color`);
    const client = java("WavethreeModClient.java");
    assert.ok(client.includes("RubyRealmDimensionEffects"), `${id}: effects registered on the client`);
  }

  const coverage = engineCoverage(engines.find((e) => e.id === id)!).dimension;
  for (const field of PORTAL_FIELDS) assert.ok(coverage[field], `${id}: ${field} declared`);
  for (const field of SKY_FIELDS) assert.ok(coverage[field], `${id}: ${field} declared`);

  // Q319: the skybox, sun and moon textures, the class drawing them and where it hooks in.
  assert.ok(!/(skybox|sun and moon) textures are not generated/.test(gen.stdout + gen.stderr), `${id}: no sky texture warning`);
  for (const part of ["sky_realm_up", "sky_realm_west", "sky_realm_sun", "sky_realm_moon", "sky_end_north", "sky_bodies_moon"]) assert.ok(existsSync(res(`assets/wavethree/textures/environment/${part}.png`)), `${id}: ${part}`);
  const skies = readFileSync(join(out, "java/dev/mcedge/wavethree/client/DimensionSkies.java"), "utf8");
  assert.ok(/sky_realm_moon\.png"\), true\)/.test(skies) && /sky_bodies_moon\.png"\), false\)/.test(skies), `${id}: a moon twice as wide as high is a sheet of phases`);
  assert.ok(/sky_end"\), new Sky\(new [\w.]+\[\] \{.*\}, null, null/.test(skies) && /sky_bodies"\), new Sky\(null,/.test(skies), `${id}: box and bodies of each dimension`);
  assert.ok(!skies.includes("ruby_realm"), `${id}: a dimension without sky textures is left to the game`);
  const mixins = join(out, "java/dev/mcedge/wavethree/mixin/DimensionSkyMixin.java");
  assert.equal(existsSync(mixins), id.startsWith("fabric"), `${id}: the mixin is Fabric's`);
  if (id === "neoforge-26.3") assert.equal(JSON.parse(readFileSync(res("data/wavethree/dimension_type/sky_realm.json"), "utf8")).attributes["neoforge:custom_skybox"], "wavethree:sky_realm", `${id}: the dimension type names its sky`);
  if (id === "neoforge-1.21.5" || id === "forge-1.16.5") assert.ok(readFileSync(join(out, "java/dev/mcedge/wavethree/client/SkyRealmDimensionEffects.java"), "utf8").includes("DimensionSkies"), `${id}: the effects draw it`);
}
console.log("dimension-portal-check OK");
