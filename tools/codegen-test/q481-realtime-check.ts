// Q481 through a real stdio MCP connection, on a copy of the codegen test project: procedure_blocks lists the real time
// blocks, write_procedure accepts them without warnings, and every engine generates them. No Gradle.
// usage: node tools/codegen-test/q481-realtime-check.ts
import assert from "node:assert/strict";
import { cpSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { makeTempDir } from "../test-temp.ts";

const root = join(import.meta.dirname, "../..");
const dir = join(makeTempDir("mcedge-realtime-"), "p");
cpSync(join(import.meta.dirname, "project"), dir, { recursive: true, filter: (from) => !from.includes(`${join("project", "out")}`) });
const client = new Client({ name: "mcedge-realtime-test", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: "node", args: ["src/cli.ts", "mcp", dir], cwd: root }));
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  const text = r.content.map((c) => c.text).join("\n");
  assert.ok(!r.isError, `${name}: ${text}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};
try {
  const blocks = await call("procedure_blocks", { category: "world", query: "real" });
  const list = (blocks.blocks ?? blocks).filter((b: { id: string }) => b.id.startsWith("real_"));
  assert.deepEqual(list.map((b: { id: string }) => b.id), ["real_time", "real_seconds_until"]);
  for (const b of list) assert.equal(b.engines.length, 6, `${b.id} on all engines`);
  assert.deepEqual(list[1].inputs.map((i: { name: string }) => i.name), ["year", "month", "day", "hour", "minute", "second"]);

  const saved = await call("write_procedure", { id: "countdown_text", returnType: "string", program: { format: 1, variables: [], stacks: [{ x: 0, y: 0, blocks: [
    { block: "start" },
    { block: "return_text", inputs: { value: { block: "text_from_number", inputs: { value: { block: "real_seconds_until", inputs: {
      year: { block: "math_arithmetic", fields: { op: "ADD" }, inputs: { a: { block: "real_time", fields: { part: "year" } }, b: 1 } } } } } } } },
  ] }] } });
  assert.doesNotMatch(JSON.stringify(saved.warnings ?? []), /not_generated|unknown|not generated/, JSON.stringify(saved));

  const engines = ["forge-1.16.5", "neoforge-1.21.1", "neoforge-1.21.5", "neoforge-26.3", "fabric-1.21.5", "fabric-26.3"];
  await call("regenerate_code", { engines });
  for (const engine of engines) {
    const src = join(dir, "out", engine, "src/main/java/dev/mcedge/wavethree/procedures");
    assert.match(readFileSync(join(src, "CountdownTextProcedure.java"), "utf8"), /secondsUntil\([\s\S]*realTime\("year"\)/, engine);
    assert.match(readFileSync(join(src, "ProcedureHelpers.java"), "utf8"), /java\.time\.LocalDateTime\.now\(\)/, engine);
  }
  console.log("PASS real time: procedure_blocks, write_procedure, generated code on 5 engines");
} finally {
  await client.close();
}
