/**
 * Q314: open_project moves a running MCP server to another project the user allowed (--allow-projects). Every tool works
 * on the new project and none on the old one, also back again; refusals: a folder that is not allowed, a folder that is no
 * project, a broken project, another call or a game still running. No game and no real Gradle (a fake launcher that waits).
 *   node tools/mcp-test/open-project.ts
 */
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exampleProject } from "../ui-test/cdp.ts";
import { ProjectHost } from "../../src/mcp/openProject.ts";
import { assert, connect } from "./client.ts";
import { makeTempDir } from "../test-temp.ts";

// This check is about runs through Gradle, the way the app starts them (Q528).
process.env.MCEDGE_TEST_FAST = "0";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; the test must not start anything heavy");
const toolchains = makeTempDir("mcedge-open-toolchains-");
for (const name of ["gradle-7.6.4", "gradle-9.8.2", "jdk8-fake", "jdk-21-fake", "jdk-25-fake"]) {
  mkdirSync(join(toolchains, name), { recursive: true });
  if (!name.startsWith("gradle")) continue;
  mkdirSync(join(toolchains, name, "bin"));
  writeFileSync(join(toolchains, name, "bin", "gradle.bat"), "@echo off\r\nping -n 40 127.0.0.1 >nul\r\n");
  const sh = join(toolchains, name, "bin", "gradle");
  writeFileSync(sh, "#!/bin/sh\nsleep 40\n");
  chmodSync(sh, 0o755);
}

