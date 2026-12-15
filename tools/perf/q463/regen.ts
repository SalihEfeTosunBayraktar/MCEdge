// Q463: Gradle time of `build` right after MCEdge regenerated the engine folder (what the Build button pays) against a
// second run with no regeneration, both --no-daemon as the app runs it. usage: node tools/perf/q463/regen.ts <project copy> <engine id>
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { listEngines } from "../../../src/engines/registry.ts";
import { engineSetup } from "../../../src/build/gradle.ts";

const [project, id] = process.argv.slice(2);
const setup = engineSetup(listEngines().find((e) => e.id === id)!, join(project, "out", id));
const gradle = (label: string) => {
  const t = performance.now();
  const r = spawnSync("cmd.exe", ["/d", "/c", setup.launcher, "build", "--no-daemon", "--console=plain", `-Dorg.gradle.java.installations.paths=${setup.installations.join(",")}`], { cwd: setup.projectDir, encoding: "utf8", windowsHide: true, env: { ...process.env, JAVA_HOME: setup.javaHome, GRADLE_OPTS: "-Duser.language=en -Duser.country=US -Dfile.encoding=UTF-8" } });
  console.log(`${label.padEnd(40)} ${((performance.now() - t) / 1000).toFixed(1)} s ${/BUILD \w+ in \S+/.exec(r.stdout)?.[0] ?? ""} ${/(\d+) actionable tasks?: ([^\n]*)/.exec(r.stdout)?.[0] ?? ""}`);
};
const regen = () => { const t = performance.now(); spawnSync(process.execPath, ["src/cli.ts", "build", project, "--target", id, "--no-gradle"], { cwd: join(import.meta.dirname, "../../.."), windowsHide: true }); console.log(`regenerate only ${((performance.now() - t) / 1000).toFixed(1)} s`); };
gradle("gradle, no regeneration");
regen(); gradle("gradle after regeneration");
regen(); gradle("gradle after regeneration (2)");
gradle("gradle, no regeneration");
