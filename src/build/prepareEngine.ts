import { mkdtempSync, rmSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { activateEngine, engineGradleHome, engineStatuses } from "../engines/manager.ts";
import { listEngines, toolchainNeeds } from "../engines/registry.ts";
import { ensureToolchains } from "../engines/toolchains.ts";
import { generateTarget } from "../generator/generate.ts";
import { createProject } from "../ir/createProject.ts";
import { loadProject } from "../ir/storage.ts";
import { UserError } from "../userError.ts";
import { buildTarget } from "./gradle.ts";

/** What a download is doing: megabytes of a JDK or Gradle, the build that brings Minecraft and the loader, or the game's files (counted once their list is there). */
export type PrepareProgress = { step: "toolchain"; name: string; mb: number; totalMb?: number } | { step: "game" } | { step: "files"; done?: number; total?: number };

/**
 * Failures that the next build gets over, going on with what arrived: a lost connection (ForgeGradle reports it only in its
 * output and then fails to compile), and NeoForm's decompiler, which asks for another try itself.
 */
const TRY_AGAIN = /SocketTimeoutException|Read timed out|Connection (?:reset|timed out)|SocketException|ran out of memory during decompilation/;

/** Where Loom and ForgeGradle keep the game's files in a Gradle home. NeoForm's tool prints its count itself. */
const ASSET_FOLDERS = ["fabric-loom", "forge_gradle"].map((name) => join("caches", name, "assets"));

/** Counts the game's files in a Gradle home against the game's own list; undefined before the list is there. */
function assetCounter(home: string): () => Promise<{ done: number; total: number } | undefined> {
  let list: { objects: string; total: number } | undefined;
  return async () => {
    for (const folder of list ? [] : ASSET_FOLDERS.map((f) => join(home, f))) {
      try {
        const index = (await readdir(join(folder, "indexes"))).find((name) => name.endsWith(".json"))!;
        const { objects } = JSON.parse(await readFile(join(folder, "indexes", index), "utf8")) as { objects: Record<string, { hash: string }> };
        list = { objects: join(folder, "objects"), total: new Set(Object.values(objects).map((o) => o.hash)).size };
      } catch {
        // not there yet, or being written
      }
    }
    if (!list) return undefined;
    const files = (await readdir(list.objects, { recursive: true, withFileTypes: true }).catch(() => [])).filter((e) => e.isFile()).length;
    return { done: Math.min(files, list.total), total: list.total };
  };
}

/**
 * Turns an engine on and downloads what its builds need: the JDKs and Gradle (checksums in config/toolchains.json), then
 * Minecraft, its game files and the loader, by building an empty mod in a temporary folder, so the first real build and run
 * download nothing. Aborting `signal` stops it; what has arrived stays, and the next download goes on from there.
 */
export async function prepareEngine(id: string, onProgress: (progress: PrepareProgress) => void = () => {}, onLine: (line: string) => void = () => {}, signal?: AbortSignal): Promise<void> {
  activateEngine(id);
  if ((await engineStatuses()).find((e) => e.id === id)?.downloaded) return;
  const engine = listEngines().find((e) => e.id === id)!;
  await ensureToolchains(toolchainNeeds(engine), ({ kind, version, received, total }) =>
    onProgress({ step: "toolchain", name: `${kind === "jdk" ? "JDK" : "Gradle"} ${version}`, mb: Math.round(received / 1e6), ...(total ? { totalMb: Math.round(total / 1e6) } : {}) }), signal);
  signal?.throwIfAborted();
  onProgress({ step: "game" });
  const home = engineGradleHome(engine);
  const countAssets = home ? assetCounter(home) : undefined;
  let shown = "";
  let over = false;
  const counting = setInterval(async () => {
    const count = await countAssets?.();
    if (over || !count || shown === `${count.done}/${count.total}`) return;
    shown = `${count.done}/${count.total}`;
    onProgress({ step: "files", ...count });
  }, 1000);
  const parent = mkdtempSync(join(tmpdir(), "mcedge-engine-"));
  try {
    const dir = createProject({ parent, name: "Engine check", modId: "enginecheck", package: "com.example.enginecheck", template: "empty", engines: [id] });
    const out = join(dir, "out", id);
    generateTarget(loadProject(dir), dir, engine, out);
    const lines: string[] = [];
    let tryAgain = false;
    const build = () => (lines.length = 0, tryAgain = false, buildTarget(engine, out, (line) => {
      lines.push(line);
      if (TRY_AGAIN.test(line)) tryAgain = true;
      onLine(line);
      const count = /(\d+)\/(\d+) downloads/.exec(line);
      if (count) onProgress({ step: "files", done: Number(count[1]), total: Number(count[2]) });
      else if (!shown && engine.gradle.runTasks?.some((task) => line.startsWith(`> Task :${task}`))) onProgress({ step: "files" });
    }, (run) => signal?.addEventListener("abort", () => run.stop(), { once: true })));
    let result = await build();
    for (let retry = 0; retry < 2 && !result.ok && tryAgain && !signal?.aborted; retry++) result = await build();
    signal?.throwIfAborted();
    if (!result.ok) throw new UserError("error.engine.download", { engine: engine.name, detail: lines.filter((l) => /^> (?!Run with|Get more|Task )|What went wrong|Could not/.test(l)).slice(-3).join(" ") || `exit ${result.exitCode}` });
  } finally {
    over = true;
    clearInterval(counting);
    // The Gradle daemon may still hold a file of the folder; it is in the system's temp folder either way.
    try {
      rmSync(parent, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // left to the system
    }
  }
}
