/**
 * Q328: Build, Export, Regenerate code, Run server, Debug and Reload Gradle refuse to generate into out/<engine> while a
 * client of that engine runs, with the reason in the build panel's events (en and tr); closing the app ends a running
 * Build's Gradle process tree. Before, each of them deleted and rewrote src/ under the running game, and a build or export
 * left gradle alive when the app closed.
 * Hidden window, no game and no real Gradle: the toolchains folder is a fake one whose gradle launcher only waits.
 * Windows only (process list through PowerShell). Needs `npm run build:app`.
 *   node tools/ui-test/engine-busy.ts
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { makeTempDir } from "../test-temp.ts";
import { assert, exampleProject, launchApp, REPO, type App } from "./cdp.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; the test must not start anything heavy");
if (process.platform !== "win32") {
  console.log("SKIP engine-busy (Windows only)");
  process.exit(0);
}

const toolchains = makeTempDir("mcedge-busy-ui-toolchains-");
for (const name of ["gradle-7.6.4", "gradle-9.8.2", "jdk8-fake", "jdk-21-fake", "jdk-25-fake"]) {
  mkdirSync(join(toolchains, name), { recursive: true });
  if (!name.startsWith("gradle")) continue;
  mkdirSync(join(toolchains, name, "bin"));
  writeFileSync(join(toolchains, name, "bin", "gradle.bat"), "@echo off\r\nping -n 601 127.0.0.1 >nul\r\n");
  chmodSync(join(toolchains, name, "bin", "gradle.bat"), 0o755);
}
process.env.MCEDGE_TOOLCHAINS = toolchains;

const strings = (language: string) => JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${language}.json`), "utf8")) as Record<string, string>;
const engine = "fabric-1.21.5";
const other = "neoforge-1.21.5";

/** Processes of the fake gradle: its launcher (the toolchains path is in the command line) and the waiting ping. */
function fakeGradleProcesses(): string[] {
  const script = `(@(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and @('cmd.exe','PING.EXE') -contains $_.Name -and ($_.CommandLine -like '*${toolchains.replaceAll("'", "''")}*' -or $_.CommandLine -like '*ping*-n 601*') } | ForEach-Object { $_.ProcessId.ToString() + ' ' + $_.Name + ' ' + $_.CommandLine }) -join '|')`;
  const result = spawnSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8", windowsHide: true });
  return result.stdout.trim() ? result.stdout.trim().split("|") : [];
}
async function waitProcesses(predicate: (found: number) => boolean, what: string, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end && !predicate(fakeGradleProcesses().length)) await new Promise((r) => setTimeout(r, 500));
  assert(predicate(fakeGradleProcesses().length), `${what}: ${fakeGradleProcesses().join(" | ")}`);
}
const events = (app: App, key: string) => app.eval<{ type: string; line?: string; ok?: boolean }[]>(`window.__events.filter((e) => e.engineId === ${JSON.stringify(key)})`);

for (const language of ["en", "tr"]) {
  const t = strings(language);
  const dir = exampleProject();
  // No mod dependencies: resolving them would go to the network before gradle starts.
  const info = JSON.parse(readFileSync(join(dir, "mcedge.json"), "utf8"));
  info.mod.dependencies = [];
  writeFileSync(join(dir, "mcedge.json"), JSON.stringify(info, null, 2));
  const sentinel = join(dir, "out", engine, "src", "SENTINEL.txt");
  const app = await launchApp({ project: dir, language });
  try {
    await app.waitFor(`document.querySelector(".tile, .rail")`, 60000);
    await app.eval(`(window.__events = [], window.mcedge.onBuildEvent((e) => window.__events.push(e)), 1)`);
    // A client of the engine starts and keeps running (the fake gradle waits).
    await app.eval(`(window.mcedge.runClient(${JSON.stringify(dir)}, ${JSON.stringify(engine)}), 1)`);
    await app.waitFor(`window.__events.some((e) => e.engineId === ${JSON.stringify(`${engine} client`)} && /player Dev/.test(e.line ?? ""))`, 60000);
    writeFileSync(sentinel, "keep");
    const reason = t["engine.busy"].replace("{engine}", engine).replace("{what}", t["engine.busy.client"].replace("{player}", "Dev"));

    const refused = async (what: string, key: string, call: string) => {
      await app.eval(`window.__events.length = 0`);
      await app.eval(call);
      const seen = await events(app, key);
      assert(seen.some((e) => e.type === "line" && e.line === `[mcedge] ${reason}`), `${language}/${what}: the panel says why: ${JSON.stringify(seen).slice(0, 300)}`);
      assert(seen.some((e) => e.type === "done" && e.ok === false), `${language}/${what}: the task ends`);
      assert(existsSync(sentinel), `${language}/${what}: out/${engine}/src was not regenerated`);
    };
    const d = JSON.stringify(dir);
    const e = JSON.stringify(engine);
    await refused("Build", engine, `window.mcedge.build(${d}, [${e}])`);
    await refused("Regenerate code", engine, `window.mcedge.regenerate(${d}, [${e}])`);
    await refused("Export", engine, `window.mcedge.exportJars(${d}, [${e}], ${JSON.stringify(makeTempDir("mcedge-busy-export-"))}, "{modid}-{engine}.jar")`);
    await refused("Run server", `${engine} server`, `window.mcedge.runGradle(${d}, ${e}, "server", [])`);
    await refused("Debug client", `${engine} client`, `window.mcedge.runGradle(${d}, ${e}, "debug", [])`);
    await refused("Reload Gradle project", `${engine} gradle`, `window.mcedge.runGradle(${d}, ${e}, "reload", [])`);
    // Stopped, the engine is free again: Regenerate code rewrites src/.
    await app.eval(`window.mcedge.stopClient()`);
    await app.waitFor(`window.__events.some((e) => e.engineId === ${JSON.stringify(`${engine} client`)} && e.type === "done")`, 30000);
    await waitProcesses((n) => n === 0, `${language}: stopping the client ends its fake gradle`);
    await app.eval(`window.mcedge.regenerate(${d}, [${e}])`);
    assert(!existsSync(sentinel), `${language}: after the client stopped, regenerating works`);

    if (language === "en") {
      // Closing the app during a Build ends Gradle's process tree (before: gradlew.bat and the JVM kept running).
      await app.eval(`(window.mcedge.build(${d}, [${JSON.stringify(other)}]), 1)`);
      await waitProcesses((n) => n >= 1, "a Build's fake gradle runs");
      await app.mainEval(`(() => { setTimeout(() => (process.mainModule ? process.mainModule.require : require)("electron").app.quit(), 100); return 1; })()`);
      await waitProcesses((n) => n === 0, "quitting the app ended the Build's gradle process tree");
    }
  } finally {
    await app.close();
  }
}
console.log("PASS engine-busy");
