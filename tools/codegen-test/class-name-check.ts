// Q322: element ids that differ only by "_" (gem2 / gem_2: one Java class) or by "_" and case (gem_b / gemb: one file on
// Windows) are reported by validation as an error naming both elements; unrelated ids, other types and recipes are not.
// Written on a temp project, no Gradle.
// usage: node tools/codegen-test/class-name-check.ts
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { makeTempDir } from "../test-temp.ts";

const dir = makeTempDir("mcedge-q322-");
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "clashes", name: "Clashes", version: "0.1.0", package: "dev.mcedge.clashes", authors: ["MCEdge"], description: "Q322", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const reg = typeRegistry();
const write = (typeId: string, ids: string[]) => {
  const type = reg.byId.get(typeId)!;
  mkdirSync(join(dir, "elements", type.folder), { recursive: true });
  for (const id of ids) writeFileSync(join(dir, "elements", type.folder, `${id}.json`), JSON.stringify(newElement(type, id), null, 2));
};
// gem2/gem_2 exact clash, gem_b/gemb case-only clash, ruby fine; the block gem2 shares ids with the items but not a class.
write("item", ["gem2", "gem_2", "gem_b", "gemb", "ruby", "ruby_ore"]);
write("block", ["gem2", "ruby_ore"]);
write("recipe", ["gem2", "gem_2"]); // data only: no class, no clash

const clashes = validateProject(loadProject(dir), dir).filter((i) => i.code === "classNameClash");
const paths = clashes.map((i) => i.path).sort();
assert.deepEqual(paths, ["item/gem_2.id", "item/gemb.id"], `later element of each pair reported, got ${JSON.stringify(paths)}`);
const exact = clashes.find((i) => i.path === "item/gem_2.id")!;
assert.ok(exact.message.includes("item/gem2") && exact.message.includes("Gem2Item"), exact.message);
const cased = clashes.find((i) => i.path === "item/gemb.id")!;
assert.ok(cased.message.includes("item/gem_b") && cased.message.includes("GemBItem") && cased.message.includes("GembItem"), cased.message);
console.log("class-name-check ok");
