// Q327: a smithing recipe without a template writes no "template" key on 1.21.5/26.3 (an empty list does not decode);
// Forge 1.16.5 item use sounds and custom block sounds are looked up in the sound registry, never new SoundEvent objects.
// No Gradle. Run tools/codegen-test/make.ts first when spec.ts changed.
// usage: node tools/codegen-test/sounds-smithing-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const T = import.meta.dirname;
const ROOT = join(T, "../..");
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
for (const engine of ["forge-1.16.5", "neoforge-1.21.5", "neoforge-26.3"]) {
  const out = spawnSync("node", ["src/cli.ts", "build", join(T, "project"), "--target", engine, "--no-gradle"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(out.status, 0, `${engine}: generate failed\n${out.stdout}${out.stderr}`);
  const src = join(T, "project/out", engine, "src/main");
  const files = walk(src);
  const recipe = (id: string) => JSON.parse(readFileSync(files.find((f) => f.replaceAll("\\", "/").endsWith(`/${id}.json`) && /recipes?\//.test(f.replaceAll("\\", "/")))!, "utf8"));
  const plain = recipe("smithing_plain"), templated = recipe("smithing_templated");
  assert.ok(!("template" in plain), `${engine}: no template key without a template`);
  assert.ok(plain.base && plain.addition && plain.result, `${engine}: plain smithing keeps base, addition, result`);
  if (engine !== "forge-1.16.5") assert.equal(plain.type, "minecraft:smithing_transform");
  if (engine !== "forge-1.16.5") assert.ok(templated.template, `${engine}: template written when set`);
  // The sound registry class itself creates the mod's SoundEvents; only the users of sounds must look them up.
  const java = files.filter((f) => f.endsWith(".java") && !f.endsWith("ModSounds.java")).map((f) => readFileSync(f, "utf8")).join("\n");
  if (engine === "forge-1.16.5") {
    assert.ok(!/new net\.minecraft\.util\.SoundEvent\(/.test(java), `${engine}: no new SoundEvent objects`);
    assert.ok(java.includes("ForgeRegistries.SOUND_EVENTS.getValue(") && /getEatingSound\(\)[^}]*SOUND_EVENTS\.getValue/.test(java), `${engine}: use sound is a registry lookup`);
    assert.ok(/ForgeSoundType\([^;]*\(\) -> net\.minecraftforge\.registries\.ForgeRegistries\.SOUND_EVENTS\.getValue/.test(java), `${engine}: block sounds are registry lookups`);
  }
  console.log(`${engine}: ok`);
}
console.log("sounds-smithing-check OK");
