/**
 * Q296: the main process writes how it ends to <userData>/logs/main.log. Hidden run: an unhandled rejection in the
 * main process, a crashed renderer and a normal quit each leave their line; a second start appends to the same file.
 *   node tools/ui-test/exit-log.ts
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, launchApp } from "./cdp.ts";
import { makeTempDir } from "../test-temp.ts";

const userData = makeTempDir("mcedge-exit-log-");
const log = join(userData, "logs", "main.log");
const electron = `(process.mainModule ? process.mainModule.require : require)("electron")`;
const read = () => (existsSync(log) ? readFileSync(log, "utf8") : "");
const waitForLine = async (pattern: RegExp, what: string) => {
  for (let i = 0; i < 50 && !pattern.test(read()); i++) await new Promise((resolve) => setTimeout(resolve, 200));
  assert(pattern.test(read()), `${what} is logged`);
};

const app = await launchApp({ project: exampleProject(), userData });
await app.waitFor("document.body.innerText.length > 0");
await waitForLine(/ start version=\S+ packaged=false electron=\S+/, "start");

await app.mainEval(`(() => { Promise.reject(new Error("q296 forced rejection")); return 1; })()`);
await waitForLine(/ unhandled-rejection Error: q296 forced rejection/, "an unhandled rejection");

await app.mainEval(`(() => { ${electron}.BrowserWindow.getAllWindows()[0].webContents.forcefullyCrashRenderer(); return 1; })()`);
await waitForLine(/ renderer-gone reason=(crashed|killed) exitCode=-?\d+ url=\S+/, "the crashed renderer");

await app.mainEval(`(() => { setTimeout(() => ${electron}.app.quit(), 100); return 1; })()`);
await waitForLine(/ exit code=0/, "the quit");
// app.quit() closes the windows itself, so Electron sends no window-all-closed here.
for (const event of ["window-closed", "before-quit", "quit exitCode=0"]) assert(read().includes(` ${event}`), `${event} is logged`);
await app.close();

const second = await launchApp({ project: exampleProject(), userData });
await waitForLine(/ start [^\n]*[\s\S]* exit code=0[\s\S]* start /, "a second start appended after the first exit");
await second.close();
console.log(read().trim().split("\n").map((line) => line.slice(0, 160)).join("\n"));
console.log("PASS exit-log");
