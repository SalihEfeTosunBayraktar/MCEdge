/**
 * Q318: what the structure preview draws: the blocks that can be seen (a block with an air or see-through neighbour, or
 * on the edge), sorted by layer, each as a translation matrix and a colour for one instanced cube mesh. Pure and typed-array
 * based, so it runs in a worker and its result is transferred, not copied.
 */
import type { StructureData } from "./structureNbt.ts";

export interface StructureVoxels {
  size: [number, number, number];
  /** Blocks in the template (air excluded) and how many are drawn. */
  blocks: number;
  drawn: number;
  /** Block kinds in the template, most used first (the legend shows the first few). */
  kinds: { name: string; count: number; color: string }[];
  /** 16 floats per drawn block (a translation matrix), sorted by y. */
  matrices: Float32Array;
  /** 3 floats per drawn block (linear RGB). */
  colors: Float32Array;
  /** First drawn block of each layer; one more entry than the structure is tall. */
  layerStart: Uint32Array;
}

/** Cells of the occupancy grid a template may take (a 400 x 400 x 400 template is 64 M). */
const MAX_CELLS = 64_000_000;

const EMPTY = /^(minecraft:)?(air|cave_air|void_air|structure_void)$/;
/** Blocks that do not hide the block behind them. */
const OPEN = /glass|leaves|water|lava|barrier|ice$|bars|fence|torch|door|ladder|vine|flower|grass|fern|sapling|rail|fire|web|chain|lantern/;

const KEYWORDS: [RegExp, number][] = [
  [/water|bubble/, 0x3a6fd8], [/lava|magma|fire|shroomlight/, 0xe8641a], [/glass|ice/, 0xa8d8e8], [/snow|quartz|white|diorite|calcite/, 0xeeeeee],
  [/leaves|grass|moss|fern|vine|lime|green|slime|azalea/, 0x4c8a34], [/dirt|mud|podzol|rooted|coarse|path|farmland|brown|soul_/, 0x7a5a3a],
  [/sand|end_stone|birch|bamboo|yellow|hay|gold|sponge|honey/, 0xd8c88a], [/log|wood|plank|stem|hyphae|oak|chest|barrel|crafting|bookshelf|door|fence|stair/, 0x9c7a46],
  [/spruce|dark_oak|jungle/, 0x5a4026], [/acacia|orange|copper|terracotta|brick|red|nether|crimson|granite|mushroom/, 0xb5533a],
  [/blue|lapis|prismarine|warped|cyan/, 0x3e7eaa], [/purple|magenta|pink|amethyst|chorus|purpur/, 0x9a5cb0],
  [/iron|stone|cobble|andesite|slate|deepslate|basalt|tuff|gravel|gray|grey|coal|obsidian|bedrock|blackstone|black|smooth/, 0x7d7f84],
  [/diamond|emerald/, 0x4ee0c0],
];

/** A block's colour (sRGB): by what its name says, else a stable colour from the name. */
export function blockColor(name: string): number {
  const id = name.replace(/^minecraft:/, "");
  for (const [pattern, rgb] of KEYWORDS) if (pattern.test(id)) return rgb;
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  const hue = (h >>> 0) % 360;
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    return 0.55 - 0.3 * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return (Math.round(f(0) * 255) << 16) | (Math.round(f(8) * 255) << 8) | Math.round(f(4) * 255);
}
const hex = (rgb: number) => `#${rgb.toString(16).padStart(6, "0")}`;
const linear = (channel: number) => Math.pow(channel / 255, 2.2);

export function buildVoxels(data: StructureData): StructureVoxels {
  const [sx, sy, sz] = data.size;
  if (sx <= 0 || sy <= 0 || sz <= 0 || sx * sy * sz > MAX_CELLS) throw new Error("structure.tooBig");
  const empty = data.palette.map((n) => EMPTY.test(n));
  const open = data.palette.map((n) => EMPTY.test(n) || OPEN.test(n));
  // 0 = nothing there, 1 = a block that hides its neighbours, 2 = a see-through block.
  const grid = new Uint8Array(sx * sy * sz);
  const at = (x: number, y: number, z: number) => (y * sz + z) * sx + x;
  const usable = (i: number) => {
    const s = data.state[i];
    const x = data.x[i], y = data.y[i], z = data.z[i];
    return s >= 0 && s < empty.length && !empty[s] && x >= 0 && y >= 0 && z >= 0 && x < sx && y < sy && z < sz;
  };
  const perState = new Float64Array(data.palette.length);
  let blocks = 0;
  for (let i = 0; i < data.count; i++) {
    if (!usable(i)) continue;
    grid[at(data.x[i], data.y[i], data.z[i])] = open[data.state[i]] ? 2 : 1;
    perState[data.state[i]]++;
    blocks++;
  }
  const hidden = (x: number, y: number, z: number) => x >= 0 && y >= 0 && z >= 0 && x < sx && y < sy && z < sz && grid[at(x, y, z)] === 1;
  // Layer by layer (counting sort on y): the drawn blocks of each layer are contiguous.
  const layerStart = new Uint32Array(sy + 1);
  const seen: number[] = [];
  for (let i = 0; i < data.count; i++) {
    if (!usable(i)) continue;
    const x = data.x[i], y = data.y[i], z = data.z[i];
    if (hidden(x - 1, y, z) && hidden(x + 1, y, z) && hidden(x, y - 1, z) && hidden(x, y + 1, z) && hidden(x, y, z - 1) && hidden(x, y, z + 1)) continue;
    seen.push(i);
    layerStart[y + 1]++;
  }
  for (let y = 0; y < sy; y++) layerStart[y + 1] += layerStart[y];
  const next = layerStart.slice(0, sy);
  const matrices = new Float32Array(seen.length * 16);
  const colors = new Float32Array(seen.length * 3);
  const stateColor = data.palette.map(blockColor);
  for (const i of seen) {
    const slot = next[data.y[i]]++;
    const m = slot * 16;
    matrices[m] = matrices[m + 5] = matrices[m + 10] = matrices[m + 15] = 1;
    matrices[m + 12] = data.x[i];
    matrices[m + 13] = data.y[i];
    matrices[m + 14] = data.z[i];
    const rgb = stateColor[data.state[i]];
    colors[slot * 3] = linear((rgb >> 16) & 255);
    colors[slot * 3 + 1] = linear((rgb >> 8) & 255);
    colors[slot * 3 + 2] = linear(rgb & 255);
  }
  // Kinds: palette states of one block id (stairs facing different ways) count together.
  const byName = new Map<string, number>();
  data.palette.forEach((n, s) => perState[s] && byName.set(n, (byName.get(n) ?? 0) + perState[s]));
  const kinds = [...byName].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count, color: hex(blockColor(name)) }));
  return { size: data.size, blocks, drawn: seen.length, kinds, matrices, colors, layerStart };
}
