/**
 * Q291: Settings > Add-ons with the fake add-on (tools/addon-fake) served on 127.0.0.1, hidden, real clicks.
 * Run 1 (en, dark): New texture has no "Describe it" row; the add-on is listed, Install shows the folder and the
 * licence first (Download stays off until it is accepted), the download shows progress and is cancelled, Resume
 * continues it with a Range request; once installed, New texture offers the description, Create starts the add-on
 * (first use) and opens the drawn texture; the process stops after the idle time; Update downloads only the changed
 * file; a failed health check hides the slot, a passing one brings it back; the app quits and the add-on process ends.
 * Run 2 (tr, light, same user data): the installed add-on is listed, Uninstall asks, removes the folder and the slot.
 * Screenshots in design/291/ (UPDATE_EVIDENCE=1).
 *   node tools/ui-test/addons.ts
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, evidence, exampleProject, REPO, run, type App } from "./cdp.ts";
import { serveFakeAddon } from "../addon-fake/serve.ts";
import { makeTempDir } from "../test-temp.ts";

const OUT = evidence("design/291");
const ID = "mcedge.fake";
const fake = await serveFakeAddon({ chunkDelayMs: 120 });
process.env.MCEDGE_ADDON_CATALOG = fake.catalog;
process.env.MCEDGE_ADDON_IDLE_MS = "2500";
const parent = makeTempDir("mcedge-addons-ui-");
const folder = join(parent, ID);
const userData = makeTempDir("mcedge-addons-data-");
const project = exampleProject();
const strings = (lang: string) => JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
const ROW = `.addon[data-addon="${ID}"]`;

const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const state = (app: App) => app.eval<{ slots: string[]; addons: { installed?: { version: string; healthy: boolean }; running?: { pid: number } }[] }>(`window.mcedge.addons()`);
const status = (app: App) => app.eval<string>(`document.querySelector('${ROW} [data-testid=addon-status]')?.textContent ?? ""`);
const waitStatus = (app: App, text: string, ms = 30000) => app.waitFor(`document.querySelector('${ROW} [data-testid=addon-status]')?.textContent === ${JSON.stringify(text)}`, ms);
/** Q352 phase 1 removed the title bar's gear: Preferences is in the Window menu. */
const openPrefs = async (app: App, s: Record<string, string>) => {
  await app.click(".menubar .menu", s["menu.window"]);
  await app.click(".menulist button", s["menu.preferences"]);
  await app.waitFor(`document.querySelector('${ROW}')`);
};
const closePrefs = async (app: App, s: Record<string, string>) => {
  await app.click(".prefsdialog .dlg-buttons button", s["dialog.close"]);
  await app.waitFor(`!document.querySelector(".prefsdialog")`);
};
const openNewTexture = async (app: App, s: Record<string, string>) => {
  await app.click(".menubar .menu", s["menu.resources"]);
  await app.click(".menulist button", s["menu.createTexture"]);
  await app.waitFor(`document.querySelector(".backdrop .dialog")`);
};

