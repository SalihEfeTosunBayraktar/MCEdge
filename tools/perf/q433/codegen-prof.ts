// Q433: one engine's generateTarget on a project, repeated, for `node --cpu-prof`. usage: node --cpu-prof --cpu-prof-dir=<dir> tools/perf/q433/codegen-prof.ts <codegen|etr> [engine=neoforge-1.21.5] [reps=4]
import { join } from "node:path";
import { loadProject } from "../../../src/ir/storage.ts";
import { generateTarget } from "../../../src/generator/generate.ts";
import { listEngines } from "../../../src/engines/registry.ts";
import { makeTempDir } from "../../test-temp.ts";
import { ETR_DIR, makeCodegenProject } from "./lib.ts";

const [name = "etr", engineId = "neoforge-1.21.5", reps = "4"] = process.argv.slice(2);
const dir = name === "etr" ? ETR_DIR : makeCodegenProject();
const project = loadProject(dir);
const engine = listEngines().find((e) => e.id === engineId)!;
const out = join(makeTempDir("q433-prof-"), "o");
for (let i = 0; i < Number(reps); i++) generateTarget(project, dir, engine, out);
