// Q353: JEI recipe pages of the codegen test project's machines on neoforge-26.3, seen in a real client. Builds a temp copy
// of the test project with the recipe viewer integration, makes a world with a server run, then runs a visible client with
// the RvJeiShot probe (no input is sent; it opens the pages through the JEI runtime and saves frame buffer images several
// ticks apart). The client window is put on the secondary monitor (\\.\DISPLAY1) without activating it (window_guard.ps1,
// which also samples focus and cursor use). Screenshots go to design/353/. Everything it starts is stopped by PID.
// usage: node tools/codegen-test/rvjeishot/run.ts   (never while C:/BrainOS/.ingame exists)
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { makeTempDir } from "../../test-temp.ts";

const T = join(import.meta.dirname, "..");
const ROOT = join(T, "../..");
const E = "neoforge-26.3";
const OUT_DIR = join(ROOT, "design/353");
const logs = join(T, "logs");
const runId = `rvjei${process.pid}`;
const ingame = () => existsSync("C:/BrainOS/.ingame");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
if (ingame()) { console.log("INGAME: stop"); process.exit(2); }
mkdirSync(logs, { recursive: true });
mkdirSync(OUT_DIR, { recursive: true });

const base = makeTempDir("mcedge-q353-");
const project = join(base, "project");
cpSync(join(T, "project"), project, { recursive: true, filter: (p) => !/[\\/](out|build|run|\.gradle)$/.test(p) });
const config = join(project, "mcedge.json");
const json = JSON.parse(readFileSync(config, "utf8"));
json.mod.integrations = [{ id: "recipe_viewer", required: false }];
writeFileSync(config, JSON.stringify(json, null, 2));

const build = spawnSync("node", ["src/cli.ts", "build", project, "--target", E], { cwd: ROOT, encoding: "utf8" });
console.log(`build exit ${build.status}`);
if (build.status !== 0) { console.log(build.stdout.slice(-3000)); process.exit(1); }

const out = join(project, "out", E);
const custom = join(out, "src/main/java/dev/mcedge/wavethree/custom");
mkdirSync(custom, { recursive: true });
for (const f of readdirSync(join(import.meta.dirname, E))) cpSync(join(import.meta.dirname, E, f), join(custom, f));
const worldCommands = join(base, "world.txt"), clientCommands = join(base, "client.txt");
writeFileSync(worldCommands, "@wait 3\nstop\n@wait 15\n@kill\n");
writeFileSync(clientCommands, "@wait 420\n@kill\n");
const env = { ...process.env, RUN_PROJECT: project, RUN_ID: runId, RUN_SERVER_PROPERTIES: "server-ip=127.0.0.1" };

const server = spawnSync("node", ["tools/codegen-test/run.ts", E, "runServer", worldCommands], { cwd: ROOT, env, encoding: "utf8", timeout: 400_000 });
console.log(`world run exit ${server.status}`);
if (ingame()) { console.log("INGAME: stop"); process.exit(2); }

const stop = join(base, "guard.stop"), pidFile = join(base, "game.pid"), guardLog = join(OUT_DIR, "window-guard.txt");
const guard = spawn("powershell.exe", ["-NoProfile", "-File", join(import.meta.dirname, "window_guard.ps1"), basename(base), pidFile, guardLog, stop], { stdio: "ignore" });
const client = spawn("node", ["tools/codegen-test/run.ts", E, "runClient", clientCommands, "--world"], { cwd: ROOT, env, stdio: "ignore" });
console.log(`client run.ts pid ${client.pid}, window guard pid ${guard.pid}`);
let clientExited = false;
client.on("exit", () => { clientExited = true; });
const log = join(logs, `run-runClient-${E}-${runId}.log`);
const text = () => (existsSync(log) ? readFileSync(log, "utf8") : "");
const taskkill = (pid: number) => spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
let finished = false;
for (let i = 0; i < 420 && !clientExited; i++) {
  if (ingame()) { console.log("INGAME: closing client"); break; }
  if (text().includes("[rvjeishot] done")) { finished = true; break; }
  await sleep(1000);
}
// The probe closes the game itself after "done"; give it time, then stop what is left by PID.
for (let i = 0; i < 40 && !clientExited; i++) await sleep(1000);
const gamePids = existsSync(pidFile) ? readFileSync(pidFile, "utf8").trim().split(",").filter(Boolean).map(Number) : [];
if (!clientExited && client.pid) taskkill(client.pid);
for (const pid of gamePids) {
  const alive = spawnSync("tasklist", ["/FI", `PID eq ${pid}`, "/NH"], { encoding: "utf8" }).stdout.includes(String(pid));
  console.log(`game java pid ${pid} ${alive ? "still running: killed by PID" : "closed"}`);
  if (alive) taskkill(pid);
}
writeFileSync(stop, "");
await new Promise((r) => guard.on("exit", r));

const shots = join(out, "run/screenshots");
for (const f of existsSync(shots) ? readdirSync(shots).filter((n) => n.startsWith("rv_")) : []) cpSync(join(shots, f), join(OUT_DIR, f));
console.log(text().split("\n").filter((l) => l.includes("[rvjeishot]")).map((l) => l.replace(/.*\[rvjeishot\]/, "[rvjeishot]")).join("\n"));
const errors = text().split("\n").filter((l) => /Exception|Caused by/.test(l) && !/Realms|Win32Exception|FileSystemException/.test(l)).slice(0, 8);
console.log(errors.length ? errors.join("\n") : "no exceptions in the client log");
console.log(readFileSync(guardLog, "utf8"));
console.log(finished ? "FINISHED" : "NOT FINISHED");
process.exit(finished ? 0 : 1);
