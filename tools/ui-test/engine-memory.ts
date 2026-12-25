/**
 * Q366: the engine the user selected and ran is remembered per project (.mcedge/live/engine.json) and comes back when the app
 * restarts and when the user switches between projects. Starting the client is replaced by a recorder, so no game or Gradle run starts.
 * Dark and light screenshots go to design/366/.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "../test-temp.ts";
import { assert, evidence, exampleProject, launchApp, REPO, type App } from "./cdp.ts";

const OUT = evidence("design/366");
mkdirSync(join(REPO, OUT), { recursive: true });
const a = exampleProject();
const b = exampleProject();
const userData = makeTempDir("mcedge-ui-data-");
const saved = (dir: string) => (existsSync(join(dir, ".mcedge", "live", "engine.json")) ? JSON.parse(readFileSync(join(dir, ".mcedge", "live", "engine.json"), "utf8")) : undefined);
const shown = (app: App) => app.eval<string>(`document.querySelector(".enginebtn").textContent.trim()`);

const stubRun = (app: App) => app.mainEval(`(() => {
  const { ipcMain } = (process.mainModule ? process.mainModule.require : require)("electron");
  globalThis.__calls = [];
  ipcMain.removeHandler("client:run");
  ipcMain.handle("client:run", (_e, _dir, engineId) => { globalThis.__calls.push(engineId); });
})()`);
const engineNames = async (app: App) => {
  await app.click(".enginebtn");
  const names = await app.eval<string[]>(`[...document.querySelectorAll(".menuwrap .menulist button:not([data-testid=engine-manage])")].map((x) => x.textContent.trim())`);
  await app.key("Escape");
  return names;
};
const pick = async (app: App, name: string) => {
  await app.click(".enginebtn");
  await app.click(".menuwrap .menulist button", name);
  await app.waitFor(`document.querySelector(".enginebtn").textContent.trim() === ${JSON.stringify(name)}`);
};
const switchTo = async (app: App, dir: string) => {
  await app.click(".menu", "File");
  await app.click(".menulist button", "Open recent");
  await app.click(".menulist button", dir);
  await app.waitFor(`document.querySelector('[data-testid="top-run"]')`);
};

let app = await launchApp({ project: a, userData });
try {
  await app.waitFor(`!!document.querySelector('[data-testid="top-run"]')`, 15000);
  await stubRun(app);
  const names = await engineNames(app);
  assert(names.length >= 3, `the project offers several engines: ${names.join(", ")}`);
  const [first, second, last] = [names[0], names[1], names[names.length - 1]];
  assert(await shown(app) === first && !saved(a), `a project with nothing saved starts on the first engine (${first})`);

  await pick(app, last);
  await app.waitFor(`true`);
  await app.sleep(300);
  assert(saved(a)?.engineId && saved(a).selectedAt && !saved(a).ranAt, `selecting writes .mcedge/live/engine.json: ${JSON.stringify(saved(a))}`);
  await app.click('[data-testid="top-run"]');
  await app.waitFor(`/Stop client/.test(document.querySelector('[data-testid="top-run"]').title)`);
  await app.sleep(300);
  assert(saved(a).ranAt, `running stamps ranAt: ${JSON.stringify(saved(a))}`);
  const lastId = saved(a).engineId;
  assert((await app.mainEval<string>(`JSON.stringify(globalThis.__calls)`)) === JSON.stringify([lastId]), "the client ran on the selected engine");
  await app.shot(`${OUT}/remembered-dark.png`);
  await app.setTheme("light");
  await app.shot(`${OUT}/remembered-light.png`);
  await app.setTheme("dark");
  await app.close();

  // Restart on the same user data: the engine comes back, not the first one.
  app = await launchApp({ project: a, userData });
  await app.waitFor(`!!document.querySelector('[data-testid="top-run"]')`, 15000);
  await app.waitFor(`document.querySelector(".enginebtn").textContent.trim() === ${JSON.stringify(last)}`);
  assert(await shown(app) === last, `after a restart the engine is ${last}`);

  // Switching projects: each one comes back with its own engine; one with nothing saved keeps the current one.
  await app.mockDialogs({ open: [b] });
  await app.click(".menu", "File");
  await app.click(".menulist button", "Open project...");
  await app.waitFor(`document.querySelector(".enginebtn") && !!document.querySelector('[data-testid="top-run"]')`);
  await app.sleep(500);
  assert(!saved(b), "the second project has nothing saved");
  await pick(app, second);
  await app.sleep(300);
  assert(saved(b).engineId !== lastId && saved(a).engineId === lastId, `each project keeps its own: ${JSON.stringify([saved(a)?.engineId, saved(b)?.engineId])}`);
  await switchTo(app, a);
  await app.waitFor(`document.querySelector(".enginebtn").textContent.trim() === ${JSON.stringify(last)}`);
  await switchTo(app, b);
  await app.waitFor(`document.querySelector(".enginebtn").textContent.trim() === ${JSON.stringify(second)}`);
  assert(await shown(app) === second, `back in the second project its engine ${second} returns`);
  console.log("PASS");
} finally {
  await app.close();
}
