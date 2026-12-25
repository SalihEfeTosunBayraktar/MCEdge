/**
 * Q506: how long the editor's element saves take for a project on a drive, and how long each keeps the app's main process
 * from doing anything else (the window's input goes through it).
 *   node tools/perf/q506/saves.ts <folder on the drive> [saves]   (makes a folder of its own there and removes it)
 */
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { exampleProject, run } from "../../ui-test/cdp.ts";

const [root, count = "40"] = process.argv.slice(2);
const own = mkdtempSync(join(root, "mcedge-q506-"));
try {
  const project = join(own, "hello");
  cpSync(exampleProject(), project, { recursive: true });
  await run(async (app) => {
    await app.waitFor(`document.querySelector(".tile")`, 30000);
    // The longest gap between two turns of the main process's event loop since it was last asked.
    await app.mainEval(`(() => { let last = performance.now(); globalThis.longestGap = 0; setInterval(() => { const now = performance.now(); globalThis.longestGap = Math.max(globalThis.longestGap, now - last); last = now; }, 1); })()`);
    const save: number[] = [], held: number[] = [];
    for (let i = 0; i < Number(count); i++) {
      await app.mainEval("globalThis.longestGap = 0");
      save.push(await app.eval<number>(`(async () => {
        const dir = ${JSON.stringify(project)};
        window.q506 ??= await mcedge.openProject(dir).then((r) => (r.snapshot ?? r).project.elements.item[0]);
        const start = performance.now();
        await mcedge.saveElement(dir, "item", { ...window.q506, name: "Ruby ${i}" });
        return performance.now() - start;
      })()`));
      held.push(await app.mainEval<number>("globalThis.longestGap"));
      await app.sleep(700);
    }
    for (const [name, list] of [["a save", save], ["main process held", held]] as const) {
      const s = [...list].slice(1).sort((a, b) => a - b); // the first one opened the project
      const at = (p: number) => s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(0);
      console.log(`${root} ${name}: median ${at(0.5)} ms, p90 ${at(0.9)} ms, max ${at(1)} ms (${s.length})`);
    }
  }, { project, language: "en", theme: "dark" });
} finally {
  rmSync(own, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
