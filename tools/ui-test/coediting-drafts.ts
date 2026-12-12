/**
 * Q332: the user and an AI agent over MCP (the real `mcedge mcp` server) edit the draft views at the same time.
 * An agent write no longer remounts Localization/Variables: an open Localization cell keeps its text and both edits
 * reach the disk; a Variables edit waiting for its autosave survives an agent's set_variables; a save that left before
 * the watcher reported an agent's write merges it per key (variables, translations, mod settings); in the GUI editor
 * an agent's write_gui_layout clears the undo history, so Ctrl+Z cannot delete the agent's widgets.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { connect } from "../mcp-test/client.ts";
import { assert, exampleProject, run, type App, openDetails } from "./cdp.ts";
import { addElement } from "./fixtures.ts";

const project = exampleProject();
addElement(project, "gui", "machine", { type: 1, width: 176, height: 166 });
const json = (path: string) => JSON.parse(readFileSync(join(project, path), "utf8"));
const lang = (code: string) => json(`localization/${code}.json`) as Record<string, string>;
const variables = () => (json("variables.json").variables as { name: string; initial: string }[]);
const widgets = () => json("elements/guis/machine.json").components as Record<string, unknown>[];
const settle = async (app: App) => {
  await app.sleep(700);
  await app.waitFor(`!document.querySelector(".smsg.saving")`);
  await app.sleep(400);
};
const KEY = "item.hellomcedge.ruby_apple";
const cell = (key: string, code: string) => `.locgrid td[data-row="${key}"][data-lang="${code}"]`;

await run(async (app) => {
  const mcp = await connect(project);
  try {
    // ---- Localization: a cell being typed in while the agent adds a translation ----
    await app.click(".rtab", "Localization");
    await app.waitFor(`document.querySelector(${JSON.stringify(cell(KEY, "tr_tr"))})`);
    await app.click(cell(KEY, "tr_tr"));
    await app.waitFor(`document.querySelector(".locgrid .celledit")`);
    await app.eval(`document.querySelector(".locgrid .celledit").select()`);
    await app.type("Yakut Elması");
    await mcp.call("set_translations", { language: "tr_tr", entries: { "item.hellomcedge.agent_note": "Ajan notu" } });
    await app.waitFor(`document.querySelector('.locgrid tr[data-key="item.hellomcedge.agent_note"]')`, 10000);
    const open = await app.eval<string | null>(`document.querySelector(".locgrid .celledit")?.value ?? null`);
    assert(open === "Yakut Elması", `the open cell keeps its text through the agent's write: ${open}`);
    await app.key("Enter");
    await settle(app);
    let tr = lang("tr_tr");
    assert(tr[KEY] === "Yakut Elması" && tr["item.hellomcedge.agent_note"] === "Ajan notu", `both translations on disk: ${JSON.stringify(tr)}`);

    // A save that left before the watcher reported the agent's write merges it per key.
    const before = await app.eval<Record<string, Record<string, string>>>(`window.mcedge.reloadProject(${JSON.stringify(project)}).then((s) => s.project.localization)`);
    await mcp.call("set_translations", { language: "tr_tr", entries: { "item.hellomcedge.agent_late": "Geç gelen" } });
    const mine = { ...before, tr_tr: { ...before.tr_tr, "item.hellomcedge.ruby": "Yakut Taşı" } };
    await app.eval(`window.mcedge.saveLocalization(${JSON.stringify(project)}, ${JSON.stringify(mine)}, [], ${JSON.stringify(before)})`);
    tr = lang("tr_tr");
    assert(tr["item.hellomcedge.ruby"] === "Yakut Taşı" && tr["item.hellomcedge.agent_late"] === "Geç gelen" && tr[KEY] === "Yakut Elması",
      `a late localization save keeps the agent's key: ${JSON.stringify(tr)}`);

    // ---- Variables: an edit waiting for its autosave while the agent adds a variable ----
    await app.click(".rtab", "Variables");
    await app.click(".grid td", "playerMoney");
    await openDetails(app);
    await app.setField("Initial value", "42");
    const list = variables();
    await mcp.call("set_variables", { variables: [...list, { name: "mana", type: "number", scope: "player_persistent", initial: "20" }] });
    await app.waitFor(`[...document.querySelectorAll(".grid td")].some((td) => td.textContent === "mana")`, 10000);
    await settle(app);
    let vars = variables();
    assert(vars.find((v) => v.name === "playerMoney")?.initial === "42" && vars.some((v) => v.name === "mana"),
      `the user's edit and the agent's variable both on disk: ${JSON.stringify(vars)}`);
    const shown = await app.eval<string>(`[...document.querySelectorAll(".frow")].find((r) => r.querySelector(":scope > label")?.textContent.trim() === "Initial value")?.querySelector("input")?.value`);
    assert(shown === "42", `the form still shows the user's value: ${shown}`);

    // A late variables save merges an agent's write by name.
    const base = variables();
    await mcp.call("set_variables", { variables: [...base, { name: "stamina", type: "number", scope: "player_persistent", initial: "5" }] });
    await app.eval(`window.mcedge.saveVariables(${JSON.stringify(project)}, ${JSON.stringify(base.map((v) => (v.name === "mana" ? { ...v, initial: "99" } : v)))}, ${JSON.stringify(base)})`);
    vars = variables();
    assert(vars.find((v) => v.name === "mana")?.initial === "99" && vars.some((v) => v.name === "stamina"), `a late variables save keeps the agent's variable: ${JSON.stringify(vars)}`);

    // A late mod settings save merges per field.
    const mod = await app.eval<Record<string, unknown>>(`window.mcedge.reloadProject(${JSON.stringify(project)}).then((s) => s.project.mod)`);
    await mcp.call("update_mod", { description: "Written by the agent" });
    await app.eval(`window.mcedge.saveModInfo(${JSON.stringify(project)}, ${JSON.stringify({ ...mod, name: "Hello Merged" })}, ${JSON.stringify(mod)})`);
    const header = json("mcedge.json").mod;
    assert(header.name === "Hello Merged" && header.description === "Written by the agent", `a late mod save keeps the agent's field: ${JSON.stringify(header)}`);

    // ---- GUI editor: Ctrl+Z after an agent's write_gui_layout does not delete the agent's widgets ----
    await app.click(".rtab", "Mod elements");
    await app.waitFor(`document.querySelector(".tile")`);
    await app.click(".tile", "machine", { double: true });
    await app.waitFor(`document.querySelector(".guistage")`);
    await app.click(".abtn", "Add widget");
    await app.click(".menulist button", "Label");
    await settle(app);
    assert(widgets().length === 1, "the user's label is saved");
    await mcp.call("write_gui_layout", { id: "machine", widgets: [...widgets(), { kind: "button", x: 20, y: 30, width: 40, height: 20, text: "Agent" }] });
    await app.waitFor(`document.querySelectorAll(".gwidget").length === 2`, 10000);
    await app.key("z", 2);
    await settle(app);
    const after = widgets();
    assert(after.length === 2 && after.some((w) => w.text === "Agent"), `Ctrl+Z keeps the agent's widgets: ${JSON.stringify(after)}`);
    assert(await app.eval<number>(`document.querySelectorAll(".gwidget").length`) === 2, "the canvas still shows both widgets");
  } finally {
    await mcp.close();
  }
}, { project });
