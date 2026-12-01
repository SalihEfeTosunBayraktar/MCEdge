// Q300: every global trigger the procedure editor offers is generated on every engine (Fabric: entity_grief has no
// common hook in the game, so it is left out there with a build warning). Checks the trigger table against the editor
// options and the coverage layers, then generates the test project (no Gradle) and checks that each trigger probe of
// spec.ts is called from the mod's registration (client triggers: the client class), and that the Fabric hooks they
// need come with their events class and a registered mixin.
// Run tools/codegen-test/make.ts first when spec.ts changed.
// usage: node tools/codegen-test/triggers-check.ts [engine...]
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { pascal } from "../../src/generator/java.ts";
import { FABRIC_HOOKS, hookListeners } from "../../src/procedures/fabricHooks.ts";
import { GLOBAL_TRIGGERS, GLOBAL_TRIGGERS_BY_ID, triggerCode } from "../../src/procedures/triggers.ts";
import { Q300_TRIGGERS } from "./spec.ts";

const T = import.meta.dirname;
const ROOT = join(T, "../..");
/** Triggers an engine family leaves out, and why (also the build warning's subject). */
const LEFT_OUT: Record<string, string[]> = { fabric: ["entity_grief"] };
/** Fabric hooks only element fields use (Toss is both). */
const ELEMENT_HOOKS = ["Swing", "ItemDestroyed", "PiglinNeutral", "EffectRemoved"];

const type = JSON.parse(readFileSync(join(ROOT, "element-types/procedure/type.json"), "utf8"));
const field = type.pages.flatMap((p: { groups: { fields: { key: string }[] }[] }) => p.groups.flatMap((g) => g.fields)).find((f: { key: string }) => f.key === "globalTrigger");
const options: string[] = field.options.map((o: { value: string }) => o.value);
assert.deepEqual([...GLOBAL_TRIGGERS.map((t) => t.id)].sort(), [...options].sort(), "the trigger table and the editor's options are the same set");
for (const id of Q300_TRIGGERS) assert.ok(GLOBAL_TRIGGERS_BY_ID.has(id), `${id} is a trigger`);

const gens = (e: { minecraft: string }) => (e.minecraft === "1.16.5" ? "1.16.5" : e.minecraft.startsWith("1.21") ? "1.21.5" : "26.3");
const wanted = process.argv.slice(2);
const engines = listEngines().filter((e) => !wanted.length || wanted.includes(e.id));
assert.ok(engines.length > 0);
for (const e of engines) {
  const loader = e.loader as "forge" | "neoforge" | "fabric";
  const gen = gens(e) as "1.16.5" | "1.21.5" | "26.3";
  const left = LEFT_OUT[loader] ?? [];
  const generated = GLOBAL_TRIGGERS.filter((t) => triggerCode(t.code, gen, loader)).map((t) => t.id);
  assert.deepEqual(options.filter((id) => !generated.includes(id)), left, `${e.id}: only the known triggers are left out`);
  // The coverage layer (editor badge, build skip) lists exactly what the generator has.
  const layerFile = loader === "forge" ? "engines/forge-1.16.5/templates/layer.json" : `layers/${loader}-common/layer.json`;
  const entry = (JSON.parse(readFileSync(join(ROOT, layerFile), "utf8")).generates.procedure as string[]).find((s) => s.startsWith("globalTrigger="))!;
  assert.deepEqual(entry.slice("globalTrigger=".length).split("|").sort(), [...generated].sort(), `${e.id}: ${layerFile} lists the generated triggers`);

  const out = spawnSync("node", ["src/cli.ts", "build", join(T, "project"), "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const log = out.stdout + out.stderr;
  const java = join(T, "project/out", e.id, "src/main/java/dev/mcedge/wavethree");
  const init = readFileSync(join(java, "procedures/WavethreeModProcedures.java"), "utf8");
  const client = readFileSync(join(java, "WavethreeModClient.java"), "utf8");
  for (const id of Q300_TRIGGERS) {
    const call = `Trigger${pascal(id)}Procedure.execute(`;
    if (left.includes(id)) {
      assert.ok(log.includes(`procedure/trigger_${id}`) && !init.includes(call), `${e.id}: ${id} is reported and not generated`);
      continue;
    }
    assert.ok(!log.includes(`procedure/trigger_${id}:`), `${e.id}: trigger_${id} is not skipped\n${log.split("\n").filter((l) => l.includes(`trigger_${id}`)).join("\n")}`);
    const home = GLOBAL_TRIGGERS_BY_ID.get(id)!.side === "client" ? client : init;
    assert.ok(home.includes(call), `${e.id}: ${id} is registered in the ${home === client ? "client class" : "procedure registration"}`);
    assert.ok(existsSync(join(java, `procedures/Trigger${pascal(id)}Procedure.java`)), `${e.id}: ${id} probe procedure generated`);
  }
  if (loader === "fabric") {
    const mixins = JSON.parse(readFileSync(join(T, "project/out", e.id, "src/main/resources/wavethree.mixins.json"), "utf8"));
    // Hooks element fields listen to are checked by hooks-check.ts (Q301).
    for (const hook of FABRIC_HOOKS.filter((h) => !ELEMENT_HOOKS.includes(h.id))) {
      const used = init.includes(`${hookListeners(hook.id)}.add(`) || client.includes(`${hookListeners(hook.id)}.add(`);
      assert.ok(used, `${e.id}: hook ${hook.id} is used by a probe`);
      assert.ok(existsSync(join(java, `procedures/${hook.id}Events.java`)), `${e.id}: ${hook.id}Events generated`);
      const mixin = `${hook.id}HookMixin`;
      assert.ok(existsSync(join(java, `mixin/${mixin}.java`)), `${e.id}: ${mixin} generated`);
      assert.ok((hook.client ? mixins.client : mixins.mixins).includes(mixin), `${e.id}: ${mixin} registered as a ${hook.client ? "client" : "common"} mixin`);
    }
  }
  console.log(`${e.id}: ${generated.length - 1} triggers generated${left.length ? `, left out: ${left.join(", ")}` : ""}`);
}
console.log("triggers-check OK");
