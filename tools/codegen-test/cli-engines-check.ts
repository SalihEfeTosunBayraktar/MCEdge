// Q338: CLI `build` builds the engines the project chose (mod.engines; all when none is chosen), keeps going when one
// engine fails, reports each and exits non-zero when any failed. Gradle-free (--no-gradle). A failing engine is forced
// by putting a plain file where its out/<engine> folder must go, so the generator throws for that engine only.
// usage: node tools/codegen-test/cli-engines-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { createProject } from "../../src/ir/createProject.ts";
import { makeTempDir } from "../test-temp.ts";

const ROOT = join(import.meta.dirname, "../..");
const ids = listEngines().map((e) => e.id);
assert.ok(ids.length >= 3, "needs at least three engines");
const build = (dir: string, ...extra: string[]) => {
  const r = spawnSync(process.execPath, ["src/cli.ts", "build", dir, "--no-gradle", ...extra], { cwd: ROOT, encoding: "utf8" });
  return { code: r.status, out: `${r.stdout}\n${r.stderr}` };
};
const generated = (dir: string) => ids.filter((id) => existsSync(join(dir, "out", id)));
const parent = makeTempDir("mcedge-q338-");

// 1. Engines chosen in the project settings: only those are generated.
const chosen = [ids[0], ids[2]];
const dir = createProject({ parent, modId: "cliengines", name: "Cli Engines", package: "dev.mcedge.cliengines", template: "empty", engines: chosen });
assert.deepEqual(JSON.parse(readFileSync(join(dir, "mcedge.json"), "utf8")).engines ?? chosen, chosen);
let r = build(dir);
assert.equal(r.code, 0, r.out);
assert.deepEqual(generated(dir), chosen, `only the chosen engines are generated: ${generated(dir)}`);

// 2. --target still wins over the project's choice.
const other = ids[1];
r = build(dir, "--target", other);
assert.equal(r.code, 0, r.out);
assert.ok(existsSync(join(dir, "out", other)), "--target builds the named engine");

// 3. A failing engine does not stop the others; it is reported and the exit code is non-zero.
const bad = chosen[0];
const fresh = createProject({ parent, modId: "clifail", name: "Cli Fail", package: "dev.mcedge.clifail", template: "empty", engines: chosen });
mkdirSync(join(fresh, "out"), { recursive: true });
writeFileSync(join(fresh, "out", bad), "not a folder");
r = build(fresh);
assert.notEqual(r.code, 0, `exit code is non-zero\n${r.out}`);
assert.ok(r.out.includes(`[${bad}] FAILED`), `the failing engine is reported\n${r.out}`);
assert.ok(r.out.includes(`[${chosen[1]}]`) && existsSync(join(fresh, "out", chosen[1], "build.gradle")) || existsSync(join(fresh, "out", chosen[1])), "the next engine was still generated");
assert.ok(!r.out.includes("at file:") && !r.out.includes("    at "), "no stack trace");

// 4. No engines chosen: all engines.
const all = createProject({ parent, modId: "cliall", name: "Cli All", package: "dev.mcedge.cliall", template: "empty" });
r = build(all);
assert.equal(r.code, 0, r.out);
assert.deepEqual(generated(all), ids, "no choice builds every engine");
console.log("cli-engines-check: ok");
