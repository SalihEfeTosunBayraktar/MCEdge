/**
 * Q338 (F14, F18): Cancel in the Open project dialog is not an error (a folder that is not a project still is, and a
 * later cancel clears it); map rows and a procedure's local variables take the keyboard: focus selects the row, Up / Down
 * move between rows, Delete removes the focused row and focus goes to a neighbour; the row has an accessible name.
 * Hidden window. Screenshots go to design/338/.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import en from "../../config/ui-strings/en.json" with { type: "json" };
import { assert, exampleProject, launchApp, REPO, run, type App, evidence } from "./cdp.ts";
import { addElement } from "./fixtures.ts";
import { makeTempDir } from "../test-temp.ts";

const OUT = evidence("design/338");
mkdirSync(join(REPO, OUT), { recursive: true });
const electron = `(process.mainModule ? process.mainModule.require : require)("electron")`;

// Part 1: the Open dialog from the welcome screen.
{
  const notProject = makeTempDir("mcedge-q338-ui-");
  const app = await launchApp({ level: "java" });
  try {
    await app.waitFor(`document.querySelector(".welcome-main")`, 15000);
    const dialogReturns = (result: string) => app.mainEval(`(() => { ${electron}.dialog.showOpenDialog = async () => (${result}); })()`);
    const errorShown = () => app.eval<boolean>(`!!document.querySelector(".error-text")`);

    await dialogReturns(`{ canceled: true, filePaths: [] }`);
    await app.click(".welcome-main");
    await app.sleep(600);
    assert(!(await errorShown()), "Cancel shows no error");
    assert(await app.eval<boolean>(`!!document.querySelector(".welcome-main")`), "Cancel stays on the welcome screen");

    await dialogReturns(`{ canceled: false, filePaths: [${JSON.stringify(notProject)}] }`);
    await app.click(".welcome-main");
    await app.waitFor(`!!document.querySelector(".error-text")`);
    assert(await errorShown(), "a folder that is not a project still shows the error");
    await app.shot(`${OUT}/not-a-project.png`);

    await dialogReturns(`{ canceled: true, filePaths: [] }`);
    await app.click(".welcome-main");
    await app.sleep(600);
    assert(!(await errorShown()), "a later Cancel clears the old error");
  } finally {
    await app.close();
  }
}

// Part 2: rows by keyboard.
const project = exampleProject();
addElement(project, "item", "gem", { customProperties: { alpha: "1", beta: "2", gamma: "3" } });
addElement(project, "procedure", "pay", {
  program: { format: 1, variables: [{ name: "count", type: "number" }, { name: "other", type: "number" }, { name: "label", type: "text" }], stacks: [{ x: 40, y: 40, blocks: [{ block: "start" }] }] },
});

const rows = (app: App) => app.eval<string[]>(`[...document.querySelectorAll(".maprow")].map((r) => r.querySelector("code, input")?.value ?? r.querySelector("code")?.textContent ?? "")`);
const focused = (app: App) => app.eval<number>(`[...document.querySelectorAll(".maprow")].indexOf(document.activeElement)`);
const focusRow = (app: App, n: number) => app.eval(`document.querySelectorAll(".maprow")[${n}].focus()`);

async function exercise(app: App, label: string, names: string[], label0: (n: string) => string) {
  assert((await rows(app)).join() === names.join(), `${label}: rows ${await rows(app)}`);
  const attrs = await app.eval<{ tab: number; name: string | null }>(`({ tab: document.querySelectorAll(".maprow")[0].tabIndex, name: document.querySelectorAll(".maprow")[0].getAttribute("aria-label") })`);
  assert(attrs.tab === 0, `${label}: rows are focusable`);
  assert(attrs.name === label0(names[0]), `${label}: row name is "${attrs.name}"`);
  await focusRow(app, 0);
  assert(await app.eval<boolean>(`document.querySelectorAll(".maprow")[0].classList.contains("sel")`), `${label}: focus selects the row`);
  await app.key("ArrowDown");
  assert((await focused(app)) === 1, `${label}: ArrowDown moves to the second row`);
  await app.key("ArrowUp");
  assert((await focused(app)) === 0, `${label}: ArrowUp moves back`);
  await app.key("ArrowDown");
  await app.shot(`${OUT}/${label}-focused.png`);
  await app.key("Delete");
  await app.sleep(500);
  const after = await rows(app);
  assert(after.join() === [names[0], ...names.slice(2)].join(), `${label}: Delete removed the focused row: ${after}`);
  assert((await focused(app)) === 1, `${label}: focus moved to the next row`);
  await app.key("Backspace");
  await app.sleep(500);
  assert((await rows(app)).join() === names[0], `${label}: Backspace removed the next one: ${await rows(app)}`);
  // Keys typed inside a row's input edit the text and never remove the row.
  assert((await focused(app)) === 0, `${label}: focus is on the last row`);
}

await run(async (app) => {
  await app.waitFor(`document.querySelector(".tile")`);
  await app.click(".tile", "gem", { double: true });
  await app.waitFor(`document.querySelector(".pageindex .pgi")`);
  await app.click(".pageindex .pgi", "Item states");
  await app.waitFor(`!!document.querySelector(".maprow")`);
  await exercise(app, "map", ["alpha", "beta", "gamma"], (n) => en["map.row"].replace("{name}", n));
}, { project });

await run(async (app) => {
  await app.waitFor(`document.querySelector(".tile")`);
  await app.click(".tile", "pay", { double: true });
  await app.waitFor(`document.querySelector(".procform .maprow")`);
  await exercise(app, "locals", ["count", "other", "label"], (n) => en["proc.localRow"].replace("{name}", n));
}, { project });
if (!process.exitCode) console.log("open-cancel-rows: ok");
