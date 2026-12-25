/**
 * Q411: code edits over MCP. On a copy of examples/hello: set_code_edits stores a replace and an append for the Ruby
 * item on all engines and reports them applied; regenerate_code re-applies them on every engine and counts them; a
 * malformed edit is refused; an anchor the generator does not make is a conflict (isError, with the nearest generated
 * text in list_code_edits); rename is refused while there are edits; an empty list removes them.
 * `--build`: every engine builds with the edited class (Gradle on 5 engines).
 *   node tools/mcp-test/code-edits.ts [--build]
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { exampleProject } from "../ui-test/cdp.ts";
import { assert, connect, ENGINE_COUNT } from "./client.ts";

const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const METHOD = "    public static int handEdited() { return 42; }";
const project = exampleProject();
const mcp = await connect(project);
const engines = listEngines().map((e) => e.id);
try {
  for (const tool of ["set_code_edits", "list_code_edits"]) assert(mcp.tools.includes(tool), `tool ${tool}`);
  await mcp.call("regenerate_code");
  // RubyItem.java has the same path on every engine of this project (same package).
  const file = relative(join(project, "out", engines[0]), walk(join(project, "out", engines[0])).find((f) => f.endsWith("RubyItem.java"))!).replaceAll("\\", "/");
  const edits = [
    { file, find: "public class RubyItem extends", replace: "/** Edited over MCP. */\npublic class RubyItem extends" },
    { file, append: METHOD },
  ];
  const set = await mcp.call("set_code_edits", { type: "item", id: "ruby", edits });
  const applied = set.results.filter((r: any) => r.status === "applied");
  assert(applied.length === 2 * ENGINE_COUNT && !set.conflicts.length, `set_code_edits: 2 edits applied on every engine (${set.results.map((r: any) => `${r.engine}#${r.index} ${r.status}`).join(", ")})`);
  const regen = await mcp.call("regenerate_code");
  assert(regen.every((r: any) => r.codeEdits?.applied === 2 && r.codeEdits.conflicts === 0), "regenerate_code re-applies both edits on every engine");
  for (const engine of engines) {
    const text = readFileSync(join(project, "out", engine, file), "utf8");
    assert(text.includes("/** Edited over MCP. */") && text.includes(METHOD), `${engine}: out/ has both edits`);
  }

  const bad = await mcp.call("set_code_edits", { type: "item", id: "ruby", edits: [{ file, find: "x" }] }, true);
  assert(String(bad).includes("replace is required"), "a find without replace is refused");
  const bad2 = await mcp.call("set_code_edits", { type: "item", id: "ruby", edits: [{ file: "../x.java", append: "x" }] }, true);
  assert(String(bad2).includes("inside the engine's out folder"), "a path outside out/<engine> is refused");
  assert(JSON.parse(readFileSync(join(project, "code-edits", "item", "ruby.json"), "utf8")).edits.length === 2, "a refused call leaves the stored edits as they were");

  const conflict = await mcp.call("set_code_edits", { type: "item", id: "ruby", edits: [{ ...edits[0], find: "public final class RubyItem extends" }, edits[1]] }, true);
  assert(conflict.conflicts?.length === 2 * ENGINE_COUNT && conflict.conflicts.some((c: string) => c.includes("no longer generated")), `a vanished anchor is a conflict on every engine and withholds the other edit (${conflict.conflicts?.[0]})`);
  const listed = await mcp.call("list_code_edits", { status: true, engines: [engines[0]] });
  const near = listed[0].results.find((r: any) => r.reason === "notFound")?.near;
  assert(listed.length === 1 && listed[0].exists && near?.added.some((l: any) => l.text.includes("public class RubyItem extends")), `list_code_edits shows the nearest generated text (line ${near?.line}: ${near?.added[0]?.text})`);
  const regen2 = await mcp.call("regenerate_code", { engines: [engines[0]] });
  assert(regen2[0].codeEdits.conflicts === 2 && regen2[0].warnings.some((w: string) => w.startsWith("code edit 0 of item/ruby")), "regenerate_code warns about the conflict");
  assert(!readFileSync(join(project, "out", engines[0], file), "utf8").includes(METHOD), "the conflicting file is left as generated");

  const rename = await mcp.call("rename_element", { type: "item", id: "ruby", newId: "gem" }, true);
  assert(String(rename).includes("code edits"), "rename is refused while the element has code edits");
  await mcp.call("set_code_edits", { type: "item", id: "ruby", edits, check: false });

  if (process.argv.includes("--build")) {
    if (existsSync("C:/BrainOS/.ingame")) console.log("SKIP --build: C:/BrainOS/.ingame exists");
    else for (const engine of engines) {
      const built = String(await mcp.call("build", { engine }, true));
      const summary = JSON.parse(built.slice(0, built.indexOf("\n\n")));
      assert(summary.ok, `${engine}: builds with the edited class${summary.ok ? "" : `\n${built.slice(0, 2000)}`}`);
      const jarClass = readFileSync(join(project, "out", engine, file), "utf8");
      assert(jarClass.includes(METHOD), `${engine}: the built sources have the edits`);
    }
  }

  const cleared = await mcp.call("set_code_edits", { type: "item", id: "ruby", edits: [] });
  assert(cleared.edits === 0 && !existsSync(join(project, "code-edits")), "an empty list removes the edits and the code-edits folder");
  console.log("PASS");
} finally {
  await mcp.close();
}
