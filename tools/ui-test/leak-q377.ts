/**
 * Q377: closing a block editor must give its 3D preview back. The preview's "1 block" reference cube has a label that
 * is a THREE.Sprite, and every Sprite shares one geometry that three.js keeps for the app's lifetime. Each renderer that
 * draws it puts a dispose listener on that geometry, so the listener kept every closed preview's renderer, WebGL
 * context, buffers and canvas alive (the resource audit: renderer RSS +8 MB per cycle, blink_gc and partition_alloc
 * growing, 3-4 three.js canvases more per cycle). 12 block editors are opened and closed after a warm-up; after garbage
 * collection at most 1 more three.js canvas may be alive.
 *   npm run build:app && node tools/ui-test/leak-q377.ts
 */
import { assert, exampleProject, run, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const project = exampleProject();
const ids = Array.from({ length: 15 }, (_, i) => `leak_block_${String(i).padStart(2, "0")}`);
// Scaled, so the block preview draws the reference cube beside the block.
for (const id of ids) addElement(project, "block", id, { scaleX: 2, scaleY: 2, scaleZ: 2 });

/** three.js canvases still alive after garbage collection (weakly tracked from their creation). */
async function aliveCanvases(app: App): Promise<number> {
  for (let i = 0; i < 3; i++) {
    await app.cdp("HeapProfiler.collectGarbage");
    await app.sleep(200);
  }
  return app.eval<number>(`window.__q377.filter((r) => r.deref()).length`);
}

await run(async (app) => {
  await app.waitFor(`document.querySelector(".tiles .tile")`, 30000);
  await app.eval(`(() => {
    window.__q377 = [];
    const seen = new WeakSet();
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      if (/webgl/.test(type) && !seen.has(this)) (seen.add(this), window.__q377.push(new WeakRef(this)));
      return getContext.call(this, type, ...rest);
    };
  })()`);
  const open = async (id: string) => {
    await app.eval(`document.querySelector(".rail .rtab").click()`);
    await app.waitFor(`document.querySelector(".tiles .tile")`);
    await app.setValue(".findbar input", id);
    await app.waitFor(`document.querySelector(".tile:not(.foldertile)")`, 15000);
    await app.eval(`document.querySelector(".tile:not(.foldertile)").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
    // The reference cube (with its Sprite label) is what kept the renderer; the test needs it drawn.
    await app.waitFor(`document.querySelector("[data-reference='1'] canvas")`, 20000);
    await app.sleep(300);
    await app.key("w", 2);
    await app.waitFor(`!document.querySelector("[data-reference] canvas")`, 10000);
  };
  for (const id of ids.slice(0, 3)) await open(id);
  const before = await aliveCanvases(app);
  for (const id of ids.slice(3)) await open(id);
  const grown = (await aliveCanvases(app)) - before;
  console.log(`+${grown} three.js canvases alive after ${ids.length - 3} block editors (${before} before)`);
  assert(grown <= 1, `closed block previews stay in memory (+${grown} canvases for ${ids.length - 3} editors)`);
}, { project });
