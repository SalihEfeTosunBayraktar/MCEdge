/**
 * Q411: code edits of generated classes in the app. On a copy of examples/hello: the element menu opens "Edit generated
 * code..." for the Ruby item; a line is changed and a method typed in before the class's closing brace; Save keeps them
 * as two anchored edits (applied), the tile shows the edits badge, Build & run > Regenerate code re-applies them. Then the
 * generated text under one edit "changes" (its stored anchor no longer matches): the dialog shows the conflict with the
 * nearest generated text, Remove drops it. Args: language (en|tr), theme (dark|light). Screenshots go to design/411/.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, evidence, exampleProject, REPO, run, type App } from "./cdp.ts";

const lang = (process.argv[2] ?? "en") as "en" | "tr";
const theme = (process.argv[3] ?? "dark") as "dark" | "light";
const s = JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
const project = exampleProject();
const shot = (app: App, name: string) => app.shot(evidence(`design/411/${name}-${lang}-${theme}.png`));
const rubyTile = `[...document.querySelectorAll(".tile")].find((t) => t.querySelector(".tname")?.textContent === "Ruby")`;
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
const METHOD = "public static int handEdited() { return 42; }";
const rows = `[...document.querySelectorAll('[data-testid="code-edit-row"]')]`;
const openDialog = async (app: App) => {
  await app.eval(`(() => { const t = ${rubyTile}; const r = t.getBoundingClientRect(); t.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: r.x + 20, clientY: r.y + 10 })); })()`);
  await app.sleep(200);
  await app.click(".menulist button", s["codeEdits.menu"]);
  await app.waitFor(`!!document.querySelector('[data-testid="code-edits-text"]') && !document.querySelector('[data-testid="code-edits-text"]').readOnly`, 180_000);
};

await run(async (app) => {
  await app.setTheme(theme);
  await app.waitFor(`!!(${rubyTile})`);

  await openDialog(app);
  const engine = await app.eval<string>(`document.querySelector('[data-testid="code-edits-engine"]').value`);
  const files = await app.eval<string[]>(`[...document.querySelectorAll('[data-testid="code-edits-file"] option')].map((o) => o.value)`);
  const file = files.find((f) => f.endsWith("/RubyItem.java"));
  assert(file, `the dialog offers RubyItem.java (${files.join(", ")})`);
  await app.setValue('[data-testid="code-edits-file"]', file);
  await app.waitFor(`document.querySelector('[data-testid="code-edits-text"]').value.includes("class RubyItem")`);
  const fresh = await app.eval<string>(`document.querySelector('[data-testid="code-edits-text"]').value`);
  await shot(app, "dialog-fresh");

  // A changed line: the class declaration line gets a comment (selected, then typed over).
  const declLine = fresh.split("\n").find((l) => l.includes("class RubyItem"))!;
  const at = fresh.indexOf(declLine);
  await app.eval(`(() => { const t = document.querySelector('[data-testid="code-edits-text"]'); t.focus(); t.setSelectionRange(${at + declLine.length}, ${at + declLine.length}); })()`);
  await app.type(" // edited in MCEdge");
  // An added method: Ctrl+End, up to the closing brace's line, type the method.
  await app.click('[data-testid="code-edits-text"]');
  await app.key("End", 2);
  const tail = fresh.endsWith("\n") ? 1 : 0;
  if (tail) await app.key("ArrowUp");
  await app.key("Home");
  await app.type(`    ${METHOD}\n`);
  await app.waitFor(`!!document.querySelector('[data-testid="code-edits-unsaved"]')`);
  await shot(app, "dialog-edited");
  await app.click(".dialog .dlg-buttons button", s["codeEdits.save"]);
  await app.waitFor(`${rows}.length === 2 && ${rows}.every((r) => r.dataset.status === "applied")`, 180_000);
  const saved = JSON.parse(readFileSync(join(project, "code-edits", "item", "ruby.json"), "utf8")).edits as { file: string; engines: string[]; find?: string; append?: string }[];
  assert(saved.length === 2 && saved.some((e) => e.append?.includes("handEdited")) && saved.some((e) => e.find?.includes("class RubyItem")) && saved.every((e) => e.engines.join() === engine && e.file === file),
    `Save stored a replace and an append for ${engine} (${JSON.stringify(saved).slice(0, 300)})`);
  const text = await app.eval<string>(`document.querySelector('[data-testid="code-edits-text"]').value`);
  assert(text.includes(METHOD) && text.includes("// edited in MCEdge"), "after saving, the editor shows the file with the edits applied");
  await shot(app, "dialog-saved");

  await app.click(".dialog .dlg-buttons button", s["codeEdits.close"]);
  await app.waitFor(`!document.querySelector('[data-testid="code-edits"]') && !!(${rubyTile})?.querySelector('[data-testid="tile-code-edits"]')`);
  await shot(app, "tile-badge");

  // Build & run > Regenerate code re-applies the edits.
  await app.click(".menu", s["menu.buildRun"]);
  await app.click(".menulist button", s["menu.regenerate"]);
  await app.waitFor(`(document.querySelector(".bottom-panel pre.log")?.textContent ?? "").includes("regenerated out/${engine}")`, 300_000);
  const log = await app.eval<string>(`document.querySelector(".bottom-panel pre.log").textContent`);
  assert(log.includes("code edits: item/ruby 2/2 applied"), "Regenerate code reports the applied code edits");
  const out = readFileSync(join(project, "out", engine, file), "utf8");
  assert(out.includes(METHOD) && out.includes("// edited in MCEdge"), `out/${engine} has both edits`);
  const other = walk(join(project, "out")).find((f) => f.endsWith("RubyItem.java") && !f.includes(engine));
  assert(!other || !readFileSync(other, "utf8").includes(METHOD), "an edit made on one engine stays on that engine");
  await shot(app, "regenerate");

  // The generated text under the replace "changes": its stored anchor no longer matches what MCEdge generates.
  const editsFile = join(project, "code-edits", "item", "ruby.json");
  const data = JSON.parse(readFileSync(editsFile, "utf8"));
  data.edits = data.edits.map((e: { find?: string }) => (e.find ? { ...e, find: e.find.replace("class RubyItem", "class RubyItemOld") } : e));
  writeFileSync(editsFile, `${JSON.stringify(data, null, 2)}\n`);
  await openDialog(app);
  await app.setValue('[data-testid="code-edits-file"]', file);
  await app.waitFor(`${rows}.some((r) => r.dataset.status === "conflict" && r.querySelector('[data-testid="code-edit-conflict"] .lockline.added'))`, 180_000);
  const conflict = await app.eval<string>(`${rows}.find((r) => r.querySelector('[data-testid="code-edit-conflict"]')).textContent`);
  assert(conflict.includes("RubyItemOld") && conflict.includes("class RubyItem "), `the conflict shows the stale anchor and the generated line nearest to it (${conflict.slice(0, 200)})`);
  assert(await app.eval<boolean>(`${rows}.every((r) => r.dataset.status === "conflict")`), "the other edit of the file is withheld too (shown as a conflict)");
  const shown = await app.eval<string>(`document.querySelector('[data-testid="code-edits-text"]').value`);
  assert(!shown.includes(METHOD), "with a conflict the file stays as generated (no half-applied edits)");
  await shot(app, "conflict");
  // No overflow: the dialog fits the window and the rows fit the dialog.
  const fits = await app.eval<boolean>(`(() => { const d = document.querySelector(".dialog").getBoundingClientRect(); return d.right <= innerWidth && d.bottom <= innerHeight && ${rows}.every((r) => r.scrollWidth <= r.clientWidth + 1); })()`);
  assert(fits, "the dialog and its rows do not overflow");

  // Remove the conflicting edit with its button: the append applies again on its own.
  // The replace is the first row (edits keep the order of the file); its Remove button is the first in the list.
  assert(await app.eval<boolean>(`${rows}[0].textContent.includes("RubyItemOld")`), "the stale edit is the first row");
  await app.click('[data-testid="code-edit-row"] button', s["codeEdits.remove"]);
  await app.waitFor(`${rows}.length === 1 && ${rows}[0].dataset.status === "applied"`, 180_000);
  assert(JSON.parse(readFileSync(editsFile, "utf8")).edits.length === 1, "Remove dropped the edit from code-edits/");
  await shot(app, "removed");
  await app.key("Escape");
  await app.waitFor(`!document.querySelector('[data-testid="code-edits"]')`);
  assert(existsSync(editsFile), "closing keeps the remaining edit");
  console.log(`${lang} ${theme}: edit, save, regenerate, conflict, remove`);
}, { project, language: lang });
