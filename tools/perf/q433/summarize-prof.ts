// Q433: summarises a .cpuprofile: self time by bucket (fs / zlib / crypto / JSON / GC / own source folder / other node internals) and the top self-time functions.
// usage: node tools/perf/q433/summarize-prof.ts <file.cpuprofile> [top=15]
import { readFileSync } from "node:fs";

const [file, topArg] = process.argv.slice(2);
const prof = JSON.parse(readFileSync(file, "utf8")) as { nodes: { id: number; callFrame: { functionName: string; url: string; lineNumber: number }; hitCount?: number }[]; samples: number[]; timeDeltas: number[] };
const self = new Map<number, number>();
prof.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (prof.timeDeltas[i] ?? 0)));
const total = [...self.values()].reduce((a, b) => a + b, 0);
const bucketOf = (fn: string, url: string): string => {
  if (fn === "(garbage collector)") return "GC";
  if (fn === "(idle)" || fn === "(program)") return fn;
  if (/node:fs|fs\.js|internal\/fs/.test(url) || /^(readFileSync|writeFileSync|mkdirSync|readdirSync|statSync|existsSync|openSync|closeSync|rmSync|readSync|writeSync|lstatSync|cpSync|renameSync|copyFile|mkdir|writeFileUtf8|readFileUtf8|existsSync|open|stat|close|read|writeString|writeBuffer|unlink|readdir|rename|lstat|copyFileSync|rmdirSync|access)$/.test(fn)) return "fs";
  if (/zlib/.test(url) || /^(deflateSync|inflateSync|zlibBufferSync)$/.test(fn)) return "zlib";
  if (/crypto/.test(url)) return "crypto";
  if (fn === "parse" && url === "" || /^(JSON\.|parse$|stringify$)/.test(fn)) return "JSON";
  const m = /\/(src|tools)\/([^/]+)\//.exec(url.replace(/\\/g, "/"));
  if (m) return `own:${m[1]}/${m[2]}`;
  if (/node_modules/.test(url)) return "node_modules";
  if (url.startsWith("node:") || url === "") return "node-internal/native";
  return "other";
};
const buckets = new Map<string, number>();
const fns = new Map<string, number>();
for (const n of prof.nodes) {
  const t = self.get(n.id) ?? 0;
  if (!t) continue;
  const { functionName: fn, url, lineNumber } = n.callFrame;
  buckets.set(bucketOf(fn, url), (buckets.get(bucketOf(fn, url)) ?? 0) + t);
  const key = `${fn || "(anon)"} ${url.replace(/^.*\/(src|tools)\//, "$1/")}:${lineNumber + 1}`;
  fns.set(key, (fns.get(key) ?? 0) + t);
}
const pct = (t: number) => `${(t / 1000).toFixed(0).padStart(7)} ms ${((100 * t) / total).toFixed(1).padStart(5)}%`;
console.log(`total sampled ${(total / 1000).toFixed(0)} ms`);
for (const [b, t] of [...buckets].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(`${pct(t)}  ${b}`);
console.log("-- top self-time functions");
for (const [k, t] of [...fns].sort((a, b) => b[1] - a[1]).slice(0, Number(topArg ?? 15))) console.log(`${pct(t)}  ${k}`);
