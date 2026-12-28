import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { engineGradleHome, gameFilesMissing, markPrepared } from "../engines/manager.ts";
import type { Engine } from "../engines/registry.ts";
import { toolchainPath } from "../engines/toolchains.ts";
import { memoryLimits, readPerformancePrefs } from "../performance.ts";

export interface BuildResult {
  ok: boolean;
  exitCode: number;
  jar?: string;
  logFile: string;
}

/** A running Gradle invocation; `done` resolves with the exit code. */
export interface GradleRun {
  done: Promise<number>;
  stop(): void;
  /** Process id of the game JVM once a run task started it (found by its marker), else of the Gradle launcher. */
  readonly pid?: number;
}

/** How to invoke Gradle for one project: which launcher, which JVM runs it, which JDKs it may use. */
export interface GradleSetup {
  projectDir: string;
  /** gradle(.bat) of a managed distribution, or the project's own gradlew(.bat). */
  launcher: string;
  javaHome: string;
  /** JDK homes offered to Gradle toolchain resolution. */
  installations: string[];
  /** Ask for Gradle's configuration cache (engines whose plugin supports it, Q467); a build it breaks is run again without. */
  configurationCache?: boolean;
  /** Gradle home of an engine that keeps its downloads apart (src/engines/manager.ts); the user's own when left out. */
  gradleUserHome?: string;
}

/** Gradle setup for a project generated from an engine (managed Gradle and JDKs). */
export function engineSetup(engine: Engine, projectDir: string): GradleSetup {
  const gradleHome = toolchainPath("gradle", engine.gradle.version);
  const gradleUserHome = engineGradleHome(engine);
  return {
    projectDir,
    launcher: join(gradleHome, "bin", process.platform === "win32" ? "gradle.bat" : "gradle"),
    javaHome: toolchainPath("jdk", engine.gradle.jdk),
    installations: [toolchainPath("jdk", engine.java)],
    configurationCache: engine.gradle.configurationCache === true,
    ...(gradleUserHome ? { gradleUserHome } : {}),
  };
}

/*
 * Gradle daemons (Q467). Every Gradle call used to pass --no-daemon (since the first commit), so each Build and Run paid
 * a fresh JVM and a full configuration: 9-12 s for a build with nothing to do, 1.5-3.5 s with a warm daemon. The reasons
 * it was off are handled here instead:
 *  - ownership: a daemon is found through the registry folder given with org.gradle.daemon.registry.base, so the
 *    daemons MCEdge starts live in a registry of their own (per app or MCP process). Builds never pick up a daemon of the
 *    user or another program, and stopping (`--stop` on that registry) can only reach daemons this process started;
 *  - lifetime: an idle timeout, and the app / MCP server stop theirs when they end (stopGradleDaemons);
 *  - Forge 1.16.5 ended the daemon with the game (ForgeGradle's forceExit, KUYRUK #66): the template turns it off;
 *  - the game is no longer in the launcher's process tree but the daemon's: run tasks mark the game JVM
 *    (-Dmcedge.run=<token>), so `pid` and `stop()` still reach exactly the game this run started;
 *  - locked files: an idle daemon holds nothing in out/<engine> (Clear Gradle caches removed build/ and .gradle/ with
 *    idle daemons of all three plugins on Windows);
 * The JDK is part of the daemon's identity (JAVA_HOME per engine), so engines on other JDKs never share a daemon.
 */
const DAEMON_BASE = join(tmpdir(), "mcedge-gradle-daemons");
/** CLI and scripts share a registry; their daemons end after a short idle time, since nothing stops them. */
let daemons = { registry: join(DAEMON_BASE, "shared"), idleMs: 5 * 60_000, owned: false };
/** Launcher -> JAVA_HOME of every Gradle version this process ran, for `--stop`. */
const launchersUsed = new Map<string, string>();

/**
 * The app and the MCP server call this once: their daemons go into a registry of this process, stay warm 20 minutes
 * between builds and are stopped when the process ends. Registries of ended processes are removed.
 */
