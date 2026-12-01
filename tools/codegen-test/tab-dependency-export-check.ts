// Q330 (F14, F15, F17), Gradle-free:
//  - 1.16.5 creative tabs: "Colored blocks"/"Functional blocks" land in the 1.16.5 groups that hold those blocks, and a tab
//    1.16.5 has no counterpart for (Operator items) is a build warning naming the engine;
//  - Fabric: a required client-only dependency is "recommends" (a dedicated server has no such mod), not "depends";
//  - export: a file name pattern that gives two engines one name is found before any build.
// usage: node tools/codegen-test/tab-dependency-export-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newElement } from "../../src/elements/model.ts";
import { typeRegistry } from "../../src/elements/registry.ts";
import { DEFAULT_EXPORT_PATTERN, exportNameClash } from "../../app/shared/exportName.ts";

const ROOT = join(import.meta.dirname, "../..");
const dir = mkdtempSync(join(tmpdir(), "mcedge-q330-"));
try {
  const run = (args: string[]) => spawnSync("node", args, { cwd: ROOT, encoding: "utf8" });
  const dependencies = [
    { modId: "clientlib", version: "*", required: true, side: "client" },
    { modId: "bothlib", version: "*", required: true, side: "both" },
  ];
  writeFileSync(join(dir, "mcedge.json"), JSON.stringify({ schemaVersion: 2, mod: { id: "wavethree", name: "Wave Three", version: "0.1.0", package: "dev.mcedge.wavethree", authors: ["MCEdge"], description: "Q330", license: "MIT", website: "", credits: "", logo: "", dependencies } }, null, 2));
  const item = typeRegistry().byId.get("item")!;
  mkdirSync(join(dir, "elements", item.folder), { recursive: true });
  mkdirSync(join(dir, "textures"), { recursive: true });
  copyFileSync(join(ROOT, "tools/codegen-test/project/textures/ruby.png"), join(dir, "textures/ruby.png"));
  for (const [id, tabs] of Object.entries({ q330_colored: ["BREWING"], q330_functional: ["TRANSPORTATION"], q330_op: ["OP_BLOCKS"] })) {
    writeFileSync(join(dir, "elements", item.folder, `${id}.json`), JSON.stringify({ ...newElement(item, id), name: id, texture: "textures/ruby.png", creativeTabs: tabs }, null, 2));
  }

  const forge = run(["src/cli.ts", "build", dir, "--target", "forge-1.16.5", "--no-gradle"]);
  assert.equal(forge.status, 0, forge.stdout + forge.stderr);
  const all = readFileSync(join(dir, "out/forge-1.16.5/src/main/java/dev/mcedge/wavethree/WavethreeMod.java"), "utf8");
  const sources = (name: string) => new RegExp(String.raw`item\.${name}\(new Item\.Properties\(\)([^;]*)\)\);`).exec(all)?.[1];
  assert.equal(sources("Q330ColoredItem"), ".tab(net.minecraft.item.ItemGroup.TAB_BUILDING_BLOCKS)", "Colored blocks is Building blocks on 1.16.5");
  assert.equal(sources("Q330FunctionalItem"), ".tab(net.minecraft.item.ItemGroup.TAB_DECORATIONS)", "Functional blocks is Decorations on 1.16.5");
  assert.equal(sources("Q330OpItem"), "", "Operator items has no 1.16.5 group");
  assert.match(forge.stdout + forge.stderr, /creative tab OP_BLOCKS does not exist on forge-1\.16\.5/, "the missing tab is a warning naming the engine");

  const fabric = run(["src/cli.ts", "build", dir, "--target", "fabric-1.21.5", "--no-gradle"]);
  assert.equal(fabric.status, 0, fabric.stdout + fabric.stderr);
  const meta = JSON.parse(readFileSync(join(dir, "out/fabric-1.21.5/src/main/resources/fabric.mod.json"), "utf8"));
  assert.ok("bothlib" in meta.depends && !("clientlib" in meta.depends), "a both-sides dependency stays in depends, a client-only one is not");
  assert.ok("clientlib" in meta.recommends, "a client-only required dependency is recommended");
  const neo = run(["src/cli.ts", "build", dir, "--target", "neoforge-1.21.5", "--no-gradle"]);
  assert.equal(neo.status, 0, neo.stdout + neo.stderr);
  assert.match(readFileSync(join(dir, "out/neoforge-1.21.5/src/main/resources/META-INF/neoforge.mods.toml"), "utf8"), /clientlib[\s\S]*?side="CLIENT"/, "NeoForge keeps the side");

  const values = (loader: string, mc: string, engine: string) => ({ modid: "m", modversion: "1", loader, mc, engine });
  const engines = [values("forge", "1.16.5", "forge-1.16.5"), values("fabric", "1.21.5", "fabric-1.21.5"), values("fabric", "26.3", "fabric-26.3")];
  assert.equal(exportNameClash(DEFAULT_EXPORT_PATTERN, engines), undefined, "the default pattern names every engine apart");
  assert.equal(exportNameClash("{modid}-{modversion}.jar", engines), "m-1.jar", "no placeholder for the engine: a clash");
  assert.equal(exportNameClash("{modid}-{loader}.jar", engines), "m-fabric.jar", "{loader} alone does not tell two fabric engines apart");
  assert.equal(exportNameClash("{modid}-{engine}.jar", engines), undefined, "{engine} is enough");
  assert.equal(exportNameClash("x.jar", [engines[0]]), undefined, "one engine never clashes");
  console.log("tab-dependency-export-check OK");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
