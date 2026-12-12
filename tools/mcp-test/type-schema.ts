/**
 * Q402: element_type_schema has a compact form and page/group/field filters; the full form stays the default;
 * repeated and concurrent calls of the largest types answer promptly (the reported 600 s hang does not reproduce).
 *   node tools/mcp-test/type-schema.ts
 */
import { exampleProject } from "../ui-test/cdp.ts";
import { assert, connect } from "./client.ts";

const mcp = await connect(exampleProject());
const raw = async (args: Record<string, unknown>) => {
  const r = await (mcp as any).call("element_type_schema", args, true);
  // The wire text: the server indents the full form (2 spaces) and sends the compact form on one line.
  return typeof r === "string" ? r : args.compact ? JSON.stringify(r) : JSON.stringify(r, null, 2);
};
try {
  const types: { id: string }[] = await mcp.call("list_element_types");
  const sizes: { id: string; full: number; compact: number }[] = [];
  for (const t of types) sizes.push({ id: t.id, full: (await raw({ type: t.id })).length, compact: (await raw({ type: t.id, compact: true })).length });
  sizes.sort((a, b) => b.full - a.full);
  console.log("type: full -> compact (characters on the wire)");
  for (const s of sizes.slice(0, 8)) console.log(`${s.id}: ${s.full} -> ${s.compact}`);
  console.log(`all ${sizes.length} types: ${sizes.reduce((a, s) => a + s.full, 0)} -> ${sizes.reduce((a, s) => a + s.compact, 0)}`);

  // Full stays the default.
  const full = await mcp.call("element_type_schema", { type: "block" });
  assert(full.pages.length > 1 && full.jsonSchema && !full.note, "default is the full form with the JSON schema");
  assert(full.pages[0].groups[0].fields[0].label, "full form keeps labels");

  // Compact.
  const compact = await mcp.call("element_type_schema", { type: "block", compact: true });
  assert(!compact.jsonSchema, "compact has no JSON schema");
  const firstField = compact.pages[0].groups[0].fields[0];
  assert(firstField.key && firstField.type && !firstField.label && !firstField.help, "compact field has no label or help");
  const flat = JSON.stringify(compact);
  assert(flat.length < sizes[0].full / 3, `compact block is under a third (${flat.length})`);
  assert(/"showIf":"[^"]+"/.test(flat), "showIf is summarised as text");
  assert(/"options":\[/.test(flat), "options are listed");

  // Filters.
  const pageId = full.pages[1].id;
  const onePage = await mcp.call("element_type_schema", { type: "block", page: pageId });
  assert(onePage.pages.length === 1 && onePage.pages[0].id === pageId && !onePage.jsonSchema, "page filter keeps one page, no schema");
  const withSchema = await mcp.call("element_type_schema", { type: "block", page: pageId, jsonSchema: true });
  assert(withSchema.jsonSchema, "jsonSchema: true adds the schema back");
  const group = full.pages[0].groups[0].title;
  const oneGroup = await mcp.call("element_type_schema", { type: "block", group: group.toUpperCase(), compact: true });
  assert(oneGroup.pages.every((p: any) => p.groups.every((g: any) => g.title.toLowerCase().includes(group.toLowerCase()))), "group filter matches the title");
  const key = full.pages[0].groups[0].fields[0].key;
  const oneField = await mcp.call("element_type_schema", { type: "block", fields: [key], compact: true });
  const keys = oneField.pages.flatMap((p: any) => p.groups.flatMap((g: any) => g.fields.map((f: any) => f.key)));
  assert(keys.length >= 1 && keys.every((k: string) => k === key), `field filter keeps only ${key}: ${keys}`);
  assert(JSON.stringify(oneField).length < 2000, "a field filter is small");
  for (const bad of [{ page: "nope" }, { group: "zzzz-none" }, { fields: ["zzzz_none"] }]) {
    const msg = await mcp.call("element_type_schema", { type: "block", ...bad }, true);
    assert(typeof msg === "string" && /no (page|group|field)|none of the fields/.test(msg), `${JSON.stringify(bad)} is a clear error: ${msg}`);
  }

  // The reported 600 s hang: repeated calls of the largest types, with other calls in flight on the same connection.
  const heavy = sizes.slice(0, 5).map((s) => s.id);
  const start = Date.now();
  let slowest = 0;
  const timed = async (f: () => Promise<unknown>) => { const t = Date.now(); await f(); slowest = Math.max(slowest, Date.now() - t); };
  const jobs: Promise<unknown>[] = [];
  for (let i = 0; i < 20; i++) {
    for (const id of heavy) jobs.push(timed(() => raw({ type: id })));
    jobs.push(timed(() => mcp.call("list_elements", {})), timed(() => mcp.call("project_info", {})), timed(() => mcp.call("validate_project", {}, true)), timed(() => raw({ type: heavy[0], compact: true })));
  }
  await Promise.all(jobs);
  console.log(`${jobs.length} concurrent calls on one connection: ${Date.now() - start} ms total, slowest ${slowest} ms`);
  assert(slowest < 30000, "no call hangs");
  console.log("PASS");
} finally {
  await mcp.close();
}