export function ownGradleDaemons(name: "app" | "mcp" | "cli"): void {
  if (daemons.owned) return;
  daemons = { registry: join(DAEMON_BASE, `${name}-${process.pid}`), idleMs: 20 * 60_000, owned: true };
  pruneRegistries();
  process.once("exit", () => void stopGradleDaemons({ detached: true }));
}

function pruneRegistries(): void {
  if (!existsSync(DAEMON_BASE)) return;
  for (const name of readdirSync(DAEMON_BASE)) {
    const pid = Number(/-(\d+)$/.exec(name)?.[1]);
    if (!pid || pid === process.pid || alive(pid)) continue;
    // Locked when a daemon of that process still idles (it ends by its idle timeout); removed next time.
    try {
      rmSync(join(DAEMON_BASE, name), { recursive: true, force: true });
    } catch {
      // still in use
    }
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Stops the daemons this process started (builds and runs on them are cancelled). `detached` starts the stop and returns
 * at once, for quitting. Daemons of the shared CLI registry are left to their idle timeout.
 */
export function stopGradleDaemons(options: { detached?: boolean } = {}): Promise<void> {
  // No registry folder: no daemon was ever started (e.g. every call failed before Gradle ran).
  if (!daemons.owned || !existsSync(daemons.registry)) return (launchersUsed.clear(), Promise.resolve());
  const stops = [...launchersUsed].map(([launcher, javaHome]) => {
    const [command, commandArgs] = launcherCommand(launcher, javaHome, ["--stop", `-Dorg.gradle.daemon.registry.base=${daemons.registry}`], process.env.GRADLE_OPTS);
    const proc = spawn(command, commandArgs, { stdio: "ignore", windowsHide: true, detached: options.detached, env: { ...process.env, JAVA_HOME: javaHome } });
    if (options.detached) return proc.unref();
    return new Promise<void>((resolve) => (proc.on("close", () => resolve()), proc.on("error", () => resolve())));
  });
  launchersUsed.clear();
  return Promise.all(stops).then(() => undefined);
}

/** The Java options of a launcher script's variable: words, with quoted parts kept together. */
const optionWords = (text = "") => (text.match(/(?:"[^"]*"|[^\s"])+/g) ?? []).map((word) => word.replaceAll('"', ""));

/**
 * The command that runs a Gradle launcher script. On Windows the script of Gradle 9 is not run: its Java command is, with
 * the options the script gives it. That script starts one more cmd.exe after its Java ended (`"%COMSPEC%" /c exit`), and
 * killing the run's tree ends Java first: a cmd.exe created while its parent was being killed stayed suspended for good and
 * kept the output pipes open, so the run never ended (Q509). Older scripts start nothing after Java; they run through cmd.exe.
 */
function launcherCommand(launcher: string, javaHome: string, args: string[], gradleOpts?: string): [string, string[]] {
  if (process.platform !== "win32") return [launcher, args];
  const script = existsSync(launcher) ? readFileSync(launcher, "utf8") : "";
  const jar = /^endlocal & "%JAVA_EXE%" %DEFAULT_JVM_OPTS% %JAVA_OPTS% %GRADLE_OPTS% "-Dorg\.gradle\.appname=%APP_BASE_NAME%" -jar "%APP_HOME%\\([^"%]+\.jar)" %\* & call :exitWithErrorLevel/m.exec(script)?.[1];
  const java = join(javaHome, "bin", "java.exe");
  // A .bat cannot be spawned directly; run it through cmd.exe instead of shell: true (unescaped args).
  if (!jar || !existsSync(java)) return ["cmd.exe", ["/d", "/c", launcher, ...args]];
  // gradle.bat lies in the distribution's bin folder, gradlew.bat in the project's root.
  const home = /^set APP_HOME=%DIRNAME%\.\./m.test(script) ? resolve(dirname(launcher), "..") : dirname(launcher);
  const defaults = /^set DEFAULT_JVM_OPTS=(.*)$/m.exec(script)?.[1].replaceAll("%APP_HOME%", () => home);
  return [java, [...[defaults, process.env.JAVA_OPTS, gradleOpts].flatMap((text) => optionWords(text)), `-Dorg.gradle.appname=${basename(launcher, ".bat")}`, "-jar", join(home, jar), ...args]];
}

