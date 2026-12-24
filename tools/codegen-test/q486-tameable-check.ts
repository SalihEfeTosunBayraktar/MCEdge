// Q486: tameable and breedable are independent. A tameable living entity that cannot breed is a TamableAnimal with its
// taming items, no love mode, no young and no breed goal; breedable alone stays a plain animal. Generated code on every
// engine (no Gradle); the server behaviour is in q486-q489-runtime-check.ts.
// usage: node tools/codegen-test/q486-tameable-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement, typeFields, visibility } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const dir = makeTempDir("mcedge-q486-");
const pkg = "dev.mcedge.pets";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "pets", name: "Pets", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q486", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const type = typeRegistry().byId.get("living_entity")!;
const write = (id: string, values: Record<string, unknown>) => {
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), ...values }, null, 2));
};
mkdirSync(join(dir, "textures"), { recursive: true });
writeFileSync(join(dir, "textures/mob.png"), readFileSync(join(ROOT, "examples/hello/textures/ruby_block.png")));
const mob = { mobModelTexture: "textures/mob.png", mobModelName: "Cow", mobBehaviourType: "Creature", breedTriggerItems: [{ item: "minecraft:wheat" }] };
write("pet", { ...mob, mobName: "Pet", tameable: true });
write("cattle", { ...mob, mobName: "Cattle", breedable: true });
write("dog", { ...mob, mobName: "Dog", breedable: true, tameable: true });

const base = `src/main/java/${pkg.replaceAll(".", "/")}`;
for (const e of listEngines()) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const read = (name: string) => readFileSync(join(dir, "out", e.id, base, "entity", `${name}LivingEntity.java`), "utf8");
  const [pet, cattle, dog] = [read("Pet"), read("Cattle"), read("Dog")];
  const tamable = e.id === "forge-1.16.5" ? "TameableEntity" : "TamableAnimal";
  for (const [name, code] of [["pet", pet], ["dog", dog]]) {
    assert.match(code, new RegExp(`extends [\\w.]*${tamable}\\b`), `${e.id}: ${name} is tameable`);
    assert.match(code, /this\.tame\(player\)/, `${e.id}: ${name} can be tamed by click`);
    assert.match(code, /isFood\([^)]*\) \{\s*return stack\.getItem\(\) == /, `${e.id}: ${name} has its items`);
  }
  assert.doesNotMatch(pet, /BreedGoal/, `${e.id}: a pet that cannot breed has no breed goal`);
  assert.match(pet, /getBreedOffspring\([^)]*\) \{\s*return null;/, `${e.id}: no young`);
  assert.match(pet, /canFallInLove\(\) \{\s*return false;/, `${e.id}: no love mode`);
  assert.match(dog, /BreedGoal/, `${e.id}: tameable and breedable breeds`);
  assert.doesNotMatch(dog, /canFallInLove/, `${e.id}: the breeding dog falls in love`);
  assert.doesNotMatch(cattle, new RegExp(`${tamable}|this\\.tame\\(`), `${e.id}: breedable alone is not tameable`);
  console.log(`${e.id}: generated code OK`);
}
const shown = (values: Record<string, unknown>) => {
  const visible = visibility({ fields: typeFields(type), values: { ...newElement(type, "x"), ...values } });
  return [visible("tameable"), visible("breedTriggerItems")];
};
assert.deepEqual(shown({}), [true, false]);
assert.deepEqual(shown({ tameable: true }), [true, true]);
assert.deepEqual(shown({ breedable: true }), [true, true]);
console.log("q486 ok");
