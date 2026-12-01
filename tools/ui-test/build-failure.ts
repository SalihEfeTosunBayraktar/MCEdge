/**
 * Q321: a build, export or run that fails before or inside generation ends its task: the engine gets its done event, the
 * error shows in the build panel (en and tr), and Build and Run are enabled again. Before, a throw in the toolchain step,
 * the dependency step or the generation never sent done, so the buttons stayed disabled until a restart; the app also
 * skipped the validation the CLI runs.
 * The app window is hidden and no Gradle starts: every failure happens before it. The toolchains folder is a fake one
 * (empty folders with the right names) or a file, so nothing is downloaded.
 * Kinds: missing texture (validation stops the build, Problems in the panel); warnings only (the build goes on, here to a
 * failing generation); invalid toolchain path; dependency step (the mods cache folder cannot be made); generation (out/<engine>
 * is a file). Build, then Export and Run for the first kind.
 * Needs `npm run build:app`.
 *   node tools/ui-test/build-failure.ts
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "../test-temp.ts";
import { assert, exampleProject, REPO, run, type App } from "./cdp.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; the test must not start anything heavy");

const strings = (language: string) => JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${language}.json`), "utf8")) as Record<string, string>;
const engineIds = readdirSync(join(REPO, "engines"), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);

/** A toolchains folder whose names satisfy every check, so the toolchain step passes without a download. */
function fakeToolchains(): string {
  const dir = makeTempDir("mcedge-fake-toolchains-");
  for (const name of ["gradle-7.6.4", "gradle-9.8.2", "jdk8-fake", "jdk-21-fake", "jdk-25-fake"]) mkdirSync(join(dir, name));
  return dir;
}

type Kind = "texture" | "toolchain" | "dependency" | "generation";
function project(kind: Kind): string {
  const dir = exampleProject();
  const edit = (file: string, change: (json: any) => void) => {
    const path = join(dir, file);
    const json = JSON.parse(readFileSync(path, "utf8"));
    change(json);
    writeFileSync(path, JSON.stringify(json, null, 2));
  };
  if (kind === "texture") edit("elements/items/ruby.json", (item) => (item.texture = "textures/missing_tex.png"));
  if (kind === "dependency") {
    edit("mcedge.json", (info) => (info.mod.dependencies = [{ modId: "brokenmod", version: "*", required: true, side: "both", source: { maven: "bad coordinates" } }]));
  }
  if (kind === "generation") for (const id of engineIds) { mkdirSync(join(dir, "out"), { recursive: true }); writeFileSync(join(dir, "out", id), "not a folder"); }
  return dir;
}

const literal = (text: string) => new RegExp(text.replaceAll(/[.*+?^${}()|[\]\\]/g, (c) => `\\${c}`));
/** Build is an entry of the Run button's arrow menu (Q352): the menu is opened to read it, then closed. */
const readMenu = async (app: App) => {
  await app.eval(`document.querySelector("[data-testid=top-run-more]").click()`);
  await app.waitFor(`document.querySelector("[data-testid=top-build]")`);
  const state = await app.eval<{ build: boolean; run: boolean }>(
    `({ build: !document.querySelector("[data-testid=top-build]").disabled, run: !document.querySelector("[data-testid=top-run]").disabled })`);
  await app.eval(`document.querySelector("[data-testid=top-run-more]").click()`);
  await app.waitFor(`!document.querySelector(".runsplit .menulist")`);
  return state;
};
const buttons = readMenu;
const waitBuildReady = async (app: App, ms: number) => {
  for (let i = 0; i < ms / 250; i++) {
    if ((await readMenu(app)).build) return;
    await app.sleep(250);
  }
  throw new Error("Build did not become enabled");
};
const panelLog = (app: App) => app.eval<string>(`document.querySelector(".build-view .log")?.textContent ?? ""`);

async function openPanel(app: App, language: string) {
  const t = strings(language);
  await app.waitFor(`document.querySelector(".tile, .rail")`, 60000);
  await app.click(".menu", t["menu.window"]);
  await app.click(".menulist button", t["panel.build"]);
}

