/**
 * Q500: an agent can name and rename elements of types without a name field (procedure, GUI, overlay) over MCP,
 * also a copy made by clone_elements.
 *   node tools/mcp-test/element-title.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { exampleProject } from "../ui-test/cdp.ts";
import { assert, connect } from "./client.ts";

const project = exampleProject();
const mcp = await connect(project);
try {
  for (const [type, folder] of [["procedure", "procedures"], ["gui", "guis"], ["overlay", "overlays"]] as const) {
    const title = () => (JSON.parse(readFileSync(join(project, "elements", folder, `${type}_a_copy.json`), "utf8")) as { title?: string }).title;
    await mcp.call("create_element", { type, id: `${type}_a`, values: { title: "First" } });
    await mcp.call("clone_elements", { elements: [{ type, id: `${type}_a`, newId: `${type}_a_copy` }], allowProblems: true });
    assert(title() === "First", `${type}: the copy keeps the title (${title()})`);
    await mcp.call("update_element", { type, id: `${type}_a_copy`, values: { title: "Second" } });
    assert(title() === "Second", `${type}: update_element renames it (${title()})`);
    const read = await mcp.call("read_element", { type, id: `${type}_a_copy` });
    assert(JSON.stringify(read).includes('"Second"'), `${type}: read_element returns the new title`);
  }
} finally {
  await mcp.close();
}
