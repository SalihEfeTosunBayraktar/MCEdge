import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * The game's JVM behind a Gradle run and what the JDK's own tools can ask of it (Q384): jcmd for thread dumps, heap and
 * Flight Recorder, jfr to read a recording. Nothing is added to the game; any client or server MCEdge started can be measured.
 */
export interface GameJvm {
  pid: number;
  /** bin folder of the JDK that runs the game; its jcmd and jfr match the JVM. */
  bin: string;
}

export interface ProcessRow { pid: number; parent: number; exe: string; command: string }

const exe = (name: string) => (process.platform === "win32" ? `${name}.exe` : name);

/** Runs a program without a window. `onLine` gets the output line by line instead of `out` (which then holds the error output only). */
function runTool(command: string, args: string[], timeoutMs = 60_000, onLine?: (line: string) => void): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", rest = "";
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (data: string) => {
      if (!onLine) return void (out += data);
      const lines = (rest + data).split(/\r?\n/);
      rest = lines.pop()!;
      lines.forEach(onLine);
    });
    child.stderr.setEncoding("utf8").on("data", (data: string) => (out += data));
    child.on("error", (error) => (clearTimeout(timer), reject(error)));
    child.on("close", (code) => {
      clearTimeout(timer);
      if (onLine && rest) onLine(rest);
      resolve({ code: code ?? -1, out });
    });
  });
}

async function processes(): Promise<ProcessRow[]> {
  if (process.platform === "win32") {
    const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object { '{0}|{1}|{2}|{3}' -f $_.ProcessId, $_.ParentProcessId, $_.ExecutablePath, ($_.CommandLine -replace '[\\r\\n]+', ' ') }";
    const { out } = await runTool("powershell", ["-NoProfile", "-Command", script]);
    return out.split(/\r?\n/).flatMap((line) => {
      const m = /^(\d+)\|(\d+)\|([^|]*)\|(.*)$/.exec(line);
      return m ? [{ pid: Number(m[1]), parent: Number(m[2]), exe: m[3], command: m[4] }] : [];
    });
  }
  const { out } = await runTool("ps", ["-eo", "pid=,ppid=,args="]);
  return out.split("\n").flatMap((line) => {
    const m = /^\s*(\d+)\s+(\d+)\s+((\S+).*)$/.exec(line);
    return m ? [{ pid: Number(m[1]), parent: Number(m[2]), exe: m[4], command: m[3] }] : [];
  });
}

const GRADLE_JVM = /org\.gradle\.(launcher|wrapper|appname)|GradleWorkerMain|GradleWrapperMain/;

/**
 * The JVM under `root` that is the game and not Gradle's own. Forge 1.16.5 may run the game inside Gradle's single-use
 * daemon, so the daemon counts when there is no other.
 */
export function pickGameJvm(rows: ProcessRow[], root: number): ProcessRow | undefined {
  const tree = new Set([root]);
  for (let grew = true; grew;) {
    grew = false;
    for (const row of rows) if (tree.has(row.parent) && !tree.has(row.pid)) (tree.add(row.pid), (grew = true));
  }
  const java = rows.filter((row) => tree.has(row.pid) && /(^|[\\/])javaw?(\.exe)?$/i.test(row.exe));
  return java.find((row) => !GRADLE_JVM.test(row.command)) ?? java.find((row) => /GradleDaemon/.test(row.command));
}

/** The game behind a running Gradle task (GradleRun.pid). */
export async function findGameJvm(gradlePid: number): Promise<GameJvm> {
  const row = pickGameJvm(await processes(), gradlePid);
  if (!row) throw new Error("the game's Java process was not found; is the game running?");
  const bin = dirname(row.exe);
  if (!existsSync(join(bin, exe("jcmd")))) throw new Error(`no jcmd next to the game's Java (${bin})`);
  return { pid: row.pid, bin };
}

/** One jcmd command on the game; throws with jcmd's own text when it fails. */
export async function jcmd(jvm: GameJvm, ...command: string[]): Promise<string> {
  const { code, out } = await runTool(join(jvm.bin, exe("jcmd")), [String(jvm.pid), ...command]);
  if (code !== 0) throw new Error(`jcmd ${command[0]} failed: ${out.trim().slice(0, 400)}`);
  return out;
}

const RECORDING = "mcedge";

/** Starts a Flight Recorder recording (one at a time per game). */
export async function startRecording(jvm: GameJvm): Promise<void> {
  // Stack samples every millisecond instead of every 10 (JDK 17 and later; older ones refuse the option and get the
  // profile settings alone): an idle-looking server thread still gets enough samples in a short measurement.
  const start = (...options: string[]) => jcmd(jvm, "JFR.start", `name=${RECORDING}`, "settings=profile", ...options).catch((e: Error) => e.message);
  let out = await start("method-profiling=max");
  if (!/Started recording/i.test(out)) out = await start();
  if (!/Started recording/i.test(out)) throw new Error(`the recording did not start: ${out.trim().slice(0, 400)}`);
}

/** Ends the recording and writes it to `file`. */
export async function stopRecording(jvm: GameJvm, file: string): Promise<void> {
  const out = await jcmd(jvm, "JFR.stop", `name=${RECORDING}`, `filename=${/\s/.test(file) ? `"${file}"` : file}`);
  if (!existsSync(file)) throw new Error(`the recording was not written: ${out.trim().slice(0, 400)}`);
}

/** The events of a recording as `jfr print` writes them, line by line, in English whatever the system locale. */
export async function printRecording(jvm: GameJvm, file: string, events: string[], onLine: (line: string) => void): Promise<void> {
  const { code, out } = await runTool(join(jvm.bin, exe("jfr")),
    ["-J-Duser.language=en", "-J-Duser.country=US", "-J-Dfile.encoding=UTF-8", "print", "--stack-depth", "64", "--events", events.join(","), file], 300_000, onLine);
  if (code !== 0) throw new Error(`jfr print failed: ${out.trim().slice(0, 400)}`);
}

/** Heap in use after a collection, in MB. */
export async function heapAfterGc(jvm: GameJvm): Promise<number | undefined> {
  await jcmd(jvm, "GC.run");
  const info = await jcmd(jvm, "GC.heap_info");
  const used = [...info.matchAll(/total [^\n]*?used (\d+)K/g)].reduce((sum, m) => sum + Number(m[1]), 0);
  return used ? Math.round(used / 102.4) / 10 : undefined;
}
