/**
 * Q403: an unknown tool name is answered with the closest existing tools; a valid call is unaffected.
 *   node tools/mcp-test/unknown-tool.ts
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { resolve } from "node:path";
import { exampleProject } from "../ui-test/cdp.ts";
import { assert } from "./client.ts";

const REPO = resolve(import.meta.dirname, "..", "..");
const client = new Client({ name: "mcedge-test", version: "0.0.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ["src/cli.ts", "mcp", exampleProject()], cwd: REPO, stderr: "inherit", env: getDefaultEnvironment() }));
try {
  const cases: [string, string[]][] = [
    ["list_procedures", ["procedure_blocks", "read_procedure"]],
    ["list_items", ["list_elements"]],
    ["get_element", ["read_element"]],
    ["create_item", ["create_element"]],
    ["projectinfo", ["project_info"]],
  ];
  for (const [wrong, expected] of cases) {
    // The SDK answers an unknown name as an error result or as a JSON-RPC error depending on its version; either way the text names the closest tools.
    let message: string;
    try {
      const r = await client.callTool({ name: wrong, arguments: {} });
      assert(r.isError === true, `${wrong} is an error`);
      message = (r.content as { text: string }[]).map((c) => c.text).join("\n");
    } catch (e) {
      message = (e as Error).message;
    }
    assert(message.includes(`Tool ${wrong} not found`), `${wrong}: keeps the original message: ${message}`);
    assert(message.includes("Closest tools: "), `${wrong}: suggests: ${message}`);
    for (const want of expected) assert(message.includes(want), `${wrong}: names ${want}: ${message}`);
    console.log(`${wrong} -> ${message}`);
  }
  const gibberish = await client.callTool({ name: "zzzzqqqq", arguments: {} });
  const gtext = (gibberish.content as { text: string }[])[0].text;
  assert(gibberish.isError === true && gtext.includes("not found") && !gtext.includes("Closest tools"), `no match falls back: ${gtext}`);
  const ok = await client.callTool({ name: "project_info", arguments: {} });
  assert(!ok.isError && (ok.content as { text: string }[])[0].text.includes("name"), "a valid call is unaffected");
  const bad = await client.callTool({ name: "read_element", arguments: {} });
  assert(bad.isError === true && !(bad.content as { text: string }[])[0].text.includes("Closest tools"), "a failing valid call keeps its own error");
  console.log("PASS");
} finally {
  await client.close();
}
