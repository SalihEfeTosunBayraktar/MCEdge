/**
 * Q350: in Mod elements the + New button sits at the left, and its popup opens right under it. Since Q357 it is the
 * first control of the find bar (before the section crumb and the path), as it was of the context bar since Q352 phase 3. Args: language (en|tr), theme. Screenshots go to design/350/.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, exampleProject, REPO, run, evidence } from "./cdp.ts";

const lang = (process.argv[2] ?? "en") as "en" | "tr";
const theme = (process.argv[3] ?? "dark") as "dark" | "light";
const s = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;

await run(async (app) => {
  await app.setTheme(theme);
  await app.waitFor(`document.querySelectorAll(".tile").length > 0`, 60_000);
  const geo = await app.eval<{ btn: number; path: number; meta: number; bar: number; inFind: boolean } | null>(`(() => {
    const bar = document.querySelector(".content .findbar");
    const btn = [...bar.querySelectorAll(".ctxlead .abtn")].find((b) => b.textContent.trim() === ${JSON.stringify(s["action.new"])});
    if (!btn) return null;
    const x = (e) => e.getBoundingClientRect().left;
    return { btn: x(btn), path: x(bar.querySelector("nav")), meta: x(bar.querySelector(".fmeta")), bar: x(bar), inFind: [...bar.querySelectorAll(".abtn")].filter((b) => b.textContent.trim() === ${JSON.stringify(s["action.new"])}).length !== 1 };
  })()`);
  assert(geo, "New button starts the find bar");
  assert(geo.btn < geo.path && geo.btn < geo.meta && !geo.inFind, `New (${geo.btn}) is left of the path (${geo.path}) and the count (${geo.meta}), and the bar has one New`);
  await app.click(".ctxlead .abtn", s["action.new"]);
  await app.waitFor(`!!document.querySelector(".addpop")`);
  const under = await app.eval<boolean>(`(() => {
    const b = [...document.querySelectorAll(".ctxlead .abtn")].find((e) => e.textContent.trim() === ${JSON.stringify(s["action.new"])}).getBoundingClientRect();
    const p = document.querySelector(".addpop").getBoundingClientRect();
    return Math.abs(p.left - b.left) <= 1 && p.top >= b.bottom && p.left < innerWidth / 4;
  })()`);
  assert(under, "the popup opens under the New button, at its left edge");
  await app.shot(evidence(`design/350/new-left-${lang}-${theme}.png`));
  console.log("PASS new-button-left");
}, { project: exampleProject(), language: lang, theme });
