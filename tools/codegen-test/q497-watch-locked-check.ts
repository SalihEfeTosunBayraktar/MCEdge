/**
 * Q497: a file another program holds open (EBUSY) must not crash the watcher; it is retried and reported once it can be
 * read. Windows only: the lock is a PowerShell handle opened with FileShare.None that writes while it holds it.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unwatch, watchProject } from "../../app/main/watch.ts";

if (process.platform !== "win32") {
  console.log("SKIP exclusive file locks are a Windows behaviour");
  process.exit(0);
}

const dir = mkdtempSync(join(tmpdir(), "mcedge-q497-"));
mkdirSync(join(dir, "elements"));
const file = join(dir, "elements", "locked.json");
writeFileSync(file, "{}");

const reports: string[][] = [];
const sender = { id: 1, isDestroyed: () => false, once: () => undefined, send: (_channel: string, message: { paths: string[] }) => reports.push(message.paths) };
const crashes: unknown[] = [];
process.on("uncaughtException", (error) => crashes.push(error));

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
try {
  watchProject(sender as never, dir);
  await sleep(300);
  const script = `$f=[IO.File]::Open('${file}','Open','ReadWrite','None'); $b=[Text.Encoding]::UTF8.GetBytes('{"a":1}'); $f.Write($b,0,$b.Length); $f.Flush($true); Write-Output locked; Start-Sleep -Milliseconds 1500; $f.Close()`;
  const holder = spawn("powershell", ["-NoProfile", "-Command", script], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
  await new Promise((done) => holder.stdout.once("data", done));
  await sleep(600);
  assert.deepEqual(crashes, [], "no uncaught error while the file is locked");
  assert.deepEqual(reports, [], "nothing reported while the file cannot be read");
  await new Promise((done) => holder.once("exit", done));
  await sleep(1500);
  assert.deepEqual(crashes, []);
  assert.deepEqual(reports.flat(), ["elements/locked.json"], "the change arrives after the lock is released");
  console.log("q497 watcher with a locked file: OK");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  unwatch(1);
  rmSync(dir, { recursive: true, force: true });
}
