/**
 * Q428: the Agents panel is a side panel docked at the right edge (it no longer eats the workspace's height) and its
 * activity is a visual timeline: a running call shows a turning indicator (a real `build` call waiting for the user's
 * approval in the app), finished calls a check, failed ones a cross and reads an eye; what a call touched is a chip with
 * picture, name and type that opens the element or texture; there is no agent chat UI for outside MCP sessions.
 * Dark and light, English and Turkish; screenshots go to design/428/. No game or Gradle is started.
 *   node tools/ui-test/agents-side-panel.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LIVE_DIR, readRunning, writeRunning } from "../../src/live/activity.ts";
import { connect } from "../mcp-test/client.ts";
import { assert, copyProject, launchApp, REPO, evidence } from "./cdp.ts";

const OUT = evidence("design/428");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

for (const lang of ["en", "tr"]) {
  const strings = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
  for (const theme of ["dark", "light"] as const) {
    const project = copyProject(join(REPO, "examples", "hello"), "hello");
    const app = await launchApp({ project, language: lang, theme, width: 1280, height: 720 });
    // The gate on: a heavy call waits for the user in the app, so it stays running while the test looks at it.
    const mcp = await connect(project, { MCEDGE_ALLOW_HEADLESS_RUNS: "0" }, { name: "claude-code", version: "2.0.30" });
    try {
      await mcp.call("begin_step", { title: "Add sapphire", model: "claude-opus-4-5" });
      await mcp.call("create_element", { type: "item", id: "sapphire", values: { name: "Sapphire" } });
      await mcp.call("create_texture", { path: "textures/item/sapphire.png", width: 16, height: 16, fill: "#2e5c8a" });
      await mcp.call("update_element", { type: "item", id: "sapphire", values: { texture: "textures/item/sapphire.png" } });
      await mcp.call("read_element", { type: "item", id: "ruby" });
      await mcp.call("read_element", { type: "item", id: "nothing_here" }, true);

      await app.waitFor(`document.querySelector(".sitem.agent")`, 15000);
      const before = await app.eval<{ h: number; w: number }>(`(() => { const r = document.querySelector(".content").getBoundingClientRect(); return { h: r.height, w: r.width }; })()`);
      await app.click(".sitem.agent");
      await app.waitFor(`document.querySelector(".agentsdock .timeline .tlcall")`, 15000);

      // Docked at the right edge: no bottom panel, no tab, and the workspace keeps its height.
      assert(!(await app.eval<boolean>(`!!document.querySelector(".bottom-panel")`)), "no bottom panel opens");
      const after = await app.eval<{ h: number; w: number; dock: { left: number; right: number; w: number } }>(`(() => { const r = document.querySelector(".content").getBoundingClientRect(); const d = document.querySelector(".agentsdock").getBoundingClientRect(); return { h: r.height, w: r.width, dock: { left: d.left, right: d.right, w: innerWidth } }; })()`);
      assert(after.h === before.h && after.w < before.w, `the workspace keeps its height, only its width gives way: ${JSON.stringify({ before, after })}`);
      assert(Math.abs(after.dock.right - after.dock.w) < 2, "the panel sits at the right edge");

      // Status icons: done, read, failed.
      const states = await app.eval<string[]>(`[...document.querySelectorAll(".tlcall .callstatus")].map((s) => s.dataset.state)`);
      assert(["done", "read", "failed"].every((s) => states.includes(s)), `done, read and failed calls have their icons: ${states.join()}`);
      assert(await app.eval<boolean>(`[...document.querySelectorAll(".tlcall.failed")].every((r) => r.querySelector(".callstatus").getAttribute("aria-label") === ${JSON.stringify(strings["timeline.call.failed"])})`), "the failed icon is named in the UI language");
      // Chips: picture, name and type.
      const chip = await app.eval<{ name: string; type: string; thumb: boolean } | null>(`(() => { const c = document.querySelector('.elchip[data-target="item/sapphire"]'); return c && { name: c.querySelector(".elname").textContent, type: c.querySelector(".eltype")?.textContent ?? "", thumb: !!c.querySelector(".elthumb svg, .elthumb img, .elthumb .pixel") }; })()`);
      assert(chip && chip.name === "Sapphire" && chip.type !== "" && chip.thumb, `an element chip has picture, name and type: ${JSON.stringify(chip)}`);
      assert(await app.eval<boolean>(`!!document.querySelector('.elchip[data-target="textures/item/sapphire.png"] .elthumb')`) && (await app.eval<string>(`document.querySelector('.elchip[data-target="textures/item/sapphire.png"] .eltype').textContent`)) === strings["agents.chip.texture"], "a texture chip names its kind");
      assert(await app.eval<boolean>(`document.querySelector('.elchip[data-target="item/nothing_here"]').disabled`), "a target the project does not have does not open");
      // The old plain text row is gone: no time-first text line, no chat UI.
      assert(!(await app.eval<boolean>(`!!document.querySelector(".agentsdock .aipanel, .agentsdock [data-testid=ai-input]")`)), "no agent chat UI in the activity tab");

      // A call waiting for the user's approval is running: the indicator turns.
      const build = mcp.call("build", {}, true);
      await app.waitFor(`document.querySelector(".tlrunning .callstatus.running")`, 15000);
      assert((await app.eval<string>(`getComputedStyle(document.querySelector(".tlrunning .callstatus .spin")).animationName`)) === "callspin", "the running indicator is animated");
      assert(readRunning(project).some((r) => r.tool === "build"), "the server wrote the running call");
      await app.shot(`${OUT}/agents-running-approval-${lang}-${theme}.png`);
      await app.waitFor(`document.querySelector("[data-testid=agent-run-deny]")`, 10000);
      await app.click("[data-testid=agent-run-deny]");
      await build;
      await app.waitFor(`!document.querySelector(".tlrunning")`, 10000);
      assert(readRunning(project).length === 0, "the running call is gone when it returned");

      // A longer running call, shown for the screenshots.
      const session = await app.eval<string>(`document.querySelector(".tlcall").dataset.call.split(".")[0]`);
      writeRunning(project, session, [{ call: `${session}.99`, session, client: "claude-code", tool: "create_element", target: "item/sapphire", at: new Date().toISOString() }]);
      await app.waitFor(`document.querySelector(".tlrunning .elchip")`, 10000);
      await app.click('.tlstephead');
      await app.shot(`${OUT}/agents-panel-${lang}-${theme}.png`);
      writeRunning(project, session, []);

      // A chip opens its element.
      await app.click('.elchip[data-target="item/sapphire"]');
      await app.waitFor(`document.querySelector(".edname")?.textContent === "Sapphire"`, 10000);
      assert(true, "a chip opens the element");

      // The Tasks tab and the close button.
      await app.click(".agtab.agtasks");
      await app.waitFor(`document.querySelector(".agentsdock .tasksview")`);
      await app.shot(`${OUT}/agents-tasks-${lang}-${theme}.png`);
      await app.click(".agentsdock .aghead2 .vbtn:last-child");
      await app.waitFor(`!document.querySelector(".agentsdock")`);
      console.log(`ok  ${lang} ${theme}`);
    } finally {
      await mcp.close();
      await app.close();
    }
  }
}
await sleep(0);
console.log("PASS", LIVE_DIR);
