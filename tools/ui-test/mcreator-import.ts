/**
 * Q313: File > Import MCreator workspace...: a wrong file is refused with the reason, a workspace shows what came over and what
 * was left out, and Open project opens the new project.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, evidence, exampleProject, run, type App } from "./cdp.ts";
import { makeTempDir } from "../test-temp.ts";

const OUT = evidence("design/313");
const menu = async (app: App, name: string, item: string) => (await app.click(".menu", name), await app.click(".menulist button", item));
const temp = makeTempDir("mcedge-q313-ui-");
mkdirSync(join(temp, "elements"));
const file = join(temp, "gems.mcreator");
writeFileSync(file, JSON.stringify({
  mod_elements: [{ name: "Gem", type: "item", registry_name: "gem" }, { name: "Mob", type: "livingentity", registry_name: "mob" }],
  workspaceSettings: { modid: "gems", modName: "Gems", modElementsPackage: "net.mcreator.gems" },
}));
writeFileSync(join(temp, "elements/Gem.mod.json"), JSON.stringify({ _type: "item", definition: { name: "Gem", texture: "none", rarity: "EPIC" } }));
writeFileSync(join(temp, "other.mcreator"), "{}");

await run(async (app) => {
  await app.waitFor(`document.querySelector(".tile")`);
  await menu(app, "File", "Import MCreator workspace...");
  await app.waitFor(`document.querySelector("[data-testid=import-mcreator]")`);
  await app.setValue("[data-testid=import-mcreator] input[name=file]", join(temp, "other.mcreator"));
  await app.setValue("[data-testid=import-mcreator] input[name=parent]", join(temp, "out"));
  await app.click("[data-testid=import-mcreator] .abtn.primary");
  await app.waitFor(`document.querySelector("[data-testid=import-mcreator-error]")?.textContent.includes("other.mcreator is not an MCreator workspace")`);
  await app.setValue("[data-testid=import-mcreator] input[name=file]", file);
  await app.shot(`${OUT}/after-file.png`);
  await app.click("[data-testid=import-mcreator] .abtn.primary");
  await app.waitFor(`document.querySelector("[data-testid=mcreator-report]")`, 20000);
  const report = await app.eval<string>(`document.querySelector("[data-testid=mcreator-report]").textContent`);
  assert(/Item: 1/.test(report) && /Gem \(item\): .*texture none/.test(report) && /Mob \(livingentity\)/.test(report), report);
  assert(!(await app.eval<boolean>(`!!document.querySelector("[data-testid=import-mcreator-error]")`)), "the earlier error is gone");
  await app.shot(`${OUT}/after-report.png`);
  assert(existsSync(join(temp, "out/gems/mcedge.json")), "the project folder");
  await app.click("[data-testid=import-mcreator] .abtn.primary");
  await app.waitFor(`!document.querySelector("[data-testid=import-mcreator]")`, 20000);
  await app.waitFor(`[...document.querySelectorAll(".tile")].length === 1 && document.querySelector(".tile").textContent.includes("Gem")`, 20000);
}, { project: exampleProject() });
