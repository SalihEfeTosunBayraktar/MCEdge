// Q324: project and app-state JSON is written atomically (temp file + rename, .bak of the last valid copy), an element file
// that cannot be parsed (git conflict marker, cut-off write) is skipped with a problem naming the file while the rest of the
// project loads and saves, and app-state secrets are sealed through the OS store with a plain fallback. No Gradle, no window.
// usage: node tools/codegen-test/storage-atomic-check.ts
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../../src/paths.ts";
import { writeFileAtomic, writeFileAtomicAsync } from "../../src/fsAtomic.ts";
import { isSealed, openSecrets, plainSecret, sealSecrets, type SecretVault } from "../../src/secrets.ts";
import { loadElement, loadProject, saveElement, saveFolders } from "../../src/ir/storage.ts";
import { validateProject } from "../../src/ir/validate.ts";
import { makeTempDir } from "../test-temp.ts";

const tmp = makeTempDir("mcedge-q324-");

// ---- the atomic helper ----
const file = join(tmp, "nested", "state.json");
writeFileAtomic(file, '{"a":1}\n', { backup: true });
assert.equal(readFileSync(file, "utf8"), '{"a":1}\n', "creates the folder and the file");
assert.ok(!existsSync(`${file}.bak`), "no backup of nothing");
writeFileAtomic(file, '{"a":2}\n', { backup: true });
assert.equal(readFileSync(`${file}.bak`, "utf8"), '{"a":1}\n', "the previous valid content is kept as .bak");
writeFileSync(file, '{"a":3'); // a cut-short write left behind by something else
writeFileAtomic(file, '{"a":4}\n', { backup: true });
assert.equal(readFileSync(`${file}.bak`, "utf8"), '{"a":1}\n', "a corrupt file never replaces the last good .bak");
assert.equal(readFileSync(file, "utf8"), '{"a":4}\n');
assert.deepEqual(readdirSync(join(tmp, "nested")).sort(), ["state.json", "state.json.bak"], "no temp file is left behind");
// A failing rename (the target is a folder) leaves no temp file and reports the error.
mkdirSync(join(tmp, "dirtarget"));
assert.throws(() => writeFileAtomic(join(tmp, "dirtarget"), "x"));
assert.deepEqual(readdirSync(tmp).filter((n) => n.endsWith(".tmp")), [], "no temp file after a failed write");

// The same without holding the process (Q506): the old content stays until the promise ends.
const later = writeFileAtomicAsync(file, '{"a":5}\n');
assert.equal(readFileSync(file, "utf8"), '{"a":4}\n', "the file is replaced only when the new one is on the drive");
await later;
assert.equal(readFileSync(file, "utf8"), '{"a":5}\n');
await assert.rejects(writeFileAtomicAsync(join(tmp, "dirtarget"), "x"));
assert.deepEqual([...readdirSync(tmp), ...readdirSync(join(tmp, "nested"))].filter((n) => n.endsWith(".tmp")), [], "no temp file after it either");

// ---- secrets ----
const vault = (available: boolean): SecretVault => ({
  isAvailable: () => available,
  encrypt: (text) => Buffer.from([...text].reverse().join("")),
  decrypt: (data) => [...Buffer.from(data).toString()].reverse().join(""),
});
const prefs = () => ({ language: "en", curseforgeKey: "cf-key", modrinthToken: "mr", curseforgeToken: "", ai: { provider: "anthropic", apiKey: "sk-x", model: "m" } });
const plain = prefs();
assert.equal(sealSecrets(plain, vault(false)), false, "no OS store: secrets stay plain");
assert.deepEqual(plain, prefs());
const sealed = prefs();
assert.equal(sealSecrets(sealed, vault(true)), true);
assert.ok(isSealed(sealed.curseforgeKey) && isSealed(sealed.modrinthToken) && isSealed(sealed.ai.apiKey), "key, tokens and AI key are sealed");
assert.equal(sealed.curseforgeToken, "", "an empty secret stays as it is");
assert.ok(!JSON.stringify(sealed).includes("sk-x") && !JSON.stringify(sealed).includes("cf-key"), "no plain secret in the stored text");
assert.equal(sealSecrets(sealed, vault(true)), false, "sealing twice changes nothing");
assert.equal(plainSecret(sealed.curseforgeKey), undefined, "a reader without the OS store sees no value, never the ciphertext");
assert.equal(plainSecret("plain"), "plain");
const reopened = structuredClone(sealed);
assert.deepEqual(openSecrets(reopened, vault(true)), []);
assert.deepEqual(reopened, prefs(), "opening restores every value");
const lost = structuredClone(sealed);
assert.deepEqual(openSecrets(lost, vault(false)).sort(), ["apiKey", "curseforgeKey", "modrinthToken"], "secrets that cannot be opened are dropped, not passed on sealed");
assert.equal(lost.curseforgeKey, undefined);
assert.equal(lost.language, "en");

// ---- a corrupt element file ----
const dir = join(tmp, "hello");
cpSync(join(ROOT, "examples", "hello"), dir, { recursive: true });
const before = loadProject(dir);
const total = (p: typeof before) => Object.values(p.elements).reduce((n, list) => n + list.length, 0);
assert.equal(before.loadIssues, undefined, "a clean project has no load issues");
const bad = join(dir, "elements", "items", "ruby.json");
const marker = '<<<<<<< HEAD\n{\n  "id": "ruby"\n=======\n{ "id": "ruby2" }\n>>>>>>> branch\n';
writeFileSync(bad, marker);
const after = loadProject(dir);
assert.equal(total(after), total(before) - 1, "only the corrupt element is missing");
assert.equal(after.loadIssues?.length, 1);
assert.equal(after.loadIssues![0].path, "elements/items/ruby.json", "the issue names the file");
assert.match(after.loadIssues![0].error, /JSON/, "and carries the parse error");
assert.ok(!after.loadIssues![0].error.includes(dir), "without the absolute path");
const issues = validateProject(after, dir).filter((i) => i.code === "elementUnreadable");
assert.equal(issues.length, 1);
assert.equal(issues[0].path, "elements/items/ruby.json");
assert.match(issues[0].message, /elements\/items\/ruby\.json cannot be read/);
assert.equal(issues[0].values?.file, "elements/items/ruby.json");
assert.throws(() => loadElement(dir, "item", "ruby"), (e: Error) => e.message.includes("ruby.json"), "a single read names the file too");
const strings = (lang: string) => JSON.parse(readFileSync(join(ROOT, "config", "ui-strings", `${lang}.json`), "utf8"));
for (const lang of ["en", "tr"]) assert.match(strings(lang)["check.elementUnreadable"], /\{file\}.*\{error\}/, `${lang} text`);

// Saving other things keeps working and leaves the corrupt file alone; saving that very element keeps a copy of it.
const other = after.elements.item!.find((e) => e.id === "ruby_apple")!;
saveElement(dir, "item", other);
saveFolders(dir, { folders: [], placement: {} } as never);
assert.equal(readFileSync(bad, "utf8"), marker, "the corrupt file is untouched by other saves");
saveElement(dir, "item", { ...other, id: "ruby" });
assert.equal(readFileSync(`${bad}.corrupt`, "utf8"), marker, "replacing it keeps the old text");
const healed = loadProject(dir);
assert.equal(healed.loadIssues, undefined, "after the save the file is valid again");
assert.ok(!readdirSync(join(dir, "elements", "items")).some((n) => n.endsWith(".tmp")), "no temp files in the project");
console.log("PASS");