/** Gradle arguments that pick (or start) a daemon of this process's registry. */
function daemonArgs(): string[] {
  return ["--daemon", `-Dorg.gradle.daemon.registry.base=${daemons.registry}`, `-Dorg.gradle.daemon.idletimeout=${daemons.idleMs}`];
}

/** Projects whose build failed with the configuration cache on; they build without it for the rest of this process. */
const noConfigurationCache = new Set<string>();
const CONFIGURATION_CACHE_FAILED = /Configuration cache problems found|configuration cache (?:state could not be cached|entry)|ConfigurationCacheProblemsException|cannot (?:be )?serialize/i;

/**
 * ModDevGradle fetches the game's files with a tool that asks for Java 21 whatever the project uses, so an engine on a newer
 * Java failed its first run on a computer without a Java 21. The tool runs on the project's own newer Java.
 */
const GAME_FILES_JAVA = `allprojects {
  tasks.configureEach { task ->
    if (task.name != 'downloadAssets' || !task.hasProperty('javaExecutable')) return
    def toolchain = project.extensions.findByName('java')?.toolchain
    if (toolchain?.languageVersion?.orNull?.asInt() > 21) task.javaExecutable = project.extensions.getByName('javaToolchains').launcherFor(toolchain).map { it.executablePath.asFile.absolutePath }
  }
}
`;

/**
 * Run tasks (runClient, runServer, ...) get this init script: the game JVM carries -Dmcedge.run=<token> (token from the
 * MCEDGE_RUN environment of the launcher, read when the task runs), so the game of one run can be found among all Java
 * processes. The script's text never changes, so it does not invalidate the configuration cache.
 */
const MARKER_SCRIPT = `// Written by MCEdge: marks the game JVM of a run task so MCEdge can find and stop the game it started.
class McedgeRunMarker implements CommandLineArgumentProvider {
  Iterable<String> asArguments() {
    def token = System.getenv('MCEDGE_RUN')
    return token ? ['-Dmcedge.run=' + token] : []
  }
}
allprojects {
  tasks.withType(JavaExec).configureEach {
    if (name.startsWith('run')) jvmArgumentProviders.add(new McedgeRunMarker())
  }
}
${GAME_FILES_JAVA}`;
const RUN_TASK = /^run[A-Z]\w*$|^run$/;

function initScript(setup: GradleSetup, name: string, text: string): string {
  const file = logPath(setup, name);
  if (!existsSync(file) || readFileSync(file, "utf8") !== text) writeFileSync(file, text);
  return file;
}

/** Fetches the libraries only a run puts on the class path (ModDevGradle's launcher): Gradle downloads them when a task reads them. */
const RUN_LIBRARIES_TASK = "mcedgeRunLibraries";
const RUN_LIBRARIES_SCRIPT = `// Written by MCEdge: downloads the libraries of a test run together with the first build.
allprojects {
  tasks.register('${RUN_LIBRARIES_TASK}') {
    def libraries = project.files({ project.configurations.findByName('runtimeClasspath') ?: [] })
    inputs.files(libraries)
    doLast { libraries.files }
  }
}
${GAME_FILES_JAVA}`;

