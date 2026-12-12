/**
 * Q384: the profiler and debugging tools end to end through the MCP server (heavy: Gradle and a dedicated server; with
 * --client also a game client, which needs the user's go-ahead). On a copy of the codegen test project:
 *   node tools/mcp-test/profile.ts [engine] [--client]
 * Server: run_server with profile and debug, profile_run (elements, ticks, GC, hints), thread_dump, the debug port on
 * 127.0.0.1 only, profile_reports, compare_profiles, optimization_hints. Client: run_client with profile, frame times.
 */
import { cpSync, existsSync, readdirSync } from "node:fs";
import { createConnection } from "node:net";
import { join, resolve } from "node:path";
import { networkInterfaces } from "node:os";
import { makeTempDir, removeTempDir } from "../test-temp.ts";
import { assert, connect, type Mcp } from "./client.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting a server");
const engine = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "neoforge-1.21.5";
const clientOnly = process.argv.includes("--client-only");
const withClient = clientOnly || process.argv.includes("--client");
const source = resolve(import.meta.dirname, "../codegen-test/project");
if (!existsSync(join(source, "mcedge.json"))) throw new Error("no codegen test project; run node tools/codegen-test/make.ts");
const temp = makeTempDir("mcedge-profile-");
const project = join(temp, "project");
cpSync(source, project, { recursive: true, filter: (path) => !/[\\/]out([\\/]|$)/.test(path.slice(source.length)) });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const text = async (mcp: Mcp, tool: string, args: Record<string, unknown> = {}) => mcp.call<string>(tool, args);
/** True when something answers on host:port. */
const listening = (host: string, port: number) => new Promise<boolean>((done) => {
  const socket = createConnection({ host, port });
  socket.once("connect", () => (socket.destroy(), done(true)));
  socket.once("error", () => done(false));
  socket.setTimeout(1500, () => (socket.destroy(), done(false)));
});

