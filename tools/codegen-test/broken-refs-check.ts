// Q399: every kind of reference to something missing shows up in Problems with its source, and `find_broken_references` lists them.
// usage: node tools/codegen-test/broken-refs-check.ts [--measure]
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { loadProject } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { loadTags } from "../../src/tags/tags.ts";
import { validateTags } from "../../src/tags/model.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { makeTempDir } from "../test-temp.ts";
import { BROKEN, buildBrokenProject, FINE_PREFIXES, REFERENCE_CODES } from "./broken-refs-fixture.ts";

const measure = process.argv.includes("--measure");
const root = join(import.meta.dirname, "../..");
const dir = join(makeTempDir("mcedge-broken-refs-"), "p");
buildBrokenProject(dir);
const project = loadProject(dir);
const issues = [...validateProject(project, dir), ...validateTags(loadTags(dir), project)];
const at = (path: string) => issues.filter((i) => i.path === path);

if (measure) {
  for (const c of BROKEN) console.log(`${at(c.path).length ? "caught    " : "NOT caught"}  ${c.name}  (${c.path})${at(c.path).length ? ` -> ${at(c.path).map((i) => i.code).join(",")}` : ""}`);
  console.log("--- problems at fine references:", issues.filter((i) => FINE_PREFIXES.some((p) => i.path.startsWith(p)) && REFERENCE_CODES.includes(i.code ?? "")).map((i) => `${i.path} ${i.code}`));
  rmSync(join(dir, ".."), { recursive: true, force: true });
  process.exit(0);
}

try {
  for (const c of BROKEN) {
    const found = at(c.path);
    assert.ok(found.length, `${c.name}: no problem at ${c.path}`);
    assert.ok(found.some((i) => i.code === c.code), `${c.name}: expected ${c.code}, got ${found.map((i) => i.code).join(",")}`);
  }
  const fine = issues.filter((i) => FINE_PREFIXES.some((p) => i.path.startsWith(p)) && REFERENCE_CODES.includes(i.code ?? ""));
  assert.deepEqual(fine.map((i) => `${i.path} ${i.code}`), [], "references that are fine are not reported");

  const client = new Client({ name: "mcedge-broken-refs-test", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ["src/cli.ts", "mcp", dir], cwd: root }));
  try {
    assert.ok((await client.listTools()).tools.some((t) => t.name === "find_broken_references"), "find_broken_references is offered");
    const r = (await client.callTool({ name: "find_broken_references", arguments: {} })) as { content: { text: string }[] };
    const report = JSON.parse(r.content[0].text) as { total: number; broken: { source: string; path: string; code: string; kind: string; value: string }[] };
    for (const c of BROKEN) assert.ok(report.broken.some((b) => b.path === c.path && b.code === c.code), `MCP misses: ${c.name}`);
    assert.ok(report.broken.every((b) => b.source && b.kind && b.value !== undefined), "each entry names source, kind and value");
    assert.equal(report.total, report.broken.length);
    const only = (await client.callTool({ name: "find_broken_references", arguments: { kind: "sound" } })) as { content: { text: string }[] };
    const sounds = JSON.parse(only.content[0].text).broken as { kind: string }[];
    assert.ok(sounds.length === 2 && sounds.every((b) => b.kind === "sound"), "kind filter");
  } finally {
    await client.close();
  }
  console.log(`broken-refs-check OK (${BROKEN.length} kinds)`);
} finally {
  rmSync(join(dir, ".."), { recursive: true, force: true });
}
