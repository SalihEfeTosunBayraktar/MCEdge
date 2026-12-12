/**
 * Q337: errors from the main process reach the Turkish UI in Turkish. A rename to an id that is taken (UserError with a
 * key and values), a save to a read-only file (a file system error, EPERM) and a new project in a folder that is not
 * empty each show the translated text, without the Electron "Error invoking remote method" prefix or the English text.
 * Hidden window. Screenshots go to design/337/.
 */
import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, REPO, run, type App, evidence } from "./cdp.ts";
import { makeTempDir } from "../test-temp.ts";
import tr from "../../config/ui-strings/tr.json" with { type: "json" };

const OUT = evidence("design/337");
mkdirSync(join(REPO, OUT), { recursive: true });
const project = exampleProject();
const parent = makeTempDir("mcedge-q337-ui-");
const noRaw = (text: string, what: string) => assert(!/invoking remote method|mcedge-error|is already used|read-only or access is denied|not empty/.test(text), `${what}: no raw text (${text})`);

await run(async (app: App) => {
  // 1. Rename to a taken id.
  await app.click(".rtab", tr["section.elements"]);
  await app.eval(`[...document.querySelectorAll(".tile")].find((t) => t.querySelector(".tname")?.textContent === "Ruby Apple").id = "target"`);
  await app.click("#target");
  await app.click("#target", undefined, { button: "right" });
  await app.click(".menulist.ctx button", tr["action.rename"]);
  await app.waitFor(`document.querySelector(".dialog input")`);
  await app.setValue(".dialog input", "ruby");
  await app.waitFor(`document.querySelector("[data-testid=rename-error]")`, 10000);
  const taken = await app.eval<string>(`document.querySelector("[data-testid=rename-error]").textContent`);
  assert(taken === `"ruby" kimliğini item/ruby zaten kullanıyor`, `taken id in Turkish: ${taken}`);
  noRaw(taken, "rename");
  await app.shot(`${OUT}/rename-taken.png`);
  await app.key("Escape");
  await app.waitFor(`!document.querySelector(".dialog")`);

  // 2. Save to a read-only file.
  const modFile = join(project, "mcedge.json");
  await app.click(".rtab", tr["section.settings"]);
  chmodSync(modFile, 0o444);
  await app.setField(tr["settings.name"] ?? "Görünen ad", "Never Saved");
  await app.waitFor(`!!document.querySelector(".savefailed")`, 15000);
  const failed = await app.eval<string>(`document.querySelector(".savefailed").textContent`);
  assert(failed.includes("Kaydedilemedi:") && failed.includes("salt okunur ya da erişim reddedildi"), `save failure in Turkish: ${failed}`);
  noRaw(failed, "save");
  assert(!/EPERM|EACCES/.test(failed), "the error code is not shown");
  await app.shot(`${OUT}/save-readonly.png`);
  chmodSync(modFile, 0o666);

  // 3. New project into a folder that is not empty.
  await app.click(".menu", tr["menu.file"]);
  await app.click(".menulist button", tr["menu.newProject"]);
  await app.waitFor(`!!document.querySelector('[data-testid="new-project"]')`);
  const fill = async () => {
    await app.setValue('[data-testid="new-project"] input[name="name"]', "Gem Works");
    await app.setValue('[data-testid="new-project"] input[name="parent"]', parent);
  };
  await fill();
  await app.click('[data-testid="new-project"] .dlg-buttons button', tr["newProject.create"]);
  await app.waitFor(`document.querySelectorAll(".tile").length >= 1 && !document.querySelector('[data-testid="new-project"]')`, 60_000);
  await app.click(".menu", tr["menu.file"]);
  await app.click(".menulist button", tr["menu.newProject"]);
  await app.waitFor(`!!document.querySelector('[data-testid="new-project"]')`);
  await fill();
  await app.click('[data-testid="new-project"] .dlg-buttons button', tr["newProject.create"]);
  await app.waitFor(`!!document.querySelector('[data-testid="new-project-error"]')`);
  const exists = await app.eval<string>(`document.querySelector('[data-testid="new-project-error"]').textContent`);
  assert(exists.endsWith("zaten var ve boş değil"), `existing folder in Turkish: ${exists}`);
  noRaw(exists, "new project");
  await app.shot(`${OUT}/new-project-exists.png`);
}, { project, language: "tr" });