let lastPid = 0;
const en = strings("en");
await run(async (app) => {
  await app.waitFor(`document.querySelector(".menubar .menu")`, 30000);
  await openNewTexture(app, en);
  assert(!(await app.eval<boolean>(`!!document.querySelector("[data-testid=texture-prompt]")`)), "no slot UI before an add-on is installed");
  await app.key("Escape");
  await app.waitFor(`!document.querySelector(".backdrop")`);

  await openPrefs(app, en);
  assert((await status(app)) === en["addons.notInstalled"], `listed, not installed: ${await status(app)}`);
  const listed = await app.eval<string>(`document.querySelector('${ROW}').textContent`);
  assert(listed.includes("Fake texture add-on") && listed.includes(en["addons.mcedge"].replace("{version}", "0.0.1")), `name and MCEdge version shown: ${listed}`);
  await app.eval(`document.querySelector('${ROW}').scrollIntoView({ block: "start" })`);
  await app.shot(`${OUT}/list-en-dark.png`);

  // Folder and licence first; the download starts only after the licence is accepted.
  await app.click(`${ROW} button`, en["addons.install"]);
  await app.setValue("[data-testid=addon-folder]", parent);
  await app.waitFor(`document.querySelector('${ROW}').textContent.includes("Test licence text")`);
  const start = `[...document.querySelectorAll('${ROW} .addon-install button')].find((b) => b.textContent === ${JSON.stringify(en["addons.start"])})`;
  assert(await app.eval<boolean>(`${start}.disabled`), "Download and install is off until the licence is accepted");
  await app.waitFor(`document.querySelector('${ROW}').textContent.includes(" MB ")`);
  await app.shot(`${OUT}/licence-en-dark.png`);
  await app.click("[data-testid=addon-accept]");
  assert(!(await app.eval<boolean>(`${start}.disabled`)), "accepting the licence enables the download");
  await app.click(`${ROW} .addon-install button`, en["addons.start"]);

  // Progress, then Cancel keeps the part file; Resume continues it.
  await app.waitFor(`document.querySelector('${ROW} progress')?.value > 0`, 15000);
  await app.shot(`${OUT}/progress-en-dark.png`);
  await app.click(`${ROW} .addon-progress button`, en["addons.cancel"]);
  await app.waitFor(`document.querySelector('${ROW} [data-testid=addon-note]')?.textContent === ${JSON.stringify(en["addons.cancelled"])}`);
  assert(!existsSync(folder), "nothing installed after Cancel");
  await app.click(`${ROW} button`, en["addons.resume"]);
  assert((await app.eval<string>(`document.querySelector("[data-testid=addon-folder]").value`)) === parent, "Resume keeps the chosen folder");
  await app.click("[data-testid=addon-accept]");
  await app.click(`${ROW} .addon-install button`, en["addons.start"]);
  await waitStatus(app, en["addons.installed"].replace("{version}", "1.0.0"));
  assert(fake.requests.some((r) => r.path === "/weights.bin" && /^bytes=[1-9]\d*-$/.test(r.range ?? "")), `resumed with a Range request: ${JSON.stringify(fake.requests)}`);
  assert(existsSync(join(folder, "server.mjs")) && !existsSync(`${folder}.download`), "installed into the chosen folder, staging removed");
  assert((await state(app)).slots.includes("texture.generate"), "the slot exists once installed and healthy");
  await app.shot(`${OUT}/installed-en-dark.png`);
  await closePrefs(app, en);

  // The slot UI: New texture draws from a description; the first call starts the add-on.
  assert(!(await state(app)).addons[0].running, "not started at install: started on first use");
  await openNewTexture(app, en);
  await app.waitFor(`document.querySelector("[data-testid=texture-prompt]")`);
  await app.setField(en["paint.name"], "gen_ruby", ".backdrop .dialog");
  await app.setValue("[data-testid=texture-prompt]", "ruby ore");
  const sizes = await app.eval<string[]>(`[...document.querySelectorAll(".backdrop .dialog select")].find((s) => s.options[0]?.textContent.includes("8"))?.options ? [...[...document.querySelectorAll(".backdrop .dialog select")].find((s) => s.options[0]?.textContent.includes("8")).options].map((o) => o.value) : []`);
  assert(JSON.stringify(sizes) === JSON.stringify(["8", "16", "32", "64"]), `generation sizes 8-64: ${sizes}`);
  await app.shot(`${OUT}/new-texture-en-dark.png`);
  await app.click(".backdrop .dialog .dlg-buttons button[type=submit]");
  await app.waitFor(`!document.querySelector(".backdrop")`, 15000);
  const running = (await state(app)).addons[0].running;
  assert(running?.pid && alive(running.pid), `the first call started the add-on: ${JSON.stringify(running)}`);
  await app.waitFor(`document.body.textContent.includes("gen_ruby")`);

  // Idle stop.
  await app.sleep(4500);
  assert(!(await state(app)).addons[0].running && !alive(running.pid), "stopped after the idle time");

  // Update downloads only the changed file.
  fake.publish("1.1.0");
  await openPrefs(app, en);
  const seen = fake.requests.length;
  await app.click(`${ROW} button`, en["addons.update"].replace("{version}", "1.1.0"));
  await waitStatus(app, en["addons.installed"].replace("{version}", "1.1.0"));
  assert(JSON.stringify(fake.requests.slice(seen).map((r) => r.path)) === JSON.stringify(["/model-1.1.0.txt"]), `only the changed file: ${JSON.stringify(fake.requests.slice(seen))}`);

  // Health: a failure hides the slot, a pass shows it again.
  writeFileSync(join(folder, "broken.flag"), "");
  await app.click(`${ROW} button`, en["addons.check"]);
  await app.waitFor(`document.querySelector('${ROW} [data-testid=addon-status]')?.textContent.startsWith(${JSON.stringify(en["addons.broken"].split("{")[0])})`, 15000);
  assert(!(await state(app)).slots.length, "a failed health check hides the slot");
  await app.shot(`${OUT}/broken-en-dark.png`);
  rmSync(join(folder, "broken.flag"));
  await app.click(`${ROW} button`, en["addons.check"]);
  await waitStatus(app, en["addons.running"], 15000);
  assert((await state(app)).slots.includes("texture.generate"), "a passing check shows the slot again");
  lastPid = (await state(app)).addons[0].running!.pid;
  assert(alive(lastPid), "running before the app quits");
}, { project, userData, width: 1280, height: 800 });
await new Promise((r) => setTimeout(r, 1000));
assert(lastPid && !alive(lastPid), "the add-on process ends when the app quits");
console.log("app quit stopped the add-on process");

const tr = strings("tr");
const appState = join(userData, "app-state.json");
const saved = JSON.parse(readFileSync(appState, "utf8"));
writeFileSync(appState, JSON.stringify({ ...saved, preferences: { ...saved.preferences, language: "tr", theme: "light" } }));
await run(async (app) => {
  await app.waitFor(`document.querySelector(".menubar .menu")`, 30000);
  await openPrefs(app, tr);
  await waitStatus(app, tr["addons.installed"].replace("{version}", "1.1.0"));
  await app.eval(`document.querySelector('${ROW}').scrollIntoView({ block: "start" })`);
  await app.shot(`${OUT}/installed-tr-light.png`);
  await app.click(`${ROW} button`, tr["addons.uninstall"]);
  await app.waitFor(`document.querySelector('${ROW}').textContent.includes(${JSON.stringify(folder)})`);
  await app.shot(`${OUT}/uninstall-tr-light.png`);
  await app.click(`${ROW} button`, tr["addons.uninstallYes"]);
  await waitStatus(app, tr["addons.notInstalled"]);
  assert(!existsSync(folder), "uninstall removes the folder");
  assert(!(await state(app)).slots.length, "and the slot");
  await closePrefs(app, tr);
  await openNewTexture(app, tr);
  assert(!(await app.eval<boolean>(`!!document.querySelector("[data-testid=texture-prompt]")`)), "no slot UI after uninstall");
  await app.key("Escape");
  await openPrefs(app, tr);
  await app.click(`${ROW} button`, tr["addons.install"]);
  await app.setValue("[data-testid=addon-folder]", parent);
  await app.waitFor(`document.querySelector('${ROW}').textContent.includes(" MB")`);
  await app.shot(`${OUT}/licence-tr-light.png`);
}, { project, userData, width: 1280, height: 800 });
await fake.close();
