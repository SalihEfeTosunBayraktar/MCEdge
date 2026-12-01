/**
 * Q360: Build & run > Open test client folder / Open test worlds folder (and the same two entries in the Run split button's menu) show
 * <project>/out/<engine>/run and .../run/saves in the OS file manager through shell.openPath, replaced here by a recorder so no
 * Explorer window opens. A folder the client has not made yet is created first. The IPC takes only the open project and a known
 * engine. English and Turkish, dark and light; screenshots go to design/360/.
 */
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import en from "../../config/ui-strings/en.json" with { type: "json" };
import tr from "../../config/ui-strings/tr.json" with { type: "json" };
import { assert, evidence, exampleProject, launchApp, REPO } from "./cdp.ts";

const OUT = evidence("design/360");
mkdirSync(join(REPO, OUT), { recursive: true });
const electron = `(process.mainModule ? process.mainModule.require : require)("electron")`;

for (const language of ["en", "tr"] as const) {
  const s = language === "en" ? en : tr;
  const project = exampleProject();
  const app = await launchApp({ project, language });
  try {
    await app.waitFor(`!!document.querySelector('[data-testid="top-run"]')`, 15000);
    await app.mainEval(`(() => { const e = ${electron}; globalThis.__paths = []; e.shell.openPath = async (p) => (globalThis.__paths.push(p), ""); })()`);
    const paths = () => app.mainEval<string[]>(`globalThis.__paths`);
    const engineName = await app.eval<string>(`document.querySelector(".enginebtn").textContent.trim()`);
    const engineId = await app.eval<string>(`window.mcedge.listEngines().then((l) => l.find((e) => e.name === ${JSON.stringify(engineName)}).id)`);
    const runDir = join(project, "out", engineId, "run");
    assert(!existsSync(runDir), `${language}: the client has not run yet, there is no run folder`);

    const buildMenu = async () => {
      await app.click(".menu", s["menu.buildRun"]);
      await app.waitFor(`document.querySelector(".menulist")`);
    };
    await buildMenu();
    for (const key of ["menu.openClientFolder", "menu.openWorldsFolder"] as const) {
      assert(await app.eval<boolean>(`[...document.querySelectorAll(".menulist button")].some((b) => b.textContent.includes(${JSON.stringify(s[key])}) && !b.disabled)`), `${language}: Build & run has an enabled "${s[key]}"`);
    }
    await app.shot(`${OUT}/build-menu-${language}-dark.png`);
    if (language === "en") {
      await app.setTheme("light");
      await app.shot(`${OUT}/build-menu-en-light.png`);
      await app.setTheme("dark");
      if (!(await app.eval<boolean>(`!!document.querySelector(".menulist")`))) await buildMenu();
    }
    await app.click(".menulist button", s["menu.openClientFolder"]);
    await app.waitFor(`document.querySelector(".menulist") === null`);
    await app.sleep(300);
    assert((await paths()).length === 1 && resolve((await paths())[0]) === resolve(runDir), `${language}: openPath got the client folder ${runDir} (${JSON.stringify(await paths())})`);
    assert(existsSync(runDir), `${language}: the missing run folder was created`);

    await buildMenu();
    await app.click(".menulist button", s["menu.openWorldsFolder"]);
    await app.waitFor(`document.querySelector(".menulist") === null`);
    await app.sleep(300);
    const saves = join(runDir, "saves");
    assert((await paths()).length === 2 && resolve((await paths())[1]) === resolve(saves) && existsSync(saves), `${language}: openPath got the worlds folder ${saves} (${JSON.stringify(await paths())})`);

    // The same entries in the arrow menu of the Run button.
    await app.click('[data-testid="top-run-more"]');
    await app.shot(`${OUT}/run-menu-${language}-dark.png`);
    await app.click('[data-testid="top-worlds-folder"]');
    await app.sleep(300);
    assert((await paths()).length === 3 && resolve((await paths())[2]) === resolve(saves), `${language}: the Run menu opens the worlds folder (${JSON.stringify(await paths())})`);
    await app.click('[data-testid="top-run-more"]');
    await app.click('[data-testid="top-client-folder"]');
    await app.sleep(300);
    assert((await paths()).length === 4 && resolve((await paths())[3]) === resolve(runDir), `${language}: the Run menu opens the client folder`);

    // Nothing but the open project and a known engine.
    const call = (dir: string, id: string) => app.eval<string>(`window.mcedge.openRunFolder(${JSON.stringify(dir)}, ${JSON.stringify(id)}, "saves").then(() => "ok", (e) => String(e))`);
    assert((await call(join(project, ".."), engineId)).includes("only the open project"), `${language}: another folder is refused`);
    assert((await call(project, "../x")).includes("unknown engine"), `${language}: an unknown engine is refused`);
    assert((await paths()).length === 4, `${language}: refused calls open nothing`);
    console.log(`PASS ${language}`);
  } finally {
    await app.close();
  }
}
