// Q455: a project add-on catalog served on 127.0.0.1 for tests (no real network). "lucky_items" adds a boolean field to
// the item type (Properties > General, after rarity); "broken_sum" lists a wrong SHA-256; "future_pack" needs MCEdge 99.
// Logos: lucky_items has a good one, broken_sum one with a wrong checksum, future_pack none; `logos` serves the others by name.
// setLuckyVersion("1.1.0") publishes a newer lucky_items for the update path.
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { writePng } from "../../src/generator/png.ts";

export const LUCKY_FIELD = { key: "luckyCharm", type: "boolean", label: "Lucky charm", default: false, help: "Q455 test field from a catalog add-on." };
const ENGINES = ["forge-1.16.5", "neoforge-1.21.5", "neoforge-26.3", "fabric-1.21.5", "fabric-26.3"];

const manifest = (id: string, version: string) => JSON.stringify({
  id, name: "Lucky items", author: "Test author", version, description: "Adds a lucky charm switch to items.",
  tr: { name: "Şanslı eşyalar", description: "Eşyalara şans tılsımı anahtarı ekler." },
  engines: ENGINES, types: [], blocks: [],
  fields: [{ type: "item", page: "properties", group: "General", after: "rarity", fields: [LUCKY_FIELD] }],
}, null, 2);
const sha = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");

const image = (width: number, height = width) => writePng({ width, height, data: new Uint8Array(width * height * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 7) % 200)) });
const good = image(64);
const chunk = (type: string, length: number) => {
  const bytes = Buffer.alloc(12 + length);
  bytes.writeUInt32BE(length, 0);
  bytes.write(type, 4, "latin1");
  return bytes;
};
/** Logo files by name: a usable one and each kind that must be refused. */
export const LOGOS: Record<string, Buffer> = {
  good,
  svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
  html: Buffer.concat([good, Buffer.from("<script>alert(1)</script>")]),
  wide: image(64, 32),
  huge: image(1024),
  animated: Buffer.concat([good.subarray(0, 33), chunk("acTL", 8), good.subarray(33)]),
  cut: good.subarray(0, good.length - 12),
  heavy: Buffer.concat([good.subarray(0, 33), chunk("tEXt", 300 * 1024), good.subarray(33)]),
};

export interface CatalogFixture {
  /** A catalog entry's logo field for one of LOGOS. */
  logo(name: string): { url: string; sha256: string };
  /** Puts optional fields on lucky_items. */
  setExtra(fields: object): void;
  /** Requests of logo files so far. */
  logoRequests(): number;
  url: string;
  setLuckyVersion(version: string): void;
  close(): Promise<void>;
}

export async function serveCatalog(): Promise<CatalogFixture> {
  let lucky = "1.0.0";
  let extra: object | undefined;
  let requests = 0;
  const origin = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const logo = (name: string) => ({ url: `${origin()}/logo/${name}.png`, sha256: sha(LOGOS[name]) });
  const files = new Map<string, string>();
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    const base = origin();
    const picture = /^\/logo\/(\w+)\.png$/.exec(path)?.[1];
    if (picture) {
      requests++;
      // "moved" and "insecure" answer with a redirect: to the good logo, and to plain http on another computer.
      if (!LOGOS[picture]) res.writeHead(302, { location: picture === "moved" ? "/logo/good.png" : "http://logos.invalid/good.png" });
      res.end(LOGOS[picture]);
      return;
    }
    if (path === "/catalog.json") {
      const luckyFile = manifest("lucky_items", lucky);
      files.set(`/lucky_items-${lucky}.json`, luckyFile);
      files.set("/broken_sum.json", manifest("broken_sum", "1.0.0"));
      files.set("/future_pack.json", manifest("future_pack", "1.0.0"));
      const entry = (id: string, version: string, file: string, extra: object) => ({
        id, name: id === "lucky_items" ? "Lucky items" : id === "broken_sum" ? "Broken checksum" : "Future pack", author: "Test author", version,
        description: "Adds a lucky charm switch to items.", features: ["A Lucky charm switch on every item", "Works on all five engines"],
        tr: { name: id === "lucky_items" ? "Şanslı eşyalar" : undefined, features: ["Her eşyada Şans tılsımı anahtarı", "Beş motorun hepsinde çalışır"] },
        engines: id === "future_pack" ? ["neoforge-1.21.5"] : ENGINES, url: `${base}${file}`, sha256: sha(files.get(file)!), ...extra,
      });
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ format: 1, addons: [
        entry("lucky_items", lucky, `/lucky_items-${lucky}.json`, {
          mcedge: ">=0.1.0", ...(extra ?? { logo: logo("good"), homepage: "https://example.com/lucky", license: "MIT", updated: "2026-12-01", size: Buffer.byteLength(luckyFile) }),
        }),
        { ...entry("broken_sum", "1.0.0", "/broken_sum.json", { logo: { ...logo("good"), sha256: "1".repeat(64) } }), sha256: "0".repeat(64) },
        entry("future_pack", "1.0.0", "/future_pack.json", { mcedge: ">=99.0.0" }),
      ] }));
      return;
    }
    const file = files.get(path);
    res.statusCode = file ? 200 : 404;
    res.end(file ?? "not found");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/catalog.json`,
    logo,
    setExtra: (fields) => void (extra = fields),
    logoRequests: () => requests,
    setLuckyVersion: (version) => void (lucky = version),
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
