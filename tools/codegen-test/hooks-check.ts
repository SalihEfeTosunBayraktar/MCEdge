// Q301: element hook fields (item, tool, armor, block, potion effect procedures the editor offers) are generated on every
// engine. Checks that each field of spec.ts Q301_HOOKS is declared in the engine's coverage layers, then generates the
// test project (no Gradle) and checks that each field's probe procedure is called from the mod's code, that triggers
// sharing one method (inventory tick, neighbour change) give one override, that the ranged items shoot, and that the
// Fabric hooks the fields use come with their events class and a registered mixin.
// Run tools/codegen-test/make.ts first when spec.ts changed.
// usage: node tools/codegen-test/hooks-check.ts [engine...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { engineCoverage } from "../../src/engines/coverage.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { pascal } from "../../src/generator/java.ts";
import { hookProbeId, Q301_HOOKS } from "./spec.ts";

const T = import.meta.dirname;
const ROOT = join(T, "../..");
/** Fields an engine family leaves out, and why. None so far. */
const LEFT_OUT: Record<string, string[]> = {};
/** MCEdge's Fabric events the hook fields listen to (src/procedures/fabricHooks.ts). */
const FABRIC_HOOKS = ["Swing", "Toss", "ItemDestroyed", "PiglinNeutral", "EffectRemoved"];

const javaFiles = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const path = join(dir, f);
  return statSync(path).isDirectory() ? javaFiles(path) : f.endsWith(".java") ? [path] : [];
});
const count = (text: string, part: string) => text.split(part).length - 1;

const wanted = process.argv.slice(2);
const engines = listEngines().filter((e) => !wanted.length || wanted.includes(e.id));
assert.ok(engines.length > 0);
for (const e of engines) {
  const left = LEFT_OUT[e.loader] ?? [];
  const coverage = engineCoverage(e);
  for (const [typeId, elements] of Object.entries(Q301_HOOKS)) {
    for (const key of new Set(Object.values(elements).flat())) {
      if (left.includes(`${typeId}.${key}`)) continue;
      assert.equal(coverage[typeId]?.[key], true, `${e.id}: ${typeId}.${key} is declared in a layer`);
    }
  }

  const out = spawnSync("node", ["src/cli.ts", "build", join(T, "project"), "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const log = out.stdout + out.stderr;
  assert.ok(!/hook_[a-z_]+:/.test(log), `${e.id}: no hook element is reported\n${log.split("\n").filter((l) => /hook_/.test(l)).join("\n")}`);
  const java = join(T, "project/out", e.id, "src/main/java/dev/mcedge/wavethree");
  const sources = javaFiles(java).filter((f) => !f.includes(`${join("procedures", "Hook")}`));
  const code = sources.map((f) => readFileSync(f, "utf8")).join("\n");
  let calls = 0;
  for (const elements of Object.values(Q301_HOOKS)) {
    for (const [element, keys] of Object.entries(elements)) {
      for (const key of keys) {
        const cls = `${pascal(hookProbeId(element, key))}Procedure`;
        assert.ok(existsSync(join(java, "procedures", `${cls}.java`)), `${e.id}: ${cls} generated`);
        assert.ok(code.includes(`${cls}.execute(`), `${e.id}: ${element}.${key} calls its procedure`);
        calls++;
      }
    }
  }
  // Shared methods: one override each, with both procedures inside.
  const item = readFileSync(join(java, "item/HookItemItem.java"), "utf8");
  assert.equal(count(item, "void inventoryTick("), 1, `${e.id}: hook_item has one inventoryTick`);
  const block = readFileSync(join(java, "block/HookBlockBlock.java"), "utf8");
  assert.equal(count(block, "void neighborChanged("), 1, `${e.id}: hook_block has one neighborChanged`);
  assert.equal(count(readFileSync(join(java, "block/HookRedstoneBlockBlock.java"), "utf8"), "void neighborChanged("), 1, `${e.id}: hook_redstone_block has one neighborChanged`);
  // Ranged items: the bow shoots on release with its stop procedure in the same override, the blaster while held.
  const bow = readFileSync(join(java, "item/HookBowItem.java"), "utf8");
  assert.equal(count(bow, " releaseUsing("), 1, `${e.id}: hook_bow has one releaseUsing`);
  assert.ok(bow.includes("shootProjectile(world, entity, itemstack,") && bow.includes("BowItem.getPowerForTime(") && bow.includes("findAmmo(entity) != null"), `${e.id}: hook_bow charges, shoots and checks ammo`);
  const blaster = readFileSync(join(java, "item/HookBlasterItem.java"), "utf8");
  assert.ok(blaster.includes(" onUseTick(") && blaster.includes("% 5 == 0) shootProjectile(") && blaster.includes("return net.minecraft.") && blaster.includes(".ItemStack.EMPTY;\n    }"), `${e.id}: hook_blaster shoots while held without ammo`);
  if (e.loader === "fabric") {
    const mixins = JSON.parse(readFileSync(join(T, "project/out", e.id, "src/main/resources/wavethree.mixins.json"), "utf8"));
    for (const hook of FABRIC_HOOKS) {
      assert.ok(code.includes(`procedures.${hook}Events.LISTENERS.add(`), `${e.id}: hook ${hook} is used by an element`);
      assert.ok(existsSync(join(java, `procedures/${hook}Events.java`)), `${e.id}: ${hook}Events generated`);
      assert.ok(mixins.mixins.includes(`${hook}HookMixin`), `${e.id}: ${hook}HookMixin registered`);
    }
  }
  console.log(`${e.id}: ${calls} hook fields generated${left.length ? `, left out: ${left.join(", ")}` : ""}`);
}
console.log("hooks-check OK");
