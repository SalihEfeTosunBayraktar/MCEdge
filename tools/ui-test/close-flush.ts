/**
 * Q333 + Q332 (F15): nothing waiting is lost when the window closes, the project closes or a tab closes.
 * - Closing the window right after typing writes the open Localization cell and a mod setting still in its autosave
 *   delay, and keeps recent texture strokes as a draft (checked after a restart on the same user data).
 * - Closing the project right after an edit saves it and the closed project does not come back.
 * - Code project mode: closing a tab, the project or the window with unsaved edits asks (Save / Don't save / Cancel).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, copyProject, exampleProject, launchApp, type App, expandFolders } from "./cdp.ts";
import { makeTempDir } from "../test-temp.ts";

const KEY = "item.hellomcedge.ruby_apple";
const cell = (code: string) => `.locgrid td[data-row="${KEY}"][data-lang="${code}"]`;
const read = (project: string, path: string) => JSON.parse(readFileSync(join(project, path), "utf8"));
const menu = async (app: App, top: string, item: string) => {
  await app.click(".menu", top);
  await app.click(".menulist button", item);
};
/** Closes the window as the user does (its close button), not by killing the app. */
const closeWindow = (app: App) =>
  app.mainEval(`(() => { (process.mainModule ? process.mainModule.require : require)("electron").BrowserWindow.getAllWindows()[0].close(); return 1; })()`).catch(() => undefined);
/** Polls until `check` passes (the app writes while its window closes), then gives the last result. */
const until = async (check: () => boolean, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
    try {
      if (check()) return true;
    } catch {
      // not written yet
    }
  }
  return check();
};
/** Whether the app's window is gone (its page no longer answers). */
const gone = async (app: App) => {
  for (let i = 0; i < 60; i++) {
    const alive = await Promise.race([app.eval("1").then(() => true, () => false), new Promise<boolean>((r) => setTimeout(() => r(false), 500))]);
    if (!alive) return true;
    await app.sleep(100);
  }
  return false;
};
let failed = false;
const step = async (name: string, body: () => Promise<void>) => {
  try {
    await body();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed = true;
    console.error(`FAIL ${name}`, error);
  }
};

// ---- window close: open Localization cell, mod setting in its autosave delay ----
await step("window close writes the open Localization cell", async () => {
  const project = exampleProject();
  const app = await launchApp({ project });
  try {
    await app.click(".rtab", "Localization");
    await app.click(cell("tr_tr"));
    await app.waitFor(`document.querySelector(".locgrid .celledit")`);
    await app.eval(`document.querySelector(".locgrid .celledit").select()`);
    await app.type("Kapanırken yazıldı");
    await closeWindow(app);
    assert(await until(() => read(project, "localization/tr_tr.json")[KEY] === "Kapanırken yazıldı"), `the cell's text is on disk: ${read(project, "localization/tr_tr.json")[KEY]}`);
    assert(await gone(app), "the window closes");
  } finally {
    await app.close();
  }
});

await step("window close writes a mod setting still waiting for its autosave", async () => {
  const project = exampleProject();
  const app = await launchApp({ project });
  try {
    await app.click(".rtab", "Workspace settings");
    await app.setField("Display name", "Closed At Once");
    await closeWindow(app);
    assert(await until(() => read(project, "mcedge.json").mod.name === "Closed At Once"), `the name is on disk: ${read(project, "mcedge.json").mod.name}`);
    assert(await gone(app), "the window closes");
  } finally {
    await app.close();
  }
});

await step("window close keeps recent texture strokes as a draft", async () => {
  const project = exampleProject();
  const userData = makeTempDir("mcedge-ui-data-");
  let app = await launchApp({ project, userData });
  try {
    await app.click(".rtab", "Resources");
    await app.waitFor(`document.querySelector(".gfold")`, 30000);
    await expandFolders(app);
    await app.click(".texcell", "ruby.png", { double: true });
    await app.waitFor(`document.querySelector(".paintcanvas")`);
    const r = await app.rect(".paintcanvas");
    await app.mouse("mousePressed", r.x + r.width / 2, r.y + r.height / 2);
    await app.mouse("mouseReleased", r.x + r.width / 2, r.y + r.height / 2);
    await app.waitFor(`document.querySelector(".edname .unsaved")`, 5000);
    await closeWindow(app);
    assert(await gone(app), "the window closes");
  } finally {
    await app.close();
  }
  app = await launchApp({ project, userData });
  try {
    const drafts = await app.eval<Record<string, string>>(`window.mcedge.listDrafts(${JSON.stringify(project)})`);
    assert(Object.keys(drafts).some((path) => path.endsWith("ruby.png")), `the strokes were kept as a draft: ${Object.keys(drafts)}`);
  } finally {
    await app.close();
  }
});

