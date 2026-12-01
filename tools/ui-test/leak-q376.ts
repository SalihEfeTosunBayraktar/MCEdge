/**
 * Q376: opening procedures one after another must not leave event listeners behind. Blockly's inject() reuses the
 * page's one div.blocklyWidgetDiv but binds a new keydown listener on it every time, so each procedure opened added a
 * listener that lived as long as the app (+1 per procedure; the resource audit saw +10 per cycle). 12 procedures are
 * opened after a warm-up; the listener count after garbage collection may grow by at most 2.
 *   npm run build:app && node tools/ui-test/leak-q376.ts
 */
import { assert, exampleProject, run, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const project = exampleProject();
const ids = Array.from({ length: 15 }, (_, i) => `leak_proc_${String(i).padStart(2, "0")}`);
for (const id of ids) addElement(project, "procedure", id);

async function listeners(app: App): Promise<number> {
  await app.cdp("HeapProfiler.collectGarbage");
  await app.sleep(200);
  await app.cdp("HeapProfiler.collectGarbage");
  return (await app.cdp("Memory.getDOMCounters")).jsEventListeners;
}

await run(async (app) => {
  await app.waitFor(`document.querySelector(".tiles .tile")`, 30000);
  const open = async (id: string) => {
    await app.eval(`document.querySelector(".rail .rtab").click()`);
    await app.waitFor(`document.querySelector(".tiles .tile")`);
    await app.setValue(".findbar input", id);
    await app.waitFor(`document.querySelector(".tile:not(.foldertile)")`, 15000);
    await app.eval(`document.querySelector(".tile:not(.foldertile)").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
    await app.waitFor(`document.querySelector(".blocklySvg")`, 20000);
    await app.sleep(200);
    // Closed again (Ctrl+W): an open editor keeps its entry in the left menu (Q357), which is not what this test counts.
    await app.key("w", 2);
    await app.waitFor(`!document.querySelector(".blocklySvg")`, 10000);
  };
  for (const id of ids.slice(0, 3)) await open(id);
  const before = await listeners(app);
  for (const id of ids.slice(3)) await open(id);
  const grown = (await listeners(app)) - before;
  const widgetDivs = await app.eval<number>(`document.querySelectorAll("div.blocklyWidgetDiv").length`);
  console.log(`+${grown} listeners after ${ids.length - 3} procedures; widget divs: ${widgetDivs}`);
  assert(grown <= 2, `opening procedures leaks event listeners (+${grown} for ${ids.length - 3} procedures)`);
  assert(widgetDivs === 1, `one Blockly widget div (got ${widgetDivs})`);
}, { project });
