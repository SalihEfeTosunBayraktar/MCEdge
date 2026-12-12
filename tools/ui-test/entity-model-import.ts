/**
 * Q408: Resources > Import entity model keeps a .bbmodel as an entity model (models/<name>.bbmodel, textures under
 * textures/entity), the texture import menu always offers textures/entity, a living entity's Translucent render option is
 * stored, the Turkish Mob / Creature labels differ, and a ridable living entity shows a 3D seat preview of its model with
 * a seated player at every row of its Seats list.
 * English dark and Turkish light, each also in the other theme; screenshots go to design/408/.
 * usage: node tools/ui-test/entity-model-import.ts (after npm run build:app)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { assert, exampleProject, evidence, launchApp, type App } from "./cdp.ts";
import { addElement } from "./fixtures.ts";
import { makeTempDir } from "../test-temp.ts";

const OUT = evidence("design/408");
mkdirSync(OUT, { recursive: true });
const strings = { en: JSON.parse(readFileSync("config/ui-strings/en.json", "utf8")), tr: JSON.parse(readFileSync("config/ui-strings/tr.json", "utf8")) } as Record<"en" | "tr", Record<string, string>>;
const trType = JSON.parse(readFileSync("config/element-types/tr.json", "utf8")).living_entity as { pages: Record<string, string>; fields: Record<string, { label: string; options?: Record<string, string> }> };

// ---- A texture and a model made here: a car with a glass cabin, a green nose at its front (north, -z), per-face and box UV cubes.

function png(width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set(pixel(x, y), y * (width * 4 + 1) + 1 + x * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
/** 64 x 64: red, green, blue quadrants with a dot of white in each corner, and glass (translucent light blue) in the last. */
const texture = png(64, 64, (x, y) => {
  const corner = x % 32 < 3 && y % 32 < 3;
  if (x < 32 && y < 32) return corner ? [255, 255, 255, 255] : [200, 50, 50, 255];
  if (x >= 32 && y < 32) return corner ? [255, 255, 255, 255] : [60, 170, 70, 255];
  if (x < 32 && y >= 32) return corner ? [255, 255, 255, 255] : [60, 90, 200, 255];
  return [170, 215, 255, 110];
});
const RED = [0, 0, 32, 32], GREEN = [32, 0, 64, 32], BLUE = [0, 32, 32, 64], GLASS = [32, 32, 64, 64];
const SIDES = ["north", "east", "south", "west", "up", "down"];
let counter = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;
/** A cube with per-face UV: `uv` is one rectangle for every face, or a map of side -> rectangle / { uv, rotation }. */
const perFace = (name: string, from: number[], to: number[], uv: Record<string, number[] | { uv: number[]; rotation: number }> | number[]) => ({
  name, box_uv: false, from, to, origin: [0, 0, 0], rotation: [0, 0, 0], type: "cube", uuid: uuid(),
  faces: Object.fromEntries(SIDES.map((side) => {
    const face = Array.isArray(uv) ? uv : uv[side] ?? RED;
    return [side, { texture: 0, ...(Array.isArray(face) ? { uv: face } : face) }];
  })),
});
const boxCube = (name: string, from: number[], to: number[], offset: number[]) => ({
  name, box_uv: true, from, to, origin: [0, 0, 0], rotation: [0, 0, 0], uv_offset: offset, type: "cube", uuid: uuid(),
  faces: Object.fromEntries(SIDES.map((side) => [side, { uv: [0, 0, 1, 1], texture: 0 }])),
});
const cubes = [
  perFace("chassis", [-12, 4, -24], [12, 12, 24], { north: BLUE, south: GREEN, east: RED, west: RED, up: RED, down: BLUE }),
  perFace("nose", [-4, 6, -28], [4, 10, -24], GREEN),
  perFace("cabin", [-11, 12, -10], [11, 40, 14], { north: GLASS, east: GLASS, south: GLASS, west: GLASS, up: { uv: BLUE, rotation: 90 }, down: GLASS }),
  ...[[-14, -18], [10, -18], [-14, 14], [10, 14]].map(([x, z], i) => boxCube(`wheel_${i}`, [x, 0, z], [x + 4, 8, z + 8], [0, 48])),
];
const bbmodel = {
  meta: { format_version: "4.10", model_format: "modded_entity", box_uv: true }, name: "testcar", resolution: { width: 64, height: 64 },
  elements: cubes, outliner: [{ name: "body", origin: [0, 0, 0], rotation: [0, 0, 0], uuid: uuid(), children: cubes.map((c) => c.uuid) }],
  textures: [{ name: "testcar.png", source: `data:image/png;base64,${texture.toString("base64")}` }],
};
const SEATS = [{ x: -0.3, y: 0.95, z: 0.25 }, { x: 0.3, y: 0.95, z: 0.25 }, { x: -0.3, y: 0.95, z: -0.45 }, { x: 0.3, y: 0.95, z: -0.45 }];

