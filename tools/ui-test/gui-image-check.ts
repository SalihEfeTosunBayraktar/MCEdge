/** Q277: guiImageIssues reads PNG sizes from the header and keeps them by mtime; a changed file is seen again. */
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { guiImageIssues } from "../../src/ir/guiImages.ts";
import { writePng } from "../../src/generator/png.ts";
import { assert } from "./cdp.ts";
import { makeTempDir } from "../test-temp.ts";

const dir = makeTempDir("mcedge-guiimg-");
mkdirSync(join(dir, "textures"));
const png = (name: string, w: number, h: number) => writeFileSync(join(dir, "textures", name), writePng({ width: w, height: h, data: new Uint8Array(w * h * 4) }));
png("a.png", 16, 16);
writeFileSync(join(dir, "textures", "broken.png"), "not a png");
const elements = (width: number) => ({ gui: [{ id: "g", components: [
  { kind: "image", image: "textures/a.png", width, height: width },
  { kind: "image", image: "textures/broken.png", width: 5, height: 5 },
  { kind: "image", image: "textures/missing.png", width: 5, height: 5 },
] }] } as never);

// Q331: a missing image is an issue of its own.
const scaleIssues = (width: number) => guiImageIssues(elements(width), dir).filter((i) => i.code !== "fileNotFound");
assert(guiImageIssues(elements(32), dir).filter((i) => i.code === "fileNotFound").length === 1, "the missing image is reported once");
assert(scaleIssues(32).length === 0, "16x16 drawn at 32 is a whole multiple");
assert(scaleIssues(24).length === 1, "16x16 drawn at 24 blurs");
// The file changes (new size, mtime moved on): the next validation sees it.
png("a.png", 24, 24);
utimesSync(join(dir, "textures", "a.png"), new Date(), new Date(Date.now() + 5000));
assert(scaleIssues(24).length === 0, "after the file became 24x24, drawing it at 24 is 1:1");
console.log("PASS");
