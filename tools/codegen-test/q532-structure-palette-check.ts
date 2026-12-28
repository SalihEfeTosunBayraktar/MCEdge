// Q532: from data version 5006 on (Minecraft 26.3) a structure file names a palette entry's block "id" and "properties", before
// "Name" and "Properties". The game updates a file by its data version only: old names in a file that says a new version (a
// tool wrote it), and a file saved in 26.3 used on an older engine, gave a structure of air without a word. The generated copy
// now has the names its engine reads; every other file is copied as it is, and the 3D preview reads both.
// Generated files on every engine (no Gradle); `--run [engine...]` also reads and places each file on a dedicated server.
// usage: node tools/codegen-test/q532-structure-palette-check.ts [--run [neoforge-26.3 ...]]
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { listEngines } from "../../src/engines/registry.ts";
import { parseStructure } from "../../src/resources/structureNbt.ts";
import { arena, b, blockProject, call, get, read, runEngines, set } from "./block-kit.ts";
import { tCompound, tInt, tList, tStr, writeNbt } from "./nbt.ts";

const MOD = "palq";
const FILES = ["old_names_new_version", "old_names_old_version", "new_names", "new_names_old_version", "several_palettes", "in/a_folder", "old_names_no_version"];
const vars = FILES.flatMap((_, i) => [`count${i}`, `east${i}`]);
const p = blockProject(MOD, [...vars, "pack_count"]);
const oldNames = ["Name", "Properties"], newNames = ["id", "properties"];
/** A gold block next to stairs facing east, with a chest whose own data has a "Name" that must stay. */
function structure(version: number | undefined, [name, properties]: string[], several = false): Buffer {
  const entry = (id: string, state?: Record<string, string>) => tCompound({ ...(state ? { [properties]: tCompound(Object.fromEntries(Object.entries(state).map(([k, v]) => [k, tStr(v)]))) } : {}), [name]: tStr(id) });
  const palette = tList(10, [entry("minecraft:gold_block"), entry("minecraft:oak_stairs", { facing: "east", half: "top" }), entry("minecraft:chest")]);
  return writeNbt({
    size: tList(3, [tInt(3), tInt(1), tInt(1)]),
    ...(several ? { palettes: tList(9, [palette, palette]) } : { palette }),
    blocks: tList(10, [0, 1, 2].map((x) => tCompound({ pos: tList(3, [tInt(x), tInt(0), tInt(0)]), state: tInt(x), ...(x === 2 ? { nbt: tCompound({ id: tStr("minecraft:chest"), Name: tStr("kept") }) } : {}) }))),
    entities: tList(0, []),
    ...(version === undefined ? {} : { DataVersion: tInt(version) }),
  });
}
const put = (path: string, bytes: Buffer) => { mkdirSync(dirname(join(p.dir, path)), { recursive: true }); writeFileSync(join(p.dir, path), bytes); };
const sources: Record<string, Buffer> = {
  old_names_new_version: structure(5023, oldNames), old_names_old_version: structure(2586, oldNames), new_names: structure(5023, newNames),
  new_names_old_version: structure(4325, newNames), several_palettes: structure(5023, oldNames, true), "in/a_folder": structure(5023, oldNames),
  old_names_no_version: structure(undefined, oldNames),
};
for (const [name, bytes] of Object.entries(sources)) put(`structures/${name}.nbt`, bytes);
put(`datapack/${MOD}/structures/packed.nbt`, sources.old_names_new_version);
put("structures/broken.nbt", Buffer.from("not a structure"));
// Templates in a sub-folder are copied for the structure element that names them.
p.write("structure", "house", { structure: `${MOD}:in/a_folder`, restrictionBiomes: [{ biome: "minecraft:plains" }] });
p.procedure("look", [
  ...FILES.flatMap((name, i) => {
    const structure = `${MOD}:${name}`, index = 1;
    const state = b("structure_block_state", { structure, index }, { air: false });
    return [
      set(`count${i}`, b("structure_block_count", { structure }, { air: false })),
      b("if", { cond: b("text_compare", { a: b("block_state_text", { blockstate: state }, { property: "facing" }), b: "east" }, { op: "EQUALS" }), then: [set(`east${i}`, 1)] }),
      ...[0, 1, 2].map((n) => b("block_place_state", { blockstate: b("structure_block_state", { structure, index: n }, { air: false }), x: 1 + n, y: 100 + i, z: 1 })),
    ];
  }),
  set("pack_count", b("structure_block_count", { structure: `${MOD}:packed` }, { air: false })),
]);

/** The names used in the palettes, and whether the chest's own "Name" is still there. */
function names(gzipped: Buffer): string {
  const bytes = gunzipSync(gzipped), text = bytes.toString("latin1");
  const tag = (type: number, name: string) => text.split(`${String.fromCharCode(type, 0, name.length)}${name}`).length - 1;
  assert.ok(text.includes(`\u0008\u0000\u0004Name\u0000\u0004kept`), "a chest's own data stays");
  return `Name ${tag(8, "Name") - 1} Properties ${tag(10, "Properties")} id ${tag(8, "id") - 1} properties ${tag(10, "properties")}`;
}
const OLD = "Name 3 Properties 1 id 0 properties 0", NEW = "Name 0 Properties 0 id 3 properties 1";
const failed: string[] = [];
const same = (label: string, got: string, want: string) => { if (got !== want) failed.push(`${label}: ${got}, not ${want}`); };
for (const [name, bytes] of Object.entries(sources)) same(`preview of ${name}`, parseStructure(gunzipSync(bytes)).palette.join(), "minecraft:gold_block,minecraft:oak_stairs,minecraft:chest");
for (const e of listEngines()) {
  assert.doesNotMatch(p.generate(e.id).text, /not generated|unknown/);
  const folder = join(p.dir, "out", e.id, "src/main/resources/data", MOD, e.minecraft === "1.16.5" ? "structures" : "structure");
  const v26 = e.minecraft === "26.3";
  for (const [name, source] of Object.entries({ ...sources, packed: sources.old_names_new_version })) {
    const copy = readFileSync(join(folder, `${name}.nbt`));
    // An old file on 26.3 is left to the game, which updates all of it.
    const untouched = v26 ? /old_version|no_version/.test(name) || name.startsWith("new_names") : !name.startsWith("new_names");
    if (untouched) assert.ok(copy.equals(source), `${e.id} ${name}: copied as it is`);
    else same(`${e.id} ${name}`, names(copy), (v26 ? NEW : OLD).replace(/\d/g, (n) => (name === "several_palettes" ? String(Number(n) * 2) : n)));
    assert.deepEqual(parseStructure(gunzipSync(copy)), parseStructure(gunzipSync(source)), `${e.id} ${name}: the same structure`);
  }
  assert.equal(readFileSync(join(folder, "broken.nbt"), "utf8"), "not a structure");
}
assert.deepEqual(failed, []);
console.log("generated structures and the preview OK");

const engines = runEngines();
if (engines.length) await p.run(engines, "Q532", () => [
  ...arena(), call("look"),
  ...FILES.flatMap((name, i) => [
    read(`${name}: blocks`, `count${i}`, 3), read(`${name}: stairs face east`, `east${i}`, 1),
    ...["gold_block", "oak_stairs", "chest"].map((block, x) => ({ label: `${name}: ${block} placed`, op: "read", what: "block", pos: [1 + x, 100 + i, 1], expect: { contains: `minecraft:${block}` } })),
  ]),
  read("in datapack/", "pack_count", 3),
]);
console.log("q532-structure-palette-check OK");
