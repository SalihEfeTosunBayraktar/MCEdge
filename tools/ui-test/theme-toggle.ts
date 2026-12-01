/**
 * KUYRUK #68, Q352: the title bar has no theme button any more; Window > "Switch light / dark" switches the theme and
 * Preferences keeps the choice. Screenshots go to design/theme-toggle/.
 */
import { assert, exampleProject, run, evidence } from "./cdp.ts";

const OUT = evidence("design/theme-toggle");
const theme = `document.documentElement.dataset.theme`;

await run(async (app) => {
  await app.waitFor(`document.querySelectorAll(".menubar .menu").length > 5`);
  assert(await app.eval<boolean>(`!document.querySelector(".themebtn, .prefsbtn")`), "no theme or gear button in the title bar");
  assert(await app.eval<string>(theme) === "dark", "starts dark");
  await app.shot(`${OUT}/dark.png`);
  await app.eval(`document.querySelectorAll(".menubar .menus .menu")[5].click()`);
  const items = await app.eval<string[]>(`[...document.querySelectorAll(".menulist [role=menuitem]")].map((b) => b.textContent)`);
  assert(items.some((l) => l.startsWith("Switch light / dark")), `Window menu has the theme switch: ${items.join(" | ")}`);
  await app.key("Escape");
  await app.setTheme("light");
  assert(await app.eval<string>(theme) === "light", "switches to light");
  await app.shot(`${OUT}/light.png`);
  await app.setTheme("dark");
  assert(await app.eval<string>(theme) === "dark", "and back to dark");
}, { project: exampleProject() });
