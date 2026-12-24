/**
 * Q499: Fit shows the whole procedure, also one far wider or taller than the zoom limit of 0.3 reaches: the procedure
 * editor's Fit button (a program embedded in another element's form has its own button on the same function).
 *   node tools/ui-test/q499-procedure-fit.ts
 */
import en from "../../config/ui-strings/en.json" with { type: "json" };
import { assert, evidence, exampleProject, run, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = evidence("design/q499");
/** Three start stacks far apart, as a long chain of nested blocks makes a program wide. */
const program = (x: number, y: number) => ({
  format: 1, variables: [],
  stacks: [{ x: 0, y: 0, blocks: [{ block: "start" }] }, { x, y: 0, blocks: [{ block: "start" }] }, { x: 0, y, blocks: [{ block: "start" }] }],
});

/** How many blocks lie (partly) outside the canvas right of its toolbox, and the workspace's scale. */
const outside = (app: App, host: string) => app.eval<{ blocks: number; outside: number; scale: number }>(`(() => {
  const div = document.querySelector(${JSON.stringify(host)});
  const view = div.querySelector(".blocklySvg").getBoundingClientRect();
  const toolbox = div.querySelector(".blocklyToolbox")?.getBoundingClientRect();
  const left = toolbox ? Math.max(view.left, toolbox.right) : view.left;
  const blocks = div.blocklyWorkspace.getTopBlocks(false).map((b) => b.getSvgRoot().getBoundingClientRect());
  return { blocks: blocks.length, scale: div.blocklyWorkspace.scale,
    outside: blocks.filter((r) => r.left < left - 1 || r.right > view.right + 1 || r.top < view.top - 1 || r.bottom > view.bottom + 1).length };
})()`);

async function fits(app: App, host: string, name: string) {
  const before = await outside(app, host);
  assert(before.blocks === 3 && before.outside > 0, `${name}: the program is wider than the view (${JSON.stringify(before)})`);
  await app.click(`button[title="${en["proc.fit"]}"], button[aria-label="${en["proc.fit"]}"], .actions button, .minibar button`, en["proc.fit"]);
  await app.sleep(500);
  const after = await outside(app, host);
  console.log(name, JSON.stringify(before), "->", JSON.stringify(after));
  assert(after.outside === 0 && after.scale < 0.3, `${name}: Fit shows every block (${JSON.stringify(after)})`);
  await app.shot(`${OUT}/${name}.png`);
  return after.scale;
}

const project = exampleProject();
addElement(project, "procedure", "wide", { title: "Wide", program: program(12000, 7000) });
await run(async (app) => {
  await app.waitFor(`document.querySelector(".tile")`, 30000);
  await app.click(".tile", "Wide", { double: true });
  await app.waitFor(`document.querySelector(".blocklyhost")?.blocklyWorkspace`, 30000);
  await app.sleep(500);
  const scale = await fits(app, ".blocklyhost", "procedure");
  // The zoom limit follows: zooming out after Fit does not jump back in, zooming in still works.
  const at = () => app.eval<number>(`document.querySelector(".blocklyhost").blocklyWorkspace.scale`);
  await app.eval(`document.querySelector(".blocklyhost").blocklyWorkspace.zoomCenter(-1)`);
  assert(Math.abs((await at()) - scale) < 0.002, `zoom out after Fit stays at the fitted scale (${await at()} vs ${scale})`);
  await app.eval(`document.querySelector(".blocklyhost").blocklyWorkspace.zoomCenter(3)`);
  assert((await at()) > scale, "zoom in works after Fit");
}, { project, language: "en", theme: "dark", width: 1500, height: 950 });
