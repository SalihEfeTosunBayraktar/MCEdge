// Q291: a fake app add-on for tests. Answers protocol 1 (docs/MODULES.md 13.5) on stdio, one JSON-RPC message per
// line: health (its version is the text of data/model.txt; a file broken.flag in its folder makes health fail),
// generate (three progress notifications, then one flat-coloured PNG per seed), cancel, unload. Exits when stdin closes.
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { deflateSync } from "node:zlib";

const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (bytes) => {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
/** A size x size PNG of one colour. */
function png(size, [r, g, b]) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => [r, g, b, 255]).flat())]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const version = () => readFileSync("data/model.txt", "utf8").trim();

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === "health") {
    if (existsSync("broken.flag")) return send({ id, error: { code: -32000, message: "fake add-on is broken" } });
    return send({ id, result: { protocol: 1, version: version(), device: "cpu", vramFreeMb: 0 } });
  }
  if (method === "generate") {
    const seeds = Array.from({ length: params.count ?? 1 }, (_, i) => (params.seed ?? 7) + i);
    for (let step = 1; step <= 3; step++) send({ method: "progress", params: { id, step, steps: 3 } });
    const images = seeds.map((seed) => png(params.size, [(seed * 40) % 256, (params.prompt.length * 20) % 256, 120]).toString("base64"));
    return send({ id, result: { images, seeds, ms: 1 } });
  }
  if (method === "cancel" || method === "unload") return send({ id, result: null });
  send({ id, error: { code: -32601, message: `unknown method ${method}` } });
});