const mods = makeTempDir("mcedge-open-mods-");
const first = exampleProject();
const second = join(mods, "second");
cpSync(first, second, { recursive: true });
const outside = exampleProject();
// Starts like an allowed folder's path but is another folder.
const lookalike = `${second}-other`;
cpSync(first, lookalike, { recursive: true });
const gradleMod = join(mods, "code");
mkdirSync(gradleMod, { recursive: true });
writeFileSync(join(gradleMod, "build.gradle"), "plugins { id 'net.neoforged.moddev' version '2.0.0' }\n");
writeFileSync(join(gradleMod, "settings.gradle"), "rootProject.name = 'code'\n");
const noProject = join(mods, "empty");
mkdirSync(noProject);
const broken = join(mods, "broken");
mkdirSync(broken);
writeFileSync(join(broken, "mcedge.json"), "{ not json");
const item = (dir: string, id: string) => join(dir, "elements", "items", `${id}.json`);
const activity = (dir: string) => readFileSync(join(dir, ".mcedge", "live", "activity.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const engine = "fabric-1.21.5";

// ---- a call that found its tool before a switch and runs after it is refused, not run on the project that was left ----
{
  const handlers = new Map<string, (args: unknown) => Promise<{ isError?: boolean }>>();
  const fake = { registerTool: (name: string, _config: unknown, handler: (args: unknown) => Promise<{ isError?: boolean }>) => (handlers.set(name, handler), { remove() {} }) };
  const ran: string[] = [];
  const host = new ProjectHost(fake as never, first, [mods], (root) => {
    fake.registerTool("touch", {}, async () => (ran.push(root), {}));
    return { running: () => [] };
  });
  host.start();
  const stale = handlers.get("touch")!;
  await stale({});
  host.switchTo(second);
  assert((await stale({})).isError === true && ran.join() === first, "a tool of the project that was left does not run any more");
  await handlers.get("touch")!({});
  assert(ran.join() === `${first},${second}`, "the new project's tool runs");
}

// ---- without --allow-projects: only its own project ----
const alone = await connect(first);
try {
  const no = String(await alone.call("open_project", { dir: second }, true));
  assert(no.includes("--allow-projects"), `not allowed without the flag, and the error names it (${no.slice(0, 120)})`);
  assert((await alone.call("project_info")).dir === first, "still on its own project");
} finally {
  await alone.close();
}

// ---- a folder of one project allows that project, not its neighbours ----
const single = await connect(first, undefined, undefined, ["--allow-projects", second]);
try {
  assert(String(await single.call("open_project", { dir: lookalike }, true)).includes("not allowed"), "a folder whose name starts the same is refused");
  assert((await single.call("open_project", { dir: second })).dir === second, "the allowed project opens");
} finally {
  await single.close();
}

const mcp = await connect(first, { MCEDGE_TOOLCHAINS: toolchains }, undefined, ["--allow-projects", mods]);
try {
  assert((await mcp.call("project_info")).dir === first, "starts on the first project");
  await mcp.call("begin_step", { title: "First", model: "test-model" });
  await mcp.call("create_element", { type: "item", id: "in_first", values: { name: "In first" } });

  // ---- refusals leave the server where it is ----
  for (const [dir, why] of [[outside, "not allowed"], [join(mods, "..", "x"), "not allowed"], [noProject, "not an MCEdge project"], ["relative", "absolute"]]) {
    const reply = String(await mcp.call("open_project", { dir }, true));
    assert(reply.includes(why), `refused: ${why} (${reply.slice(0, 120)})`);
  }
  await mcp.call("open_project", { dir: broken }, true);
  assert((await mcp.call("project_info")).dir === first, "after the refusals the first project is still open");
  assert((await mcp.call("read_element", { type: "item", id: "in_first" })).name === "In first", "and its tools work");

  // ---- the switch ----
  const opened = await mcp.call("open_project", { dir: second });
  assert(opened.dir === second && opened.kind === "mcedge", "open_project says what it opened");
  assert((await mcp.call("project_info")).dir === second, "project_info is the second project");
  await mcp.call("create_element", { type: "item", id: "in_second", values: { name: "In second" } });
  assert(existsSync(item(second, "in_second")) && !existsSync(item(first, "in_second")), "an element is made in the second project only");
  assert(String(await mcp.call("read_element", { type: "item", id: "in_first" }, true)).length > 0 && !existsSync(item(second, "in_first")), "the first project's element is not there");
  await mcp.call("write_file", { path: "note.txt", content: "second" });
  assert(existsSync(join(second, "note.txt")) && !existsSync(join(first, "note.txt")), "file tools write to the second project");
  await mcp.call("create_texture", { path: "textures/item/only_second.png", width: 16, height: 16, fill: "transparent" });
  assert(existsSync(join(second, "textures", "item", "only_second.png")) && !existsSync(join(first, "textures", "item", "only_second.png")), "texture tools too");

  // ---- the timeline of each project ----
  const second1 = activity(second).find((e) => e.tool === "create_element");
  assert(second1.model === "test-model" && !activity(second).some((e) => e.fields?.includes("in_first")), "the second project's timeline has its own calls, with the model named before");

  // ---- back again ----
  await mcp.call("open_project", { dir: first });
  await mcp.call("update_element", { type: "item", id: "in_first", values: { stackSize: 7 } });
  assert(JSON.parse(readFileSync(item(first, "in_first"), "utf8")).stackSize === 7, "back on the first project");
  const all = activity(first);
  const ids = all.map((e) => e.call);
  assert(new Set(ids).size === ids.length, "call ids stay unique after coming back (undo finds the right change)");
  const steps = new Set(all.filter((e) => e.tool === "create_element").map((e) => e.step));
  assert(!steps.has(all.find((e) => e.tool === "update_element").step), "a step after coming back is not merged into an earlier one");

  // ---- another kind of project: its tools replace the others ----
  await mcp.call("open_project", { dir: gradleMod });
  const gradleTools = await mcp.listTools();
  assert(!gradleTools.includes("create_element") && gradleTools.includes("export_jar") && gradleTools.includes("open_project"), "a Gradle mod's tools");
  await mcp.call("open_project", { dir: first });
  const back = await mcp.listTools();
  assert(back.length === mcp.tools.length && new Set(back).size === back.length && mcp.tools.every((t) => back.includes(t)), `the first project's ${back.length} tools again`);

  // ---- a project made by create_project in an allowed folder ----
  const made = await mcp.call("create_project", { parent: mods, name: "Made Here", modId: "madehere" });
  await mcp.call("open_project", { dir: made.dir });
  assert((await mcp.call("get_mod")).id === "madehere", "a project just made in an allowed folder opens");
  await mcp.call("open_project", { dir: first });

  // ---- calls sent together with a switch never work on the project that was left ----
  let switched = 0;
  for (let i = 0; i < 20; i++) {
    const calls = [mcp.call("open_project", { dir: second }, true), ...["a", "b", "c"].map((n) => mcp.call("write_file", { path: `race-${i}${n}.txt`, content: "x" }, true))];
    const [reply] = await Promise.all(calls);
    const strays = ["a", "b", "c"].filter((n) => existsSync(join(first, `race-${i}${n}.txt`)));
    if (reply?.dir === second) {
      switched++;
      assert(strays.length === 0, `round ${i}: nothing was written to the project that was left (${strays.join(" ")})`);
    }
    await mcp.call("open_project", { dir: first });
  }
  assert(switched > 0, `the switch went through in ${switched} of 20 rounds`);

  // ---- a running game ----
  await mcp.call("run_server", { engine });
  const busy = String(await mcp.call("open_project", { dir: second }, true));
  assert(busy.includes("running") && (await mcp.call("project_info")).dir === first, `refused while the server runs (${busy.slice(0, 120)})`);
  await mcp.call("stop_server");
  for (let i = 0; i < 50 && !(await mcp.call<string>("server_log", { lines: 1 })).includes("running: false"); i++) await new Promise((r) => setTimeout(r, 200));
  // A build in the way (the fake Gradle never ends): the call is still running.
  const build = mcp.call("build", { engine }, true).catch(() => undefined);
  await new Promise((r) => setTimeout(r, 3000));
  const building = String(await mcp.call("open_project", { dir: second }, true));
  assert(building.includes("build") && (await mcp.call("project_info")).dir === first, `refused while a build runs (${building.slice(0, 120)})`);
  void build;
  console.log("PASS");
} finally {
  await mcp.close();
}
process.exit(0);
