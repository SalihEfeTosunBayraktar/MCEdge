// Q344: the publish smoke server gets a free loopback port, so a server already on the port of run/server.properties
// (25565 by default) no longer makes it fail to bind; afterwards the user's file is back byte for byte, or gone when
// there was none. No Gradle.
// usage: node tools/codegen-test/smoke-port-check.ts
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { useFreeServerPort as useSmokePort } from "../../src/build/runs.ts";
import { makeTempDir } from "../test-temp.ts";

const dir = makeTempDir("mcedge-q344-");
const file = join(dir, "run", "server.properties");
mkdirSync(join(dir, "run"), { recursive: true });

// Another server holds the configured port.
const busy = createServer();
await new Promise<void>((r) => busy.listen(0, "127.0.0.1", r));
const busyPort = (busy.address() as { port: number }).port;
const original = `#Minecraft server properties\r\nmotd=Hello\r\nserver-port=${busyPort}\r\nserver-ip=\r\nonline-mode=false\r\n`;
writeFileSync(file, original);

const restore = await useSmokePort(dir);
const props = readFileSync(file, "utf8");
const ports = [...props.matchAll(/^server-port=(\d+)$/gm)].map((m) => Number(m[1]));
assert.equal(ports.length, 1, `one server-port line: ${props}`);
assert.notEqual(ports[0], busyPort, "the smoke port is not the busy one");
assert.deepEqual([...props.matchAll(/^server-ip=(.*)$/gm)].map((m) => m[1]), ["127.0.0.1"], "loopback only");
assert.match(props, /^motd=Hello$/m, "other properties stay");
assert.match(props, /^online-mode=false$/m, "online-mode stays");
// The port is really free: the server can bind it.
const probe = createServer();
await new Promise<void>((resolve, reject) => (probe.once("error", reject), probe.listen(ports[0], "127.0.0.1", resolve)));
await new Promise<void>((r) => probe.close(() => r()));
restore();
assert.equal(readFileSync(file, "utf8"), original, "the user's server.properties is back unchanged");
busy.close();

// No server.properties before: none after.
const bare = makeTempDir("mcedge-q344-");
mkdirSync(join(bare, "run"), { recursive: true });
const restoreBare = await useSmokePort(bare);
assert.match(readFileSync(join(bare, "run", "server.properties"), "utf8"), /^server-port=\d+$/m);
restoreBare();
assert.ok(!existsSync(join(bare, "run", "server.properties")), "a file the smoke made is removed");

console.log("smoke-port-check ok");
