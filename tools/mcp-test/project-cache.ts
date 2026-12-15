/**
 * Q461: the MCP server keeps the loaded project in memory (src/ir/storage.ts, enableProjectCache) and re-reads only the files
 * whose stat changed. Edits made outside the server (the app, a hand edit, git checkout) must be seen by the very next call:
 * an element file added, changed and deleted, mcedge.json, a language file, and the server's own write tools.
 *   node tools/mcp-test/project-cache.ts
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exampleProject } from "../ui-test/cdp.ts";
import { assert, connect } from "./client.ts";

const project = exampleProject();
const items = join(project, "elements", "items");
const ids = async (): Promise<string[]> => (await mcp.call<{ elements: { id: string }[] }>("list_elements", { type: "item" })).elements.map((i) => i.id);
const read = (id: string): Promise<{ stackSize?: number }> => mcp.call("read_element", { type: "item", id });
const mcp = await connect(project);
try {
  assert((await ids()).includes("ruby_apple"), "baseline: ruby_apple is listed");
  await ids(); // second call is served from the cache

  // add: a new element file appears
  const added = JSON.parse(readFileSync(join(items, "ruby_apple.json"), "utf8"));
  writeFileSync(join(items, "ruby_cache.json"), JSON.stringify({ ...added, id: "ruby_cache" }, null, 2));
  assert((await ids()).includes("ruby_cache"), "an element file added outside is listed by the next call");

  // change: same file, new content (stackSize), even with the same length of text
  const before = (await read("ruby_cache")).stackSize;
  writeFileSync(join(items, "ruby_cache.json"), JSON.stringify({ ...added, id: "ruby_cache", stackSize: 7 }, null, 2));
  assert((await read("ruby_cache")).stackSize === 7 && before !== 7, `a changed element file is re-read: ${before} -> ${(await read("ruby_cache")).stackSize}`);

  // the server's own write is seen too, and an external edit after it
  await mcp.call("update_element", { type: "item", id: "ruby_cache", values: { stackSize: 9 } });
  assert((await read("ruby_cache")).stackSize === 9, "update_element is visible to the next read");
  writeFileSync(join(items, "ruby_cache.json"), readFileSync(join(items, "ruby_cache.json"), "utf8").replace('"stackSize": 9', '"stackSize": 3'));
  assert((await read("ruby_cache")).stackSize === 3, "an external edit after a server write is seen");

  // an unreadable file becomes a reported issue, and a fix makes it load again
  writeFileSync(join(items, "ruby_cache.json"), "{ broken");
  assert(!(await ids()).includes("ruby_cache"), "a file that stopped parsing is not listed");
  const issues = await mcp.call<{ path: string; code?: string }[]>("validate_project");
  assert(issues.some((i) => i.code === "elementUnreadable" && i.path === "elements/items/ruby_cache.json"), "and validate_project names it");
  writeFileSync(join(items, "ruby_cache.json"), JSON.stringify({ ...added, id: "ruby_cache" }, null, 2));
  assert((await ids()).includes("ruby_cache"), "a repaired file loads again");

  // delete
  rmSync(join(items, "ruby_cache.json"));
  assert(!(await ids()).includes("ruby_cache"), "an element file deleted outside is gone from the next call");
  await mcp.call("create_element", { type: "item", id: "ruby_made" });
  assert((await ids()).includes("ruby_made"), "create_element is visible to the next list");
  await mcp.call("delete_element", { type: "item", id: "ruby_made" });
  assert(!(await ids()).includes("ruby_made"), "delete_element is visible to the next list");

  // mcedge.json
  assert((await mcp.call<{ name: string }>("get_mod")).name === "Hello MCEdge", "baseline mod name");
  const header = readFileSync(join(project, "mcedge.json"), "utf8");
  writeFileSync(join(project, "mcedge.json"), header.replace('"name": "Hello MCEdge"', '"name": "Hello Cache"'));
  assert((await mcp.call<{ name: string }>("get_mod")).name === "Hello Cache", "an edit of mcedge.json is seen by the next call");

  // a language file
  const lang = join(project, "localization", "en_us.json");
  assert((await mcp.call<Record<string, string>>("get_localization", { language: "en_us" }))["item.hellomcedge.ruby"] === "Shiny Ruby", "baseline translation");
  writeFileSync(lang, readFileSync(lang, "utf8").replace("Shiny Ruby", "Cached Ruby"));
  assert((await mcp.call<Record<string, string>>("get_localization", { language: "en_us" }))["item.hellomcedge.ruby"] === "Cached Ruby", "an edited language file is seen");
  await mcp.call("set_translations", { language: "en_us", entries: { "item.hellomcedge.extra": "Extra" } });
  assert((await mcp.call<Record<string, string>>("get_localization", { language: "en_us" }))["item.hellomcedge.extra"] === "Extra", "set_translations is visible to the next read");
  console.log("PASS");
} finally {
  await mcp.close();
}
