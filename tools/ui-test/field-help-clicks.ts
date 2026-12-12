/**
 * Q421: a field's help text shows while its row has the focus. It used to take room in the form, so a click on the next
 * field moved the rows under the pointer (the old row's help closed on mouse-down) and the click landed on another row.
 * The test clicks consecutive fields of a block element one after the other with the real mouse and checks that each
 * click reached its own field (a checkbox flips, a text field takes the focus), and that the help does not move any row.
 * Args: language (en|tr), theme (dark|light); both of each by default. Screenshots go to design/421/. Needs
 * `npm run build:app`; hidden window.
 *   node tools/ui-test/field-help-clicks.ts [en|tr] [dark|light]
 */
import { existsSync } from "node:fs";
import { assert, evidence, exampleProject, launchApp, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

if (existsSync("C:/BrainOS/.ingame")) throw new Error("game mode is on; the test needs the Electron app");

const languages = process.argv[2] ? [process.argv[2]] : ["en", "tr"];
const themes = (process.argv[3] ? [process.argv[3]] : ["dark", "light"]) as ("dark" | "light")[];

interface Row { key: string; kind: "checkbox" | "text"; y: number }
/** Fields whose own value is reset by another field (waterlogging and gravity exclude each other): a click on them may not stay. */
const SKIP = ["isWaterloggable", "hasGravity"];
const ROWS = `(() => { const SKIP = ${JSON.stringify(SKIP)}; return [...document.querySelectorAll(".form .frow[data-field]")]
  .filter((r) => r.getClientRects().length > 0 && !SKIP.includes(r.dataset.field) && r.querySelector(".fhelp") && !r.querySelector(".fhelp.scalenote"))
  .map((r) => { const c = r.querySelector("input[type=checkbox], input:not([type]), input[type=text], input[type=number]");
    return c ? { key: r.dataset.field, kind: c.type === "checkbox" ? "checkbox" : "text", y: Math.round(r.getBoundingClientRect().top) } : null; })
  .filter(Boolean); })()`;
const control = (key: string) => `.form .frow[data-field="${key}"] input[type=checkbox], .form .frow[data-field="${key}"] input:not([type]), .form .frow[data-field="${key}"] input[type=text], .form .frow[data-field="${key}"] input[type=number]`;
const checked = (app: App, key: string) => app.eval<boolean>(`!!document.querySelector('.form .frow[data-field="${key}"] input[type=checkbox]')?.checked`);
const focused = (app: App) => app.eval<string>(`document.activeElement?.closest(".frow[data-field]")?.dataset.field ?? ""`);

for (const language of languages) {
  for (const theme of themes) {
    const project = exampleProject();
    addElement(project, "block", "lamp_q421", {});
    const app = await launchApp({ project, language, theme });
    try {
      const tag = `${language}/${theme}`;
      await app.waitFor(`document.querySelector(".tiles .tile")`, 60000);
      await app.eval(`document.querySelectorAll(".rail .rtab")[0].click()`);
      await app.waitFor(`document.querySelector(".tiles .tile")`);
      await app.eval(`[...document.querySelectorAll(".tile:not(.foldertile)")].find((e) => (e.querySelector("code")?.textContent ?? "") === "lamp_q421").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
      await app.waitFor(`document.querySelector(".edhead")`, 15000);
      await app.sleep(800);
      let rows = await app.eval<Row[]>(ROWS);
      assert(rows.length >= 6, `${tag}: the block form has fields with help (${rows.length})`);
      // Consecutive neighbours on the page: click one, then the next, as a user working down the form does.
      let pairs = 0;
      let misses = 0;
      let shifts = 0;
      for (let i = 0; i + 1 < rows.length && pairs < 12; i++) {
        const a = rows[i];
        const b = rows[i + 1];
        if (b.y - a.y > 140) continue;
        await app.eval(`document.querySelector('.form .frow[data-field="${a.key}"]').scrollIntoView({ block: "center" })`);
        await app.sleep(150);
        const before = await app.eval<Row[]>(ROWS);
        const wasA = a.kind === "checkbox" ? await checked(app, a.key) : false;
        const wasB = b.kind === "checkbox" ? await checked(app, b.key) : false;
        // The help of the focused row must not move any row (focus only: a click on a checkbox may show or hide rows itself).
        await app.eval(`document.querySelector(${JSON.stringify(control(a.key))}).focus()`);
        const afterA = await app.eval<Row[]>(ROWS);
        for (const r of before) { const n = afterA.find((x) => x.key === r.key); if (n && n.y !== r.y) shifts++; }
        await app.click(control(a.key));
        await app.click(control(b.key));
        pairs++;
        const hit = b.kind === "checkbox" ? (await checked(app, b.key)) !== wasB : (await focused(app)).startsWith(b.key);
        if (!hit) { misses++; console.log(`  miss: ${a.key} -> ${b.key} (focus on "${await focused(app)}")`); }
        if (a.kind === "checkbox" && (await checked(app, a.key)) === wasA) { misses++; console.log(`  miss: ${a.key} did not flip (next ${b.key}, was ${wasA})`); }
        // Put the checkboxes back so the next pair starts from the same state.
        for (const [r, was] of [[a, wasA], [b, wasB]] as const) if (r.kind === "checkbox" && (await checked(app, r.key)) !== was) await app.click(control(r.key));
        await app.sleep(500);
        rows = await app.eval<Row[]>(ROWS);
      }
      assert(pairs >= 4, `${tag}: enough neighbouring fields were clicked (${pairs})`);
      assert(shifts === 0, `${tag}: help text moved rows ${shifts} times`);
      assert(misses === 0, `${tag}: ${misses} of ${pairs} consecutive clicks missed their field`);
      console.log(`ok ${tag}: ${pairs} consecutive field clicks, no shifts`);
      // The help of the focused field is on screen and readable.
      const key = rows[1].key;
      await app.eval(`document.querySelector('.form .frow[data-field="${key}"]').scrollIntoView({ block: "center" })`);
      await app.sleep(150);
      await app.click(control(key));
      const helpShown = await app.eval<boolean>(`(() => { const h = document.querySelector('.form .frow[data-field="${key}"] .fhelp'); const r = h.getBoundingClientRect(); return r.width > 40 && r.height > 8; })()`);
      assert(helpShown, `${tag}: the focused field's help is shown`);
      await app.shot(evidence(`design/421/focused-help-${theme}-${language}.png`));
    } finally {
      await app.close();
    }
  }
}
console.log("PASS");