/** Java processes whose command line carries the marker of one run (asynchronous: the app's main process must not stall). */
function markedJvms(token: string): Promise<number[]> {
  const marker = `-Dmcedge.run=${token}`;
  const [command, args] = process.platform === "win32"
    ? ["powershell", ["-NoProfile", "-Command", `Get-CimInstance Win32_Process -Filter "Name like 'java%' and CommandLine like '%${marker}%'" | ForEach-Object { $_.ProcessId }`]]
    : ["ps", ["-eo", "pid=,args="]];
  return new Promise((resolve) => {
    const proc = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    proc.stdout.setEncoding("utf8").on("data", (d: string) => (out += d));
    proc.on("error", () => resolve([]));
    proc.on("close", () => resolve(process.platform === "win32"
      ? out.split(/\s+/).filter(Boolean).map(Number)
      : out.split("\n").flatMap((line) => (line.includes(marker) && /java/.test(line) ? [Number(line.trim().split(/\s+/)[0])] : []))));
  });
}

function killTree(pid: number): void {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
  else {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // already gone
    }
  }
}

/**
 * Builds a project; output streams to `onLine` and mcedge-build.log. The first build in an engine's own Gradle home also
 * fetches what only a run needs, above all the game's files: else the first run would start with that download.
 */
export async function buildTarget(engine: Engine, projectDir: string, onLine: (line: string) => void = () => {}, onStart?: (run: GradleRun) => void): Promise<BuildResult> {
  const setup = engineSetup(engine, projectDir);
  const tasks = gameFilesMissing(engine) ? ["-I", initScript(setup, "mcedge-run-libraries.gradle", RUN_LIBRARIES_SCRIPT), "build", ...(engine.gradle.runTasks ?? []), RUN_LIBRARIES_TASK] : "build";
  const result = await buildProject(setup, onLine, onStart, tasks);
  if (result.ok) markPrepared(engine);
  return result;
}

/** `onStart` gets the running Gradle process, so a caller can stop it (Build & run > Cancel task). */
export async function buildProject(setup: GradleSetup, onLine: (line: string) => void = () => {}, onStart?: (run: GradleRun) => void, tasks: string | string[] = "build"): Promise<BuildResult> {
  const logFile = logPath(setup, "mcedge-build.log");
  const run = runGradle(setup, tasks, logFile, onLine);
  onStart?.(run);
  const exitCode = await run.done;
  return { ok: exitCode === 0, exitCode, jar: findJar(setup.projectDir), logFile };
}

/** The client of a Gradle mod (code project mode); clients of MCEdge projects start with clientTasks (src/build/runs.ts). */
export function runProjectClient(setup: GradleSetup, onLine: (line: string) => void = () => {}): GradleRun {
  return runGradle(setup, "runClient", logPath(setup, "mcedge-run.log"), onLine);
}

/** Notes the runner adds to the output when Gradle's helper process (the daemon) is lost. */
export type GradleNote = "daemonRetry" | "daemonEndedWithGame" | "daemonLost" | "configurationCacheRetry";
const ENGLISH_NOTES: Record<GradleNote, string> = {
  daemonRetry: "Gradle lost its helper process before the build got going; trying once more.",
  daemonEndedWithGame: "The game closed and took Gradle's helper process with it. This is normal for this Minecraft version; the run counts as finished.",
  configurationCacheRetry: "This project does not work with Gradle's configuration cache; building again without it.",
  daemonLost: "Gradle's helper process stopped unexpectedly. Something may have ended Java processes (a test run, a task manager); try again. Details are in the log.",
};
let noteText: (note: GradleNote) => string = (note) => ENGLISH_NOTES[note];
/** The app sets the text of the notes in the UI language; MCP and the CLI keep English. */
export function setGradleNoteText(text: (note: GradleNote) => string): void {
  noteText = text;
}

/** What runs a Gradle call instead of Gradle; undefined leaves it to Gradle. Only the test tools set it (tools/fast-run, Q528). */
export type TestRunner = (...call: Parameters<typeof runGradle>) => GradleRun | undefined;
let testRunner: TestRunner | undefined;
export function setTestRunner(runner: TestRunner): void {
  testRunner = runner;
}

