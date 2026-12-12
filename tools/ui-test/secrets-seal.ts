/**
 * Q341: the app seals plain secrets in app-state.json with Windows DPAPI on its first read, and a plain node process
 * (as the CLI and MCP servers run) still opens them. Windows only; elsewhere secrets stay plain and this is skipped.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assert, launchApp } from "./cdp.ts";
import { makeTempDir } from "../test-temp.ts";
import { plainSecret } from "../../src/secrets.ts";

if (process.platform !== "win32") {
  console.log("SKIP secrets-seal: DPAPI is Windows only");
  process.exit(0);
}

const TOKEN = "ui-test-modrinth-token";
const userData = makeTempDir("mcedge-ui-secrets-");
const state = () => JSON.parse(readFileSync(join(userData, "app-state.json"), "utf8"));
writeFileSync(join(userData, "app-state.json"), JSON.stringify({
  exportFolders: {}, recent: [],
  preferences: { language: "en", theme: "dark", fontScale: 1, uiFont: "", codeFont: "", level: "java", mode: "advanced", modrinthToken: TOKEN },
}, null, 2));

const app = await launchApp({ userData });
try {
  await app.waitFor(`document.body.innerText.length > 0`);
  // The first read of the state seals what it finds plain.
  const sealed = state().preferences.modrinthToken as string;
  assert(typeof sealed === "string" && sealed.startsWith("enc:dpapi:"), `token sealed on disk (got ${String(sealed).slice(0, 12)})`);
  assert(!readFileSync(join(userData, "app-state.json"), "utf8").includes(TOKEN), "no plain token left in app-state.json");
} finally {
  await app.close();
}
// A process without Electron (the MCP server, the CLI) opens the sealed value.
assert(plainSecret(state().preferences.modrinthToken) === TOKEN, "a plain node process opens the sealed token");
console.log("PASS secrets-seal");
