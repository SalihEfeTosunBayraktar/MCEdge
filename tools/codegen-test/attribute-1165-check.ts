// Q381: attribute modifiers on 1.16.5 use the names attributes have there (minecraft:generic.attack_damage), in items,
// tools and potion effects; an attribute 1.16.5 does not have is left out with a warning. A null attribute closed the
// client while it listed the items. Generates (no Gradle) a project of its own; 1.21.5 keeps the ids as they are.
// usage: node tools/codegen-test/attribute-1165-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const dir = makeTempDir("mcedge-q381-");
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "attrs", name: "Attrs", version: "0.1.0", package: "dev.mcedge.attrs", authors: ["MCEdge"], description: "Q381", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
mkdirSync(join(dir, "textures"), { recursive: true });
cpSync(join(ROOT, "tools/codegen-test/project/textures/ruby.png"), join(dir, "textures/ruby.png"));
const T = "textures/ruby.png";
const write = (typeId: string, id: string, values: Record<string, unknown>) => {
  const type = typeRegistry().byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify({ ...newElement(type, id), name: id, ...values }));
};
const row = (attribute: string) => ({ attribute, amount: 2, operation: "ADD_VALUE", equipmentSlot: "mainhand" });
write("item", "blade", { texture: T, enableMeleeDamage: true, damageVsEntity: 5, attackSpeed: 1, attributeModifiers: [row("minecraft:max_health"), row("minecraft:scale"), row("minecraft:generic.luck"), row("other:power")] });
write("tool", "multi", { texture: T, toolType: "MultiTool" });
write("potion_effect", "might", { effectName: "Might", icon: T, modifiers: [{ attribute: "minecraft:attack_damage", amount: 1, operation: "ADD_VALUE" }, { attribute: "minecraft:scale", amount: 1, operation: "ADD_VALUE" }] });

const gen = (engine: string) => {
  const r = spawnSync("node", ["src/cli.ts", "build", dir, "--target", engine, "--no-gradle"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(r.status, 0, `${engine}: generate failed\n${r.stdout}${r.stderr}`);
  return r.stdout + r.stderr;
};
/** Attribute ids the generated sources look up. */
const ids = (engine: string) => {
  const src = join(dir, "out", engine, "src/main/java");
  const code = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".java")).map((f) => readFileSync(join(src, f), "utf8")).join("\n");
  return [...new Set([...code.matchAll(/ATTRIBUTES?\.(?:getValue|get)\([^"\n]*"([a-z_:.]+)"/g)].map((m) => m[1]))].sort();
};
const warnings = gen("forge-1.16.5");
assert.deepEqual(ids("forge-1.16.5"), ["minecraft:generic.attack_damage", "minecraft:generic.attack_speed", "minecraft:generic.luck", "minecraft:generic.max_health", "other:power"]);
assert.equal([...warnings.matchAll(/1\.16\.5 has no attribute minecraft:scale/g)].length, 2, warnings);
gen("neoforge-1.21.5");
assert.ok(ids("neoforge-1.21.5").includes("minecraft:scale"));
console.log("attribute-1165-check OK");
