// Q308: the Fabric parity flags seen in a real client on fabric-1.21.5 and fabric-26.3. Uses the built codegen test
// project (build.sh) and the world its last server run left (parity-runtime.sh), copies the ParityShot probe in (the
// lines for the engine's Minecraft version), runs a visible client that opens that world, and removes the probe again.
// The probe builds its scene by commands, selects and searches the creative search tab in code and saves frame buffer
// images; no input is sent. The window goes onto the secondary monitor (\.\DISPLAY1) without being activated
// (rvjeishot/window_guard.ps1, which also samples focus and cursor use). Screenshots go to design/308/<engine>/.
// Everything it starts is stopped by PID.
// usage: node tools/codegen-test/parityshot/run.ts [engine...]   (never while C:/BrainOS/.ingame exists)
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "../../test-temp.ts";

const T = join(import.meta.dirname, "..");
const ROOT = join(T, "../..");
const engines = process.argv.slice(2).length ? process.argv.slice(2) : ["fabric-1.21.5", "fabric-26.3"];
const ingame = () => existsSync("C:/BrainOS/.ingame");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const taskkill = (pid: number) => spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
let failed = false;

for (const E of engines) {
  if (ingame()) { console.log("INGAME: stop"); process.exit(2); }
  const mc = E.replace(/^fabric-/, "");
  const out = join(T, "project/out", E);
  const outDir = join(ROOT, "design/308", E);
  if (!existsSync(join(out, "run/world"))) { console.log(`${E}: no run/world, run parity-runtime.sh first`); failed = true; continue; }
  mkdirSync(outDir, { recursive: true });
  const java = join(out, "src/main/java/dev/mcedge/wavethree");
  const mixins = join(out, "src/main/resources/wavethree.mixins.json");
  const keep = (line: string) => { const m = /\/\/ only (\S+)$/.exec(line); return !m || m[1] === mc; };
  const probe = readFileSync(join(import.meta.dirname, "ParityShot.java"), "utf8").split(/\r?\n/).filter(keep).join("\n");
  mkdirSync(join(java, "custom"), { recursive: true });
  writeFileSync(join(java, "custom/ParityShot.java"), probe);
  cpSync(join(import.meta.dirname, "ParityShotMixin.java"), join(java, "mixin/ParityShotMixin.java"));
  const mixinsText = readFileSync(mixins, "utf8");
  writeFileSync(mixins, mixinsText.replace('"client": [', '"client": ["ParityShotMixin",'));
  const shots = join(out, "run/screenshots");
  for (const f of existsSync(shots) ? readdirSync(shots).filter((n) => n.startsWith("parity_")) : []) rmSync(join(shots, f));

  const base = makeTempDir("mcedge-q308-");
  const runId = `parityshot${process.pid}`;
  const clientCommands = join(base, "client.txt");
  writeFileSync(clientCommands, "@wait 420\n@kill\n");
  const env = { ...process.env, RUN_ID: runId };
  const stop = join(base, "guard.stop"), pidFile = join(base, "game.pid"), guardLog = join(outDir, "window-guard.txt");
  const marker = `q308*codegen-test*project*out*${E}`;
  const guard = spawn("powershell.exe", ["-NoProfile", "-File", join(T, "rvjeishot/window_guard.ps1"), marker, pidFile, guardLog, stop], { stdio: "ignore" });
  const client = spawn("node", ["tools/codegen-test/run.ts", E, "runClient", clientCommands, "--world"], { cwd: ROOT, env, stdio: "ignore" });
  console.log(`== ${E}: client run.ts pid ${client.pid}, window guard pid ${guard.pid}`);
  let clientExited = false;
  client.on("exit", () => { clientExited = true; });
  // run.ts writes its log only at a few events; the probe's lines are read from the game's own log.
  const log = join(out, "run/logs/latest.log");
  const started = Date.now();
  const text = () => (existsSync(log) && statSync(log).mtimeMs >= started ? readFileSync(log, "utf8") : "");
  let finished = false;
  for (let i = 0; i < 420 && !clientExited; i++) {
    if (ingame()) { console.log("INGAME: closing client"); break; }
    if (text().includes("[parityshot] done")) { finished = true; break; }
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

  rmSync(join(java, "custom/ParityShot.java"), { force: true });
  rmSync(join(java, "mixin/ParityShotMixin.java"), { force: true });
  writeFileSync(mixins, mixinsText);
  for (const f of existsSync(shots) ? readdirSync(shots).filter((n) => n.startsWith("parity_")) : []) cpSync(join(shots, f), join(outDir, f));
  console.log(text().split("\n").filter((l) => l.includes("[parityshot]")).map((l) => l.replace(/.*\[parityshot\]/, "[parityshot]")).join("\n"));
  const errors = text().split("\n").filter((l) => /Exception|Caused by|Mixin apply failed/.test(l) && !/Realms|Win32Exception|FileSystemException/.test(l)).slice(0, 8);
  console.log(errors.length ? errors.join("\n") : "no exceptions in the client log");
  console.log(existsSync(guardLog) ? readFileSync(guardLog, "utf8") : "no window guard log");
  console.log(finished ? "FINISHED" : "NOT FINISHED");
  if (!finished) failed = true;
}
process.exit(failed ? 1 : 0);
