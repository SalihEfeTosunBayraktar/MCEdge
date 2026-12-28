/**
 * Compiles a generated mod with javac and starts its dedicated server with java, without Gradle (Q528): the server tests
 * spent 15 s (NeoForge) to 97 s (fabric-1.21.5, whose plugin prepares the Fabric jars again in every new folder) of each run in Gradle.
 *
 * Nothing is guessed: Gradle itself reports both commands. For every build file that differs in more than the mod's name, id,
 * package and version, Gradle runs once in a folder kept next to the others (`launchDir`) with capture.gradle, which writes
 * the compiler's settings and the server's command line. A later run takes them, with its own classes, resources, mod id and run folder.
 * What Gradle does beyond that (the jar, its own run) stays covered by the matrix's builds and by checks run with MCEDGE_TEST_FAST=0.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, relative } from "node:path";
import { engineSetup, runGradle } from "../../src/build/gradle.ts";
import type { Engine } from "../../src/engines/registry.ts";

/** Off with MCEDGE_TEST_FAST=0: tests then start servers through Gradle, the way the app does. */
export const fastRuns = () => process.env.MCEDGE_TEST_FAST !== "0";

/** Gradle's reports, one folder per different build file, shared by all worktrees of this computer. */
const LAUNCH_ROOT = process.env.MCEDGE_TEST_LAUNCH_DIR ?? join(tmpdir(), "mcedge-test-launch");
const CAPTURE = join(import.meta.dirname, "capture.gradle");
const GRADLE_FILES = ["build.gradle", "settings.gradle", "gradle.properties"];

interface Captured {
  compile: { javac: string; classpath: string[]; processorPath: string[]; args: string[]; encoding: string | null; release: number | null; source: string; target: string; output: string };
  run: { java: string; jvmArgs: string[]; classpath: string[]; main: string; args: string[]; env: Record<string, string>; resources: string };
}
export interface Launch extends Captured {
  /** The folder Gradle reported from, and the mod id it had. */
  dir: string;
  modId: string;
}

const text = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");
const modIdOf = (projectDir: string) => /rootProject\.name\s*=\s*'([^']+)'/.exec(text(join(projectDir, "settings.gradle")))?.[1] ?? "";
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Same for two projects whose Gradle files differ only in what names the mod. */
function launchKey(engine: Engine, projectDir: string): string {
  const id = modIdOf(projectDir);
  const hash = createHash("sha1").update(engine.id).update(text(CAPTURE));
  for (const name of GRADLE_FILES) {
    hash.update(`\n--${name}\n`).update(text(join(projectDir, name)).replace(/\r/g, "").replace(/^(version|group) = '.*'$/gm, "$1").replace(new RegExp(`(?<![\\w.])${id}(?![\\w.])`, "g"), "@mod"));
  }
  return `${engine.id}-${hash.digest("hex").slice(0, 12)}`;
}

/** One hash over files and folders (names and contents); what is missing counts as missing. */
export function hashFiles(paths: string[]): string {
  const hash = createHash("sha1");
  for (const path of paths) {
    const files = existsSync(path) && statSync(path).isDirectory() ? (readdirSync(path, { recursive: true, withFileTypes: true })).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).sort() : [path];
    for (const file of files) hash.update(`\n--${relative(path, file)}\n`).update(existsSync(file) ? readFileSync(file) : "missing");
  }
  return hash.digest("hex");
}

/** Everything of a generated project that its server runs, and what runs it: the same hash is the same test subject. */
export const projectHash = (projectDir: string, more: string[] = []) => hashFiles([join(projectDir, "src/main"), ...GRADLE_FILES.map((name) => join(projectDir, name)), import.meta.dirname, ...more]);

