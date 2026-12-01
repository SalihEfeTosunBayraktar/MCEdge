/**
 * Q372: the layers and groups of the GUI editor's drawer collapse and expand. Everything starts collapsed, a chevron (click,
 * Enter, Space, Right, Left) opens and closes a layer or a group, a widget picked on the canvas opens its layer and group,
 * and what is open is kept per project and GUI over a restart. Screenshots go to design/372/ (en and tr, dark and light).
 */
import { mkdirSync } from "node:fs";
import { assert, evidence, exampleProject, launchApp, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";
import { makeTempDir } from "../test-temp.ts";

const OUT = evidence("design/372");
mkdirSync(OUT, { recursive: true });
const layerCaret = (name: string) => `.layerrow .gcaret[data-layer="${name}"]`;
const groupCaret = (name: string) => `.guilist .ggroup[data-group="${name}"] .gcaret`;
const count = (app: App, selector: string) => app.eval<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
const expanded = (app: App, selector: string) => app.eval<string | null>(`document.querySelector(${JSON.stringify(selector)})?.getAttribute("aria-expanded") ?? null`);
const rows = (app: App) => app.eval<string[]>(`[...document.querySelectorAll(".guilist .lrow:not(.ggroup)")].map((r) => r.querySelector(".ltxt")?.textContent.trim() ?? "")`);
const until = async (app: App, check: () => Promise<boolean>, message: string) => {
  for (let i = 0; i < 40 && !(await check()); i++) await app.sleep(100);
  assert(await check(), message);
};
const focus = (app: App, selector: string) => app.eval(`document.querySelector(${JSON.stringify(selector)}).focus()`);
const hasRow = (app: App, text: string) => app.eval<boolean>(`[...document.querySelectorAll(".guilist .lrow")].some((r) => r.textContent.includes(${JSON.stringify(text)}))`);

const makeProject = () => {
  const dir = exampleProject();
  addElement(dir, "gui", "treegui", {
    type: 0, width: 176, height: 166, snapOnGrid: false,
    layers: [{ name: "Back" }, { name: "Front" }],
    components: [
      { kind: "label", x: 10, y: 10, text: "Aaa", layer: "Back" },
      { kind: "label", x: 10, y: 40, text: "Bbb", layer: "Back" },
      { kind: "label", x: 10, y: 70, text: "Ccc", layer: "Back", group: "Pair" },
      { kind: "label", x: 10, y: 100, text: "Ddd", layer: "Back", group: "Pair" },
      { kind: "label", x: 100, y: 10, text: "Eee", layer: "Front" },
    ],
  });
  return dir;
};

for (const [language, theme] of [["en", "dark"], ["tr", "dark"], ["en", "light"], ["tr", "light"]] as const) {
  const project = makeProject();
  const userData = makeTempDir("mcedge-ui-data-");
  const open = async () => {
    const app = await launchApp({ project, userData, language, theme, width: 1440, height: 900, keepTreeCollapsed: true });
    // After a restart the editor opens by itself (it was the open one); the first time the grid shows the tile.
    await app.waitFor(`document.querySelector(".tile") || document.querySelector(".guistage")`, 60000);
    if (await app.eval<boolean>(`!document.querySelector(".guistage")`)) await app.click(".tile", "treegui", { double: true });
    await app.waitFor(`document.querySelectorAll(".guistage .gwidget").length === 5`);
    return app;
  };
  let app = await open();
  const tag = `${language} ${theme}`;
  try {
    // Collapsed at first: two layers, no widget row, no group row; each layer shows how many widgets it holds.
    await app.waitFor(`document.querySelector(".layerrow")`);
    assert((await count(app, ".layernode")) === 2, `${tag}: two layers`);
    assert((await count(app, ".layerrow .gcaret[aria-expanded=false]")) === 2, `${tag}: both layers start collapsed`);
    assert((await count(app, ".guilist")) === 0, `${tag}: no widget list while collapsed`);
    assert((await app.eval<string[]>(`[...document.querySelectorAll(".layerrow .lcount")].map((e) => e.textContent)`)).join() === "1,4", `${tag}: the counts`);
    await app.shot(`${OUT}/${language}-${theme}-collapsed.png`);

    // Open Back: its widgets show, the group is a collapsed row, its members are not listed.
    await app.click(layerCaret("Back"));
    await app.waitFor(`document.querySelector(".guilist")`);
    assert((await expanded(app, layerCaret("Back"))) === "true", `${tag}: the chevron says open`);
    assert((await rows(app)).length === 2, `${tag}: only the two ungrouped widgets are listed: ${await rows(app)}`);
    assert((await expanded(app, groupCaret("Pair"))) === "false" && !(await hasRow(app, "Ccc")), `${tag}: the group starts collapsed`);
    await app.click(groupCaret("Pair"));
    await until(app, async () => (await hasRow(app, "Ccc")) && (await hasRow(app, "Ddd")), `${tag}: the group opens`);
    await app.shot(`${OUT}/${language}-${theme}-expanded.png`);

    // Closing the layer hides the group's members too and keeps the group's own state.
    await app.click(layerCaret("Back"));
    await until(app, async () => (await count(app, ".guilist")) === 0, `${tag}: closing the layer hides its widgets`);
    await app.click(layerCaret("Back"));
    await until(app, async () => (await expanded(app, groupCaret("Pair"))) === "true", `${tag}: the group remembers it was open`);

    // Keyboard on a layer's chevron: Enter opens, Left closes, Space opens, Right is a no-op when open, Left closes.
    await app.click(layerCaret("Back"));
    await until(app, async () => (await count(app, ".guilist")) === 0, `${tag}: collapsed again`);
    await focus(app, layerCaret("Front"));
    await app.key("Enter");
    await until(app, async () => (await expanded(app, layerCaret("Front"))) === "true" && (await hasRow(app, "Eee")), `${tag}: Enter opens`);
    await app.key("ArrowLeft");
    await until(app, async () => (await expanded(app, layerCaret("Front"))) === "false", `${tag}: Left closes`);
    await app.key(" ");
    await until(app, async () => (await expanded(app, layerCaret("Front"))) === "true", `${tag}: Space opens`);
    await app.key("ArrowLeft");
    await until(app, async () => (await expanded(app, layerCaret("Front"))) === "false", `${tag}: Left closes again`);
    await app.key("ArrowRight");
    await until(app, async () => (await expanded(app, layerCaret("Front"))) === "true", `${tag}: Right opens`);
    await app.key("ArrowLeft");
    // A group: Left/Right on its chevron and on its row.
    await app.click(layerCaret("Back"));
    await app.waitFor(`document.querySelector(${JSON.stringify(groupCaret("Pair"))})`);
    await focus(app, groupCaret("Pair"));
    await app.key("ArrowLeft");
    await until(app, async () => (await expanded(app, groupCaret("Pair"))) === "false", `${tag}: Left on the group's chevron closes`);
    await focus(app, `.guilist .ggroup[data-group="Pair"]`);
    await app.key("ArrowRight");
    await until(app, async () => (await expanded(app, groupCaret("Pair"))) === "true", `${tag}: Right on the group's row opens`);
    await app.key("ArrowLeft");
    await until(app, async () => (await expanded(app, groupCaret("Pair"))) === "false", `${tag}: Left on the group's row closes`);
    await app.click(layerCaret("Back"));
    await until(app, async () => (await count(app, ".guilist")) === 0, `${tag}: all collapsed before the canvas test`);

    // A widget picked on the canvas opens its layer (Eee) and its layer and group (Ddd), and its row is the selected one.
    await app.click(".guistage .gwidget", "Eee");
    await until(app, async () => (await expanded(app, layerCaret("Front"))) === "true" && (await expanded(app, layerCaret("Back"))) === "false", `${tag}: picking Eee opens Front only`);
    assert(await app.eval<boolean>(`!![...document.querySelectorAll(".guilist .lrow.sel")].find((r) => r.textContent.includes("Eee"))`), `${tag}: the Eee row is selected`);
    await app.click(".guistage .gwidget", "Ddd");
    await until(app, async () => (await expanded(app, layerCaret("Back"))) === "true" && (await expanded(app, groupCaret("Pair"))) === "true", `${tag}: picking Ddd opens Back and Pair`);
    assert(await app.eval<boolean>(`[...document.querySelectorAll(".guilist .lrow.ingroup")].some((r) => r.textContent.includes("Ddd"))`), `${tag}: the Ddd row is listed under its group`);
    await app.shot(`${OUT}/${language}-${theme}-revealed.png`);
    // The user's own close stays closed while the selection stays.
    await app.click(layerCaret("Front"));
    await app.sleep(300);
    assert((await expanded(app, layerCaret("Front"))) === "false", `${tag}: a layer closed by hand stays closed`);

    // The top layer is listed first.
    assert((await app.eval<string[]>(`[...document.querySelectorAll(".layerrow input")].map((e) => e.value)`)).join() === "Front,Back", `${tag}: Front is listed first`);

    // Rename a layer: its open state follows the new name.
    await app.eval(`(() => { const e = [...document.querySelectorAll(".layerrow input")].find((i) => i.value === "Back");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, "Rear"); e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await until(app, async () => (await expanded(app, layerCaret("Rear"))) === "true", `${tag}: a renamed layer keeps its state`);

    // Kept per project and GUI over a restart: Rear and Pair open, Front closed.
    const keys = await app.eval<string[]>(`Object.keys(localStorage).filter((k) => k.startsWith("mcedge.ui.gui.tree.open:"))`);
    assert(keys.length === 1 && keys[0].endsWith(`${project}:gui/treegui`) , `${tag}: one key for this project and GUI: ${keys}`);
    await app.sleep(800);
    await app.close();
    app = await open();
    await app.waitFor(`document.querySelector(".layerrow")`);
    await until(app, async () => (await expanded(app, layerCaret("Rear"))) === "true", `${tag}: Rear is open after a restart`);
    assert((await expanded(app, layerCaret("Front"))) === "false", `${tag}: Front stays closed after a restart`);
    assert((await expanded(app, groupCaret("Pair"))) === "true" && (await hasRow(app, "Ddd")), `${tag}: Pair is open after a restart`);
    console.log("PASS", tag);
  } catch (error) {
    console.error("FAIL", tag, error);
    await app.shot("tools/ui-test/last-failure.png").catch(() => {});
    process.exitCode = 1;
  } finally {
    await app.close();
  }
}
