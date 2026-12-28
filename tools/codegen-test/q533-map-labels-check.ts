// Q533: the large map: names of waypoints close to each other were drawn on top of each other, and the line of help at the
// bottom was cut off where the map is narrow. Generated code on every engine (no Gradle); the painter's rules (which side of
// its marker a name goes, who gives way, line breaks) run in plain Java (JDK 21).
// The screen itself is compiled by q530-large-animation-check.ts --run. Not verified (needs a game client): how it looks.
// usage: node tools/codegen-test/q533-map-labels-check.ts
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import texts from "../../config/world-map.json" with { type: "json" };
import { listEngines } from "../../src/engines/registry.ts";
import { blockProject } from "./block-kit.ts";

const ROOT = join(import.meta.dirname, "../..");
const p = blockProject("labelq", []);
p.write("world_map", "atlas", {});
let painter = "";
for (const e of listEngines()) {
  p.generate(e.id);
  const java = (path: string) => readFileSync(["main", "client"].map((set) => join(p.dir, "out", e.id, `src/${set}/java/dev/mcedge/labelq/procedures/${path}.java`)).find(existsSync)!, "utf8");
  const screen = java("client/WorldMapScreen");
  assert.match(screen, /WorldMapPainter\.labelSides\(/, `${e.id}: names make room for each other`);
  assert.match(screen, /WorldMapPainter\.wrap\(say\(WorldMap\.PLAYER_WAYPOINTS \? "hint" : "hint_given"\)/, `${e.id}: the help breaks into lines`);
  const own = java("WorldMapPainter");
  assert.equal(painter || own, own, "one painter for every engine");
  painter = own;
  console.log(`${e.id}: generated code OK`);
}

const jdk = join(process.env.MCEDGE_TOOLCHAINS ?? join(ROOT, ".toolchains"), "jdk-21.0.12.1+1/bin");
if (!existsSync(join(jdk, "javac.exe"))) {
  console.log(`SKIP the label rules: no ${jdk}`);
  process.exit(0);
}
const src = join(p.dir, "plain");
mkdirSync(src, { recursive: true });
writeFileSync(join(src, "WorldMapPainter.java"), painter);
writeFileSync(join(src, "Check.java"), `import dev.mcedge.labelq.procedures.WorldMapPainter;
public class Check {
    static void show(String name, Object value) { System.out.println(name + "=" + value); }
    /** Pixels two drawn names share, as the screen draws them: whole pixels, 9 high. */
    static int shared(int[] sides, double[] x, double[] y, int[] width) {
        int n = 0;
        for (int i = 0; i < x.length; i++) for (int k = 0; k < i; k++) {
            if (sides[i] < 0 || sides[k] < 0) continue;
            int left = Math.max(WorldMapPainter.labelX(sides[i], x[i], width[i]), WorldMapPainter.labelX(sides[k], x[k], width[k]));
            int right = Math.min(WorldMapPainter.labelX(sides[i], x[i], width[i]) + width[i], WorldMapPainter.labelX(sides[k], x[k], width[k]) + width[k]);
            int top = Math.max(WorldMapPainter.labelY(sides[i], y[i]), WorldMapPainter.labelY(sides[k], y[k])), bottom = Math.min(WorldMapPainter.labelY(sides[i], y[i]), WorldMapPainter.labelY(sides[k], y[k])) + 9;
            if (right > left && bottom > top) n += (right - left) * (bottom - top);
        }
        return n;
    }
    static String sides(double[] x, double[] y, int[] width) { return java.util.Arrays.toString(WorldMapPainter.labelSides(x, y, width)); }
    public static void main(String[] args) throws Exception {
        show("alone", sides(new double[] {100, 300}, new double[] {100, 100}, new int[] {60, 60}));
        // Two markers side by side, two at the same place, four at the same place, five at the same place.
        show("side by side", sides(new double[] {100, 112}, new double[] {100, 101}, new int[] {60, 48}));
        show("same place", sides(new double[] {100, 100}, new double[] {100, 100}, new int[] {60, 48}));
        show("crowd", sides(new double[] {100, 100, 100, 100, 100}, new double[] {100, 100, 100, 100, 100}, new int[] {60, 48, 30, 30, 30}));
        // A marker right under another: that one's name does not cover it.
        show("marker below", sides(new double[] {100, 100}, new double[] {100, 111}, new int[] {60, 48}));
        // Many at random: never two over each other, and the same choice wherever the map is dragged to.
        java.util.Random random = new java.util.Random(5);
        int shared = 0, moved = 0, named = 0;
        for (int round = 0; round < 200; round++) {
            int n = 40;
            double[] x = new double[n], y = new double[n], x2 = new double[n], y2 = new double[n];
            int[] width = new int[n];
            double dx = random.nextDouble() * 50, dy = random.nextDouble() * 50;
            for (int i = 0; i < n; i++) {
                x[i] = random.nextInt(4000) / 8.0; y[i] = random.nextInt(2000) / 8.0; width[i] = 10 + random.nextInt(90);
                x2[i] = x[i] + dx; y2[i] = y[i] + dy;
            }
            int[] sides = WorldMapPainter.labelSides(x, y, width);
            for (int side : sides) if (side >= 0) named++;
            shared += shared(sides, x, y, width) + shared(sides, x2, y2, width);
            if (!java.util.Arrays.equals(sides, WorldMapPainter.labelSides(x2, y2, width))) moved++;
            // The one under the mouse is always named, wider than before; those in its way are not.
            int over = random.nextInt(n);
            width[over] += 40;
            WorldMapPainter.nameFirst(sides, x, y, width, over);
            if (sides[over] < 0) shared += 1000000;
            shared += shared(sides, x, y, width);
        }
        show("random", shared + " " + moved + " " + (named > 200 * 40 / 2));
        // A font of 6 pixels to a character.
        java.util.function.ToIntFunction<String> six = s -> s.length() * 6;
        for (String line : new String(java.nio.file.Files.readAllBytes(java.nio.file.Paths.get(args[0])), "UTF-8").split("\\n")) {
            for (int width : new int[] {1000, 256, 114, 20, 1}) {
                java.util.List<String> lines = WorldMapPainter.wrap(line, width, six);
                boolean fits = lines.stream().allMatch(s -> s.length() * 6 <= width || s.length() == 1);
                boolean whole = String.join("", lines).replace(" ", "").equals(line.replace(" ", ""));
                System.out.println("wrap " + width + "=" + lines.size() + " " + fits + " " + whole);
            }
        }
        show("empty", WorldMapPainter.wrap("", 100, six).size());
    }
}
`);
const languages = [texts.en, texts.tr];
writeFileSync(join(src, "lines.txt"), [...languages.map((t) => t.hint), "地図を動かすにはドラッグ"].join("\n"));
const compiled = spawnSync(join(jdk, "javac.exe"), ["-encoding", "UTF-8", "-d", join(src, "out"), join(src, "WorldMapPainter.java"), join(src, "Check.java")], { encoding: "utf8", windowsHide: true });
assert.equal(compiled.status, 0, compiled.stderr);
const ran = spawnSync(join(jdk, "java.exe"), ["-cp", join(src, "out"), "Check", join(src, "lines.txt")], { encoding: "utf8", windowsHide: true });
assert.equal(ran.status, 0, ran.stderr);
const lines = ran.stdout.trim().split(/\r?\n/);
if (process.env.SHOW) console.log(lines.join("\n"));
const got = Object.fromEntries(lines.map((l) => l.split("=")));
// 0 under the marker, 1 over it, 2 right, 3 left, -1 not named until the mouse is on it.
assert.equal(got.alone, "[0, 0]");
assert.equal(got["side by side"], "[0, 1]");
assert.equal(got["same place"], "[0, 1]");
assert.equal(got.crowd, "[0, 1, 2, 3, -1]");
assert.equal(got["marker below"], "[1, 0]");
assert.equal(got.random, "0 0 true");
const wraps = lines.filter((l) => l.startsWith("wrap "));
assert.equal(wraps.length, 15);
assert.ok(wraps.every((l) => l.endsWith(" true true")), wraps.join("\n"));
assert.deepEqual(wraps.filter((l) => l.startsWith("wrap 1000=")).map((l) => l[10]), ["1", "1", "1"]);
assert.equal(got.empty, "0");
console.log("q533-map-labels-check OK");