/** Gradle's report for a project's build files; asks Gradle when there is none yet (or files it names are gone). */
export async function launchOf(engine: Engine, projectDir: string, onLine: (line: string) => void = () => {}): Promise<Launch> {
  const dir = join(LAUNCH_ROOT, launchKey(engine, projectDir));
  const file = join(dir, "launch.json");
  const ready = (): Launch | undefined => {
    if (!existsSync(file)) return undefined;
    const launch = JSON.parse(text(file)) as Launch;
    const missing = [launch.run.java, launch.compile.javac, ...launch.compile.classpath, ...launch.run.classpath.filter((p) => !ownOutput(launch, p))].find((p) => !existsSync(p));
    return missing ? undefined : launch;
  };
  let launch = ready();
  if (launch) return launch;
  mkdirSync(LAUNCH_ROOT, { recursive: true });
  // One process asks, the others wait for its answer.
  const lock = `${dir}.lock`;
  for (;;) {
    try {
      writeFileSync(lock, String(process.pid), { flag: "wx" });
      break;
    } catch {
      const owner = Number(text(lock));
      if (owner && !alive(owner)) rmSync(lock, { force: true });
      else await sleep(500);
    }
  }
  try {
    launch = ready();
    if (launch) return launch;
    onLine(`[fast-run] asking Gradle how it compiles and starts ${engine.id} (once per build file, kept in ${dir})`);
    rmSync(dir, { recursive: true, force: true });
    // An empty class instead of the mod's own: only the settings are wanted.
    mkdirSync(join(dir, "src/main/java"), { recursive: true });
    mkdirSync(join(dir, "run"));
    writeFileSync(join(dir, "src/main/java/Empty.java"), "class Empty {}\n");
    cpSync(join(projectDir, "src/main/resources"), join(dir, "src/main/resources"), { recursive: true });
    for (const name of GRADLE_FILES) if (existsSync(join(projectDir, name))) cpSync(join(projectDir, name), join(dir, name));
    const setup = { ...engineSetup(engine, dir), configurationCache: false };
    const code = await runGradle(setup, ["-I", CAPTURE, "runServer"], join(dir, "gradle.log"), onLine).done;
    const report = join(dir, "build/mcedge-launch.json");
    if (code !== 0 || !existsSync(report)) throw new Error(`Gradle did not report how it starts ${engine.id} (exit code ${code}), see ${join(dir, "gradle.log")}`);
    launch = { ...(JSON.parse(text(report)) as Captured), dir, modId: modIdOf(projectDir) };
    writeFileSync(`${file}.tmp`, JSON.stringify(launch, null, 1));
    renameSync(`${file}.tmp`, file);
    return launch;
  } finally {
    rmSync(lock, { force: true });
  }
}

const ownOutput = (launch: Captured, path: string) => path === launch.compile.output || path === launch.run.resources;
const classesDir = (projectDir: string) => join(projectDir, "build/classes/java/main");
const resourcesDir = (projectDir: string) => join(projectDir, "build/resources/main");

/** The value of the captured run for another project: its classes, resources and mod id. */
function forProject(launch: Launch, projectDir: string): (value: string) => string {
  const pairs: [string, string][] = [[launch.compile.output, classesDir(projectDir)], [launch.run.resources, resourcesDir(projectDir)]];
  const id = modIdOf(projectDir);
  return (value) => {
    let out = value;
    for (const [from, to] of pairs) for (const form of [(p: string) => p, (p: string) => p.replaceAll("\\", "/"), (p: string) => p.replaceAll("\\", "\\\\")]) out = out.replaceAll(form(from), form(to));
    // Mod folders are given as <mod id>%%<folder>.
    return out.replace(new RegExp(`(?<![\\w-])${launch.modId}(?=%%)`, "g"), id);
  };
}

const quoted = (value: string) => `"${value.replaceAll("\\", "\\\\")}"`;

function runToEnd(command: string, args: string[], onLine: (line: string) => void): Promise<number> {
  return new Promise((done) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (d: string) => (out += d));
    child.on("error", (error) => (onLine(String(error)), done(-1)));
    child.on("close", (code) => {
      for (const line of out.split(/\r?\n/)) if (line.trim()) onLine(line);
      done(code ?? -1);
    });
  });
}

/**
 * Compiles the project's Java and copies its resources, both to where Gradle puts them. A folder whose sources only got new files
 * since its last compile here compiles those alone; a changed or removed file compiles everything. Returns javac's exit code.
 */
