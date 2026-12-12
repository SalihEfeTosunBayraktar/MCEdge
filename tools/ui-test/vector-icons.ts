/**
 * Q431: in the Modern look every UI icon is a vector outline (Lucide, ISC) in currentColor; the Workbench look keeps its pixel glyphs.
 * - Every pixel glyph, element-type sprite and agent mark has a vector (the key sets match), and the vectors are drawn from path data.
 * - Modern: no `Icon`/agent mark is a crisp-edged pixel grid; type sprites in pickers are vectors; an element's own thumbnail stays pixel art.
 * - Workbench: icons are the pixel rects as before; switching the look in Preferences redraws them without a restart.
 * Screenshots (Modern x dark and light x en and tr: grid, editor, Agents panel, Preferences, an open menu) go to design/431/.
 * VECTOR_BASELINE=<folder> only takes the Workbench screenshots into that folder (to diff them before and after this change).
 *   node tools/ui-test/vector-icons.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, copyProject, evidence, launchApp, REPO, type App } from "./cdp.ts";

const read = (lang: string) => JSON.parse(readFileSync(join(REPO, "config", "ui-strings", `${lang}.json`), "utf8")) as Record<string, string>;
const src = (file: string) => readFileSync(join(REPO, "app", "renderer", "src", "components", file), "utf8");
const baseline = process.env.VECTOR_BASELINE;
const OUT = baseline ?? evidence("design/431");

/** The keys of an object literal / record `name` in a source file: the ones at the start of a line (`  key: [`). */
const keysOf = (text: string, start: RegExp): string[] => {
  const from = text.search(start);
  const body = text.slice(from, text.indexOf("\n}", from));
  return [...body.matchAll(/^\s{2}(\w+): \[/gm)].map((m) => m[1]);
};

if (!baseline) {
  const icon = src("Icon.tsx"), sprite = src("Sprite.tsx"), vec = src("iconsVector.ts");
  for (const [label, from, to] of [
    ["icons", /const GLYPHS = \{/, /ICON_VECTORS: Record<IconName/],
    ["sprites", /const SPRITES = \{/, /SPRITE_VECTORS: Record<SpriteName/],
    ["agent marks", /const AGENT_MARKS = \{/, /AGENT_MARK_VECTORS: Record<AgentMarkName/],
  ] as const) {
    const pixel = keysOf(label === "sprites" ? sprite : icon, from).sort();
    const vector = keysOf(vec, to).sort();
    assert(pixel.length > 5 && pixel.join() === vector.join(), `${label}: pixel keys and vector keys differ: ${pixel.filter((k) => !vector.includes(k))} / ${vector.filter((k) => !pixel.includes(k))}`);
  }
  assert(!/https?:\/\/(?!lucide\.dev)/.test(vec), "the vector module fetches nothing: no URLs but the credit");
}

const shot = (app: App, name: string) => app.shot(`${OUT}/${name}.png`);
const openMenu = (app: App, strings: Record<string, string>) => app.click(".menubar .menu", strings["menu.window"]);
/** The Agents panel with its session picker open, so the folders (one mark per agent) are on screen. */
const openAgents = async (app: App, strings: Record<string, string>) => {
  await openMenu(app, strings);
  await app.click(".menulist button", strings["panel.agents"]);
  await app.waitFor(`document.querySelector(".agentsdock .agsessionbar")`, 10000);
  if (!(await app.eval<boolean>(`!!document.querySelector(".agentsview .agtree")`))) await app.click(".agsessionbar");
  await app.waitFor(`document.querySelector(".agentsview .agfolder")`, 10000);
};
/** A copy of the hello example whose activity log holds sessions of several agents. */
const helloWithAgents = () => {
  const dir = copyProject(join(REPO, "examples", "hello"), "hello");
  // A fixed time of day, so screenshots of the panel repeat exactly (the baseline diff).
  const day = new Date();
  day.setHours(0, 1, 0, 0);
  const at = day.toISOString();
  const lines = [["s1", "claude-code", "claude-sonnet-4-5"], ["s2", "codex-mcp-client"], ["s3", "gemini-cli-mcp-client"], ["s4", "antigravity-client"], ["s5", "cline", "deepseek-chat"], ["s6", "my-agent"]]
    .map(([session, client, model]) => JSON.stringify({ at, actor: "agent", client, clientVersion: "1.0.0", ...(model ? { model } : {}), session, call: session + ".1", tool: "read_element", target: "item/ruby", read: true, step: 1 }));
  mkdirSync(join(dir, ".mcedge", "live"), { recursive: true });
  writeFileSync(join(dir, ".mcedge", "live", "activity.jsonl"), lines.join(String.fromCharCode(10)) + String.fromCharCode(10));
  return dir;
};
/** Counts of what the icons on screen are made of. */
const survey = (app: App) => app.eval<{ icons: number; vectors: number; pixelIcons: number; marks: number; pixelMarks: number; typeSprites: number; vectorTypeSprites: number; thumbSprites: number; vectorThumbSprites: number }>(`(() => {
  const all = [...document.querySelectorAll("svg.ico")];
  const isPixel = (s) => s.getAttribute("shape-rendering") === "crispEdges";
  const marks = [...document.querySelectorAll("svg.agentmark")];
  const typeSprites = [...document.querySelectorAll(".pslot svg.spr, .ktype svg.spr")];
  const thumbs = [...document.querySelectorAll("svg.spr")].filter((s) => !s.closest(".pslot, .ktype"));
  return { icons: all.length, vectors: all.filter((s) => s.hasAttribute("data-vector")).length, pixelIcons: all.filter(isPixel).length,
    marks: marks.length, pixelMarks: marks.filter(isPixel).length, typeSprites: typeSprites.length, vectorTypeSprites: typeSprites.filter((s) => s.hasAttribute("data-vector")).length,
    thumbSprites: thumbs.length, vectorThumbSprites: thumbs.filter((s) => s.hasAttribute("data-vector")).length };
})()`);

const openRuby = async (app: App) => {
  await app.eval(`[...document.querySelectorAll(".tile:not(.foldertile)")].find((e) => e.querySelector("code")?.textContent === "ruby").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
  await app.waitFor(`document.querySelector(".ctxbar .here")`, 15000);
  await app.sleep(400);
};

if (!baseline) {
  // ---- behaviour: Workbench is pixel, Modern is vector, and the look switches live ----
  const project = helloWithAgents();
  const en = read("en");
  const app = await launchApp({ project, width: 1280, height: 720 });
  try {
    await app.sleep(500);
    await openAgents(app, en);
    const wb = await survey(app);
    assert(wb.icons > 20 && wb.vectors === 0 && wb.pixelIcons === wb.icons, `Workbench icons are pixel rects: ${JSON.stringify(wb)}`);
    assert(wb.marks > 0 && wb.pixelMarks === wb.marks, `Workbench agent marks are pixel: ${JSON.stringify(wb)}`);

    await openMenu(app, en);
    await app.click(".menulist button", en["menu.preferences"]);
    await app.waitFor(`document.querySelector(".prefsdialog")`);
    await app.setValue("[data-testid=pref-look]", "modern");
    await app.waitFor(`document.documentElement.dataset.look === "modern"`);
    await app.sleep(300);
    const md = await survey(app);
    assert(md.icons >= wb.icons && md.vectors === md.icons && md.pixelIcons === 0, `Modern icons are vectors, none pixel: ${JSON.stringify(md)}`);
    assert(md.marks === wb.marks && md.pixelMarks === 0, `Modern agent marks are vectors: ${JSON.stringify(md)}`);
    const paint = await app.eval<{ stroke: string; paths: number; size: string }>(`(() => { const s = document.querySelector("svg.ico[data-vector]"); return { stroke: s.getAttribute("stroke"), paths: s.querySelectorAll("path, circle, line, rect, polyline, polygon, ellipse").length, size: s.getAttribute("width") + "x" + s.getAttribute("height") }; })()`);
    assert(paint.stroke === "currentColor" && paint.paths > 0, `vector icons are outlines in currentColor: ${JSON.stringify(paint)}`);

    // A sprite standing in for an element's own thumbnail (no texture) stays pixel art; only type labels and pickers use the vector sprite.
    await app.key("Escape");
    await app.waitFor(`!document.querySelector(".prefsdialog")`);
    const grid = await survey(app);
    assert(grid.vectorThumbSprites === 0, `element thumbnails stay pixel art: ${JSON.stringify(grid)}`);
    await app.eval(`document.querySelector(".tile:not(.foldertile)")?.click()`);
    await app.sleep(200);

    // Back to the Workbench without a restart: the pixel glyphs return.
    await openMenu(app, en);
    await app.click(".menulist button", en["menu.preferences"]);
    await app.waitFor(`document.querySelector(".prefsdialog")`);
    await app.setValue("[data-testid=pref-look]", "workbench");
    await app.waitFor(`document.documentElement.dataset.look === "workbench"`);
    await app.sleep(300);
    const back = await survey(app);
    assert(back.vectors === 0 && back.pixelIcons === back.icons && back.pixelMarks === back.marks, `Workbench pixel glyphs are back: ${JSON.stringify(back)}`);
  } finally { await app.close(); }

  // The type picker: vector type sprites in Modern.
  const app2 = await launchApp({ project: helloWithAgents(), look: "modern", width: 1280, height: 720 });
  try {
    await app2.sleep(500);
    await app2.click(".ctxlead .abtn.primary");
    await app2.waitFor(`document.querySelector(".addpop")`);
    await app2.sleep(300);
    const s = await survey(app2);
    assert(s.typeSprites > 5 && s.vectorTypeSprites === s.typeSprites && s.vectorThumbSprites === 0, `type sprites in pickers are vectors: ${JSON.stringify(s)}`);
    await app2.shot(`${OUT}/modern-dark-en-new-element.png`);
  } finally { await app2.close(); }
}

// ---- screenshots ----
for (const lang of ["en", "tr"]) {
  const strings = read(lang);
  for (const look of baseline ? (["workbench"] as const) : (["modern"] as const)) {
    for (const theme of ["dark", "light"] as const) {
      const app = await launchApp({ project: helloWithAgents(), language: lang, theme, look, width: 1280, height: 720 });
      try {
        const name = `${look}-${theme}-${lang}`;
        await app.sleep(600);
        await shot(app, `${name}-grid`);
        await openRuby(app);
        await shot(app, `${name}-editor`);
        await openAgents(app, strings);
        await app.sleep(300);
        await shot(app, `${name}-agents`);
        await openMenu(app, strings);
        await app.sleep(200);
        await shot(app, `${name}-menu`);
        await app.key("Escape");
        await app.click(".menubar .menu", strings["menu.window"]);
        await app.click(".menulist button", strings["menu.preferences"]);
        await app.waitFor(`document.querySelector(".prefsdialog")`);
        await app.sleep(300);
        await shot(app, `${name}-preferences`);
      } finally { await app.close(); }
    }
  }
}
console.log(baseline ? "baseline screenshots taken" : "PASS vector icons");
