// Q433: MCP spawn + initialize with the bundled CLI (out/cli/index.js, what the installed app runs) instead of the TS sources.
// usage: node tools/perf/q433/mcp-bundled.ts <path to out/cli/index.js>
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { dirname, resolve } from "node:path";
import { ETR_DIR, f } from "./lib.ts";

const bundle = resolve(process.argv[2]);
const xs: number[] = [];
for (let i = 0; i < 5; i++) {
  const t = performance.now();
  const c = new Client({ name: "q433", version: "1" });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [bundle, "mcp", ETR_DIR], cwd: resolve(dirname(bundle), "../..") }));
  xs.push(performance.now() - t);
  if (i === 4) { const t2 = performance.now(); await c.callTool({ name: "project_info", arguments: {} }); console.log(`project_info after start: ${f(performance.now() - t2)} ms`); }
  await c.close();
}
console.log(`bundled MCP spawn + initialize: median ${f(xs.sort((a, b) => a - b)[2])} ms (all: ${xs.map(f).join(", ")})`);
