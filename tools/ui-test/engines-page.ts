/**
 * Build & run > Engines: a fresh install shows one active engine; New project offers only active engines; a project made for an
 * inactive engine offers to activate it (its data stays as it is) and "Not now" is remembered; Activate, Deactivate and
 * Remove change the table, and Remove deletes the engine's own files only. The toolchains folder is temporary and the download
 * is a stand-in, so nothing is fetched. Args: language (en|tr), theme (dark|light).
 * Screenshots go to design/engines/.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, evidence, exampleProject, REPO, run, type App } from "./cdp.ts";
import { listEngines } from "../../src/engines/registry.ts";
import { makeTempDir } from "../test-temp.ts";

const lang = (process.argv[2] ?? "en") as "en" | "tr";
const theme = (process.argv[3] ?? "dark") as "dark" | "light";
const s = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
const base = makeTempDir("mcedge-engines-ui-");
const toolchains = join(base, "toolchains");
// Empty: the app reads the state file, as for a user.
Object.assign(process.env, { MCEDGE_ACTIVE_ENGINES: "", MCEDGE_TOOLCHAINS: toolchains, GRADLE_USER_HOME: join(base, "user-gradle") });
const fill = (name: string) => (mkdirSync(join(toolchains, name), { recursive: true }), writeFileSync(join(toolchains, name, "file"), Buffer.alloc(3_000_000)));

const project = exampleProject();
const file = join(project, "mcedge.json");
const mod = JSON.parse(readFileSync(file, "utf8"));
mod.mod.engines = ["forge-1.16.5"];
writeFileSync(file, `${JSON.stringify(mod, null, 2)}\n`);
// Opened as a recent project it would count as used before the update, so the state is written first: a fresh install.
mkdirSync(toolchains, { recursive: true });
writeFileSync(join(toolchains, "engines.json"), JSON.stringify({ version: 1, engines: { "neoforge-26.3": { active: true, gradleHome: "own" } } }));

/** Downloads nothing: marks the engine active, as the real handler does first. */
const fakeDownload = (app: App) => app.mainEval(`(() => {
  const { ipcMain } = (process.mainModule ? process.mainModule.require : require)("electron");
  const fs = process.getBuiltinModule("fs");
  ipcMain.removeHandler("engines:download");
  ipcMain.handle("engines:download", (event, id) => {
    event.sender.send("engines:progress", { engineId: id, step: "toolchain", name: "JDK 8", mb: 42 });
    const path = ${JSON.stringify(join(toolchains, "engines.json"))};
    const state = JSON.parse(fs.readFileSync(path, "utf8"));
    state.engines[id] = { ...(state.engines[id] ?? { gradleHome: "own", prepared: true }), active: true };
    fs.writeFileSync(path, JSON.stringify(state));
  });
})()`);
const stateText = (app: App, id: string) => app.eval<string>(`document.querySelector('[data-testid="engine-state-${id}"]')?.textContent ?? ""`);
const waitState = (app: App, id: string, key: string) => app.waitFor(`document.querySelector('[data-testid="engine-state-${id}"]')?.textContent === ${JSON.stringify(s[key])}`);
/** Opens an engine's page from the list, or from another engine's page. */
const choose = async (app: App, id: string) => {
  if (await app.eval<boolean>(`!!document.querySelector('[data-testid="engine-page"]')`)) await action(app, "engines.all");
  await app.click(`[data-testid="engine-state-${id}"]`);
  await app.waitFor(`!!document.querySelector('[data-testid="engine-page"]')`);
};
const logos = (app: App, count: number) => app.waitFor(`document.querySelectorAll('[data-testid="engines-dialog"] .listlogo[data-state="image"] img').length === ${count} && [...document.querySelectorAll('.listlogo img')].every((i) => i.complete && i.naturalWidth === 128)`);
/** No text of the list is cut off: neither in its cells nor in the two lines beside a logo. */
const nothingCut = async (app: App, when: string) => {
  const cut = await app.eval<string[]>(`[...document.querySelectorAll('[data-testid="engines-dialog"] .grid :is(th, td, .listname b, .listname small)')].filter((c) => c.scrollWidth > c.clientWidth).map((c) => c.textContent)`);
  assert(cut.length === 0, `${when}: cut off in the list: ${cut.join(" | ")}`);
};
const action = (app: App, key: string) => app.click('[data-testid="engine-details"] .abtn', s[key]);

