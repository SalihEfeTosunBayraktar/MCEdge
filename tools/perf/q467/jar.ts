// Q467: entries of a jar (name -> CRC-32 and size) from its central directory, to compare two builds' jars by content.
// usage as a script: node tools/perf/q467/jar.ts <a.json> <b.json>  (files written by measure.ts) -> prints differences
import { readFileSync } from "node:fs";

export function jarEntries(file: string): Record<string, string> {
  const buf = readFileSync(file);
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error(`not a zip: ${file}`);
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    const crc = buf.readUInt32LE(p + 16);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extra = buf.readUInt16LE(p + 30);
    const comment = buf.readUInt16LE(p + 32);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    out[name] = `${crc.toString(16).padStart(8, "0")}:${size}`;
    p += 46 + nameLen + extra + comment;
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

if (import.meta.filename === process.argv[1]) {
  const [a, b] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, "utf8")) as Record<string, string>);
  const diff = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);
  for (const k of diff) console.log(`${k}: ${a[k] ?? "-"} -> ${b[k] ?? "-"}`);
  console.log(`${Object.keys(a).length} vs ${Object.keys(b).length} entries, ${diff.length} differ`);
  process.exitCode = diff.length ? 1 : 0;
}