const mcp = await connect(project, { MCEDGE_ALLOW_HEADLESS_RUNS: "1", ...(process.env.MCEDGE_TOOLCHAINS ? { MCEDGE_TOOLCHAINS: process.env.MCEDGE_TOOLCHAINS } : {}) });
try {
  const hints = await mcp.call<{ id: string; target?: string; block?: string }[]>("optimization_hints");
  console.log("project hints", hints.length, [...new Set(hints.map((h) => h.id))].join(", "));
  assert(Array.isArray(hints), "optimization_hints answers a list");

  if (!clientOnly) {
  console.log(await text(mcp, "run_server", { engine, profile: true, debug: true }));
  for (let i = 0; i < 900 && !/Done \(\d/.test(await text(mcp, "server_log", { lines: 400 })); i++) {
    if (/running: false/.test(await text(mcp, "server_log", { lines: 1 }))) throw new Error(`the server ended\n${await text(mcp, "server_log", { lines: 60 })}`);
    await sleep(1000);
  }
  // A busy world to measure: loaded chunks and a crowd of mobs, so the server thread really works between ticks.
  await mcp.call("server_command", { commands: ["forceload add -64 -64 64 64", "time set day", "gamerule doMobSpawning false"] });
  for (let i = 0; i < 6; i++) await mcp.call("server_command", { commands: Array.from({ length: 50 }, (_, j) => `summon minecraft:villager ${(j % 10) * 4 - 20} 120 ${i * 6 - 18 + Math.floor(j / 10)} {NoGravity:1b}`) });
  const tail = (await text(mcp, "server_log", { lines: 4000 })).split(/\r?\n/);
  console.log("server log lines after the crowd", tail.length, "| last:", tail.slice(-2).join(" / "));

  assert(await listening("127.0.0.1", 5006), "the debug server's agent listens on 127.0.0.1:5006");
  const lan = Object.values(networkInterfaces()).flat().find((a) => a && a.family === "IPv4" && !a.internal)?.address;
  if (lan) assert(!(await listening(lan, 5006)), `the debug agent is not reachable from the network (${lan})`);

  const dump = await mcp.call<{ main?: { name: string; frames: unknown[] }; threads: number }>("thread_dump", { side: "server" });
  console.log("thread dump", dump.threads, "threads, main", dump.main?.name, dump.main?.frames.length, "frames");
  assert(dump.threads > 5 && dump.main?.name === "Server thread" && dump.main.frames.length > 3, "thread_dump shows the server thread");

  const first = await mcp.call<any>("profile_run", { side: "server", seconds: 15 });
  const summary = (r: any) => ({ samples: r.samples, modPct: r.modPct, ticks: r.ticks, gc: r.gc, heap: r.heapMb, alloc: r.allocation.mbPerSecond, cpu: r.cpu, top: r.elements.slice(0, 5), blocks: r.blocks.slice(0, 3), hot: r.hot.slice(0, 5), hints: r.hints.filter((h: any) => h.from === "run") });
  console.log(JSON.stringify(summary(first), null, 1));
  assert(first.samples > 50, `enough samples of the server thread: ${first.samples}`);
  assert(first.ticks && first.ticks.mspt > 0 && first.ticks.tps > 0, `tick times read over RCON: ${JSON.stringify(first.ticks)}`);
  assert(first.cpu.jvmPct > 0 && first.heapMb.afterGc > 0, "CPU and heap measured");
  const second = await mcp.call<any>("profile_run", { side: "server", seconds: 10, keepRecording: true });
  const reports = await mcp.call<{ file: string }[]>("profile_reports");
  assert(reports.length === 2 && reports[0].file === second.file, "both reports are saved, newest first");
  assert(existsSync(join(project, "out", "profiles", second.file.replace(/\.json$/, ".jfr"))), "keepRecording keeps the .jfr");
  const compared = await mcp.call<{ numbers: { id: string }[] }>("compare_profiles", { before: first.file, after: second.file });
  assert(compared.numbers.some((n) => n.id === "mspt"), "compare_profiles compares the tick times");
  await text(mcp, "stop_server");
  }

  if (withClient) {
    console.log(await text(mcp, "run_client", { engine, profile: true }));
    for (let i = 0; i < 900 && !/Sound engine started|Created: \d+x\d+x\d+ minecraft:textures\/atlas/.test(await text(mcp, "client_log", { lines: 400 })); i++) await sleep(1000);
    await sleep(5000);
    const client = await mcp.call<any>("profile_run", { side: "client", seconds: 15 });
    console.log(JSON.stringify({ samples: client.samples, frames: client.frames, cpu: client.cpu, top: client.hot.slice(0, 5), threads: client.threads.slice(0, 4) }, null, 1));
    const engineDir = join(project, "out", engine);
    const probeDir = join(engineDir, "run", "mcedge-probe");
    console.log("frame counter source", readdirSync(join(engineDir, "src", "main", "java"), { recursive: true }).filter((f) => String(f).includes("FrameProbe")));
    console.log("probe folder", existsSync(probeDir) ? readdirSync(probeDir) : "missing");
    console.log("client log", (await text(mcp, "client_log", { lines: 30, filter: "FrameProbe|Exception|fps|minimi|iconif" })));
    const dumpClient = await mcp.call<{ main?: { name: string; state: string; frames: { cls: string; method: string }[] } }>("thread_dump", { side: "client" });
    console.log("render thread", dumpClient.main?.state, dumpClient.main?.frames.slice(0, 8).map((f) => `${f.cls}.${f.method}`).join(" < "));
    // On the title screen the render thread mostly waits for the next frame in native code (glfwWaitEventsTimeout), which
    // stack sampling does not see: few samples there are right, and the fewSamples hint says so.
    assert(client.samples >= 50 || client.hints.some((h: any) => h.id === "fewSamples"), "the client is measured, or the report says it was idle");
    // Fabric counts frames on the in-game HUD only; the title screen has none.
    if (!engine.startsWith("fabric")) assert(client.frames && client.frames.fps > 0, `frame times from the frame counter: ${JSON.stringify(client.frames)}`);
    await text(mcp, "stop_client");
  }
  console.log("PASS profile");
} finally {
  await mcp.call("stop_server").catch(() => undefined);
  await mcp.call("stop_client").catch(() => undefined);
  await sleep(5000);
  await mcp.close();
  removeTempDir(temp);
}