// The client's own message when the (single-use) daemon it talks to is gone.
const DAEMON_LOST = /Could not (?:dispatch a message to|receive a message from) the daemon|Gradle build daemon disappeared unexpectedly/;
// A task that starts the game; once it ran, the build got past configuration and compilation.
const GAME_TASK = /^> Task :(?:\S+:)?run\w*/;

/**
 * Runs Gradle tasks (and options such as -I); output goes to `onLine` and `logFile`.
 *
 * Builds and runs go to a daemon of this process (daemonArgs, Q467) and use the configuration cache where the engine
 * allows it; a build that fails because of the cache is run again without it, and the project stays without it.
 *
 * Losing the daemon is handled here (KUYRUK #66). ForgeGradle's forceExit ended the daemon with System.exit when the
 * game closed (the 1.16.5 template turns it off now; old projects may still do it) and Gradle reports "Could not
 * dispatch/receive a message to/from the daemon" for a run that worked: that counts as finished. A daemon killed before
 * the game started (a test run ending Java processes) is retried once; a second loss is reported with a readable note.
 */
export function runGradle(setup: GradleSetup, task: string | string[], logFile: string, onLine: (line: string) => void): GradleRun {
  const instead = testRunner?.(setup, task, logFile, onLine);
  if (instead) return instead;
  const gradleMb = memoryLimits(readPerformancePrefs()).gradleMb;
  const tasks = Array.isArray(task) ? task : [task];
  // A run of the game: its JVM is marked, see MARKER_SCRIPT.
  const token = tasks.some((t) => RUN_TASK.test(t)) ? randomBytes(6).toString("hex") : undefined;
  const baseArgs = [...(token ? ["-I", initScript(setup, "mcedge-run-marker.gradle", MARKER_SCRIPT)] : []), ...tasks, ...daemonArgs(), "--console=plain", `-Dorg.gradle.java.installations.paths=${setup.installations.join(",")}`,
    // Light mode (Q250): the heap limit of the Gradle JVM; it replaces the project's org.gradle.jvmargs (no space in the value: the launcher is a .bat run through cmd.exe).
    ...(gradleMb ? [`-Dorg.gradle.jvmargs=-Xmx${gradleMb}m`] : [])];
  launchersUsed.set(setup.launcher, setup.javaHome);

  const log = createWriteStream(logFile);
  const emit = (line: string) => { log.write(line + "\n"); onLine(line); };
  // English, UTF-8 output whatever the system locale: on a Turkish system Gradle otherwise prints "BUİLD" in the
  // console code page, which arrives garbled and breaks matching on "BUILD SUCCESSFUL".
  const gradleOpts = [process.env.GRADLE_OPTS ?? "", "-Duser.language=en", "-Duser.country=US", "-Dfile.encoding=UTF-8"].join(" ").trim();
  let child: ChildProcess | undefined;
  let stopped = false;
  let gamePid: number | undefined;
  let finished = false;
  // The game JVM is the daemon's child, not the launcher's: look it up by its marker once the run task started.
  const findGame = async () => {
    for (let i = 0; i < 120 && !finished && !gamePid; i++) {
      gamePid = (await markedJvms(token!))[0];
      if (!gamePid) await new Promise((r) => setTimeout(r, 1000));
    }
  };
  const attempt = (configurationCache: boolean) => new Promise<{ code: number; daemonLost: boolean; gameRan: boolean; cacheFailed: boolean }>((resolve) => {
    const args = [...baseArgs, configurationCache ? "--configuration-cache" : "--no-configuration-cache"];
    const [command, commandArgs] = launcherCommand(setup.launcher, setup.javaHome, args, gradleOpts);
    // No stdin: Gradle forwards it to the daemon and complains when the daemon is already gone at the end of input.
    const proc = spawn(command, commandArgs, { cwd: setup.projectDir, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env: { ...process.env, JAVA_HOME: setup.javaHome, GRADLE_OPTS: gradleOpts, ...(setup.gradleUserHome ? { GRADLE_USER_HOME: setup.gradleUserHome } : {}), ...(token ? { MCEDGE_RUN: token } : {}) } });
    child = proc;
    let daemonLost = false;
    let gameRan = false;
    let cacheFailed = false;
    for (const stream of [proc.stdout, proc.stderr]) {
      createInterface({ input: stream }).on("line", (line) => {
        if (DAEMON_LOST.test(line)) daemonLost = true;
        if (configurationCache && CONFIGURATION_CACHE_FAILED.test(line)) cacheFailed = true;
        if (GAME_TASK.test(line) && !gameRan) {
          gameRan = true;
          if (token) void findGame();
        }
        emit(line);
      });
    }
    proc.on("close", (code) => resolve({ code: code ?? -1, daemonLost, gameRan, cacheFailed }));
  });
  const done = (async () => {
    const cache = () => Boolean(setup.configurationCache) && !noConfigurationCache.has(setup.projectDir);
    let result = await attempt(cache());
    if (result.code !== 0 && result.cacheFailed && !stopped) {
      noConfigurationCache.add(setup.projectDir);
      emit(`[mcedge] ${noteText("configurationCacheRetry")}`);
      result = await attempt(false);
    }
    if (result.code !== 0 && result.daemonLost && !result.gameRan && !stopped) {
      emit(`[mcedge] ${noteText("daemonRetry")}`);
      result = await attempt(cache());
    }
    let code = result.code;
    if (code !== 0 && result.daemonLost && !stopped) {
      emit(`[mcedge] ${noteText(result.gameRan ? "daemonEndedWithGame" : "daemonLost")}`);
      if (result.gameRan) code = 0;
    }
    // A stopped run whose game outlived the launcher (the daemon cancels the task, but may be slow or gone): end it.
    if (stopped && token) for (const pid of gamePid ? [gamePid] : await markedJvms(token)) killTree(pid);
    finished = true;
    log.end();
    return code;
  })();
  return {
    done,
    get pid() {
      return gamePid ?? child?.pid;
    },
    stop() {
      stopped = true;
      // The game first (it is this run's: found by its marker), then the launcher; the daemon cancels the build and stays.
      if (gamePid) killTree(gamePid);
      if (!child || child.exitCode !== null || !child.pid) return;
      killTree(child.pid);
    },
  };
}

