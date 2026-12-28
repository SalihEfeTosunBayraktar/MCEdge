import { useEffect, useRef, useState } from "react";
import mapTexts from "../../../../config/world-map.json" with { type: "json" };
import { clampToEdge, MARKER_PIXELS, minimapBox, worldMapStyle, type MarkerIcon } from "../../../../src/elements/worldMapLayout.ts";
import type { Element } from "../../../shared/api.ts";
import { language, t } from "../strings.ts";
import { TabList } from "./ui.tsx";

/**
 * Live preview of a world map (Q518), placed like the game places it (src/generator/worldMapClient.ts, same rules from
 * src/elements/worldMapLayout.ts): the minimap in its part of the screen, or the large map with its list, both over the same
 * invented land with sample waypoints. Real land is painted from the player's own world.
 */

const CANVAS = { width: 296, height: 200 };
/** Canvas pixels per GUI pixel. */
const SHARP = 2;
/** The game's window in GUI pixels: 1920 x 1080 at GUI scale 4. */
const SCREEN = { width: 480, height: 270 };
const UNKNOWN = "#14171c";
/** Blocks along the invented land; it holds the widest view (192 pixels at 4 blocks each). */
const LAND = 800;

type Point = { icon: MarkerIcon; color: string; x: number; z: number; name: string };
type Texts = keyof (typeof mapTexts)["en"];
const say = (key: Texts) => (language() === "tr" ? mapTexts.tr : mapTexts.en)[key];
const samples = (): Point[] => [
  { icon: "flag", color: "#ffd700", x: 26, z: -18, name: t("worldMap.sampleHome") },
  { icon: "chest", color: "#55c04a", x: -34, z: 22, name: t("worldMap.sampleShop") },
  { icon: "exclamation", color: "#4a8cff", x: 210, z: -120, name: t("worldMap.sampleQuest") },
  { icon: "skull", color: "#e04040", x: 8, z: 46, name: say("death") },
];

/** Smooth noise of 0..1 with bumps `size` blocks wide. */
function noise(x: number, z: number, size: number): number {
  const at = (i: number, k: number) => { const n = Math.sin(i * 127.1 + k * 311.7 + size) * 43758.5453; return n - Math.floor(n); };
  const i = Math.floor(x / size), k = Math.floor(z / size), smooth = (v: number) => v * v * (3 - 2 * v);
  const u = smooth(x / size - i), v = smooth(z / size - k);
  return (at(i, k) * (1 - u) + at(i + 1, k) * u) * (1 - v) + (at(i, k + 1) * (1 - u) + at(i + 1, k + 1) * u) * v;
}

/** The invented land, painted by the game's rules: a column's colour, brighter when higher than the one north of it, water by its depth. */
let land: HTMLCanvasElement | undefined;
function landCanvas(): HTMLCanvasElement {
  if (land) return land;
  land = Object.assign(document.createElement("canvas"), { width: LAND, height: LAND });
  const picture = new ImageData(LAND, LAND);
  const height = (x: number, z: number) => Math.floor(38 + noise(x, z, 90) * 34 + noise(x, z, 24) * 10 + noise(x, z, 7) * 3);
  const sea = 58;
  for (let x = 0; x < LAND; x++) {
    let north = height(x, -1);
    for (let z = 0; z < LAND; z++) {
      const h = height(x, z), depth = sea - h;
      const tree = h > sea + 3 && noise(x, z, 40) > 0.55 && noise(x, z, 3) > 0.6;
      const color = depth > 0 ? [64, 64, 255] : h <= sea + 1 ? [247, 233, 163] : tree ? [0, 124, 0] : h > 78 ? [112, 112, 112] : [127, 178, 56];
      const bright = depth > 0 ? (depth > 9 ? 180 : depth > 4 ? 220 : 255) : h > north ? 255 : h < north ? 180 : 220;
      picture.data.set([...color.map((c) => (c * bright) / 255), 255], (z * LAND + x) * 4);
      north = h;
    }
  }
  land.getContext("2d")!.putImageData(picture, 0, 0);
  return land;
}

const icons = new Map<string, HTMLCanvasElement>();
function icon(name: MarkerIcon | "arrow", color: string): HTMLCanvasElement {
  const key = `${name}${color}`;
  let canvas = icons.get(key);
  if (!canvas) {
    canvas = Object.assign(document.createElement("canvas"), { width: 9, height: 9 });
    const g = canvas.getContext("2d")!;
    MARKER_PIXELS[name].forEach((row, y) => [...row].forEach((c, x) => {
      if (c === ".") return;
      g.fillStyle = c === "o" ? color : "#101010";
      g.fillRect(x, y, 1, 1);
    }));
    icons.set(key, canvas);
  }
  return canvas;
}

