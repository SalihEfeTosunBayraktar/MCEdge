// KUYRUK 104: NeoForge outputs register the item capability for every generated block entity, so other mods' pipes
// reach it: a side gets the block's face rules (SidedInvWrapper / WorldlyContainerWrapper), no side the whole
// inventory (InvWrapper / VanillaContainerWrapper), as 1.16.5 answers in getCapability (KUYRUK 99).
// Only block entities with an inventory are registered (Q405; Q417 updated this check, which still expected all of them).
// Generates the test project (no Gradle) on both NeoForge engines. Run tools/codegen-test/make.ts first when spec.ts changed.
// usage: node tools/codegen-test/item-capability-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const T = import.meta.dirname;
const ROOT = join(T, "../..");
const expected = {
  "neoforge-1.21.5": ["Capabilities.ItemHandler.BLOCK", "new net.neoforged.neoforge.items.wrapper.InvWrapper(entity)", "new net.neoforged.neoforge.items.wrapper.SidedInvWrapper(entity, side)"],
  "neoforge-26.3": ["Capabilities.Item.BLOCK", "net.neoforged.neoforge.transfer.item.VanillaContainerWrapper.of(entity)", "new net.neoforged.neoforge.transfer.item.WorldlyContainerWrapper(entity, side)"],
};
for (const [engine, [cap, unsided, sided]] of Object.entries(expected)) {
  const gen = spawnSync("node", ["src/cli.ts", "build", join(T, "project"), "--target", engine, "--no-gradle"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(gen.status, 0, `${engine}: generate failed\n${gen.stdout}${gen.stderr}`);
  const out = join(T, "project/out", engine, "src/main/java/dev/mcedge/wavethree");
  // Only a block entity with an inventory is a WorldlyContainer (Q405: energy, tank, vibration, model and plant block entities
  // are not), so only those are registered, and the others expose no item capability.
  const all = [...readFileSync(join(out, "init/WavethreeModBlockEntities.java"), "utf8").matchAll(/ ([A-Z0-9_]+) = REGISTRY\.register\(/g)].map((m) => m[1]);
  const pascal = (id: string) => id.toLowerCase().replace(/(^|_)([a-z0-9])/g, (_, __, c: string) => c.toUpperCase());
  const isContainer = (id: string) => (readFileSync(join(out, "block/entity", `${pascal(id)}BlockEntity.java`), "utf8").match(/^.*class .*$/m)?.[0] ?? "").includes("WorldlyContainer");
  const withInventory = all.filter(isContainer);
  assert.ok(withInventory.length > 1 && withInventory.length < all.length, `${engine}: the test project has block entities with and without an inventory`);
  const mod = readFileSync(join(out, "WavethreeMod.java"), "utf8");
  const lines = mod.split("\n").filter((l) => l.includes(cap));
  assert.equal(lines.length, withInventory.length, `${engine}: one item registration per block entity (${withInventory.join(", ")})`);
  for (const id of all.filter((id) => !withInventory.includes(id))) assert.ok(!lines.some((l) => l.includes(`.${id}.get()`)), `${engine}: ${id} has no inventory and no item capability`);
  for (const id of withInventory) {
    const line = lines.find((l) => l.includes(`.${id}.get()`));
    assert.ok(line, `${engine}: ${id} registered`);
    assert.ok(line.includes(`side == null ? ${unsided} : ${sided}`), `${engine}: ${id} sided by face, whole inventory without a side`);
  }
}
console.log("item-capability-check OK");
