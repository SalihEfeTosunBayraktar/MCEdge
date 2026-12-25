import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildTarget, ownGradleDaemons, stopGradleDaemons } from "./build/gradle.ts";
import { resolveModDependencies } from "./build/modDependencies.ts";
import { generateTarget } from "./generator/generate.ts";
import { openPngCache } from "./generator/png.ts";
import { listEngines, toolchainNeeds } from "./engines/registry.ts";
import { activeEngines, activateEngine, deactivateEngine, engineStatuses, projectEngines, removeEngine, requireActive } from "./engines/manager.ts";
import { prepareEngine } from "./build/prepareEngine.ts";
import { ensureToolchains } from "./engines/toolchains.ts";
import EXECUTION from "../config/agent-execution.json" with { type: "json" };
import { ROOT } from "./paths.ts";
import { isProjectDir, loadProblemSettings, loadProject } from "./ir/storage.ts";
import { blocksBuild, classify } from "./ir/problems.ts";
import { serveMcp } from "./mcp/server.ts";
import { validateProject } from "./ir/validate.ts";
import { enableUsedAddons } from "./ir/addons.ts";

const messages: Record<string, string> = JSON.parse(readFileSync(join(ROOT, "config/messages.json"), "utf8"));

function say(key: string, values: Record<string, string | number> = {}): void {
  console.log(messages[key].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name])));
}

async function main(args: string[]): Promise<number> {
  const [command, projectArg] = args;
  if (command === "mcp" && projectArg) {
    // stdout belongs to the MCP protocol from here on; nothing else may print to it.
    const allowedProjects = args.flatMap((arg, i) => (arg === EXECUTION.projectsFlag ? [args[i + 1]] : []));
    if (allowedProjects.some((dir) => !dir || dir.startsWith("--"))) {
      console.error(messages.usage);
      return 2;
    }
    await serveMcp(projectArg, { allowHeadless: args.includes(EXECUTION.headlessFlag), allowedProjects });
    return 0;
  }
  if (command === "engines") {
    const id = args[2];
    const actions: Record<string, () => unknown> = {
      activate: async () => {
        if (args.includes("--no-download")) return activateEngine(id);
        // A Gradle process of this command alone, ended with it: one that idles on keeps the engine's files open, and Remove is refused.
        ownGradleDaemons("cli");
        try {
          await prepareEngine(id, undefined, (line) => process.stderr.write(`${line}\n`));
        } finally {
          await stopGradleDaemons();
        }
      },
      deactivate: () => deactivateEngine(id),
      remove: async () => {
        const { freed } = await removeEngine(id);
        say("engineRemoved", { id, mb: Math.round(freed / 1e6) });
      },
    };
    if (projectArg) {
      if (!id || !actions[projectArg]) {
        say("usage");
        return 2;
      }
      try {
        await actions[projectArg]();
      } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        return 1;
      }
    }
    for (const engine of await engineStatuses()) {
      say("engineLine", { id: engine.id, name: engine.name, state: messages[engine.active ? "engineActive" : "engineInactive"], mb: Math.round((engine.size + engine.sharedSize) / 1e6) });
    }
    return 0;
  }
  if (command !== "build" || !projectArg) {
    say("usage");
    return 2;
  }
  const targetArg = args[args.indexOf("--target") + 1] ?? "all";
  const runGradle = !args.includes("--no-gradle");
  // Dev builds with the test probe of run_scenario (--probe) and tick_profile (--profile), or the frame counter of a
  // profile client (--frames, Q384); never for a release.
  const probe = args.includes("--frames") ? { frames: true } : args.includes("--profile") ? { profile: true } : args.includes("--probe") ? {} : undefined;

  const projectDir = resolve(projectArg);
  if (!isProjectDir(projectDir)) {
    say("notAProject", { dir: projectDir });
    return 2;
  }
  // A project made before a feature became an add-on (Q454) turns that add-on on, as opening it in the app does.
  enableUsedAddons(projectDir).forEach((addon) => say("addonEnabled", { addon }));
  const project = loadProject(projectDir);
  // Errors stop the build; warnings and info print and the build goes on; ignored problems stay quiet (KUYRUK 196).
  const { shown: issues } = classify(validateProject(project, projectDir), loadProblemSettings(projectDir));
  if (issues.length) {
    say(blocksBuild(issues) ? "invalidProject" : "projectWarnings");
    issues.forEach((issue) => console.log(`  ${issue.severity}: ${issue.path}: ${issue.message}`));
    if (blocksBuild(issues)) return 1;
  }

  const all = listEngines();
  // Without --target: the active engines the project chose (mod.engines), all of them when none is chosen (Q338).
  // Generating only (--no-gradle) downloads nothing, so it is not limited to active engines.
  const named = project.mod.engines;
  const chosen = runGradle ? projectEngines(named) : named?.length ? all.filter((t) => named.includes(t.id)) : all;
  const targets = args.includes("--target") && targetArg !== "all" ? all.filter((t) => t.id === targetArg) : chosen;
  if (!targets.length) {
    say("unknownTarget", { target: targetArg, available: (runGradle ? activeEngines() : all).map((t) => t.id).join(", ") });
    return 2;
  }

  let ok = 0;
  let failed = 0;
  // Q460: the engines share decoded project PNGs.
  const closePngs = openPngCache();
  for (const target of targets) {
    // One engine failing (offline dependency lookup, a generator exception, Gradle) does not stop the others.
    try {
      if (runGradle) requireActive(target.id);
      const outDir = join(projectDir, "out", target.id);
      // Jars of the mods the project depends on, for the build's dev runs (KUYRUK 152).
      if (runGradle) await resolveModDependencies(project.mod.dependencies, target, { onLine: (line) => process.stderr.write(`${line}
`) });
      const { skipped, warnings } = generateTarget(project, projectDir, target, outDir, { probe });
      say("generated", { target: target.id, dir: outDir });
      skipped.forEach((s) => say("skipped", { target: target.id, element: `${s.typeId}/${s.id}`, reason: s.reason }));
      warnings.forEach((message) => say("warning", { target: target.id, message }));
      if (!runGradle) continue;
      await ensureToolchains(toolchainNeeds(target), ({ kind, version, received, total }) =>
        process.stderr.write(`
${kind} ${version}: ${Math.round(received / 1e6)}${total ? `/${Math.round(total / 1e6)}` : ""} MB`),
      );
      say("building", { target: target.id, gradle: target.gradle.version, jdk: target.gradle.jdk });
      const result = await buildTarget(target, outDir);
      if (result.ok && result.jar) {
        ok++;
        say("built", { target: target.id, jar: result.jar });
      } else {
        failed++;
        say("buildFailed", { target: target.id, code: result.exitCode, log: result.logFile });
      }
    } catch (error) {
      failed++;
      say("engineFailed", { target: target.id, message: error instanceof Error ? error.message : String(error) });
    }
  }
  closePngs();
  if (runGradle) say("summary", { ok, total: targets.length });
  return failed > 0 || (runGradle && ok !== targets.length) ? 1 : 0;
}

process.exitCode = await main(process.argv.slice(2));
