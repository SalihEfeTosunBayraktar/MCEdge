/**
 * KUYRUK 130 / Q352 phase 2 / Q357: elements, procedures and textures opened stay open, listed in the left menu's open
 * editors (no tab row, no menu in the context bar); Ctrl+W closes the shown one, an entry's right-click menu closes the
 * others or all, a middle click, Delete or the x closes one entry, Alt+Left / Alt+Right walk the history, and the editors
 * come back when the project opens again. Runs on a copy of examples/hello with a procedure added.
 * Args: theme (dark/light), language (en/tr). Screenshots go to design/352/phase2/.
 */
import { assert, exampleProject, launchApp, type App, evidence, expandFolders } from "./cdp.ts";
import { addElement } from "./fixtures.ts";
import { makeTempDir } from "../test-temp.ts";

const theme = (process.argv[2] ?? "dark") as "dark" | "light";
const lang = process.argv[3] ?? "en";
const project = exampleProject();
addElement(project, "procedure", "main");
const userData = makeTempDir("mcedge-ui-data-");
const shot = (app: App, name: string) => app.shot(evidence(`design/352/phase2/${name}-${theme}-${lang}.png`));
const MENU = `.rail [data-testid=open-editors]`;
/** The open editors, read from the left menu. */
const tabs = (app: App) => app.eval<string[]>(`[...document.querySelectorAll("${MENU} .reshow[data-tab]")].map((t) => t.dataset.tab)`);
/** The editor shown, from the breadcrumb (null: the section's own view). */
const active = (app: App) => app.eval<string | null>(`document.querySelector(".ctxbar .here")?.dataset.tab ?? null`);
/** The right-click menu of an entry. */
const openMenu = async (app: App, key: string) => {
  await app.click(`${MENU} .reshow[data-tab="${key}"]`, undefined, { button: "right" });
  await app.waitFor(`document.querySelector(".ctx [role=menuitem]")`);
};
const openTile = async (app: App, id: string) => {
  await app.eval(`document.querySelectorAll(".rail .rtab")[0].click()`);
  await app.waitFor(`document.querySelector(".tiles .tile")`);
  await app.eval(`[...document.querySelectorAll(".tile:not(.foldertile)")].find((e) => e.querySelector("code")?.textContent === ${JSON.stringify(id)}).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
  await app.waitFor(`document.querySelector(".ctxbar .here")?.dataset.tab?.endsWith("/${id}")`, 15000);
  await app.sleep(300);
};
const ALT = 1;
const key = async (app: App, k: string, modifiers: number) => {
  await app.eval(`document.activeElement?.blur()`);
  await app.key(k, modifiers);
  await app.sleep(300);
};

let app = await launchApp({ project, theme, language: lang, userData });
try {
  await app.waitFor(`document.querySelector(".tiles .tile")`, 30000);
  assert(!(await app.eval<boolean>(`!!document.querySelector("[data-testid=open-editors]")`)), "no open editors before an editor opens");

  // 1. Elements, a procedure and a texture each stay open; the section crumb shows the list again.
  await openTile(app, "ruby");
  await app.click(".ctxbar [data-crumb=section]");
  await app.waitFor(`document.querySelector(".tiles") && !document.querySelector(".ctxbar .here")`);
  assert(await active(app) === null, "the section view shows no open editor in the breadcrumb");
  await openTile(app, "ruby_apple");
  await openTile(app, "main");
  await app.eval(`document.querySelectorAll(".rail .rtab")[1].click()`);
  await app.waitFor(`document.querySelector(".gfold")`, 30000);
  await expandFolders(app);
  await app.waitFor(`document.querySelector(".texcell:not(.draft)")`);
  await app.click(".texcell:not(.draft)", undefined, { double: true });
  await app.waitFor(`document.querySelector(".ptools")`, 10000);
  const four = await tabs(app);
  assert(four.length === 4 && four[0] === "element:item/ruby" && four[2] === "element:procedure/main" && four[3].startsWith("texture:"), `four editors: ${four.join(", ")}`);
  assert(!(await app.eval<boolean>(`!!document.querySelector(".edtabs, .edtab")`)), "no editor tab row");
  await shot(app, "flow-texture");

  // 2. An entry of the left menu shows its editor.
  await shot(app, "flow-menu");
  await app.click(`${MENU} .reshow[data-tab='element:item/ruby']`);
  await app.waitFor(`document.querySelector(".edhead") && !document.querySelector(".ptools")`);
  assert(await active(app) === "element:item/ruby", "the ruby editor is shown");
  await shot(app, "flow-element");

  // 3. Alt+Left / Alt+Right: ruby <- texture <- main.
  await key(app, "ArrowLeft", ALT);
  assert((await active(app))?.startsWith("texture:"), `back to the texture: ${await active(app)}`);
  await key(app, "ArrowLeft", ALT);
  assert(await active(app) === "element:procedure/main", `back to the procedure: ${await active(app)}`);
  await key(app, "ArrowRight", ALT);
  assert((await active(app))?.startsWith("texture:"), "forward to the texture");

  // 4. Ctrl+W closes the shown editor and shows its neighbour.
  await key(app, "w", 2);
  assert((await tabs(app)).length === 3 && await active(app) === "element:procedure/main", `Ctrl+W closed the texture: ${await tabs(app)} / ${await active(app)}`);

  // 5. Menu: Close other editors; the x, Delete and a middle click close one entry.
  await openMenu(app, "element:procedure/main");
  await app.click(".ctx [role=menuitem]", lang === "tr" ? "Diğer düzenleyicileri kapat" : "Close other editors");
  await app.sleep(200);
  assert(JSON.stringify(await tabs(app)) === JSON.stringify(["element:procedure/main"]), `only the shown one is left: ${await tabs(app)}`);
  await openTile(app, "ruby");
  await openTile(app, "ruby_apple");
  await app.eval(`document.querySelector(".rail").classList.contains("wide") || document.querySelector(".rtoggle").click()`);
  await app.waitFor(`!!document.querySelector("${MENU} .etclose")`);
  await app.click(`${MENU} .reshow[data-tab='element:item/ruby'] + .etclose`);
  await app.sleep(200);
  assert(JSON.stringify(await tabs(app)) === JSON.stringify(["element:procedure/main", "element:item/ruby_apple"]), `the x closed ruby: ${await tabs(app)}`);
  await openTile(app, "ruby");
  await app.eval(`document.querySelector("${MENU} [data-tab='element:item/ruby_apple']").focus()`);
  await app.key("Delete");
  await app.sleep(200);
  assert(JSON.stringify(await tabs(app)) === JSON.stringify(["element:procedure/main", "element:item/ruby"]), `Delete closed ruby_apple: ${await tabs(app)}`);
  await app.eval(`document.querySelector("${MENU} [data-tab='element:procedure/main']").parentElement.dispatchEvent(new MouseEvent("auxclick", { button: 1, bubbles: true }))`);
  await app.sleep(200);
  assert(JSON.stringify(await tabs(app)) === JSON.stringify(["element:item/ruby"]), `a middle click closed main: ${await tabs(app)}`);
  await openTile(app, "main");
  await app.sleep(500);
} finally {
  await app.close();
}

// 6. Reopening the project brings the tabs back, the shown one active.
app = await launchApp({ project, theme, language: lang, userData });
try {
  await app.waitFor(`document.querySelectorAll("${MENU} .reshow").length === 2`, 30000);
  assert(JSON.stringify(await tabs(app)) === JSON.stringify(["element:item/ruby", "element:procedure/main"]), `restored: ${await tabs(app)}`);
  await app.waitFor(`document.querySelector(".ctxbar .here")?.dataset.tab === "element:procedure/main"`);
  await app.sleep(500);
  await shot(app, "flow-restored");
  console.log(`context bar editors OK (${theme}, ${lang})`);
  console.log("PASS");
} catch (error) {
  console.error("FAIL", error);
  await app.shot("tools/ui-test/last-failure.png");
  process.exitCode = 1;
} finally {
  await app.close();
}
