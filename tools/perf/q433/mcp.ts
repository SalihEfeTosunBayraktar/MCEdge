// Q433: MCP server startup and a few tool calls through a real stdio connection (the way agents use it).
// usage: node tools/perf/q433/mcp.ts [etr|codegen]
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ETR_DIR, ROOT, f, makeCodegenProject } from "./lib.ts";

const name = process.argv[2] ?? "etr";
const dir = name === "etr" ? ETR_DIR : makeCodegenProject();
console.log(`=== MCP on ${name}: ${dir}`);
const t0 = performance.now();
const client = new Client({ name: "q433-perf", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ["src/cli.ts", "mcp", dir], cwd: ROOT }));
console.log(`spawn + initialize                      ${f(performance.now() - t0)} ms`);
const call = async (label: string, tool: string, args: Record<string, unknown> = {}, reps = 3) => {
  const times: number[] = [];
  let size = 0;
  for (let i = 0; i < reps; i++) {
    const t = performance.now();
    const r = (await client.callTool({ name: tool, arguments: args })) as { content: { text: string }[]; isError?: boolean };
    times.push(performance.now() - t);
    size = r.content.map((c) => c.text).join("").length + (r.isError ? -1e9 : 0);
  }
  console.log(`${label.padEnd(40)} first ${f(times[0]).padStart(7)} ms  min ${f(Math.min(...times)).padStart(7)} ms  (${size < 0 ? "ERROR" : size + " chars"})`);
};
const tl = performance.now();
const tools = await client.listTools();
console.log(`listTools (${tools.tools.length} tools)               ${f(performance.now() - tl)} ms`);
await call("project_info", "project_info");
await call("list_elements", "list_elements", {});
await call("find_broken_references", "find_broken_references");
await call("validate_project", "validate_project");
await call("project_summary", "project_summary");
await call("list_textures", "list_textures");
await call("list_resources", "list_resources");
await call("unused_elements", "unused_elements");
await call("quick_search", "quick_search", { query: "ruby" });
await client.close();
