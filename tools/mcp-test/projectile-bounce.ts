/**
 * Q385: a bouncing projectile with a fuse on a real dedicated server (heavy: Gradle and a server). On a copy of the
 * codegen test project, the grenade (bounce, max 6 bounces, 60-tick fuse) is summoned over a stone floor next to a wall:
 * it bounces off the wall and the floor (Hits a block logs the face each time), stays on the ground while the fuse
 * burns, and Fuse ends logs and explodes, after which the grenade is gone. Q386: a ruby arrow shot into a husk still hurts
 * it (the hit keeps working with the stuck-arrow count kept as it was).
 *   node tools/mcp-test/projectile-bounce.ts [engine]
 */
import { cpSync, existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { makeTempDir, removeTempDir } from "../test-temp.ts";
import { assert, connect } from "./client.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on (C:/BrainOS/.ingame); not starting a server");
const engine = process.argv[2] ?? "neoforge-1.21.5";
const source = resolve(import.meta.dirname, "../codegen-test/project");
if (!existsSync(join(source, "elements", "projectiles", "grenade.json"))) throw new Error("no grenade in the codegen test project; run node tools/codegen-test/make.ts");
const temp = makeTempDir("mcedge-bounce-");
const project = join(temp, "project");
cpSync(source, project, { recursive: true, filter: (path) => !/[\\/]out([\\/]|$)/.test(path.slice(source.length)) });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const mcp = await connect(project, { MCEDGE_ALLOW_HEADLESS_RUNS: "1", ...(process.env.MCEDGE_TOOLCHAINS ? { MCEDGE_TOOLCHAINS: process.env.MCEDGE_TOOLCHAINS } : {}) });
const log = (lines = 400) => mcp.call<string>("server_log", { lines });
/** The replies of server_command as one text. */
const command = async (...commands: string[]) => JSON.stringify(await mcp.call("server_command", { commands }));
const where = () => command("data get entity @e[type=wavethree:grenade,limit=1] Pos", "data get entity @e[type=wavethree:grenade,limit=1] Motion");
try {
  console.log(await mcp.call<string>("run_server", { engine }));
  for (let i = 0; i < 900 && !/Done \(\d/.test(await log()); i++) {
    if (/running: false/.test(await log(1))) throw new Error(`the server ended\n${await log(60)}`);
    await sleep(1000);
  }
  await mcp.call("server_command", { commands: [
    "forceload add -16 -16 16 16", "gamerule doMobSpawning false", "time set day",
    "fill -10 99 -10 10 99 10 minecraft:stone", "fill -10 100 -10 10 110 10 minecraft:air", "fill 4 100 -10 4 106 10 minecraft:stone",
  ] });
  await sleep(1000);
  // Thrown towards the wall at x = 4, falling: it hits the wall's west face, then the floor's top face.
  console.log(await command("summon wavethree:grenade 0 102 0 {Motion:[0.8d,-0.1d,0.0d]}"), await where());
  for (let i = 0; i < 3; i++) (await sleep(400), console.log("at", (i + 1) * 0.4, "s:", await where()));
  await sleep(300);
  const flying = await command("execute if entity @e[type=wavethree:grenade]");
  await sleep(4000);
  // Forge 1.16.5 writes the procedures' log lines to the game's log file only, not to the console the server log shows.
  const file = join(project, "out", engine, "run", "logs", "latest.log");
  const lines = existsSync(file) ? readFileSync(file, "utf8").split(/\r?\n/) : [];
  const bounces = lines.filter((l) => l.includes("[wavethree] bounce "));
  const fuse = lines.filter((l) => l.includes("[wavethree] fuse"));
  console.log("bounces", bounces.map((l) => l.slice(l.indexOf("bounce"))).join(" | "));
  console.log("fuse", fuse.length, "| alive at 1.5 s:", flying.trim());
  const gone = await command("execute if entity @e[type=wavethree:grenade]");
  console.log("after the fuse:", gone.trim());
  assert(bounces.some((l) => l.endsWith("bounce west")), "it bounces off the wall's west face");
  assert(bounces.some((l) => l.endsWith("bounce up")), "it bounces off the floor's top face");
  assert(/Test passed/.test(flying), "it is still there before the fuse ends (landing does not remove it)");
  assert(fuse.length === 1, "Fuse ends runs once");
  assert(/Test failed/.test(gone), "the grenade is gone after its fuse");
  // A husk does not burn in daylight, so only the arrow can hurt it.
  await command("summon minecraft:husk -6 100 0 {NoAI:1b,Silent:1b}");
  await sleep(500);
  await command("summon wavethree:ruby_arrow -2 100.8 0 {Motion:[-1.5d,0.0d,0.0d]}");
  await sleep(1500);
  const health = await command("data get entity @e[type=minecraft:husk,limit=1] Health");
  console.log("husk after the arrow:", health);
  const left = Number(/data: ([\d.]+)f/.exec(health)?.[1] ?? "NaN");
  assert(left < 20, "the ruby arrow hits and hurts the husk");
  console.log(`PASS projectile-bounce ${engine}`);
} finally {
  await mcp.call("stop_server").catch(() => undefined);
  await sleep(5000);
  await mcp.close();
  removeTempDir(temp);
}
