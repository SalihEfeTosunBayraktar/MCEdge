// Q323: the shared inside-folder check (src/fsSafe.ts) refuses every escape kind: another drive, a UNC share, a `\\?\`
// device path, `..`, a sibling folder sharing the prefix, a junction leading out; mixed case on Windows stays inside.
// Zip import refuses an entry with an absolute or UNC name and a mod id with separators; MCP read/write_file refuse the
// same paths over the real server. Temp folders only, no Gradle.
// usage: node tools/codegen-test/path-safety-check.ts
import assert from "node:assert/strict";
import fs, { existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { dirname, join, parse } from "node:path";
import { crc32 } from "node:zlib";
import { insidePath, isInside } from "../../src/fsSafe.ts";
import { importWorkspace } from "../../src/resources/files.ts";
import { unzipToFolder } from "../../src/resources/zip.ts";
import { connect } from "../mcp-test/client.ts";
import { exampleProject } from "../ui-test/cdp.ts";
import { makeTempDir } from "../test-temp.ts";

const WIN = process.platform === "win32";
const temp = makeTempDir("mcedge-q323-");
const base = join(temp, "proj");
mkdirSync(join(base, "sub"), { recursive: true });
mkdirSync(join(temp, "proj2"), { recursive: true });
mkdirSync(join(temp, "outside"), { recursive: true });

const drive = parse(base).root.slice(0, 1).toUpperCase();
const otherDrive = `${drive === "D" ? "E" : "D"}:/x/y.txt`;
const escapes: [string, string][] = [
  ["parent", "../outside/x.txt"],
  ["deep parent", "sub/../../outside/x.txt"],
  ["bare ..", ".."],
  ["sibling with the same prefix", join(temp, "proj2", "x.txt")],
  ["absolute elsewhere", join(temp, "outside", "x.txt")],
  ["nul byte", "sub/x\0.txt"],
];
if (WIN) {
  escapes.push(
    ["other drive", otherDrive],
    ["other drive, relative form", `${drive === "D" ? "E" : "D"}:x.txt`],
    ["UNC forward", "//server/share/x.txt"],
    ["UNC back", "\\\\server\\share\\x.txt"],
    ["long-path prefix", `\\\\?\\${base}\\x.txt`],
    ["device prefix", "\\\\.\\C:\\x.txt"],
    ["drive root", `${drive}:/Windows/x.txt`],
  );
}
for (const [kind, path] of escapes) assert.equal(isInside(base, path), false, `${kind} must be outside: ${path}`);

const insides: [string, string][] = [
  ["plain", "sub/x.txt"],
  ["dot segments that stay", "sub/../sub/./x.txt"],
  ["name starting with ..", "..foo.txt"],
  ["absolute inside", join(base, "sub", "x.txt")],
  ["not existing yet", "a/b/c/d.txt"],
];
if (WIN) insides.push(["mixed case", base.toUpperCase() + "\\Sub\\X.txt"], ["mixed case base", "sub\\x.txt"]);
for (const [kind, path] of insides) assert.equal(isInside(WIN && kind === "mixed case base" ? base.toLowerCase() : base, path), true, `${kind} must be inside: ${path}`);

// The folder itself: allowed for listing, refused where a delete would take the whole project (code:delete, Q323 F18).
for (const self of [".", "", "./", base, base + "/", ...(WIN ? [base.toUpperCase(), base.replaceAll("\\", "/")] : [])]) {
  assert.equal(isInside(base, self), true, `the folder itself counts as inside: ${self}`);
  assert.equal(isInside(base, self, false), false, `the folder itself is refused with allowBase false: ${self}`);
  assert.throws(() => insidePath(base, self, "refused", false), /refused/);
}

// A junction (no admin rights needed) inside the project that points out of it.
symlinkSync(join(temp, "outside"), join(base, "link"), "junction");
assert.equal(isInside(base, "link/x.txt"), false, "a junction leading out is outside");
assert.equal(isInside(base, "link/new/deeper.txt"), false, "a not yet existing path under a junction leading out is outside");
assert.equal(isInside(base, "sub/x.txt"), true, "real folders next to the junction stay inside");

// Zip import: entries with an absolute, UNC, other-drive or ".." name are refused before anything is written.
function zipOf(entries: [string, string][]): Buffer {
  const local: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const n = Buffer.from(name, "utf8"), data = Buffer.from(text, "utf8"), crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(n.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(data.length, 24); dir.writeUInt16LE(n.length, 28); dir.writeUInt32LE(offset, 42);
    local.push(head, n, data); central.push(dir, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}
const zipFile = (name: string, entries: [string, string][]) => {
  const file = join(temp, "zips", name);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, zipOf(entries));
  return file;
};
const badEntries = [
  "../outside/evil.txt",
  join(temp, "outside", "abs.txt").replaceAll("\\", "/"),
  ...(WIN ? [otherDrive, "//server/share/evil.txt", "\\\\server\\share\\evil.txt", `${drive}:/evil.txt`] : []),
];
for (const entry of badEntries) {
  const target = join(temp, "unzip-" + badEntries.indexOf(entry));
  mkdirSync(target);
  assert.throws(() => unzipToFolder(zipFile(`bad${badEntries.indexOf(entry)}.zip`, [["ok.txt", "fine"], [entry, "evil"]]), target),
    /zip entry outside the folder/, `zip entry ${entry} refused`);
}
assert.equal(existsSync(join(temp, "outside", "evil.txt")) || existsSync(join(temp, "outside", "abs.txt")), false, "nothing written outside");
const good = join(temp, "unzip-good");
mkdirSync(good);
assert.deepEqual(unzipToFolder(zipFile("good.zip", [["a/b.txt", "x"], ["..c.txt", "y"]]), good), ["a/b.txt", "..c.txt"]);

// importWorkspace: the zip's own mod id becomes the folder name only when it is a plain id.
const mcedge = (id: string) => JSON.stringify({ schemaVersion: 2, mod: { id, name: "X", version: "0.1.0", package: "dev.x", authors: [], description: "", license: "MIT", website: "", credits: "", logo: "", dependencies: [] } });
const parent = join(temp, "imports");
for (const id of ["../../escaped", "a/b", "a\\b", "C:/x", "//server/share", ".."]) {
  await assert.rejects(async () => importWorkspace(zipFile(`id${Buffer.from(id).toString("hex")}.zip`, [["mcedge.json", mcedge(id)]]), parent),
    /not a valid mod id/, `mod id ${id} refused as folder name`);
}
assert.equal(readdirSync(parent).length, 0, "a refused import leaves nothing in the parent folder");
assert.equal(existsSync(join(temp, "escaped")), false, "nothing moved outside the import parent");
assert.equal(await importWorkspace(zipFile("okid.zip", [["mcedge.json", mcedge("fine_mod")]]), parent), join(parent, "fine_mod"));
// A scanner that holds the new folder for a moment (Windows: EPERM on the rename) does not fail the import.
const rename = fs.renameSync;
let refused = 0;
fs.renameSync = (from, to) => {
  if (refused++ < 2) throw Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" });
  rename(from, to);
};
syncBuiltinESMExports();
try {
  assert.equal(await importWorkspace(zipFile("held.zip", [["held/mcedge.json", mcedge("held")]]), parent), join(parent, "held"), "a folder held for a moment is imported");
} finally {
  fs.renameSync = rename;
  syncBuiltinESMExports();
}
assert.equal(readdirSync(parent).some((n) => n.startsWith(".mcedge-import-")), false, "no temporary folder left");

// MCP read_file / write_file over the real server refuse the same paths.
const project = exampleProject();
const mcp = await connect(project);
try {
  const mcpEscapes = ["../outside.txt", join(dirname(project), "outside.txt"), ...(WIN ? [otherDrive, "//server/share/x.txt", "\\\\?\\C:\\x.txt"] : [])];
  for (const path of mcpEscapes) {
    const write = String(await mcp.call("write_file", { path, content: "evil" }, true));
    assert.match(write, /outside the project/, `write_file ${path} refused, got ${write}`);
    const read = String(await mcp.call("read_file", { path }, true));
    assert.match(read, /outside the project/, `read_file ${path} refused, got ${read}`);
  }
  assert.equal(existsSync(join(dirname(project), "outside.txt")), false, "MCP wrote nothing outside");
  await mcp.call("write_file", { path: "notes/inside.txt", content: "ok" });
  assert.equal(String(await mcp.call("read_file", { path: WIN ? "NOTES/Inside.txt" : "notes/inside.txt" })).includes("ok"), true);
} finally {
  await mcp.close();
}

console.log(`path-safety-check ok: ${escapes.length} escapes, ${insides.length} insides, junction, ${badEntries.length} zip entries, 6 mod ids, MCP`);
