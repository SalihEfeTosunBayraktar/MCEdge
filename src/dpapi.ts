/**
 * Q341: a secret vault on Windows DPAPI (CurrentUser scope) that works from plain node and Electron alike, so the app,
 * the CLI and the MCP servers agents start all open the same sealed values. It calls the PowerShell that ships with
 * Windows; the data goes through stdin as base64 (never argv, never a log), the script text carries no secret.
 * Results are cached per process, so a value costs at most one call. Other systems: not available (secrets stay plain).
 */
import { spawnSync } from "node:child_process";
import type { SecretVault } from "./secrets.ts";

const SCRIPT = (op: "Protect" | "Unprotect") =>
  "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;" +
  "$b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());" +
  `$o=[System.Security.Cryptography.ProtectedData]::${op}($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser);` +
  "[Console]::Out.Write([Convert]::ToBase64String($o))";

function run(op: "Protect" | "Unprotect", data: Buffer): Buffer {
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", SCRIPT(op)], {
    input: data.toString("base64"),
    encoding: "utf8",
    windowsHide: true,
    timeout: 30000,
  });
  if (result.error || result.status !== 0) throw new Error(`DPAPI ${op} failed`); // never echo stderr or stdin
  return Buffer.from(result.stdout.trim(), "base64");
}

const sealed = new Map<string, Uint8Array>(); // plain text -> ciphertext
const opened = new Map<string, string>(); // base64 ciphertext -> plain text

export const dpapiVault: SecretVault = {
  prefix: "enc:dpapi:",
  isAvailable: () => process.platform === "win32",
  encrypt(text) {
    let out = sealed.get(text);
    if (!out) {
      out = run("Protect", Buffer.from(text, "utf8"));
      sealed.set(text, out);
    }
    return out;
  },
  decrypt(data) {
    const key = Buffer.from(data).toString("base64");
    let out = opened.get(key);
    if (out === undefined) {
      out = run("Unprotect", Buffer.from(data)).toString("utf8");
      opened.set(key, out);
      sealed.set(out, data);
    }
    return out;
  },
};
