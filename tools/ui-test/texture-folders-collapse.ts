/**
 * Q364: the folders of Resources > Textures collapse and expand. Every folder starts collapsed, a subfolder shows only inside an
 * open parent, the state is kept per project (localStorage) over a restart, the chevron works with Enter and Space and the
 * heading with Right and Left, a search opens everything. Screenshots go to design/364/ (en and tr dark, en light).
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, evidence, exampleProject, launchApp, type App } from "./cdp.ts";
import { makeTempDir } from "../test-temp.ts";

const OUT = evidence("design/364");
const group = (key: string) => `.tgroup[data-group="${key}"]`;
const fold = (key: string) => `${group(key)} .gfold`;
const count = (app: App, selector: string) => app.eval<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
const expanded = (app: App, key: string) => app.eval<string | null>(`document.querySelector(${JSON.stringify(fold(key))})?.getAttribute("aria-expanded") ?? null`);
const until = async (app: App, check: () => Promise<boolean>, message: string) => {
  for (let i = 0; i < 40 && !(await check()); i++) await app.sleep(100);
  assert(await check(), message);
};
const cell = (path: string) => `.texcell[data-path="${path}"]`;

for (const language of ["en", "tr"]) {
  const en = language === "en";
  const project = exampleProject();
  writeFileSync(join(project, "texture-folders.json"), JSON.stringify({
    folders: ["Gems", "Gems/Red", "Tools"],
    placement: { "textures/ruby.png": "Gems", "textures/ruby_apple.png": "Gems/Red", "textures/ruby_block.png": "Tools" },
  }));
  const userData = makeTempDir("mcedge-ui-data-");
  const open = async () => {
    const app = await launchApp({ project, userData, language: language as "en", width: 1440, height: 900 });
    await app.waitFor(`document.querySelector(".tile")`, 60000);
    await app.click(".rtab", en ? "Resources" : "Kaynaklar");
    await app.waitFor(`document.querySelector(".gfold")`);
    return app;
  };
  let app = await open();
  try {
    // Collapsed at first: four groups (Gems, Tools, the disk group, the bubble icons), no texture, no subfolder.
    assert((await count(app, ".gfold")) === 4, `four collapsed folders: ${await count(app, ".gfold")}`);
    assert((await count(app, ".gfold[aria-expanded=false]")) === 4 && (await count(app, ".texcell")) === 0, "all collapsed, no texture drawn");
    assert((await expanded(app, "@folder:Gems/Red")) === null, "a subfolder of a closed folder is not listed");
    assert((await app.eval<string>(`document.querySelector(${JSON.stringify(`${group("@folder:Gems")} .gcount`)}).textContent`)) === "1", "the heading counts its textures");
    await app.shot(`${OUT}/${language}-dark-collapsed.png`);

    // Click the chevron: Gems opens, its texture and the collapsed subfolder show.
    await app.click(fold("@folder:Gems"));
    await app.waitFor(`document.querySelector(${JSON.stringify(cell("textures/ruby.png"))})`);
    assert((await expanded(app, "@folder:Gems/Red")) === "false", "the subfolder is listed, collapsed");
    assert((await count(app, cell("textures/ruby_apple.png"))) === 0, "the subfolder's texture stays hidden");
    // Keyboard on the subfolder's chevron: Enter opens, Left closes, Space opens again.
    await app.eval(`document.querySelector(${JSON.stringify(fold("@folder:Gems/Red"))}).focus()`);
    await app.key("Enter");
    await until(app, async () => (await expanded(app, "@folder:Gems/Red")) === "true", "Enter opens");
    await app.waitFor(`document.querySelector(${JSON.stringify(cell("textures/ruby_apple.png"))})`);
    await app.key("ArrowLeft");
    await until(app, async () => (await expanded(app, "@folder:Gems/Red")) === "false", "Left closes");
    await app.key(" ");
    await until(app, async () => (await expanded(app, "@folder:Gems/Red")) === "true", "Space opens");
    // The heading itself (own folder: focusable) takes Right/Left as well.
    await app.eval(`document.querySelector(${JSON.stringify(`${group("@folder:Gems/Red")} .gtitle`)}).focus()`);
    await app.key("ArrowLeft");
    await until(app, async () => (await expanded(app, "@folder:Gems/Red")) === "false", "Left on the heading closes");
    await app.key("ArrowRight");
    await until(app, async () => (await expanded(app, "@folder:Gems/Red")) === "true", "Right on the heading opens");
    // A click on the heading's name toggles too.
    await app.click(`${group("@folder:Tools")} .gname`);
    await app.waitFor(`document.querySelector(${JSON.stringify(cell("textures/ruby_block.png"))})`);
    await app.click(`${group("@folder:Tools")} .gname`);
    await until(app, async () => (await count(app, cell("textures/ruby_block.png"))) === 0, "a second click closes");
    await app.shot(`${OUT}/${language}-dark-expanded.png`);
    if (en) {
      await app.setTheme("light");
      await app.sleep(300);
      await app.shot(`${OUT}/en-light-expanded.png`);
      await app.setTheme("dark");
    }

    // Closing a parent hides its subfolders and keeps their own state: open again, Red is still open.
    await app.click(fold("@folder:Gems"));
    await until(app, async () => (await expanded(app, "@folder:Gems/Red")) === null, "closing the parent hides the subfolder");
    await app.click(fold("@folder:Gems"));
    await until(app, async () => (await expanded(app, "@folder:Gems/Red")) === "true", "the subfolder remembers it was open");

    // A search opens every folder with a match and a clear box closes nothing the user opened.
    await app.setValue(".findbar input", "block");
    await app.waitFor(`document.querySelector(${JSON.stringify(cell("textures/ruby_block.png"))})`);
    await app.setValue(".findbar input", "");
    await until(app, async () => (await count(app, cell("textures/ruby_block.png"))) === 0, "back to the state the user left");

    // The state is kept per project over a restart; the key names the project.
    const keys = await app.eval<string[]>(`Object.keys(localStorage).filter((k) => k.startsWith("mcedge.ui.folders.open.textures:"))`);
    assert(keys.length === 1 && keys[0].endsWith(project), `one key for this project: ${keys}`);
    await app.close();
    app = await open();
    assert((await expanded(app, "@folder:Gems")) === "true" && (await expanded(app, "@folder:Gems/Red")) === "true", "Gems and Gems/Red are open after a restart");
    assert((await expanded(app, "@folder:Tools")) === "false" && (await expanded(app, "")) === "false", "the others stay collapsed after a restart");
    await app.waitFor(`document.querySelector(${JSON.stringify(cell("textures/ruby_apple.png"))})`);
    console.log("PASS", language);
  } catch (error) {
    console.error("FAIL", error);
    await app.shot("tools/ui-test/last-failure.png").catch(() => {});
    process.exitCode = 1;
  } finally {
    await app.close();
  }
}
