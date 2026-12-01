// Q291: app add-on runtime through a real stdio MCP connection, with the fake add-on (tools/addon-fake) served on
// 127.0.0.1. Install (as Settings > Add-ons does, through the shared AddonManager) is cancelled mid-download and
// resumed with a Range request; generate_texture appears only once the add-on is installed and healthy (tools/list
// changes), its first call starts the process, the call writes checked PNGs, the process stops after the idle time;
// an update downloads only the changed file; a failed health check hides the tool and a passing one brings it back;
// uninstall removes the folder and the tool; a download with a wrong SHA-256 is refused. usage: node tools/codegen-test/addons-mcp-check.ts
import assert from "node:assert/strict";
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ToolListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { AddonManager } from "../../src/addons/manager.ts";
import { readPng } from "../../src/generator/png.ts";
import { serveFakeAddon } from "../addon-fake/serve.ts";
import { makeTempDir } from "../test-temp.ts";

const root = join(import.meta.dirname, "../..");
const dir = join(makeTempDir("mcedge-addons-mcp-"), "p");
cpSync(join(import.meta.dirname, "../../examples/hello"), dir, { recursive: true, filter: (from) => !from.includes(`${join("hello", "out")}`) });
const userData = makeTempDir("mcedge-addons-user-");
const parent = makeTempDir("mcedge-addons-folder-");
const fake = await serveFakeAddon({ chunkDelayMs: 40 });
const env = { MCEDGE_USER_DATA: userData, MCEDGE_ADDON_CATALOG: fake.catalog, MCEDGE_ADDON_IDLE_MS: "1500" };
Object.assign(process.env, env);
const manager = new AddonManager({ userData, appVersion: "0.1.0" });

const client = new Client({ name: "mcedge-addons-test", version: "1.0.0" });
let listChanged = 0;
client.setNotificationHandler(ToolListChangedNotificationSchema, async () => void listChanged++);
await client.connect(new StdioClientTransport({ command: "node", args: ["src/cli.ts", "mcp", dir], cwd: root, env: { ...(process.env as Record<string, string>), ...env } }));
const raw = async (name: string, args: Record<string, unknown> = {}) => {
  const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  return { text: r.content.map((c) => c.text).join("\n"), isError: !!r.isError };
};
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await raw(name, args);
  assert.ok(!r.isError, `${name}: ${r.text}`);
  return JSON.parse(r.text);
};
const hasTool = async () => (await client.listTools()).tools.some((t) => t.name === "generate_texture");
const waitTool = async (present: boolean) => {
  for (const end = Date.now() + 8000; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) if ((await hasTool()) === present) return;
  assert.fail(`generate_texture ${present ? "never appeared" : "never went away"}`);
};
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const ID = "mcedge.fake";
const folder = join(parent, ID);

try {
  assert.equal(await hasTool(), false, "no slot tool before an add-on is installed");
  const before = await call("list_addons");
  assert.deepEqual(before.slots, []);
  assert.equal(before.addons[0].id, ID);
  assert.equal(before.addons[0].installed, undefined);

  // A file whose SHA-256 differs from the catalogue fails the install and is deleted.
  const catalog = JSON.parse(readFileSync(fake.catalog, "utf8"));
  catalog[0].downloads[0].sha256 = "0".repeat(64);
  writeFileSync(fake.catalog, JSON.stringify(catalog));
  await assert.rejects(manager.install(ID, parent), /checksum mismatch for server\.mjs/);
  assert.ok(!existsSync(folder), "nothing installed after a checksum mismatch");
  assert.equal(manager.state().addons[0].partial?.bytes, 0, "the bad file is deleted");
  fake.publish("1.0.0");

  // Cancel mid-download, then resume from the part file.
  const abort = new AbortController();
  await assert.rejects(manager.install(ID, parent, (p) => p.received > 512 * 1024 && abort.abort(), abort.signal), /abort/i);
  const partial = manager.state().addons[0].partial;
  assert.ok(partial && partial.bytes > 0, `a cancelled download keeps its part file: ${JSON.stringify(partial)}`);
  assert.ok(!existsSync(folder), "nothing is installed after a cancel");
  let last = 0;
  await manager.install(ID, parent, (p) => void (last = p.received));
  assert.ok(fake.requests.some((r) => r.path === "/weights.bin" && /^bytes=[1-9]\d*-$/.test(r.range ?? "")), `resumed with a Range request: ${JSON.stringify(fake.requests)}`);
  assert.equal(last, 3 * 1024 * 1024 + readFileSync(join(root, "tools/addon-fake/server.mjs")).length + "model-1.0.0\n".length, "progress reaches the total");
  assert.ok(existsSync(join(folder, "server.mjs")) && existsSync(join(folder, "data/weights.bin")), "installed into the chosen folder");
  assert.ok(!existsSync(`${folder}.download`), "the staging folder is removed");

  await waitTool(true);
  assert.ok(listChanged > 0, "the client was told the tool list changed");
  const installed = await call("list_addons");
  assert.deepEqual(installed.slots, ["texture.generate"]);
  assert.equal(installed.addons[0].running, undefined, "installed but not started: started on first use");

  const made = await call("generate_texture", { prompt: "ruby ore", size: 16, count: 2, seed: 3, path: "textures/item/gen_ruby.png" });
  assert.deepEqual(made.paths, ["textures/item/gen_ruby.png", "textures/item/gen_ruby_2.png"]);
  assert.deepEqual(made.seeds, [3, 4]);
  for (const p of made.paths) {
    const image = readPng(readFileSync(join(dir, p)));
    assert.deepEqual([image.width, image.height], [16, 16], `${p} is 16x16`);
  }
  assert.match((await raw("generate_texture", { prompt: "x", size: 16, path: "textures/item/gen_ruby.png" })).text, /exists/, "refuses to overwrite");
  const running = (await call("list_addons")).addons[0].running;
  assert.ok(running?.pid && alive(running.pid), `the first call started the process: ${JSON.stringify(running)}`);

  await new Promise((r) => setTimeout(r, 3000));
  assert.equal((await call("list_addons")).addons[0].running, undefined, "stopped after the idle time");
  assert.equal(alive(running.pid), false, "the idle process is gone");

  // Update: only the changed file is downloaded; the new version answers health.
  fake.publish("1.1.0");
  assert.equal((await call("list_addons")).addons[0].update, "1.1.0");
  const seen = fake.requests.length;
  await manager.update(ID);
  assert.deepEqual(fake.requests.slice(seen).map((r) => r.path), ["/model-1.1.0.txt"], "an update downloads only what changed");
  assert.equal((await manager.check(ID)).version, "model-1.1.0");
  await manager.stop(ID);

  // A failed health check hides the tool; a passing one brings it back.
  writeFileSync(join(folder, "broken.flag"), "");
  assert.equal((await raw("generate_texture", { prompt: "x", size: 8, path: "textures/item/broken.png" })).isError, true);
  await waitTool(false);
  assert.equal(manager.state().addons[0].installed?.healthy, false);
  rmSync(join(folder, "broken.flag"));
  await manager.check(ID);
  await manager.stop(ID);
  await waitTool(true);

  await manager.uninstall(ID);
  assert.ok(!existsSync(folder), "uninstall removes the folder");
  await waitTool(false);
  assert.deepEqual((await call("list_addons")).slots, []);
  console.log("PASS add-ons MCP: SHA-256 mismatch refused, cancel and resume, SHA-256 checked install, tool appears, first call starts, PNGs written, idle stop, update of changed files only, health hides and restores, uninstall");
} finally {
  manager.stopAll();
  await client.close();
  await fake.close();
}
