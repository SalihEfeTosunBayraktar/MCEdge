/**
 * Q367: project_info says which engine the user has selected in the app (Q366, .mcedge/live/engine.json): `activeEngine` with the
 * selection and last run time, absent before any choice and when the file names an engine that does not exist.
 *   node tools/mcp-test/project-engine.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exampleProject } from "../ui-test/cdp.ts";
import { writeEngineChoice } from "../../src/live/engine.ts";
import { assert, connect } from "./client.ts";

const project = exampleProject();
const mcp = await connect(project);
try {
  const before = await mcp.call("project_info");
  assert(before.kind === "mcedge" && before.engines.length > 1 && !("activeEngine" in before), "no activeEngine before the app saved a choice");

  // What the app writes when the user picks an engine other than the first, then runs it.
  const picked = before.engines[before.engines.length - 1];
  writeEngineChoice(project, picked);
  const selected = (await mcp.call("project_info")).activeEngine;
  assert(selected?.id === picked && selected.selectedAt && !selected.lastRunAt, `activeEngine is the selection: ${JSON.stringify(selected)}`);
  writeEngineChoice(project, picked, true);
  const ran = (await mcp.call("project_info")).activeEngine;
  assert(ran.id === picked && ran.lastRunAt && ran.selectedAt === selected.selectedAt, `a run adds lastRunAt, keeps selectedAt: ${JSON.stringify(ran)}`);
  assert(readFileSync(join(project, ".mcedge", "live", ".gitignore"), "utf8").trim() === "*", "the live folder ignores itself, so the choice makes no git diff");

  // The choice is a separate file the agent never has to guess from out/ timestamps; an unknown engine is dropped.
  mkdirSync(join(project, ".mcedge", "live"), { recursive: true });
  writeFileSync(join(project, ".mcedge", "live", "engine.json"), JSON.stringify({ engineId: "no-such-engine", selectedAt: new Date().toISOString() }));
  assert(!("activeEngine" in await mcp.call("project_info")), "an engine that does not exist is not reported");
  writeFileSync(join(project, ".mcedge", "live", "engine.json"), "{ broken");
  assert(!("activeEngine" in await mcp.call("project_info")), "a corrupt file is ignored");
  console.log("PASS");
} finally {
  await mcp.close();
}
