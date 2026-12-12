// Q282: a java_code block has an optional loader (any | neoforge | forge | fabric) next to its gen. One procedure holds a
// java_code block for every gen x loader (plus one without the field, as an older project has it) and is generated for all
// 5 engines without Gradle: a block is emitted only where its gen and loader both match; every other one leaves the
// "not generated" note, and the build reports it. A block without the field behaves as before (any loader), unless its
// code or imports name a loader's classes (Q305): net.neoforged.* is neoforge, net.minecraftforge.* forge, net.fabricmc.*
// fabric, several of them or none is any. The project's Problems show the mismatch before the build.
// usage: node tools/codegen-test/java-code-loader-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { classify } from "../../src/ir/problems.ts";
import { loadProblemSettings, loadProject } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const dir = makeTempDir("mcedge-q282-");
const pkg = "dev.mcedge.loadercode";
writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "loadercode", name: "Loader Code", version: "0.1.0", package: pkg, authors: ["MCEdge"], description: "Q282", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } }, null, 2));
const type = typeRegistry().byId.get("procedure")!;
mkdirSync(join(dir, "elements", type.folder), { recursive: true });

const GENS = ["1.16.5", "1.21.5", "26.3"];
const LOADERS = ["legacy", "any", "neoforge", "forge", "fabric"]; // legacy: no loader field at all
// Inferred: no loader field or "any", the loader comes from the code (code) or the imports field (imports).
const INFERRED: { name: string; code: string; imports: string; loader?: string; expect: string }[] = [
  { name: "inferNeo", code: "var c = net.neoforged.neoforge.capabilities.Capabilities.ItemHandler.BLOCK;", imports: "", expect: "neoforge" },
  { name: "inferForge", code: "var c = net.minecraftforge.common.capabilities.Capability.class;", imports: "", loader: "any", expect: "forge" },
  { name: "inferFabric", code: "var c = net.fabricmc.fabric.api.transfer.v1.item.ItemStorage.SIDED;", imports: "", loader: "", expect: "fabric" },
  { name: "inferImports", code: "", imports: "net.neoforged.neoforge.items.IItemHandler", expect: "neoforge" },
  { name: "inferMixed", code: "var a = net.neoforged.neoforge.common.NeoForge.EVENT_BUS; var b = net.fabricmc.api.ModInitializer.class;", imports: "", expect: "any" },
  { name: "inferNone", code: "var c = java.util.List.of();", imports: "", expect: "any" },
  { name: "explicitWins", code: "var c = net.neoforged.neoforge.common.NeoForge.EVENT_BUS;", imports: "", loader: "fabric", expect: "fabric" },
];
const mark = (gen: string, loader: string) => `MARK_${gen.replaceAll(".", "_")}_${loader}`;
const blocks = [
  ...GENS.flatMap((gen) => LOADERS.map((loader) => ({
    block: "java_code",
    fields: { code: `System.out.println("${mark(gen, loader)}");`, deps: "", imports: "", gen, ...(loader === "legacy" ? {} : { loader }) },
  }))),
  ...GENS.flatMap((gen) => INFERRED.map((c) => ({
    block: "java_code",
    fields: { code: `System.out.println("${mark(gen, c.name)}"); ${c.code}`, deps: "", imports: c.imports, gen, ...(c.loader === undefined ? {} : { loader: c.loader }) },
  }))),
];
writeFileSync(join(dir, "elements", type.folder, "loader_probe.json"), JSON.stringify({
  ...newElement(type, "loader_probe"), title: "loader_probe", returnType: "none", globalTrigger: "no_ext_trigger",
  program: { format: 1, variables: [], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }, ...blocks] }] },
}, null, 2));

const engines = listEngines().map((e) => ({ id: e.id, loader: e.loader, gen: e.minecraft === "1.16.5" ? "1.16.5" : e.minecraft.startsWith("1.21") ? "1.21.5" : "26.3" }));
assert.equal(engines.length, 5);
const javaDir = `src/main/java/${pkg.replaceAll(".", "/")}/procedures`;
for (const e of engines) {
  const out = spawnSync("node", ["src/cli.ts", "build", dir, "--target", e.id, "--no-gradle"], { cwd: ROOT, encoding: "utf8", windowsHide: true });
  assert.equal(out.status, 0, `${e.id}: generate failed\n${out.stdout}${out.stderr}`);
  const java = readFileSync(join(dir, "out", e.id, javaDir, "LoaderProbeProcedure.java"), "utf8");
  let emitted = 0;
  const expected = [...LOADERS.map((l) => ({ name: l, loader: l === "legacy" ? "any" : l })), ...INFERRED.map((c) => ({ name: c.name, loader: c.expect }))];
  for (const gen of GENS) for (const { name, loader } of expected) {
    const should = gen === e.gen && (loader === "any" || loader === e.loader);
    assert.equal(java.includes(`"${mark(gen, name)}"`), should, `${e.id}: java_code gen ${gen} ${name} (${loader}) ${should ? "must be emitted" : "must be skipped"}`);
    if (should) emitted++;
  }
  // Same note as a gen mismatch: one per skipped block of the right Minecraft version, and the build says so.
  const skippedForLoader = expected.filter((x) => x.loader !== "any" && x.loader !== e.loader).length;
  const loaderNotes = java.split(`is not generated for ${e.loader}`).length - 1;
  assert.equal(loaderNotes, skippedForLoader, `${e.id}: a loader mismatch leaves the "not generated" note`);
  assert.ok((out.stdout + out.stderr).includes(`Java written for ${expected.find((x) => x.loader !== "any" && x.loader !== e.loader)!.loader} does nothing on ${e.loader}`), `${e.id}: the build reports the skipped block
${out.stdout}${out.stderr}`);
  console.log(`${e.id}: ${emitted} of ${GENS.length * (LOADERS.length + INFERRED.length)} blocks emitted (gen ${e.gen}, loader ${e.loader})`);
}
// Problems before the build: each block written for a loader that some engine of the project (gen of the block) does not
// have is a warning; "any" blocks and blocks of a gen no target has raise nothing.
const project = loadProject(dir);
const problemsFor = (targets: string[] | undefined) => {
  writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ ...project, mod: { ...project.mod, ...(targets ? { engines: targets } : {}) } }, null, 2));
  return classify(validateProject(loadProject(dir), dir), loadProblemSettings(dir)).shown.filter((i) => i.code === "javaCodeLoader");
};
const onFabric = problemsFor(["fabric-1.21.5"]);
// gen 1.21.5 blocks that are not fabric: neoforge, forge, inferNeo, inferForge, inferImports
assert.equal(onFabric.length, 5, `fabric-1.21.5 target: ${JSON.stringify(onFabric.map((i) => i.message))}`);
assert.ok(onFabric.every((i) => i.values?.engines === "fabric-1.21.5" && i.severity === "warning"), "the warning names the engine and is a warning");
const onAll = problemsFor(undefined);
assert.ok(onAll.length > onFabric.length, "all engines: more mismatches than fabric alone");
assert.equal(problemsFor(["neoforge-1.21.5"]).length, 5, "neoforge-1.21.5 target: forge, fabric, inferForge, inferFabric, explicitWins");
console.log(`java-code-loader-check OK (${dir})`);
