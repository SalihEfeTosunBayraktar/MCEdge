// Q433: where MCP server startup time goes: bare node, the CLI's module graph, then spawn+initialize; optional --cpu-prof of the server.
// usage: node tools/perf/q433/mcp-startup.ts [profile-dir]
import { spawnSync } from "node:child_process";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ETR_DIR, ROOT, f } from "./lib.ts";

const profDir = process.argv[2];
const med = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const run = (label: string, args: string[]) => {
  const xs: number[] = [];
  for (let i = 0; i < 5; i++) { const t = performance.now(); spawnSync(process.execPath, args, { cwd: ROOT, stdio: "ignore" }); xs.push(performance.now() - t); }
  console.log(`${label.padEnd(44)} median ${f(med(xs))} ms`);
};
run("node -e 0 (bare runtime start)", ["-e", "0"]);
run("node src/cli.ts engines (CLI graph + engines)", ["src/cli.ts", "engines"]);
const xs: number[] = [];
for (let i = 0; i < 5; i++) {
  const t = performance.now();
  const c = new Client({ name: "q433", version: "1" });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: ["src/cli.ts", "mcp", ETR_DIR], cwd: ROOT }));
  xs.push(performance.now() - t);
  await c.close();
}
console.log(`${"MCP spawn + initialize (ETR project)".padEnd(44)} median ${f(med(xs))} ms`);
if (profDir) {
  const c = new Client({ name: "q433", version: "1" });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: ["--cpu-prof", `--cpu-prof-dir=${profDir}`, "src/cli.ts", "mcp", ETR_DIR], cwd: ROOT }));
  await c.close();
  console.log(`profile written under ${profDir}`);
}
