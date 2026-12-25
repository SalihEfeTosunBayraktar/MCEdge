/**
 * Q352 phase 7 (UI concept A, docs/plans/2026-11-27-ui-concept-a.md): the remaining screens.
 * Resources, Tags, Variables, Localization, Version control and Settings start with the find bar (40 px at y=34, Q357:
 * the context bar above it is gone in a section view): the section's main action is at its left, then the section name
 * as the crumb, then the search; there is no plain section name column. Tags, Variables, Resources and the Settings lists have no inspector column: their details are a drawer
 * that opens from a Details button (and when a new row needs editing) and closes with Escape.
 * Accent: table headers are neutral, active tabs keep the accent.
 * Screenshots go to design/352/phase7/ (UPDATE_EVIDENCE=1) or .ui-out/.
 *   node tools/ui-test/layout-a-views.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "../test-temp.ts";
import { assert, evidence, exampleProject, launchApp, REPO } from "./cdp.ts";

const OUT = "design/352/phase7";
let failed = false;
const fail = (tag: string, e: unknown) => ((failed = true), console.error(`FAIL ${tag}: ${(e as Error).message}`));

interface Frame { ctxbar: boolean; ctxY: number; ctxH: number; findY: number; section: string; lead: string; fsection: boolean; column: boolean; overflow: number; drawer: boolean }
const FRAME = `(() => {
  // Q357: the find bar is the first row and holds what the context bar held (main action, section crumb).
  const bar = document.querySelector(".content .findbar"), find = bar;
  const lead = bar.querySelector(".ctxlead .abtn.primary");
  return { ctxbar: !!document.querySelector(".content > .ctxbar"), ctxY: Math.round(bar.getBoundingClientRect().y), ctxH: Math.round(bar.getBoundingClientRect().height), findY: Math.round(find.getBoundingClientRect().y),
    section: bar.querySelector("[data-crumb=section]").textContent.trim(), lead: lead ? lead.textContent.trim() : "", fsection: !!find.querySelector(".fsection"),
    column: !!document.querySelector(".content .dk-insp, .content .dk-strip, .content .view > .split > .panel"),
    overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth) + Math.max(0, bar.scrollWidth - bar.clientWidth) + Math.max(0, find.scrollWidth - find.clientWidth),
    drawer: !!document.querySelector(".griddrawer") };
})()`;

for (const lang of ["en", "tr"] as const) {
  const s = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
  for (const theme of ["dark", "light"] as const) {
    const tag = `${lang}-${theme}`;
    const app = await launchApp({ project: exampleProject(), userData: makeTempDir("mcedge-ui-data-"), language: lang, theme, width: 1280, height: 720 });
    const go = async (section: string) => {
      await app.eval(`document.querySelector('.rail .rtab[data-section="${section}"]').click()`);
      await app.waitFor(`document.querySelector(".content .findbar")`, 15000);
      await app.sleep(500);
    };
    const check = async (name: string, lead: string | undefined) => {
      const f = await app.eval<Frame>(FRAME);
      assert(!f.ctxbar && f.ctxY === 34 && f.ctxH === 40, `${tag} ${name}: no context bar, the find bar is 40 px at y=34: ${JSON.stringify(f)}`);
      assert(!f.fsection && !f.column && f.overflow === 0, `${tag} ${name}: no section name in the find bar, no inspector column, no overflow: ${JSON.stringify(f)}`);
      assert(f.lead === (lead ?? ""), `${tag} ${name}: the main action is at the left of the bar ("${lead ?? ""}"): ${JSON.stringify(f)}`);
      assert(!f.drawer, `${tag} ${name}: the drawer starts closed`);
      return f;
    };
    try {
      await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);

      // Tags: New tag in the bar; a new tag opens its form in the drawer, and Escape closes it.
      await go("tags");
      const f = await check("tags", s["tags.add"]);
      assert(f.section === s["section.tags"], `${tag}: section crumb`);
      await app.shot(evidence(`${OUT}/tags-${tag}.png`));
      await app.click(".ctxlead .abtn.primary");
      await app.waitFor(`document.querySelector(".griddrawer input")`);
      assert(await app.eval<boolean>(`[...document.querySelectorAll(".findbar .abtn")].find((b) => b.textContent.trim() === ${JSON.stringify(s["dock.details"])})?.getAttribute("aria-pressed") === "true"`),
        `${tag}: Details shows as pressed while the drawer is open`);
      await app.shot(evidence(`${OUT}/tags-drawer-${tag}.png`));
      await app.key("Escape");
      await app.waitFor(`!document.querySelector(".griddrawer")`);
      assert(await app.eval<boolean>(`document.activeElement === document.querySelector(".ctxlead .abtn.primary")`), `${tag}: Escape returns the focus to the button that opened the drawer`);

      // Variables.
      await go("variables");
      await check("variables", s["variables.add"]);
      await app.shot(evidence(`${OUT}/variables-${tag}.png`));
      await app.click(".ctxlead .abtn.primary");
      await app.waitFor(`document.querySelector(".griddrawer input")`);
      await app.shot(evidence(`${OUT}/variables-drawer-${tag}.png`));
      await app.click(".griddrawer header .abtn");
      await app.waitFor(`!document.querySelector(".griddrawer")`);

      // Localization.
      await go("localization");
      await check("localization", s["localization.addKey"]);
      await app.shot(evidence(`${OUT}/localization-${tag}.png`));

      // Resources: Create texture in the bar, the drawer from Details; the other tabs have their Import in the bar.
      await go("resources");
      await check("resources", s["resources.create"]);
      await app.shot(evidence(`${OUT}/resources-${tag}.png`));
      await app.click(".findbar .abtn", s["dock.details"]);
      await app.waitFor(`document.querySelector(".griddrawer")`);
      await app.shot(evidence(`${OUT}/resources-drawer-${tag}.png`));
      await app.key("Escape");
      await app.waitFor(`!document.querySelector(".griddrawer")`);
      assert(await app.eval<boolean>(`document.activeElement?.textContent.trim() === ${JSON.stringify(s["dock.details"])}`), `${tag}: Escape returns the focus to Details`);
      const tabs = await app.eval<number>(`document.querySelectorAll(".view [role=tablist] [role=tab]").length`);
      for (let k = 1; k < tabs; k++) {
        await app.eval(`document.querySelectorAll(".view [role=tablist] [role=tab]")[${k}].click()`);
        await app.sleep(250);
        const m = await app.eval<Frame>(FRAME);
        assert(!m.ctxbar && m.findY === 34 && m.lead !== "" && !m.fsection && !m.column, `${tag} resources tab ${k + 1}: ${JSON.stringify(m)}`);
      }

      // Version control (not a repository: the empty state, no main action in the bar) and Settings (Change id and package).
      await go("git");
      await check("git", undefined);
      await app.shot(evidence(`${OUT}/git-${tag}.png`));
      await go("settings");
      await check("settings", s["settings.identity.change"]);
      await app.shot(evidence(`${OUT}/settings-${tag}.png`));
      assert(await app.eval<number>(`document.querySelectorAll(".view [role=tablist] [role=tab]").length`) === 4, `${tag}: settings tabs (mod, dependencies, integrations, add-ons: Q454)`);
      await app.eval(`document.querySelectorAll(".view [role=tablist] [role=tab]")[1].click()`);
      await app.sleep(400);
      const dep = await app.eval<Frame>(FRAME);
      assert(dep.lead === s["settings.dep.add"] && !dep.ctxbar && dep.findY === 34 && !dep.column, `${tag} dependencies: ${JSON.stringify(dep)}`);
      await app.shot(evidence(`${OUT}/dependencies-${tag}.png`));
      await app.click(".ctxlead .abtn.primary");
      await app.waitFor(`document.querySelector(".griddrawer input")`);
      await app.shot(evidence(`${OUT}/dependencies-drawer-${tag}.png`));
      await app.key("Escape");
      await app.waitFor(`!document.querySelector(".griddrawer")`);

      // Accent: the table header is neutral (the plank colour), not the accent.
      await go("tags");
      const colours = await app.eval<{ th: string; accent: string; plank: string }>(`(() => {
        const probe = (v) => { const e = document.createElement("span"); e.style.color = "var(" + v + ")"; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; };
        return { th: getComputedStyle(document.querySelector(".grid th")).backgroundColor, accent: probe("--accent"), plank: probe("--plank-2") };
      })()`);
      assert(colours.th !== colours.accent && colours.th === colours.plank, `${tag}: table headers are neutral: ${JSON.stringify(colours)}`);
      console.log(`PASS ${tag}`);
    } catch (e) {
      fail(tag, e);
      await app.shot(evidence(`${OUT}/fail-${tag}.png`)).catch(() => undefined);
    } finally {
      await app.close();
    }
  }
}
if (failed) process.exit(1);
console.log("PASS layout-a-views");
