// Q464: calls the slow MCP tools twice on a project copy, prints warm/first times and writes each response to <outDir>/<tool>.json
// so a before/after run can be diffed. usage: node tools/perf/q464/dump.ts <repo-root> <project-copy> <outDir> [node args for the server...]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const [repo, dir, outDir, ...nodeArgs] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const t0 = performance.now();
const client = new Client({ name: "q464-perf", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [...nodeArgs, "src/cli.ts", "mcp", dir], cwd: repo }));
console.log(`spawn+initialize ${(performance.now() - t0).toFixed(0)} ms`);
const calls: [string, Record<string, unknown>][] = [
  ["project_info", {}], ["list_elements", { type: "item" }], ["list_textures", {}], ["project_summary", {}], ["find_broken_references", {}],
  ["validate_project", {}], ["unused_elements", {}], ["quick_search", { query: "ruby" }], ["list_resources", {}],
];
const only = process.env.TOOLS?.split(",");
const reps = Number(process.env.REPS ?? 2);
for (const [tool, args] of calls) {
  if (only && !only.includes(tool)) continue;
  const times: number[] = [];
  let text = "";
  for (let i = 0; i < reps; i++) {
    const t = performance.now();
    const r = (await client.callTool({ name: tool, arguments: args })) as { content: { type: string; text?: string }[] };
    times.push(performance.now() - t);
    text = r.content.map((c) => c.text ?? `<${c.type}>`).join("\n");
  }
  writeFileSync(join(outDir, `${tool}.json`), text);
  console.log(`${tool.padEnd(24)} first ${times[0].toFixed(0).padStart(6)} ms  last ${times[times.length - 1].toFixed(0).padStart(6)} ms  ${text.length} chars`);
}
await client.close();
