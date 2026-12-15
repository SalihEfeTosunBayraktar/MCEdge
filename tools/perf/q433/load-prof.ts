// Q433: loadProject + validateProject repeated, for `node --cpu-prof`. usage: node --cpu-prof --cpu-prof-dir=<dir> tools/perf/q433/load-prof.ts [reps=10]
import { loadProject } from "../../../src/ir/storage.ts";
import { validateProject } from "../../../src/ir/validate.ts";
import { ETR_DIR } from "./lib.ts";
for (let i = 0; i < Number(process.argv[2] ?? 10); i++) validateProject(loadProject(ETR_DIR), ETR_DIR);
