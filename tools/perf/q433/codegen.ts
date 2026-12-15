// Q433: wall/CPU time of project load, validation and source generation (no Gradle) for the 5 engines.
// usage: node tools/perf/q433/codegen.ts [codegen|etr|big]   (default: codegen etr)
import { rmSync } from "node:fs";
import { join } from "node:path";
import { loadProject } from "../../../src/ir/storage.ts";
import { validateProject } from "../../../src/ir/validate.ts";
import { generateTarget } from "../../../src/generator/generate.ts";
import { listEngines } from "../../../src/engines/registry.ts";
import { makeTempDir } from "../../test-temp.ts";
import { ETR_DIR, ROOT, f, makeCodegenProject, row, time, treeStats } from "./lib.ts";
import { buildBigProject } from "../../codegen-test/big-fixture.ts";

const which = process.argv.slice(2).length ? process.argv.slice(2) : ["codegen", "etr"];
const projects: Record<string, () => string> = { codegen: makeCodegenProject, etr: () => ETR_DIR, big: () => { const d = join(makeTempDir("q433-big-"), "p"); buildBigProject(d); return d; } };
for (const name of which) {
  const dir = projects[name]();
  console.log(`\n=== ${name}: ${dir}`);
  const load = await time(() => loadProject(dir));
  const project = load.result;
  row("loadProject", load, `(${Object.values(project.elements).reduce((n, l) => n + l.length, 0)} elements)`);
  row("validateProject", await time(() => validateProject(project, dir)));
  const out = makeTempDir("q433-out-");
  let total = 0;
  for (const engine of listEngines()) {
    const outDir = join(out, engine.id);
    const t = await time(() => generateTarget(project, dir, engine, outDir), 3);
    const s = treeStats(outDir);
    total += t.median.wall;
    row(`generateTarget ${engine.id}`, t, `${s.files} files ${(s.bytes / 1e6).toFixed(1)} MB, skipped ${t.result.skipped.length}`);
  }
  console.log(`${"sum of 5 engines (warm median)".padEnd(46)} ${f(total)} ms`);
  rmSync(out, { recursive: true, force: true });
}
