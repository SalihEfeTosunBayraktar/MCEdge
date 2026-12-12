/**
 * Q420: every generated text file uses one line ending (LF), on all engines, over the full codegen fixture (every element type).
 *   node tools/codegen-test/q420-line-endings-check.ts
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { generateTarget } from "../../src/generator/generate.ts";
import { loadProject } from "../../src/ir/storage.ts";
import { makeTempDir } from "../test-temp.ts";

const TEXT = /\.(java|json|mcmeta|toml|properties|gradle|md|txt|lang|cfg|mixins\.json|yml|yaml|xml)$/i;
function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* walk(path);
    else yield path;
  }
}

const fixture = makeTempDir("mcedge-q420-");
for (const kept of ["models", "textures"]) if (existsSync(join(import.meta.dirname, "project", kept))) cpSync(join(import.meta.dirname, "project", kept), join(fixture, kept), { recursive: true });
const made = spawnSync(process.execPath, [join(import.meta.dirname, "make.ts"), fixture], { encoding: "utf8" });
if (made.status !== 0) throw new Error(`make.ts failed: ${made.stderr || made.stdout}`);
let failed = 0;
let files = 0;
const bad: string[] = [];
for (const engine of listEngines()) {
  const out = join(fixture, "out", engine.id);
  generateTarget(loadProject(fixture), fixture, engine, out);
  let crlf = 0;
  for (const file of walk(out)) {
    if (!TEXT.test(file)) continue;
    files++;
    const text = readFileSync(file, "utf8");
    if (text.includes("\r")) (crlf++, bad.push(`${engine.id}: ${relative(out, file)}`));
  }
  if (engine.minecraft.startsWith("26")) {
    const brew = join(out, "src/main/resources/data/wavethree/recipe/brew_ruby_bottle.json");
    const ok = existsSync(brew) && readFileSync(brew, "utf8").includes("minecraft:brewing") && !readFileSync(brew, "utf8").includes("\r");
    if (!ok) (failed++, console.log(`FAIL ${engine.id}: brewing recipe JSON missing or has CR`));
  }
  console.log(`${engine.id}: ${crlf ? `${crlf} files with CR` : "all LF"}`);
}
for (const b of bad.slice(0, 20)) console.log(`  CR in ${b}`);
if (bad.length) failed++;
console.log(`${files} text files scanned`);
if (failed) { console.log("FAIL"); process.exit(1); }
console.log("PASS");
