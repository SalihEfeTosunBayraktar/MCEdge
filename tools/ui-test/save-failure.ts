/**
 * Q334: a save that fails shows why and can be retried.
 * - Autosave (Workspace settings): the file cannot be written -> the status bar shows the real reason and Retry instead
 *   of "Saving..." for ever; after the file is writable again Retry saves the change.
 * - Element editor: the same failure is not called "deleted on disk"; only a really deleted file asks Restore/Discard.
 * The failure is forced by making the file read-only (the save replaces it, which the OS refuses).
 */
import { chmodSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, run, type App } from "./cdp.ts";

const project = exampleProject();
const read = (path: string) => JSON.parse(readFileSync(join(project, path), "utf8"));
const failure = `document.querySelector(".savefailed")?.textContent ?? ""`;

await run(async (app: App) => {
  const modFile = join(project, "mcedge.json");

  // ---- Autosave view ----
  await app.click(".rtab", "Workspace settings");
  chmodSync(modFile, 0o444);
  await app.setField("Display name", "Never Saved");
  await app.waitFor(`!!document.querySelector(".savefailed")`, 15000);
  assert(!(await app.eval<boolean>(`!!document.querySelector(".smsg.saving")`)), "\"Saving...\" does not stay on after a failed save");
  const text = await app.eval<string>(failure);
  assert(/Could not save: .*(EPERM|EACCES|permission|operation not permitted|read-only or access is denied)/i.test(text), `the real reason is shown: ${text}`);
  assert(read("mcedge.json").mod.name !== "Never Saved", "nothing was written");
  chmodSync(modFile, 0o666);
  await app.click(".savefailed button", "Retry");
  await app.waitFor(`!document.querySelector(".savefailed") && !document.querySelector(".smsg.saving")`, 10000);
  assert(read("mcedge.json").mod.name === "Never Saved", "Retry saved the change");

  // ---- Element editor ----
  await app.click(".rtab", "Mod elements");
  await app.eval(`[...document.querySelectorAll(".tile")].find((t) => t.querySelector(".tname").textContent === "Ruby Apple").id = "target"`);
  await app.click("#target", undefined, { double: true });
  await app.waitFor(`document.querySelector(".edname")?.textContent === "Ruby Apple"`);
  await app.click(".pageindex .pgi", "Properties");
  const file = join(project, "elements", "items", "ruby_apple.json");
  chmodSync(file, 0o444);
  await app.setField("Display name", "Ruby Apple (edited)");
  await app.waitFor(`!!document.querySelector(".savefailed")`, 15000);
  assert(!(await app.eval<boolean>(`!!document.querySelector(".dialog")`)), "a failed save is not reported as \"deleted on disk\"");
  assert(!(await app.eval<boolean>(`!!document.querySelector(".smsg.saving")`)), "\"Saving...\" does not stay on");
  assert((await app.eval<string>(failure)).includes("Could not save"), "the reason is shown");
  chmodSync(file, 0o666);
  await app.click(".savefailed button", "Retry");
  await app.waitFor(`!document.querySelector(".savefailed") && !document.querySelector(".smsg.saving")`, 10000);
  assert(JSON.stringify(read("elements/items/ruby_apple.json")).includes("Ruby Apple (edited)"), "Retry saved the element");
}, { project });
