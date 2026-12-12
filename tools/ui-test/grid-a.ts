/**
 * Q352 phase 3 (UI concept A, docs/plans/2026-11-27-ui-concept-a.md): the element grid.
 * - + New and the folder path sit in the context bar (left); the find bar holds the search, the View popover and the count.
 * - The View popover holds Filter, Sort, View and Unused; active filters show as chips and a chip removes its filter.
 * - The selection bar floats over the list and exists only with a selection (Edit, Duplicate, Move, Details, Delete).
 * - New folder lives in the + New popup; the inspector is a drawer opened from the selection bar (Details, Used by, Problems).
 * - Tile type labels are neutral (not the accent colour).
 * - Nothing overflows at 1280x720 at 100 % and 150 % text, in en/tr and dark/light.
 * Screenshots go to design/352/phase3/ (UPDATE_EVIDENCE=1) or .ui-out/.
 *   node tools/ui-test/grid-a.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempDir } from "../test-temp.ts";
import { assert, evidence, exampleProject, launchApp, REPO, type App } from "./cdp.ts";

const OUT = "design/352/phase3";
const overflow = (app: App) => app.eval<number>(`Math.max(0, document.documentElement.scrollWidth - innerWidth)
  + Math.max(0, document.querySelector(".findbar").scrollWidth - document.querySelector(".findbar").clientWidth)`);

let failed = false;
const fail = (tag: string, e: unknown) => ((failed = true), console.error(`FAIL ${tag}: ${(e as Error).message}`));

for (const lang of ["en", "tr"] as const) {
  const s = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
  for (const theme of ["dark", "light"] as const) {
    const tag = `${lang}-${theme}`;
    const project = exampleProject();
    writeFileSync(join(project, "folders.json"), JSON.stringify({ folders: ["Box"], placement: {} }, null, 2));
    const app = await launchApp({ project, userData: makeTempDir("mcedge-ui-data-"), language: lang, theme, width: 1280, height: 720 });
    try {
      await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);

      // Frame (Q357): no context bar; the find bar at y=34 starts with + New, then the section crumb and the path, then the search; no inspector, no path strip.
      const frame = await app.eval<{ ctxY: number; findY: number; h: number; newLeft: number; navLeft: number; newText: string; trail: string; section: string; fsection: boolean;
        inspector: boolean; crumbrow: boolean; viewBtn: boolean; inFind: boolean; ctxbar: boolean; searchLeft: number }>(`(() => {
        const find = document.querySelector(".findbar"), bar = find;
        const btn = bar.querySelector(".ctxlead .abtn.primary");
        return { ctxY: Math.round(bar.getBoundingClientRect().y), findY: Math.round(find.getBoundingClientRect().y), h: Math.round(bar.getBoundingClientRect().height),
          newLeft: btn.getBoundingClientRect().left, navLeft: bar.querySelector("nav").getBoundingClientRect().left, newText: btn.textContent.trim(),
          trail: bar.querySelector(".ctxtrail").textContent.trim(), section: bar.querySelector("[data-crumb=section]").textContent.trim(),
          fsection: !!find.querySelector(".fsection"), inspector: !!document.querySelector(".dk-insp, .dk-strip"), crumbrow: !!document.querySelector(".crumbrow"),
          viewBtn: !!find.querySelector(".viewbtn"), inFind: [...find.querySelectorAll(".abtn.primary")].some((b) => !b.closest(".ctxlead")),
          ctxbar: !!document.querySelector(".content > .ctxbar"), searchLeft: find.querySelector(".search").getBoundingClientRect().left };
      })()`);
      assert(!frame.ctxbar && frame.findY === 34 && frame.h === 40, `${tag}: no context bar, the find bar is 40 px at y=34: ${JSON.stringify(frame)}`);
      assert(frame.newText === s["action.new"] && frame.newLeft < frame.navLeft && frame.navLeft < frame.searchLeft && !frame.inFind, `${tag}: + New, then the crumb, then the search: ${JSON.stringify(frame)}`);
      assert(frame.section === s["section.elements"] && frame.trail.length > 0, `${tag}: path after the section crumb: ${frame.trail}`);
      assert(!frame.fsection && !frame.inspector && !frame.crumbrow && frame.viewBtn, `${tag}: no section name in the find bar, no inspector, no path strip, a View button: ${JSON.stringify(frame)}`);
      assert(await app.eval<boolean>(`!document.querySelector(".selbar") && !document.querySelector(".griddrawer")`), `${tag}: no selection bar or drawer without a selection`);

      // Tile type labels are neutral.
      const neutral = await app.eval<boolean>(`(() => {
        const probe = document.createElement("span"); probe.style.color = "var(--fg-3)"; document.body.append(probe);
        const want = getComputedStyle(probe).color; probe.remove();
        const labels = [...document.querySelectorAll(".tile:not(.foldertile) .ttype")];
        return labels.length > 0 && labels.every((l) => getComputedStyle(l).color === want);
      })()`);
      assert(neutral, `${tag}: tile type labels use the neutral colour`);

      // View popover: closed at first, then Filter, Sort, View and Unused.
      assert(await app.eval<boolean>(`document.querySelector(".viewpop").hidden`), `${tag}: the popover starts closed`);
      await app.click(".findbar .viewbtn");
      await app.waitFor(`!document.querySelector(".viewpop").hidden`);
      const pop = await app.eval<{ selects: number; unused: string; expanded: string | null }>(`({ selects: document.querySelectorAll(".viewpop .fsel select").length,
        unused: document.querySelector(".viewpop .abtn").textContent.trim(), expanded: document.querySelector(".viewbtn").getAttribute("aria-expanded") })`);
      assert(pop.selects === 3 && pop.unused === s["refs.unused"] && pop.expanded === "true", `${tag}: popover holds filter, sort, view and Unused: ${JSON.stringify(pop)}`);
      await app.shot(evidence(`${OUT}/view-popover-${tag}.png`));

      // A filter shows as a chip; the chip removes it.
      const before = await app.eval<number>(`document.querySelectorAll(".tile:not(.foldertile)").length`);
      await app.setValue(".viewpop .fsel select", "@problems");
      await app.waitFor(`document.querySelector("[data-chip=filter]")`);
      assert(await app.eval<string>(`document.querySelector("[data-chip=filter]").textContent.trim()`) === s["workspace.filter.problems"], `${tag}: the chip names the filter`);
      await app.click(".findbar .viewbtn"); // closes the popover
      await app.waitFor(`document.querySelector(".viewpop").hidden`);
      await app.shot(evidence(`${OUT}/chips-${tag}.png`));
      await app.click("[data-chip=filter] button");
      await app.waitFor(`!document.querySelector("[data-chip=filter]") && document.querySelectorAll(".tile:not(.foldertile)").length === ${before}`);
      assert(await app.eval<string>(`document.querySelector(".viewpop .fsel select").value`) === "all", `${tag}: removing the chip resets the filter`);
      // Unused is a chip too; Escape closes the popover.
      await app.click(".findbar .viewbtn");
      await app.click(".viewpop .abtn", s["refs.unused"]);
      await app.waitFor(`document.querySelector("[data-chip=unused]")`, 15000);
      await app.key("Escape");
      await app.waitFor(`document.querySelector(".viewpop").hidden`);
      await app.click("[data-chip=unused] button");
      await app.waitFor(`!document.querySelector("[data-chip=unused]")`);

      // Selection bar: appears with a selection, with the five actions, and goes with it.
      const name = await app.eval<string>(`document.querySelectorAll(".tile:not(.foldertile) .tname")[0].textContent`);
      await app.click(".tile:not(.foldertile)");
      await app.waitFor(`document.querySelector(".selbar")`);
      const bar = await app.eval<{ labels: string[]; info: string; bottom: number; centred: number; role: string | null }>(`(() => {
        const b = document.querySelector(".selbar"), r = b.getBoundingClientRect(), body = document.querySelector(".wsbody").getBoundingClientRect();
        return { labels: [...b.querySelectorAll(".abtn")].map((x) => x.textContent.trim()), info: b.querySelector(".selinfo").textContent, bottom: Math.round(body.bottom - r.bottom),
          centred: Math.abs((r.left + r.right) / 2 - (body.left + body.right) / 2), role: b.getAttribute("role") };
      })()`);
      assert(JSON.stringify(bar.labels) === JSON.stringify([s["action.edit"], s["action.duplicate"], s["folders.move"], s["dock.details"], s["action.delete"]]), `${tag}: selection bar actions: ${bar.labels.join(" | ")}`);
      assert(bar.info.includes(name) && bar.role === "toolbar" && bar.centred < 2 && bar.bottom > 0 && bar.bottom < 40, `${tag}: selection bar floats at the bottom centre: ${JSON.stringify(bar)}`);
      await app.shot(evidence(`${OUT}/selection-bar-${tag}.png`));

      // Details drawer, opened from the bar: Details, Used by and Problems of the selected element; Escape closes it.
      await app.click(".selbar .abtn", s["dock.details"]);
      await app.waitFor(`document.querySelector(".griddrawer")`);
      const drawer = await app.eval<{ titles: string[]; text: string; pressed: string | null }>(`({ titles: [...document.querySelectorAll(".griddrawer h3")].map((h) => h.querySelector("span").textContent),
        text: document.querySelector(".griddrawer").textContent, pressed: [...document.querySelectorAll(".selbar .abtn")].find((b) => b.textContent.trim() === ${JSON.stringify(s["dock.details"])}).getAttribute("aria-pressed") })`);
      assert(JSON.stringify(drawer.titles) === JSON.stringify([s["dock.details"], s["refs.usedBy"], s["dock.problems"]]) && drawer.text.includes(name) && drawer.pressed === "true", `${tag}: the drawer shows the element: ${JSON.stringify(drawer)}`);
      await app.shot(evidence(`${OUT}/drawer-${tag}.png`));
      await app.key("Escape");
      await app.waitFor(`!document.querySelector(".griddrawer")`);

      // New folder is in the + New popup; the name box then takes the focus.
      await app.click(".ctxlead .abtn.primary");
      await app.waitFor(`document.querySelector(".addpop")`);
      const popup = await app.eval<{ under: boolean; left: boolean }>(`(() => {
        const b = document.querySelector(".ctxlead .abtn.primary").getBoundingClientRect(), p = document.querySelector(".addpop").getBoundingClientRect();
        return { under: p.top >= b.bottom, left: p.left <= b.left + 1 };
      })()`);
      assert(popup.under && popup.left, `${tag}: the popup opens under + New, at its left: ${JSON.stringify(popup)}`);
      assert(await app.eval<boolean>(`!document.querySelector(".viewpop .abtn[data-testid=new-folder]") && !!document.querySelector(".addpop [data-testid=new-folder]")`), `${tag}: New folder is in the popup`);
      await app.shot(evidence(`${OUT}/new-popup-${tag}.png`));
      await app.click(".addpop [data-testid=new-folder]");
      await app.waitFor(`!document.querySelector(".addpop") && document.activeElement?.classList.contains("foldername")`);
      await app.type("Gems");
      await app.key("Enter");
      await app.waitFor(`[...document.querySelectorAll(".foldertile .tname")].some((n) => n.textContent === "Gems")`, 15000);
      // The selection bar goes when the selection is not shown any more (a folder is opened), the path follows.
      await app.click(".foldertile", "Box", { double: true });
      await app.waitFor(`document.querySelector(".ctxtrail").textContent.includes("Box")`);
      assert(await app.eval<boolean>(`!document.querySelector(".selbar")`), `${tag}: no selection bar inside the folder`);
      await app.click(".ctxtrail .linkbtn");
      await app.waitFor(`!document.querySelector(".ctxtrail").textContent.includes("Box")`);

      assert((await overflow(app)) === 0, `${tag}: nothing overflows at 100 %`);
      await app.shot(evidence(`${OUT}/grid-${tag}.png`));
      console.log(`${tag}: OK`);
    } catch (e) {
      fail(tag, e);
      await app.shot("tools/ui-test/last-failure.png").catch(() => undefined);
    } finally {
      await app.close();
    }
  }
}

// 150 % text: the bars still fit.
{
  const userData = makeTempDir("mcedge-ui-data-");
  const project = exampleProject();
  writeFileSync(join(userData, "app-state.json"), JSON.stringify({ exportFolders: {}, recent: [{ dir: project, name: "UI test", openedAt: new Date().toISOString() }],
    preferences: { language: "tr", theme: "dark", fontScale: 1.5, uiFont: "", codeFont: "", level: "java", mode: "advanced" } }));
  const app = await launchApp({ project, userData, width: 1280, height: 720 });
  try {
    await app.waitFor(`document.querySelectorAll(".tile").length > 1`, 30000);
    await app.click(".tile:not(.foldertile)");
    await app.waitFor(`document.querySelector(".selbar")`);
    const over = await app.eval<{ page: number; bar: boolean }>(`({ page: Math.max(0, document.documentElement.scrollWidth - innerWidth), bar: document.querySelector(".selbar").getBoundingClientRect().right <= innerWidth })`);
    assert(over.page === 0 && over.bar, `150 %: no horizontal overflow, selection bar inside the window: ${JSON.stringify(over)}`);
    await app.shot(evidence(`${OUT}/grid-tr-dark-150.png`));
    console.log("150 %: OK");
  } catch (e) {
    fail("150%", e);
  } finally {
    await app.close();
  }
}

if (failed) process.exit(1);
console.log("PASS");
