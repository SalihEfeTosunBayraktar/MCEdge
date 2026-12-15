// Q461: MCP startup, 10 typical read calls, a write call, and an external edit followed by a read, on a COPY of a project.
// usage: node tools/perf/q461/mcp.ts <repo-root-of-the-server> <project-copy-dir>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const [repo, dir] = process.argv.slice(2);
const t0 = performance.now();
const client = new Client({ name: "q461-perf", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ["src/cli.ts", "mcp", dir], cwd: repo }));
const out: string[] = [`spawn+initialize  ${(performance.now() - t0).toFixed(0)} ms`];
let total = 0;
const call = async (label: string, tool: string, args: Record<string, unknown> = {}, sum = true) => {
  const t = performance.now();
  const r = (await client.callTool({ name: tool, arguments: args })) as { isError?: boolean; content: { text: string }[] };
  const ms = performance.now() - t;
  if (sum) total += ms;
  out.push(`${label.padEnd(28)} ${ms.toFixed(0).padStart(6)} ms${r.isError ? "  ERROR " + r.content[0]?.text.slice(0, 80) : ""}`);
  return r;
};
await call("project_info (first)", "project_info");
const reads: [string, string, Record<string, unknown>][] = [
  ["list_elements item", "list_elements", { type: "item" }],
  ["find_broken_references", "find_broken_references", {}],
  ["validate_project", "validate_project", {}],
  ["project_summary", "project_summary", {}],
  ["list_textures", "list_textures", {}],
  ["list_resources", "list_resources", {}],
  ["unused_elements", "unused_elements", {}],
  ["quick_search ruby", "quick_search", { query: "ruby" }],
  ["get_localization en_us", "get_localization", { language: "en_us" }],
];
for (const [l, t, a] of reads) await call(l, t, a);
out.push(`10 read calls total ${total.toFixed(0)} ms`);
const typeId = process.env.PERF_TYPE ?? "item";
const ids = JSON.parse(((await client.callTool({ name: "list_elements", arguments: { type: typeId } })) as { content: { text: string }[] }).content[0].text).elements.map((e: { id: string }) => e.id);
const target = ids[0];
total = 0;
await call("write: update_element", "update_element", { type: typeId, id: target, values: { stackSize: 17 } }, false);
await call("read after write", "read_element", { type: typeId, id: target }, false);
const f = join(dir, "elements", process.env.PERF_FOLDER ?? "items", `${target}.json`);
writeFileSync(f, readFileSync(f, "utf8").replace('"stackSize": 17', '"stackSize": 18'));
await call("read after external edit", "read_element", { type: typeId, id: target }, false);
await call("list_elements after edit", "list_elements", { type: typeId }, false);
console.log(out.join("\n"));
await client.close();
