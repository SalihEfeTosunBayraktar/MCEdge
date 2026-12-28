/**
 * Q328 / Q336 F9: generating into out/<engine> is refused while a client, server or Gradle task of that engine runs, with
 * the reason in the error result; before, run_server, debug_client, gradle_task, build, regenerate_code and export_jar
 * deleted and rewrote src/ under the running game, and run_server did it before answering "already running".
 * No game and no real Gradle: the toolchains folder is a fake one whose gradle launcher only waits, so a "running" server
 * costs nothing. Windows and POSIX launchers are both written.
 *   node tools/mcp-test/engine-busy.ts
 */
import { chmodSync, cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exampleProject } from "../ui-test/cdp.ts";
import { assert, connect } from "./client.ts";
import { makeTempDir } from "../test-temp.ts";

// This check is about runs through Gradle, the way the app starts them (Q528).
process.env.MCEDGE_TEST_FAST = "0";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; the test must not start anything heavy");
const toolchains = makeTempDir("mcedge-busy-toolchains-");
for (const name of ["gradle-7.6.4", "gradle-9.8.2", "jdk8-fake", "jdk-21-fake", "jdk-25-fake"]) {
  mkdirSync(join(toolchains, name), { recursive: true });
  if (!name.startsWith("gradle")) continue;
  mkdirSync(join(toolchains, name, "bin"));
  writeFileSync(join(toolchains, name, "bin", "gradle.bat"), "@echo off\r\nping -n 600 127.0.0.1 >nul\r\n");
  const sh = join(toolchains, name, "bin", "gradle");
  writeFileSync(sh, "#!/bin/sh\nsleep 600\n");
  chmodSync(sh, 0o755);
}
const dir = join(makeTempDir("mcedge-busy-"), "hello");
cpSync(exampleProject(), dir, { recursive: true });
const mcp = await connect(dir, { MCEDGE_TOOLCHAINS: toolchains });
const engine = "fabric-1.21.5";
const other = "neoforge-1.21.5";
const sentinel = join(dir, "out", engine, "src", "SENTINEL.txt");
const otherSentinel = join(dir, "out", other, "src", "SENTINEL.txt");

try {
  // First generation, then a marker that only a regeneration would delete (generation rewrites src/ from scratch).
  await mcp.call("regenerate_code", { engines: [engine, other] });
  writeFileSync(otherSentinel, "keep");
  const refused = async (tool: string, args: Record<string, unknown>, what: string) => {
    const reply = String(await mcp.call(tool, args, true));
    assert(reply.includes(`${engine} was not regenerated`) && reply.includes(what), `${tool}: refused naming ${what} (${reply.slice(0, 110)})`);
    assert(existsSync(sentinel), `${tool}: src/ was left alone`);
  };

  await mcp.call("run_server", { engine });
  assert((await mcp.call<string>("server_log", { lines: 5 })).includes("running: true"), "the (fake) server runs");
  writeFileSync(sentinel, "keep");
  const again = String(await mcp.call("run_server", { engine }, true));
  assert(again.includes("already running") && existsSync(sentinel), "run_server twice: 'already running' and nothing regenerated first");
  await refused("debug_client", { engine }, "the dedicated server");
  await refused("gradle_task", { engine, tasks: ["help"] }, "the dedicated server");
  await refused("build", { engine }, "the dedicated server");
  await refused("regenerate_code", { engines: [engine] }, "the dedicated server");
  await refused("export_jar", { engines: [engine], folder: makeTempDir("mcedge-busy-export-") }, "the dedicated server");
  // Another engine is not in the way, and a client joining the running server starts from the project as it is.
  await mcp.call("regenerate_code", { engines: [other] });
  assert(!existsSync(otherSentinel), "another engine is regenerated while this one runs");
  await mcp.call("run_client", { engine, join_server: true });
  assert((await mcp.call<string>("client_log", { lines: 5 })).includes("running: true") && existsSync(sentinel), "a client joins the running server without regenerating");
  await refused("regenerate_code", { engines: [engine] }, "the client of Dev");

  await mcp.call("stop_client");
  await mcp.call("stop_server");
  for (let i = 0; i < 50; i++) {
    if ((await mcp.call<string>("server_log", { lines: 1 })).includes("running: false") && (await mcp.call<string>("client_log", { lines: 1 })).includes("running: false")) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  await mcp.call("regenerate_code", { engines: [engine] });
  assert(!existsSync(sentinel), "after the runs stopped the engine is regenerated again");
} finally {
  await mcp.call("stop_client", {}, true).catch(() => {});
  await mcp.call("stop_server", {}, true).catch(() => {});
  await mcp.close();
}
console.log("PASS engine-busy");