await run(async (app) => {
  await app.waitFor(`!!document.querySelector('[data-testid="engine-offer"]')`);
  await fakeDownload(app);
  assert((await app.eval<string>(`document.querySelector(".enginebtn").textContent.trim()`)) === s["engines.title"], "no engine is selected while the project's engine is inactive");
  await app.shot(evidence(`design/engines/offer-${lang}-${theme}.png`));

  // Accept: the Engines dialog opens and activates it.
  await app.click(".dialog .abtn.primary", s["engines.activate"]);
  await app.waitFor(`!!document.querySelector('[data-testid="engines-dialog"]')`);
  for (const name of ["jdk8u504-b01", "gradle-7.6.4"]) fill(name);
  await app.waitFor(`document.querySelector('[data-testid="engine-state-forge-1.16.5"]')?.textContent.startsWith(${JSON.stringify(s["engines.state.active"])})`);
  await action(app, "engines.all");
  await logos(app, listEngines().length);
  assert(await stateText(app, "neoforge-1.21.5") === s["engines.state.inactive"], "other engines stay inactive");
  assert(readFileSync(file, "utf8").includes('"forge-1.16.5"'), "the project keeps its engine");
  await app.click(".dialog.enginesdlg > .dlg-buttons .abtn", s["dialog.close"]);
  await app.waitFor(`document.querySelector(".enginebtn").textContent.trim() === "Forge 1.16.5"`);

  // New project offers the two active engines only.
  await app.click(".menu", s["menu.file"]);
  await app.click(".menulist button", s["menu.newProject"]);
  await app.waitFor(`!!document.querySelector('[data-testid="new-project"]')`);
  const offered = await app.eval<string[]>(`[...document.querySelectorAll('[data-testid="new-project"] input[name="engine"]')].map((i) => i.value)`);
  assert(offered.join() === "forge-1.16.5,neoforge-26.3", `New project offers the active engines (${offered})`);
  await app.key("Escape");

  // From the engine menu: deactivate, then remove.
  await app.click(".enginebtn");
  await app.click('[data-testid="engine-manage"]');
  await waitState(app, "forge-1.16.5", "engines.state.active");
  await logos(app, listEngines().length);
  await nothingCut(app, "overview");
  await app.shot(evidence(`design/engines/dialog-${lang}-${theme}.png`));
  await choose(app, "forge-1.16.5");
  await logos(app, 1);
  assert(await app.eval<boolean>(`document.querySelector(".enginesdlg").contains(document.activeElement)`), "the dialog keeps the focus, so Escape closes it");
  const page = await app.eval<string>(`document.querySelector('[data-testid="engine-page"]').textContent`);
  assert(["MCEdge", "Minecraft Forge 36.2.39", "LGPL-2.1", "minecraftforge.net", "1.16.5", s["listing.withMcedge"]].every((text) => page.includes(text)), `the page names the engine's author and credits the loader (${page})`);
  await app.shot(evidence(`design/engines/page-${lang}-${theme}.png`));

  // An engine that is not downloaded says how much it is; a running download shows its step and can be cancelled.
  await choose(app, "neoforge-1.21.1");
  const before = await app.eval<string>(`document.querySelector('[data-testid="engine-page"]').textContent`);
  assert(before.includes(s["engines.toDownload"]) && !before.includes(s["engines.sizeUnknown"]), `the size is shown before the download (${before})`);
  await app.shot(evidence(`design/engines/not-downloaded-${lang}-${theme}.png`));
  await app.mainEval(`(() => {
    const { ipcMain } = (process.mainModule ? process.mainModule.require : require)("electron");
    let stop;
    ipcMain.removeHandler("engines:download");
    ipcMain.removeHandler("engines:cancelDownload");
    ipcMain.handle("engines:download", (event, id) => new Promise((done) => { stop = done; event.sender.send("engines:progress", { engineId: id, step: "files", done: 1200, total: 3890 }); }));
    ipcMain.handle("engines:cancelDownload", () => stop());
  })()`);
  await action(app, "engines.download");
  await app.waitFor(`document.querySelector('[data-testid="engine-state-neoforge-1.21.1"]')?.textContent === ${JSON.stringify(s["engines.state.filesOf"].replace("{done}", "1200").replace("{total}", "3890"))}`);
  await app.shot(evidence(`design/engines/downloading-${lang}-${theme}.png`));
  await action(app, "engines.all");
  await logos(app, listEngines().length);
  await nothingCut(app, "download in progress");
  await app.shot(evidence(`design/engines/downloading-list-${lang}-${theme}.png`));
  await choose(app, "neoforge-1.21.1");
  await action(app, "engines.cancel");
  await waitState(app, "neoforge-1.21.1", "engines.state.inactive");
  await choose(app, "forge-1.16.5");
  await action(app, "engines.deactivate");
  await waitState(app, "forge-1.16.5", "engines.state.inactive");
  assert(existsSync(join(toolchains, "jdk8u504-b01")), "deactivating keeps the files");
  await action(app, "engines.remove");
  await app.waitFor(`!!document.querySelector(".dialog .abtn.danger")`);
  await app.shot(evidence(`design/engines/remove-${lang}-${theme}.png`));
  await app.click(".dialog .abtn.danger", s["engines.remove"]);
  await app.waitFor(`!document.querySelector('[data-testid="engine-details"] .abtn') || ![...document.querySelectorAll('[data-testid="engine-details"] .abtn')].some((b) => b.textContent.trim() === ${JSON.stringify(s["engines.remove"])})`, 15000);
  assert(!existsSync(join(toolchains, "jdk8u504-b01")) && !existsSync(join(toolchains, "gradle-7.6.4")), "remove deletes the engine's files");

  // The only active engine cannot be turned off; the reason is shown.
  await choose(app, "neoforge-26.3");
  await action(app, "engines.deactivate");
  await app.waitFor(`!!document.querySelector('[data-testid="listing-error"]')`);
  const error = await app.eval<string>(`document.querySelector('[data-testid="listing-error"]').textContent`);
  assert(error === s["error.engine.last"].replace("{engine}", "neoforge-26.3"), `the reason is in the UI language (${error})`);
  await app.click(".dialog.enginesdlg > .dlg-buttons .abtn", s["dialog.close"]);

  // The project's engine is inactive again: offered, and "Not now" is kept.
  await app.waitFor(`!!document.querySelector('[data-testid="engine-offer"]')`);
  await app.click(".dialog .abtn", s["engines.offerLater"]);
  await app.waitFor(`!document.querySelector('[data-testid="engine-offer"]')`);
  assert(JSON.parse(readFileSync(file, "utf8")).mod.engines.join() === "forge-1.16.5", "the project is unchanged");
  console.log(`${lang} ${theme}: engines page`);
}, { project, language: lang, theme });