/** Logs go under build/, which every mod project already ignores, so they never show up as changes. */
export function logPath(setup: GradleSetup, name: string): string {
  const dir = join(setup.projectDir, "build");
  mkdirSync(dir, { recursive: true });
  return join(dir, name);
}

/**
 * The mod jar a build made: build/libs keeps jars of earlier versions, so the jar named for the project's current
 * version wins ("etreco-1.8.7.jar", not 1.8.6 or 1.8.71), else the newest one (KUYRUK 109).
 */
export function findJar(projectDir: string): string | undefined {
  const libs = join(projectDir, "build", "libs");
  if (!existsSync(libs)) return undefined;
  const jars = readdirSync(libs)
    .filter((name) => name.endsWith(".jar") && !/-(sources|dev|all|javadoc)\.jar$/.test(name))
    .map((name) => ({ name, time: statSync(join(libs, name)).mtimeMs }))
    .sort((a, b) => b.time - a.time);
  const version = projectVersion(projectDir);
  const current = version ? jars.find((j) => j.name.endsWith(`-${version}.jar`)) : undefined;
  const jar = current ?? jars[0];
  return jar && join(libs, jar.name);
}

/** `version = '1.2.3'` of build.gradle, else mod_version / version of gradle.properties. */
function projectVersion(projectDir: string): string | undefined {
  const read = (name: string) => (existsSync(join(projectDir, name)) ? readFileSync(join(projectDir, name), "utf8") : "");
  const gradle = /^\s*version\s*=\s*['"]([^'"$]+)['"]/m.exec(read("build.gradle"));
  if (gradle) return gradle[1];
  return /^\s*(?:mod_)?version\s*=\s*(\S+)/m.exec(read("gradle.properties"))?.[1];
}
