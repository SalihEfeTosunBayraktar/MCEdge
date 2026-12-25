/**
 * The engine tools over the real MCP server, on a temporary toolchains folder: list, activate without downloading, build of an
 * inactive engine refused, deactivate, remove, and the last active engine kept. Nothing is downloaded or built.
 * usage: node tools/mcp-test/engines.ts
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createProject } from "../../src/ir/createProject.ts";
import { makeTempDir } from "../test-temp.ts";
import { connect } from "./client.ts";

process.env.MCEDGE_ACTIVE_ENGINES ??= "all";
const base = makeTempDir("mcedge-mcp-engines-");
const toolchains = join(base, "toolchains");
const fill = (name: string) => (mkdirSync(join(toolchains, name), { recursive: true }), writeFileSync(join(toolchains, name, "file"), Buffer.alloc(1000)));
const dir = createProject({ parent: base, name: "Engines", modId: "enginetools", package: "com.example.enginetools", template: "empty" });
// An empty MCEDGE_ACTIVE_ENGINES: the server reads the state file, as for a user.
const mcp = await connect(dir, { MCEDGE_ACTIVE_ENGINES: "", MCEDGE_TOOLCHAINS: toolchains, MCEDGE_USER_DATA: join(base, "data"), GRADLE_USER_HOME: join(base, "user-gradle") });
try {
  type Status = { id: string; active: boolean; downloaded: boolean; size: number };
  const list = () => mcp.call<Status[]>("list_engines");
  const active = async () => (await list()).filter((e) => e.active).map((e) => e.id);
  assert.deepEqual(await active(), ["neoforge-26.3"], "a fresh install has the default engine");
  assert.ok(String(await mcp.call("build", { engine: "forge-1.16.5" }, true)).includes("not active"), "build of an inactive engine is refused");
  assert.ok(String(await mcp.call("deactivate_engine", { id: "neoforge-26.3" }, true)).includes("only active engine"), "the last engine stays");
  const about = (await mcp.call("list_engines", { language: "tr" })).find((e: { id: string }) => e.id === "neoforge-1.21.1");
  assert.deepEqual([about.author, about.project.name, about.loaderVersion, about.logo, about.builtin], ["MCEdge", "NeoForge", "21.1.268", "config/logos/engines/neoforge-1.21.1.png", true], "who made it, and the loader it is for");
  assert.ok(about.description.includes("için") && about.features.length === 3, "texts in the asked language");
  const on = await mcp.call<Status>("activate_engine", { id: "forge-1.16.5", download: false });
  assert.ok(on.active && !on.downloaded, "activated, nothing downloaded");
  assert.deepEqual((await mcp.call("project_info")).engines, ["forge-1.16.5", "neoforge-26.3"], "project_info lists the active engines");
  for (const name of ["jdk8u504-b01", "gradle-7.6.4"]) fill(name);
  assert.equal((await mcp.call<Status>("deactivate_engine", { id: "forge-1.16.5" })).size, 2000, "turned off, files kept");
  const removed = await mcp.call("remove_engine", { id: "forge-1.16.5" });
  assert.equal(removed.freed, 2000);
  assert.ok(!existsSync(join(toolchains, "jdk8u504-b01")), "its JDK is gone");
  console.log("ok engine tools");
} finally {
  await mcp.close();
}
