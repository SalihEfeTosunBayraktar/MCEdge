/**
 * KUYRUK #79: in the GUI and procedure editors the element's Duplicate and Delete sit in an Element menu, so the only
 * red button in the toolbar is the editor's own Remove widget (GUI). Duplicate and Delete still work from the menu.
 * Screenshots go to design/usability/.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, run, type App, evidence } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const OUT = evidence("design/usability");
const project = exampleProject();
addElement(project, "gui", "machine", { type: 1, width: 176, height: 166 });
addElement(project, "procedure", "on_press");

const danger = (app: App) => app.eval<string[]>(`[...document.querySelectorAll(".actions .abtn.danger, .dk-rail .abtn.danger")].map((b) => b.textContent)`);
const labels = (app: App) => app.eval<string[]>(`[...document.querySelectorAll(".actions .abtn")].map((b) => b.textContent)`);

await run(async (app) => {
  await app.waitFor(`document.querySelector(".tile")`);
  await app.click(".tile", "machine", { double: true });
  await app.waitFor(`document.querySelector(".guistage")`);
  let l = await labels(app);
  assert(!l.includes("Delete") && !l.includes("Duplicate") && l.includes("Element"), `GUI toolbar has an Element menu: ${l}`);
  // The widget's Remove floats over a selection (Q352 phase 5): without one nothing is red beside the Element menu.
  assert((await danger(app)).length === 0, `nothing is red without a selected widget: ${await danger(app)}`);
  await app.click(".abtn", "Element");
  await app.waitFor(`document.querySelector(".elementmenu .menulist")`);
  await app.shot(`${OUT}/after-element-menu-gui.png`);
  await app.click(".elementmenu .menulist button", "Duplicate");
  await app.waitFor(`document.querySelector(".ctxbar .here .etname")?.textContent.includes("machine") && document.querySelector(".ctxbar .here .etname").textContent !== "machine" && document.querySelector(".guistage")`);
  const copy = await app.eval<string>(`document.querySelector(".ctxbar .here .etname").textContent`);
  console.log("duplicate opened", copy);
  await app.click(".abtn", "Element");
  await app.click(".elementmenu .menulist button", "Delete");
  // Delete asks first (DeleteElementDialog): confirm it.
  await app.waitFor(`document.querySelector(".dialog .abtn.danger:not([disabled])")`);
  await app.click(".dialog .abtn.danger", "Delete");
  // Closing the copy returns to the element it was made from.
  await app.waitFor(`document.querySelector(".ctxbar .here .etname")?.textContent === "machine"`);
  await app.sleep(500);
  assert(existsSync(join(project, "elements/guis/machine.json")), "the original GUI is still there");
  assert(!existsSync(join(project, "elements/guis/machine_copy.json")), "Delete removed the copy");
  await app.click(".ctxbar [data-crumb=section]");
  await app.waitFor(`document.querySelector(".tile")`);

  await app.click(".tile", "on_press", { double: true });
  await app.waitFor(`document.querySelector(".blocklyhost")`);
  l = await labels(app);
  assert(!l.includes("Delete") && !l.includes("Duplicate") && l.includes("Element"), `procedure toolbar has an Element menu: ${l}`);
  assert((await danger(app)).length === 0, "no red button beside the procedure toolbar's own");
  await app.click(".abtn", "Element");
  await app.waitFor(`document.querySelector(".elementmenu .menulist")`);
  await app.shot(`${OUT}/after-element-menu-procedure.png`);
  // The whole menu lies over the block toolbox (Q535): what is hit at a button's left edge is the button itself.
  const covered = await app.eval<string[]>(`[...document.querySelectorAll(".elementmenu .menulist button")].filter((b) => { const r = b.getBoundingClientRect(); return !b.contains(document.elementFromPoint(r.left + 12, r.top + r.height / 2)); }).map((b) => b.textContent)`);
  assert(covered.length === 0, `the toolbox covers menu entries: ${covered}`);
  await app.click(".elementmenu .menulist button", "Delete");
  // Delete asks first (DeleteElementDialog): confirm it.
  await app.waitFor(`document.querySelector(".dialog .abtn.danger:not([disabled])")`);
  await app.click(".dialog .abtn.danger", "Delete");
  await app.waitFor(`document.querySelector(".tile") && !document.querySelector(".blocklyhost")`);
  await app.sleep(500);
  assert(!existsSync(join(project, "elements/procedures/on_press.json")), "Delete removed the procedure");
}, { project });
