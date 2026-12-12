// Q291 test helper: serves the fake add-on (tools/addon-fake/server.mjs) on 127.0.0.1 with HTTP Range support and a
// slow, chunked body, and writes a test catalogue file for MCEDGE_ADDON_CATALOG. Version 1.0.0 and 1.1.0 differ only
// in data/model.txt, so an update downloads that one file.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { makeTempDir } from "../test-temp.ts";

export interface FakeAddonServer {
  catalog: string;
  /** Requests served: path and the Range header (if any). */
  requests: { path: string; range?: string }[];
  /** Puts this version in the catalogue. */
  publish(version: "1.0.0" | "1.1.0"): void;
  close(): Promise<void>;
}

const CHUNK = 256 * 1024;

export async function serveFakeAddon(options: { chunkDelayMs?: number } = {}): Promise<FakeAddonServer> {
  const dir = makeTempDir("mcedge-addon-catalog-");
  const files: Record<string, Buffer> = {
    "/server.mjs": readFileSync(join(import.meta.dirname, "server.mjs")),
    "/model-1.0.0.txt": Buffer.from("model-1.0.0\n"),
    "/model-1.1.0.txt": Buffer.from("model-1.1.0\n"),
    "/weights.bin": randomBytes(3 * 1024 * 1024),
  };
  const requests: FakeAddonServer["requests"] = [];
  const server = createServer(async (req, res) => {
    const body = files[req.url ?? ""];
    requests.push({ path: req.url ?? "", ...(req.headers.range ? { range: req.headers.range } : {}) });
    if (!body) return void res.writeHead(404).end();
    const start = Number(/^bytes=(\d+)-$/.exec(req.headers.range ?? "")?.[1] ?? 0);
    res.writeHead(start ? 206 : 200, { "content-length": body.length - start, ...(start ? { "content-range": `bytes ${start}-${body.length - 1}/${body.length}` } : {}) });
    for (let at = start; at < body.length && !res.destroyed; at += CHUNK) {
      res.write(body.subarray(at, at + CHUNK));
      if (options.chunkDelayMs) await new Promise((r) => setTimeout(r, options.chunkDelayMs));
    }
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  const download = (path: string, file: string) => ({
    path, url: `http://127.0.0.1:${port}${file}`, size: files[file].length, sha256: createHash("sha256").update(files[file]).digest("hex"),
  });
  const catalog = join(dir, "catalog.json");
  const publish = (version: "1.0.0" | "1.1.0") => writeFileSync(catalog, JSON.stringify([{
    id: "mcedge.fake", name: "Fake texture add-on", version, protocol: 1, mcedge: ">=0.0.1", slots: ["texture.generate"],
    description: "Test add-on: answers the protocol with flat colours.",
    start: { command: "{node}", args: ["server.mjs"] },
    downloads: [download("server.mjs", "/server.mjs"), download("data/model.txt", `/model-${version}.txt`), download("data/weights.bin", "/weights.bin")],
    licenses: [{ name: "Fake model licence", text: "Test licence text. Use it for tests only." }],
    needs: { diskMb: 5 },
  }], null, 2));
  publish("1.0.0");
  return { catalog, requests, publish, close: () => new Promise<void>((r) => (server.closeAllConnections(), server.close(() => r()))) };
}