export function MapPreview({ draft }: { draft: Element }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const style = worldMapStyle(draft);
  const [chosen, setTab] = useState<"hud" | "full">("hud");
  const tab = style.minimap ? chosen : "full";

  useEffect(() => {
    const g = canvas.current?.getContext("2d");
    if (!g) return;
    g.setTransform(SHARP, 0, 0, SHARP, 0, 0);
    g.imageSmoothingEnabled = false;
    g.font = "8px monospace";
    g.textBaseline = "top";
    const { width, height } = CANVAS;
    const fill = (x: number, y: number, w: number, h: number, color: string) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
    const text = (s: string, x: number, y: number, color: string) => { g.fillStyle = color; g.fillText(s, x, y); };
    /** The land around the player at x, y, `half` pixels each way. */
    const ground = (x: number, y: number, halfX: number, halfY: number, zoom: number) =>
      g.drawImage(landCanvas(), LAND / 2 - halfX * zoom, LAND / 2 - halfY * zoom, halfX * 2 * zoom, halfY * 2 * zoom, x - halfX, y - halfY, halfX * 2, halfY * 2);
    const marker = (point: Point, x: number, y: number) => g.drawImage(icon(point.icon, point.color), Math.floor(x) - 4, Math.floor(y) - 4);

    if (tab === "hud") {
      fill(0, 0, width, height, getComputedStyle(g.canvas).getPropertyValue("--slot") || "#15100c");
      const box = minimapBox(style, SCREEN.width, SCREEN.height), half = box.size / 2;
      // The part of the screen the minimap is in.
      const part = (at: number, view: number, screen: number) => Math.min(Math.max(0, Math.round(at + half - view / 2)), screen - view);
      const x = box.x - part(box.x, width, SCREEN.width), y = box.y - part(box.y, height, SCREEN.height);
      g.canvas.dataset.box = JSON.stringify({ x, y, size: box.size });
      fill(x - 1, y - 1, box.size + 2, box.size + 2, style.frameColor);
      ground(x + half, y + half, half, half, style.zoom);
      for (const point of samples()) {
        const at = clampToEdge(point.x / style.zoom, point.z / style.zoom, half - 5);
        marker(point, x + half + at.x, y + half + at.y);
      }
      g.drawImage(icon("arrow", "#ffffff"), x + half - 4.5, y + half - 4.5);
      if (!style.showCoordinates) return;
      const at = "128 64 -40";
      text(at, x + (box.size - g.measureText(at).width) / 2, y + box.size + 3, "#e0e0e0");
      return;
    }
    const panel = Math.min(124, Math.floor(width / 3)), map = width - panel, zoom = style.zoom;
    fill(0, 0, width, height, UNKNOWN);
    ground(map / 2, height / 2, map / 2, height / 2, zoom);
    for (const point of samples()) {
      const x = map / 2 + point.x / zoom, y = height / 2 + point.z / zoom;
      if (x > map + 40) continue;
      marker(point, x, y);
      text(point.name, x - g.measureText(point.name).width / 2, y + 7, "#ffffff");
    }
    g.drawImage(icon("arrow", "#ffffff"), map / 2 - 4.5, height / 2 - 4.5);
    fill(map, 0, panel, height, "#1c2027");
    fill(map, 0, 1, height, "#3a414d");
    const fit = (s: string, w: number) => { let cut = s; while (cut && g.measureText(cut === s ? s : `${cut}...`).width > w) cut = cut.slice(0, -1); return cut === s ? s : `${cut}...`; };
    text(say("waypoints"), map + 6, 6, "#e6e6e6");
    samples().forEach((point, i) => {
      g.drawImage(icon(point.icon, point.color), map + 5, 22 + i * 14);
      text(fit(point.name, panel - 38), map + 18, 23 + i * 14, "#e6e6e6");
      fill(width - 13, 23 + i * 14, 8, 8, "#8a919c");
      fill(width - 12, 24 + i * 14, 6, 6, UNKNOWN);
      fill(width - 11, 25 + i * 14, 4, 4, "#e6e6e6");
    });
    const buttons = [say("position"), ...(style.minimap ? [say("minimap_on"), `${say("minimap_zoom")}: ${1 / zoom}x`] : [])];
    buttons.forEach((label, i) => {
      const y = height - (buttons.length - i) * 18 - 2, shown = fit(label, panel - 14);
      fill(map + 4, y, panel - 8, 16, "#2b313b");
      text(shown, map + 4 + (panel - 8 - g.measureText(shown).width) / 2, y + 4, "#e6e6e6");
    });
  });

  return (
    <aside className="formpreview bubblepreview" aria-label={t("preview.title")}>
      <div className="pvtitle">{t("preview.title")}</div>
      {style.minimap && (
        <TabList className="radialtabs" label={t("preview.title")}>
          {(["hud", "full"] as const).map((id) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "abtn on" : "abtn"} data-testid={`map-tab-${id}`} onClick={() => setTab(id)}>
              {t(id === "hud" ? "worldMap.tabHud" : "worldMap.tabFull")}
            </button>
          ))}
        </TabList>
      )}
      <canvas ref={canvas} className="pixel mapcanvas" width={CANVAS.width * SHARP} height={CANVAS.height * SHARP} data-testid="map-preview" data-tab={tab} />
      <p className="fhelp">{t("worldMap.previewHint")}</p>
    </aside>
  );
}