// ---- project close right after an edit (F15) ----
await step("closing the project saves the edit and the project stays closed", async () => {
  const project = exampleProject();
  const app = await launchApp({ project });
  try {
    await app.click(".rtab", "Workspace settings");
    await app.setField("Display name", "Saved On Close");
    await menu(app, "File", "Close project");
    await app.waitFor(`!document.querySelector(".rail")`, 5000);
    await app.sleep(1500);
    assert(await app.eval<boolean>(`!document.querySelector(".rail")`), "the closed project does not come back");
    assert(read(project, "mcedge.json").mod.name === "Saved On Close", "the edit is on disk");
  } finally {
    await app.close();
  }
});

// ---- code project mode ----
const CODE = "C:\\MyProjects\\AI-Assisted\\ETREconomy-Legacy";
const FILE = "src/main/java/etreco/EtrecoMod.java";
const openCodeFile = async (app: App) => {
  await app.waitFor(`document.querySelectorAll(".codetree .trow").length > 5`, 20000);
  if (!(await app.eval<boolean>(`[...document.querySelectorAll(".codetree .trow")].some((r) => r.textContent.includes("EtrecoMod.java"))`))) {
    await app.click(".codetree .trow", "etreco");
  }
  await app.click(".codetree .trow", "EtrecoMod.java");
  await app.waitFor(`document.querySelector(".monaco-editor .view-lines")?.innerText.replace(/\u00a0/g, " ").includes("package etreco")`, 15000);
};
const typeInCode = async (app: App, text: string) => {
  await app.click(".monaco-editor .view-lines");
  await app.key("Home", 2);
  await app.type(text);
  await app.waitFor(`!!document.querySelector(".ctab.on .cdirty")`);
};
const dialogShown = (app: App) => app.waitFor(`[...document.querySelectorAll(".dialog .ptitle")].some((e) => e.textContent === "Unsaved changes")`, 5000);

if (!existsSync(CODE)) console.log(`skip code project mode: ${CODE} is missing`);
else {
  await step("code mode asks before closing a tab, the project and the window", async () => {
    const project = copyProject(CODE, "ETREconomy-Legacy");
    const original = readFileSync(join(project, FILE), "utf8");
    const app = await launchApp({ project, kind: "code" });
    try {
      await openCodeFile(app);
      // A tab: Cancel keeps it, Don't save closes it and leaves the file alone.
      await typeInCode(app, "// tab close\n");
      await app.click(".ctab.on .cclose");
      await dialogShown(app);
      await app.click(".dialog .abtn", "Cancel");
      assert(await app.eval<boolean>(`!!document.querySelector(".ctab.on .cdirty")`), "Cancel keeps the tab and its edits");
      await app.click(".ctab.on .cclose");
      await dialogShown(app);
      await app.click(".dialog .abtn", "Don't save");
      await app.waitFor(`!document.querySelector(".ctab")`);
      assert(readFileSync(join(project, FILE), "utf8") === original, "Don't save leaves the file as it was");

      // The project: Save writes the edit, then the project closes.
      await openCodeFile(app);
      await typeInCode(app, "// project close\n");
      await menu(app, "File", "Close project");
      await dialogShown(app);
      await app.click(".dialog .abtn", "Save");
      await app.waitFor(`!document.querySelector(".codeview")`, 5000);
      assert(readFileSync(join(project, FILE), "utf8").startsWith("// project close"), "Save on project close writes the file");

      // The window: Cancel keeps it open, Save writes the file and closes it.
      await app.click(".grid tbody tr", undefined, { double: true });
      await openCodeFile(app);
      await typeInCode(app, "// window close\n");
      await closeWindow(app);
      await dialogShown(app);
      await app.click(".dialog .abtn", "Cancel");
      await app.sleep(2000);
      assert(await app.eval<boolean>(`!!document.querySelector(".codeview")`), "Cancel keeps the window open past the close timeout");
      await closeWindow(app);
      await dialogShown(app);
      await app.click(".dialog .abtn", "Save");
      assert(await until(() => readFileSync(join(project, FILE), "utf8").startsWith("// window close")), "Save on window close writes the file");
      assert(await gone(app), "the window closes after Save");
    } finally {
      await app.close();
    }
  });
}

console.log(failed ? "FAIL" : "PASS");
if (failed) process.exitCode = 1;