export async function compileProject(launch: Launch, projectDir: string, onLine: (line: string) => void = () => {}): Promise<number> {
  const source = join(projectDir, "src/main/java");
  const output = classesDir(projectDir);
  const work = join(projectDir, "build/mcedge-fast");
  mkdirSync(work, { recursive: true });
  const known = join(work, "sources.json");
  const before: Record<string, string> = existsSync(known) && existsSync(output) ? JSON.parse(text(known)) : {};
  const now = Object.fromEntries((readdirSync(source, { recursive: true }) as string[]).filter((f) => f.endsWith(".java"))
    .map((f) => [relative(source, join(source, f)), createHash("sha1").update(readFileSync(join(source, f))).digest("hex")]));
  const onlyNew = Object.keys(before).length > 0 && Object.entries(before).every(([f, hash]) => now[f] === hash);
  const files = Object.keys(now).filter((f) => !onlyNew || !(f in before));
  if (files.length) {
    rmSync(known, { force: true });
    if (!onlyNew) rmSync(output, { recursive: true, force: true });
    mkdirSync(output, { recursive: true });
    const c = launch.compile;
    const generated = join(projectDir, "build/generated/sources/annotationProcessor/java/main");
    mkdirSync(generated, { recursive: true });
    const args = [
      "-d", quoted(output), "-s", quoted(generated), "-g", "-nowarn", "-encoding", c.encoding ?? "UTF-8",
      ...(c.release ? ["--release", String(c.release)] : ["-source", c.source, "-target", c.target]),
      "-classpath", quoted([...(onlyNew ? [output] : []), ...c.classpath].join(delimiter)),
      ...(c.processorPath.length ? ["-processorpath", quoted(c.processorPath.join(delimiter))] : ["-proc:none"]),
      ...c.args.map((a) => quoted(a.replaceAll(launch.dir, projectDir))),
      ...files.map((f) => quoted(join(source, f))),
    ];
    writeFileSync(join(work, "javac.txt"), args.join("\n"));
    onLine(`[fast-run] javac: ${files.length} of ${Object.keys(now).length} files`);
    const code = await runToEnd(c.javac, ["-J-XX:TieredStopAtLevel=1", "-J-XX:+UseSerialGC", "-J-Duser.language=en", `@${join(work, "javac.txt")}`], onLine);
    if (code !== 0) return code;
    writeFileSync(known, JSON.stringify(now));
  }
  rmSync(resourcesDir(projectDir), { recursive: true, force: true });
  cpSync(join(projectDir, "src/main/resources"), resourcesDir(projectDir), { recursive: true });
  return 0;
}

/**
 * Java options of a test server. Two processors for each: the start is one thread's work, and with all sixteen Java spends four
 * times the processor time (1.16.5: 48 s instead of 120 to 140 s) on compiling and preparing what a run of seconds never uses, for the same start time.
 * The quick compiler only, except on 1.16.5, whose start is long enough to gain from the full one.
 */
const serverJvm = (launch: Launch) => ["-Xmx1G", "-XX:+UseSerialGC", "-XX:ActiveProcessorCount=2", ...(launch.dir.includes("-1.16.5-") ? [] : ["-XX:TieredStopAtLevel=1"])];

/**
 * A new world is flat and without structures: made in a second, the same every time, and no hill stands where a check builds.
 * A check that needs real land sets MCEDGE_TEST_WORLD=normal; a level-type already in run/server.properties stays too.
 */
function useFlatWorld(launch: Launch, projectDir: string): void {
  if (process.env.MCEDGE_TEST_WORLD === "normal") return;
  const file = join(projectDir, "run/server.properties");
  const before = text(file);
  if (/^level-type=/m.test(before)) return;
  const flat = launch.dir.includes("-1.16.5-") ? "flat" : "minecraft\\:flat";
  writeFileSync(file, `${before.trimEnd()}\nlevel-type=${flat}\ngenerate-structures=false\n`);
}

/** Starts the compiled project's dedicated server in its run/ folder; no window. */
export function startServer(launch: Launch, projectDir: string): ChildProcess {
  const own = forProject(launch, projectDir);
  const { run } = launch;
  // Loom names an argument file with the class path that it writes only when it starts the game itself.
  const jvmArgs = run.jvmArgs.filter((a) => !a.startsWith("@") || existsSync(a.slice(1)));
  mkdirSync(join(projectDir, "run"), { recursive: true });
  useFlatWorld(launch, projectDir);
  // The class path is too long for a Windows command line; Java 8 reads it from the environment only.
  return spawn(run.java, [...serverJvm(launch), ...jvmArgs.map(own), run.main, ...run.args.map(own)], {
    cwd: join(projectDir, "run"), windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ...Object.fromEntries(Object.entries(run.env).map(([k, v]) => [k, own(v)])), CLASSPATH: run.classpath.map(own).join(delimiter) },
  });
}
