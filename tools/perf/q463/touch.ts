// Q463: what regenerating the project costs Gradle even when no content changed. MCEdge deletes and rewrites out/<engine>/src,
// so every file gets a new modified time; Gradle's file hash cache is keyed by path+mtime, so it hashes everything again.
// This sets a new mtime on every file under src/ (content untouched) and times `gradle build` as MCEdge runs it.
// usage: node tools/perf/q463/touch.ts <project copy> <engine id>
import { spawnSync } from "node:child_process";
import { readdirSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { listEngines } from "../../../src/engines/registry.ts";
import { engineSetup } from "../../../src/build/gradle.ts";

const [project, id] = process.argv.slice(2);
const engine = listEngines().find((e) => e.id === id)!;
const setup = engineSetup(engine, join(project, "out", id));
const touch = (d: string): number => readdirSync(d, { withFileTypes: true }).reduce((n, e) => { const p = join(d, e.name); if (e.isDirectory()) return n + touch(p); const t = new Date(); utimesSync(p, t, t); return n + 1; }, 0);
const run = (label: string, extra: string[]) => {
  const t = performance.now();
  const r = spawnSync("cmd.exe", ["/d", "/c", setup.launcher, "build", "--console=plain", `-Dorg.gradle.java.installations.paths=${setup.installations.join(",")}`, ...extra], { cwd: setup.projectDir, encoding: "utf8", windowsHide: true, env: { ...process.env, JAVA_HOME: setup.javaHome } });
  console.log(`${label.padEnd(44)} ${((performance.now() - t) / 1000).toFixed(1)} s exit ${r.status}`);
};
run("no-daemon, nothing touched", ["--no-daemon"]);
console.log(`touched ${touch(join(setup.projectDir, "src"))} files`);
run("no-daemon, all src mtimes new", ["--no-daemon"]);
run("no-daemon, nothing touched again", ["--no-daemon"]);