async function expectFailure(app: App, language: string, kind: Kind, expected: RegExp[]) {
  const t = strings(language);
  assert((await buttons(app)).build, `${kind}: Build is enabled before`);
  await app.click("[data-testid=top-run-more]");
  await app.click("[data-testid=top-build]");
  await app.waitFor(`document.querySelector(".build-view .engines .led")`, 15000);
  // The engine leaves "running"; before the fix it stayed there for ever.
  await app.waitFor(`!document.querySelector(".build-view .engines .led.run, .build-view .engines .led.running, .build-view .engines .led.wait")`, 20000);
  await waitBuildReady(app, 20000);
  const state = await buttons(app);
  assert(state.build && state.run, `${language}/${kind}: Build and Run are enabled again: ${JSON.stringify(state)}`);
  const log = await panelLog(app);
  for (const pattern of expected) assert(pattern.test(log), `${language}/${kind}: the panel shows ${pattern}: ${log.slice(0, 600)}`);
  assert(!log.includes("[mcedge] downloading"), `${kind}: nothing was downloaded`);
  void t;
}

const real = process.env.MCEDGE_TOOLCHAINS;
try {
  for (const language of ["en", "tr"]) {
    const t = strings(language);
    // Missing texture: validation stops the build and lists the Problems.
    process.env.MCEDGE_TOOLCHAINS = fakeToolchains();
    const dir = project("texture");
    await run(async (app) => {
      await openPanel(app, language);
      await expectFailure(app, language, "texture", [literal(t["build.invalidProject"]), /item\/ruby.*file not found/]);
      // Run ends its task the same way (the first client validates like Build).
      await app.click("[data-testid=top-run]");
      await app.waitFor(`!document.querySelector("[data-testid=top-run]").disabled && !document.querySelector(".build-view .engines .led.run, .build-view .engines .led.running, .build-view .engines .led.wait")`, 20000);
      await waitBuildReady(app, 20000);
      assert(literal(t["build.invalidProject"]).test(await panelLog(app)), `${language}: Run shows the Problems`);
      // Export: the batch returns a failed result and the engine ends.
      const exported = await app.eval<{ ok: boolean }[]>(`window.mcedge.exportJars(${JSON.stringify(dir)}, [document.querySelector(".build-view .eng").textContent], ${JSON.stringify(makeTempDir("mcedge-export-"))}, "{modid}-{loader}-{mc}.jar")`);
      assert(exported.length === 1 && !exported[0].ok, `${language}: a failed export returns its result`);
      await waitBuildReady(app, 10000);
      assert((await buttons(app)).build, `${language}: Build is enabled after the export failed`);
      await app.shot(`tools/ui-test/build-failure-${language}.png`);
    }, { project: dir, language });

    // A toolchain folder that is a file: the toolchain step throws.
    const bad = join(makeTempDir("mcedge-bad-toolchains-"), "toolchains-file");
    writeFileSync(bad, "not a folder");
    process.env.MCEDGE_TOOLCHAINS = bad;
    await run(async (app) => {
      await openPanel(app, language);
      await expectFailure(app, language, "toolchain", [literal(t["build.error"])]);
    }, { project: project("toolchain"), language });

    // The dependency step throws (the mods cache folder is a file).
    const deps = fakeToolchains();
    writeFileSync(join(deps, "mods"), "not a folder");
    process.env.MCEDGE_TOOLCHAINS = deps;
    await run(async (app) => {
      await openPanel(app, language);
      await expectFailure(app, language, "dependency", [literal(t["build.error"])]);
    }, { project: project("dependency"), language });

    // Generation throws (out/<engine> is a file); the project is valid, so the build got that far.
    process.env.MCEDGE_TOOLCHAINS = fakeToolchains();
    await run(async (app) => {
      await openPanel(app, language);
      await expectFailure(app, language, "generation", [literal(t["build.error"])]);
    }, { project: project("generation"), language });
    console.log(`ok  ${language}: every failure kind ends the task, buttons enabled, error in the panel`);
  }
} finally {
  if (real === undefined) delete process.env.MCEDGE_TOOLCHAINS;
  else process.env.MCEDGE_TOOLCHAINS = real;
}
