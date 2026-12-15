// Q464: counts existsSync/statSync calls per distinct path during one validateProject (warm), to find redundant file-system probes.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { enableProjectCache, loadProject } from "../../../src/ir/storage.ts";
import { validateProject } from "../../../src/ir/validate.ts";
enableProjectCache();
const dir = process.argv[2];
const p = loadProject(dir); validateProject(p, dir);
const counts = new Map<string, number>(); const orig = fs.existsSync;
(fs as any).existsSync = (path: string) => { counts.set(String(path), (counts.get(String(path)) ?? 0) + 1); return orig(path); };
syncBuiltinESMExports();
validateProject(p, dir);
const total = [...counts.values()].reduce((a, b) => a + b, 0);
console.log("existsSync calls", total, "distinct", counts.size);
console.log([...counts].sort((a, b) => b[1] - a[1]).slice(0, 5));