function makeProject(): { project: string; model: string } {
  const project = exampleProject();
  const files = makeTempDir("mcedge-entity-");
  const model = join(files, "Test Car.bbmodel");
  writeFileSync(model, JSON.stringify(bbmodel));
  addElement(project, "living_entity", "test_car", {
    mobName: "Test Car", mobModelName: "test_car", mobModelTexture: "textures/entity/test_car.png", modelWidth: 2.2, modelHeight: 2.4, mobBehaviourType: "Creature",
    ridable: true, vehicle: true, seats: SEATS,
  });
  return { project, model };
}

const menu = async (app: App, top: string, item: string) => {
  await app.click(".menu", top);
  await app.click(".menulist button", item);
};

for (const language of ["en", "tr"] as const) {
  const t = (key: string) => strings[language][key];
  const { project, model } = makeProject();
  const app = await launchApp({ project, language, theme: language === "en" ? "dark" : "light", width: 1500, height: 950 });
  const shot = async (name: string) => {
    const theme = await app.eval<string>(`document.documentElement.dataset.theme ?? ""`);
    await app.shot(`${OUT}/${name}-${language}-${theme || (language === "en" ? "dark" : "light")}.png`);
  };
  const both = async (name: string) => {
    await shot(name);
    const first = await app.eval<string>(`document.documentElement.dataset.theme ?? ""`);
    await app.setTheme(first === "light" ? "dark" : "light");
    await app.sleep(300);
    await shot(name);
    await app.setTheme(first === "light" ? "light" : "dark");
    await app.sleep(200);
  };
  try {
    await app.waitFor(`document.querySelector(".tile")`);

    // G25: textures/entity is in the texture import menu before the project has any entity texture.
    await app.click(".rtab", t("section.resources"));
    await app.waitFor(`document.querySelector(".langtabs .ltab")`);
    await app.click(`.findbar .abtn[aria-haspopup]`, t("resources.import"));
    await app.waitFor(`document.querySelector(".menulist")`);
    const items = await app.eval<string[]>(`[...document.querySelectorAll(".menulist button")].map((b) => b.textContent.trim())`);
    assert(items.includes(t("resources.importInto").replace("{folder}", "textures/entity")), `${language}: textures/entity in the import menu: ${JSON.stringify(items)}`);
    await shot("texture-import-menu");
    await app.key("Escape");

    // G25: Import entity model keeps the .bbmodel (menu in English, the Models tab's button in Turkish).
    await app.mockDialogs({ open: [model] });
    if (language === "en") await menu(app, t("menu.resources"), t("menu.importEntityModel"));
    else {
      await app.click(".langtabs .ltab", t("resources.tab.models"));
      await app.click(".ctxlead .abtn, .findbar .abtn", t("files.import.entityModel"));
    }
    await app.waitFor(`[...document.querySelectorAll(".grid td")].some((td) => td.textContent === "test_car")`);
    const kept = readFileSync(join(project, "models", "test_car.bbmodel"), "utf8");
    assert(kept === readFileSync(model, "utf8"), `${language}: the .bbmodel is copied as it is`);
    assert(!existsSync(join(project, "models", "test_car.json")), `${language}: no JSON block model is made`);
    assert(existsSync(join(project, "textures", "entity", "test_car.png")) && readFileSync(join(project, "textures", "entity", "test_car.png")).equals(texture), `${language}: embedded texture in textures/entity`);
    assert(!existsSync(join(project, "textures", "block", "test_car_0.png")), `${language}: nothing goes to textures/block`);
    await app.click(".grid td", "test_car");
    await both("models-list");

    await app.click(".rtab", t("section.elements"));
    await app.click(".tile", "Test Car", { double: true });
    await app.waitFor(`document.querySelector(".edname")?.textContent === "Test Car"`);

    // G18: the translucent render option is a checkbox of the Visual page and is stored.
    const stored = () => JSON.parse(readFileSync(join(project, "elements", "living_entities", "test_car.json"), "utf8")) as Record<string, unknown>;
    assert(stored().translucentRender === false, `${language}: translucent render starts off`);
    await app.click(`.frow[data-field=translucentRender] input[type=checkbox]`);
    for (let i = 0; i < 60 && stored().translucentRender !== true; i++) await app.sleep(100);
    assert(stored().translucentRender === true, `${language}: translucent render stored`);
    await both("translucent-option");

    // G21 / G24: the seat preview on the Behavior page draws the model and a player at every seat.
    await app.click(".pageindex .pgi", language === "en" ? "Behavior" : trType.pages.behaviour);
    // G26: the Mob and Creature options read differently in Turkish.
    const options = await app.eval<string[]>(`[...document.querySelectorAll(".frow[data-field=mobBehaviourType] option")].map((o) => o.textContent.trim())`);
    const label = (value: string) => (language === "tr" ? trType.fields.mobBehaviourType.options![value] : value);
    assert(options.length === 3 && new Set(options).size === 3, `${language}: three distinct behavior types: ${JSON.stringify(options)}`);
    assert(options[0] === label("Mob") && options[1] === label("Creature"), `${language}: Mob / Creature labels: ${JSON.stringify(options)}`);
    assert(language === "en" || (options[0] === "Düşman tarzı yaratık" && options[1] === "Pasif yaratık"), `${language}: Turkish labels: ${JSON.stringify(options)}`);

    await app.waitFor(`document.querySelector(".entityseat .seatcanvas")`);
    await app.waitFor(`document.querySelector(".entityseat .seatcanvas")?.dataset.figures === "4"`);
    await app.sleep(800);
    await app.eval(`document.querySelector(".entityseat").scrollIntoView({ block: "center" })`);
    await app.sleep(300);
    const spots = await app.eval<{ x: number; y: number }[]>(`(() => { const c = document.querySelector(".entityseat .seatcanvas"); const r = c.getBoundingClientRect();
      return ${JSON.stringify(SEATS)}.map((s) => c.seatStage.project(s.x, s.y, s.z)).map((p) => ({ x: Math.round(p.x - r.left), y: Math.round(p.y - r.top) })); })()`);
    const size = await app.eval<{ width: number; height: number }>(`(() => { const r = document.querySelector(".entityseat .seatcanvas").getBoundingClientRect(); return { width: r.width, height: r.height }; })()`);
    assert(spots.every((p) => p.x > 0 && p.x < size.width && p.y > 0 && p.y < size.height), `${language}: every seat is inside the preview: ${JSON.stringify(spots)} in ${JSON.stringify(size)}`);
    assert(new Set(spots.map((p) => `${p.x},${p.y}`)).size === 4, `${language}: four different places: ${JSON.stringify(spots)}`);
    const rows = await app.eval<string[]>(`[...document.querySelectorAll(".entityseat .seatlist li")].map((li) => li.textContent)`);
    assert(rows.length === 4 && rows[0].startsWith(t("seat.driver")) && rows[1].startsWith(t("seat.passenger")), `${language}: seat list: ${JSON.stringify(rows)}`);
    assert(await app.eval<boolean>(`!document.querySelector(".entityseat .fhelp")?.textContent.includes("size box")`), `${language}: the model is found, no missing-model note`);
    await both("seat-preview");

    // The rows of the form drive the figures: a fifth row adds a player, its X moves him, removing it takes him away.
    await app.eval(`document.querySelector(".frow[data-field=seats]")?.scrollIntoView({ block: "center" })`);
    await app.click(`.frow[data-field=seats] .mbtn`, t("list.add"));
    await app.waitFor(`document.querySelector(".entityseat .seatcanvas")?.dataset.figures === "5"`);
    await app.setValue(`.frow[data-field="seats[4].x"] input`, "0.8");
    await app.waitFor(`JSON.parse(document.querySelector(".entityseat .seatcanvas").dataset.seats)[4]?.x === 0.8`);
    for (let i = 0; i < 60 && (stored().seats as { x: number }[])[4]?.x !== 0.8; i++) await app.sleep(100);
    assert((stored().seats as { x: number }[])[4]?.x === 0.8, `${language}: the fifth seat is saved`);
    await app.click(`.frow[data-field=seats] .mbtn`, t("list.remove"));
    await app.waitFor(`document.querySelector(".entityseat .seatcanvas")?.dataset.figures === "4"`);

    // Close-ups of the figures (a larger canvas) with 4, 2 and 1 players: they sit on their own, none shows through another.
    await app.eval(`(() => { const c = document.querySelector(".entityseat .seatcanvas"); c.style.height = "640px"; c.scrollIntoView({ block: "center" }); })()`);
    await app.sleep(600);
    await both("seat-closeup-4");
    let have = 4;
    for (const count of [2, 1]) {
      for (let i = have; i > count; i--) {
        await app.eval(`document.querySelector(".frow[data-field=seats] .lrow:last-child")?.scrollIntoView({ block: "center" })`);
        await app.click(`.frow[data-field=seats] .lrow:last-child`);
        await app.click(`.frow[data-field=seats] .mbtn`, t("list.remove"));
        await app.sleep(500);
        await app.waitFor(`document.querySelector(".entityseat .seatcanvas")?.dataset.figures === "${i - 1}"`);
        await app.eval(`document.querySelector(".entityseat .seatcanvas").scrollIntoView({ block: "center" })`);
      }
      have = count;
      await app.sleep(500);
      await both(`seat-closeup-${count}`);
    }
  } finally {
    await app.close();
  }
}
console.log("PASS");
