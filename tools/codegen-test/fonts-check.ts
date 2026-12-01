// Q359: project fonts. On the font fixture (tools/codegen-test/fonts/fixture.ts) and on every engine without Gradle:
// assets/<modid>/font/<name>.json with the provider fields the game reads (ttf: file under font/, size, oversample, shift;
// bitmap: file under textures/, height, ascent, 16 rows of chars, and minecraft:include/space first on 1.21.5 and 26.x
// only), the font files copied; GUI labels and buttons and overlay labels styled with Style.withFont (a ResourceLocation on
// 1.16.5 and 1.21.5, a FontDescription.Resource on 26.3); the toast, hologram and bubble JSON naming the resolved font and
// their renderers building a Style from it. A label naming a font the project lacks is a warning (not blocking) and is
// drawn in the default font; so are the texts of a font deleted from Resources.
// `--build [engine...]` then compiles the fixture on the engines with Gradle, with no javac [removal] warning.
// usage: node tools/codegen-test/fonts-check.ts [--build [engine...]]
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { listEngines } from "../../src/engines/registry.ts";
import { blocksBuild, classify } from "../../src/ir/problems.ts";
import { loadProblemSettings, loadProject } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { addTestFonts, DOTS, fontProject, SLANT } from "./fonts/fixture.ts";

const ROOT = join(import.meta.dirname, "../..");
let failed = false;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed = true;
};
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
const project = fontProject();
const MOD = "hellomcedge";
const generate = (engine: string) => spawnSync("node", ["src/cli.ts", "build", project, "--target", engine, "--no-gradle"], { cwd: ROOT, encoding: "utf8" });
const javaOf = (engine: string, suffix: string) => {
  const file = walk(join(project, "out", engine, "src/main/java")).find((f) => f.endsWith(suffix));
  return file ? readFileSync(file, "utf8") : "";
};
/** The source line that uses the lang key ending in `name`. */
const lineOf = (code: string, name: string) => code.split("\n").find((l) => l.includes(`.${name}")`)) ?? "";
const fontArg: Record<string, (id: string) => string> = {
  "1.16.5": (id) => `withFont(new net.minecraft.util.ResourceLocation("${id}"))`,
  "1.21.5": (id) => `withFont(net.minecraft.resources.ResourceLocation.parse("${id}"))`,
  "26.3": (id) => `withFont(new net.minecraft.network.chat.FontDescription.Resource(net.minecraft.resources.Identifier.parse("${id}")))`,
};

// Problems: the label naming no_such_font is a warning that does not block the build.
const issues = classify(validateProject(loadProject(project), project), loadProblemSettings(project)).shown;
const missing = issues.filter((i) => i.code === "fontMissing");
check(missing.length === 1 && missing[0].path === "gui/fontgui.components[4].font" && missing[0].severity === "warning" && !blocksBuild(missing),
  `a missing font is one warning on its widget: ${JSON.stringify(missing)}`);

