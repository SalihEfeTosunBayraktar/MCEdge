import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "./fsAtomic.ts";
import { ROOT } from "./paths.ts";
import { userDataDir } from "./userData.ts";

/**
 * Logos of add-ons and engines (docs/addons.md "Logos"). The built-in ones are PNG files in config/logos. A catalog add-on's
 * logo is untrusted: only a still, square PNG of limited size whose SHA-256 the catalog names is kept, in
 * <userData>/addon-logos/<sha256>.png, and it is only ever shown as an image.
 */
export const MAX_LOGO_BYTES = 256 * 1024;
const [MIN_SIDE, MAX_SIDE] = [32, 512];
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Why bytes are not usable as a logo, or undefined. The file must be exactly one PNG: nothing may follow its end. */
export function logoProblem(bytes: Buffer): string | undefined {
  if (bytes.length > MAX_LOGO_BYTES) return `larger than ${MAX_LOGO_BYTES / 1024} KB`;
  if (!bytes.subarray(0, 8).equals(PNG)) return "not a PNG file";
  let ended = false;
  for (let at = 8, first = true; at < bytes.length; first = false) {
    if (ended || at + 12 > bytes.length) return "a damaged PNG file";
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString("latin1", at + 4, at + 8);
    if (at + 12 + length > bytes.length || first !== (type === "IHDR") || (first && length !== 13)) return "a damaged PNG file";
    if (first) {
      const [width, height] = [bytes.readUInt32BE(at + 8), bytes.readUInt32BE(at + 12)];
      if (width !== height || width < MIN_SIDE || width > MAX_SIDE) return `${width}x${height}; it must be square, ${MIN_SIDE} to ${MAX_SIDE} pixels`;
    }
    if (type === "acTL") return "an animated PNG; it must be a still image";
    ended = type === "IEND";
    at += 12 + length;
  }
  return ended ? undefined : "a damaged PNG file";
}

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const cacheDir = () => join(userDataDir(), "addon-logos");

/** A logo that ships with MCEdge, as the path agents see ("config/logos/engines/<id>.png"), or undefined. */
export function builtinLogo(kind: "addons" | "engines", id: string): string | undefined {
  const path = `config/logos/${kind}/${id}.png`;
  return existsSync(join(ROOT, path)) ? path : undefined;
}

/** The logo with this checksum from the cache, else from `fetchBytes`, checked before it is kept. Throws with the reason. */
export async function cachedLogo(sha256: string, fetchBytes: () => Promise<Buffer>): Promise<Buffer> {
  const file = join(cacheDir(), `${sha256}.png`);
  if (existsSync(file)) {
    const kept = readFileSync(file);
    if (digest(kept) === sha256) return kept;
  }
  const bytes = await fetchBytes();
  if (digest(bytes) !== sha256) throw new Error("the logo does not match the catalog's SHA-256");
  const problem = logoProblem(bytes);
  if (problem) throw new Error(`the logo is ${problem}`);
  writeFileAtomic(file, bytes);
  return bytes;
}

/** Drops cached logos the catalog no longer names. */
export function pruneLogos(used: ReadonlySet<string>): void {
  if (!existsSync(cacheDir())) return;
  for (const name of readdirSync(cacheDir())) if (/^[0-9a-f]{64}\.png$/.test(name) && !used.has(name.slice(0, -4))) rmSync(join(cacheDir(), name), { force: true });
}
