/**
 * Q324: an element file holding a git conflict marker (what git_revert or a pull can leave) does not stop the project from
 * opening over MCP: validate_project names the file and the parse error, every other element still lists and edits.
 *   node tools/mcp-test/corrupt-element.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exampleProject } from "../ui-test/cdp.ts";
import { assert, connect } from "./client.ts";

type Issue = { path: string; message: string; code?: string; severity: string };
const project = exampleProject();
const bad = join(project, "elements", "items", "ruby.json");
const marker = '<<<<<<< HEAD\n{ "id": "ruby" }\n=======\n{ "id": "ruby", "title": "x" }\n>>>>>>> other\n';
writeFileSync(bad, marker);
const mcp = await connect(project);
try {
  const issues = await mcp.call<Issue[]>("validate_project");
  const hit = issues.find((i) => i.code === "elementUnreadable");
  assert(hit?.path === "elements/items/ruby.json", `the unreadable file is reported by name: ${JSON.stringify(hit)}`);
  assert(hit.severity === "error" && /JSON/.test(hit.message), `with severity and the parse error: ${hit.message}`);
  const items = (await mcp.call<{ elements: { id: string }[] }>("list_elements", { type: "item" })).elements;
  assert(items.some((i) => i.id === "ruby_apple") && !items.some((i) => i.id === "ruby"), `the other items load: ${JSON.stringify(items.map((i) => i.id))}`);
  await mcp.call("update_element", { type: "item", id: "ruby_apple", values: { stackSize: 16 } });
  assert(readFileSync(bad, "utf8") === marker, "saving another element leaves the corrupt file as it was");
  console.log("PASS");
} finally {
  await mcp.close();
}