for (const engine of listEngines()) {
  const e = engine.id;
  const mc = engine.minecraft === "1.16.5" ? "1.16.5" : engine.minecraft.startsWith("1.21") ? "1.21.5" : "26.3";
  const gen = generate(e);
  if (gen.status !== 0) { check(false, `${e}: generate\n${gen.stdout.slice(-1500)}${gen.stderr.slice(-1500)}`); continue; }
  const assets = join(project, "out", e, "src/main/resources/assets", MOD);
  const json = (path: string) => JSON.parse(readFileSync(join(assets, path), "utf8"));
  const dots = json(`font/${DOTS}.json`).providers;
  check(dots.length === 1 && dots[0].type === "ttf" && dots[0].file === `${MOD}:${DOTS}.ttf` && dots[0].size === 18 && dots[0].oversample === 4
    && JSON.stringify(dots[0].shift) === "[0,0]" && !("skip" in dots[0]), `${e}: ttf provider ${JSON.stringify(dots)}`);
  check(readFileSync(join(assets, `font/${DOTS}.ttf`)).equals(readFileSync(join(project, `fonts/${DOTS}.ttf`))), `${e}: the .ttf is copied to font/`);
  const slant = json(`font/${SLANT}.json`).providers;
  const bitmap = slant[slant.length - 1];
  check(bitmap.type === "bitmap" && bitmap.file === `${MOD}:font/${SLANT}.png` && bitmap.height === 8 && bitmap.ascent === 7 && bitmap.chars.length === 16
    && bitmap.chars[4] === "@ABCDEFGHIJKLMNO" && bitmap.chars[0] === "\u0000".repeat(16), `${e}: bitmap provider (16 rows, cell n is code point n)`);
  check(mc === "1.16.5" ? slant.length === 1 : slant.length === 2 && slant[0].type === "reference" && slant[0].id === "minecraft:include/space",
    `${e}: ${mc === "1.16.5" ? "no reference provider (1.16.5 has none)" : "the space from minecraft:include/space"}`);
  check(existsSync(join(assets, `textures/font/${SLANT}.png`)), `${e}: the bitmap PNG is copied to textures/font/`);

  const screen = javaOf(e, "FontguiScreen.java");
  check(lineOf(screen, "dots").includes(fontArg[mc](`${MOD}:${DOTS}`)), `${e}: GUI label in the ttf font`);
  check(lineOf(screen, "slant").includes(fontArg[mc](`${MOD}:${SLANT}`)), `${e}: GUI label in the bitmap font`);
  check(lineOf(screen, "alt").includes(fontArg[mc]("minecraft:alt")), `${e}: GUI label in minecraft:alt`);
  check(!lineOf(screen, "plain").includes("withFont") && lineOf(screen, "plain").includes(".plain\")"), `${e}: a label without a font is drawn as before`);
  check(!lineOf(screen, "gone").includes("withFont") && lineOf(screen, "gone") !== "", `${e}: a label naming a missing font falls back to the default font`);
  check(lineOf(screen, "btn").includes(fontArg[mc](`${MOD}:${DOTS}`)), `${e}: button text in the ttf font`);
  const hud = javaOf(e, "ModOverlays.java");
  check(lineOf(hud, "hud_dots").includes(fontArg[mc](`${MOD}:${DOTS}`)) && lineOf(hud, "hud_slant").includes(fontArg[mc](`${MOD}:${SLANT}`)), `${e}: overlay labels in their fonts`);

  // The data-driven renderers read the font id from their JSON.
  check(json("toasts.json").toasts.fonttoast.font === `${MOD}:${DOTS}`, `${e}: toasts.json names the toast's font`);
  check(json("holograms.json").holograms.fontholo.font === `${MOD}:${SLANT}`, `${e}: holograms.json names the hologram's font`);
  check(json("bubbles.json").styles.fontbubble.font === `${MOD}:${DOTS}` && json("bubbles.json").styles.default.font === "", `${e}: bubbles.json names the caption font (the built-in bubble none)`);
  const styleOf = fontArg[mc]("x").replace('"x"', "fontId");
  for (const [file, what] of [["ToastRender.java", "toast"], ["ModHolograms.java", "hologram"], ["ModBubbles.java", "bubble"]]) {
    check(javaOf(e, file).includes(`.Style.EMPTY.${styleOf}`), `${e}: the ${what} renderer builds its text Style from the font id`);
  }
}

// A font deleted from the project: its texts fall back (no withFont) and each is reported.
rmSync(join(project, `fonts/${SLANT}.png`));
const after = validateProject(loadProject(project), project).filter((i) => i.code === "fontMissing").map((i) => i.path).sort();
check(JSON.stringify(after) === JSON.stringify(["gui/fontgui.components[1].font", "gui/fontgui.components[4].font", "hologram/fontholo.font", "overlay/fonthud.components[1].font"]),
  `a deleted font is reported on every text using it: ${JSON.stringify(after)}`);
const gen = generate("neoforge-26.3");
const assets = join(project, "out", "neoforge-26.3", "src/main/resources/assets", MOD);
check(gen.status === 0 && !lineOf(javaOf("neoforge-26.3", "FontguiScreen.java"), "slant").includes("withFont")
  && JSON.parse(readFileSync(join(assets, "holograms.json"), "utf8")).holograms.fontholo.font === "", "neoforge-26.3: texts of the deleted font are generated in the default font");

if (process.argv.includes("--build")) {
  // The deleted font comes back, so every font path compiles.
  rmSync(join(project, "out"), { recursive: true, force: true });
  addTestFonts(project);
  const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  for (const engine of listEngines().map((e) => e.id).filter((e) => !only.length || only.includes(e))) {
    if (existsSync("C:/BrainOS/.ingame")) { console.log("INGAME: stop"); process.exit(2); }
    const r = spawnSync("node", ["src/cli.ts", "build", project, "--target", engine], { cwd: ROOT, encoding: "utf8" });
    check(r.status === 0, `${engine}: Gradle build${r.status === 0 ? "" : `\n${r.stdout.slice(-3000)}`}`);
    const buildLog = join(project, "out", engine, "build", "mcedge-build.log");
    const removal = (existsSync(buildLog) ? readFileSync(buildLog, "utf8") : "").split("\n").filter((l) => l.includes("[removal]"));
    check(existsSync(buildLog) && !removal.length, `${engine}: no [removal] warnings${removal.length ? ` (${removal.length})\n${removal.slice(0, 3).join("\n")}` : ""}`);
  }
}
console.log(failed ? "FAIL" : "PASS");
process.exit(failed ? 1 : 0);
