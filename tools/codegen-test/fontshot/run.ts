// Q359: project fonts seen in a real client on neoforge-26.3 and fabric-26.3. Builds the font fixture
// (fonts/fixture.ts) into a temp folder, copies the FontShot probe in (the lines for the engine's loader; a mixin on
// Fabric, an event subscriber on NeoForge), makes a world with a server run, then runs a visible client that opens it.
// The probe saves the HUD (overlay labels in the test fonts) and the fontgui screen (labels and a button in the test
// fonts, minecraft:alt, the default font and a missing font); no input is sent. The window goes onto the secondary
// monitor (\.\DISPLAY1) without being activated (rvjeishot/window_guard.ps1, which also samples focus and cursor use).
// Screenshots go to design/359/<engine>/. Everything it starts is stopped by PID.
// usage: node tools/codegen-test/fontshot/run.ts [engine...]   (never while C:/BrainOS/.ingame exists)
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fontProject } from "../fonts/fixture.ts";

const T = join(import.meta.dirname, "..");
const ROOT = join(T, "../..");
const engines = process.argv.slice(2).length ? process.argv.slice(2) : ["neoforge-26.3", "fabric-26.3"];
const ingame = () => existsSync("C:/BrainOS/.ingame");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const taskkill = (pid: number) => spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
let failed = false;

for (const E of engines) {
  if (ingame()) { console.log("INGAME: stop"); process.exit(2); }
  const loader = E.split("-")[0];
  const outDir = join(ROOT, "design/359", E);
  mkdirSync(outDir, { recursive: true });
  // fontProject() makes <temp>/hello; the temp folder's name is the window guard's marker.
  const project = fontProject();
  const base = dirname(project);
  const build = spawnSync("node", ["src/cli.ts", "build", project, "--target", E, "--no-gradle"], { cwd: ROOT, encoding: "utf8" });
  if (build.status !== 0) { console.log(`${E}: generate failed\n${build.stdout.slice(-2000)}`); failed = true; continue; }
  const out = join(project, "out", E);
  const java = join(out, "src/main/java/dev/mcedge/hello");
  const keep = (line: string) => { const m = /\/\/ only (\S+)$/.exec(line); return !m || m[1] === loader; };
  mkdirSync(join(java, "custom"), { recursive: true });
  writeFileSync(join(java, "custom/FontShot.java"), readFileSync(join(import.meta.dirname, "FontShot.java"), "utf8").split(/\r?\n/).filter(keep).join("\n"));
  if (loader === "fabric") {
    cpSync(join(import.meta.dirname, "FontShotMixin.java"), join(java, "mixin/FontShotMixin.java"));
    const mixins = join(out, "src/main/resources/hellomcedge.mixins.json");
    writeFileSync(mixins, readFileSync(mixins, "utf8").replace('"client": [', '"client": ["FontShotMixin", '));
  }

  const runId = `fontshot${process.pid}${loader}`;
  const worldCommands = join(base, "world.txt"), clientCommands = join(base, "client.txt");
  writeFileSync(worldCommands, "@wait 3\nstop\n@wait 15\n@kill\n");
  writeFileSync(clientCommands, "@wait 420\n@kill\n");
  const env = { ...process.env, RUN_PROJECT: project, RUN_ID: runId, RUN_SERVER_PROPERTIES: "server-ip=127.0.0.1" };
  const server = spawnSync("node", ["tools/codegen-test/run.ts", E, "runServer", worldCommands], { cwd: ROOT, env, encoding: "utf8", timeout: 600_000 });
  console.log(`== ${E}: world run exit ${server.status}`);
  if (ingame()) { console.log("INGAME: stop"); process.exit(2); }

  const stop = join(base, "guard.stop"), pidFile = join(base, "game.pid"), guardLog = join(outDir, "window-guard.txt");
  const guard = spawn("powershell.exe", ["-NoProfile", "-File", join(T, "rvjeishot/window_guard.ps1"), basename(base), pidFile, guardLog, stop], { stdio: "ignore" });
  const client = spawn("node", ["tools/codegen-test/run.ts", E, "runClient", clientCommands, "--world"], { cwd: ROOT, env, stdio: "ignore" });
  console.log(`client run.ts pid ${client.pid}, window guard pid ${guard.pid}`);
  let clientExited = false;
  client.on("exit", () => { clientExited = true; });
  // Fabric's game log holds the probe's lines; NeoForge prints them to the console, which run.ts logs.
  const logs = [join(out, "run/logs/latest.log"), join(T, "logs", `run-runClient-${E}-${runId}.log`)];
  const started = Date.now();
  const text = () => logs.map((log) => (existsSync(log) && statSync(log).mtimeMs >= started ? readFileSync(log, "utf8") : "")).join("\n");
  let finished = false;
  for (let i = 0; i < 480 && !clientExited; i++) {
    if (ingame()) { console.log("INGAME: closing client"); break; }
    if (text().includes("[fontshot] done")) { finished = true; break; }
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
  // run.ts writes its log as the client exits, so NeoForge's lines may only be there now.
  finished ||= text().includes("[fontshot] done");

  const shots = join(out, "run/screenshots");
  for (const f of existsSync(shots) ? readdirSync(shots).filter((n) => n.startsWith("font_")) : []) cpSync(join(shots, f), join(outDir, f));
  console.log(text().split("\n").filter((l) => l.includes("[fontshot]")).map((l) => l.replace(/.*\[fontshot\]/, "[fontshot]")).join("\n"));
  const errors = text().split("\n").filter((l) => /Exception|Caused by|Mixin apply failed|font/i.test(l) && /WARN|ERROR|Exception|Caused/.test(l) && !/Realms|Win32Exception|FileSystemException/.test(l)).slice(0, 10);
  console.log(errors.length ? errors.join("\n") : "no exceptions or font warnings in the client log");
  console.log(existsSync(guardLog) ? readFileSync(guardLog, "utf8") : "no window guard log");
  console.log(finished ? "FINISHED" : "NOT FINISHED");
  if (!finished) failed = true;
}
process.exit(failed ? 1 : 0);
