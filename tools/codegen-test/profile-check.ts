// Q384: the profiler's readers without a game: tick replies of each loader, frame counter lines, a thread dump with a
// deadlock, the text of `jfr print`, a report built from it and the hints it gives. usage: node tools/codegen-test/profile-check.ts
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseTicks } from "../../src/profile/ticks.ts";
import { frameTimes } from "../../src/profile/frames.ts";
import { parseThreadDump } from "../../src/profile/threads.ts";
import { bytesOf, msOf, RecordingReader } from "../../src/profile/recording.ts";
import { buildReport } from "../../src/profile/report.ts";
import { runHints } from "../../src/profile/hints.ts";

// Tick replies: vanilla `tick query` (1.20.3+), NeoForge and Forge `tps`, colour codes and comma decimals.
assert.deepEqual(parseTicks("The game is running normally\nTarget tick rate: 20.0 per second.\nAverage time per tick: 2.7ms (Target: 50.0ms)\nPercentiles: P50: 2.1ms P95: 5.3ms P99: 14.6ms, sample: 100"), { mspt: 2.7, p95: 5.3, p99: 14.6 });
assert.deepEqual(parseTicks("§aminecraft:overworld: 20.000 TPS (1.234 ms/tick)\nOverall: 20.000 TPS (3,5 ms/tick)"), { mspt: 3.5 });
assert.deepEqual(parseTicks("Dim 0 (overworld): Mean tick time: 1.000 ms. Mean TPS: 20.000\nOverall: Mean tick time: 4.250 ms. Mean TPS: 20.000"), { mspt: 4.25 });
assert.equal(parseTicks("Unknown or incomplete command"), undefined);

// Frame counter lines: only the measured window counts; 1 % low and stutters.
const lines = ["1000 16000 16000", "2000 " + Array(98).fill(16000).join(" ") + " 60000 80000", "9000 5000"].join("\n");
const frames = frameTimes(lines, 1500, 2500)!;
assert.equal(frames.frames, 100);
assert.equal(frames.stutters, 2);
assert.equal(frames.worstMs, 80);
assert.equal(frames.low1Fps, 12.5);
assert.equal(frameTimes(lines, 3000, 4000), undefined);

// Thread dump: names, states, frames with a module in front, and the deadlock section.
const dump = parseThreadDump(`"Server thread" #45 prio=5 os_prio=0 cpu=100ms elapsed=10s tid=0x01 nid=0x02 runnable
   java.lang.Thread.State: RUNNABLE
\tat TRANSFORMER/hellomcedge@1.0/com.example.hello.procedures.TickProcedure.execute(TickProcedure.java:42)
\tat net.minecraft.server.MinecraftServer.tickServer(MinecraftServer.java:900)

"Worker-1" #46 prio=5 tid=0x03 nid=0x04 waiting for monitor entry
   java.lang.Thread.State: BLOCKED (on object monitor)
\tat com.example.hello.Shared.lock(Shared.java:10)
\t- waiting to lock <0x0000a> (a java.lang.Object)

Found one Java-level deadlock:
=============================
"Worker-1":
  waiting to lock monitor 0x01 (object 0x0000a, a java.lang.Object),
  which is held by "Worker-2"

Java stack information for the threads listed above:
`);
assert.equal(dump.threads.length, 2);
assert.equal(dump.threads[0].name, "Server thread");
assert.deepEqual(dump.threads[0].frames[0], { cls: "com.example.hello.procedures.TickProcedure", method: "execute", line: 42 });
assert.equal(dump.threads[1].state, "BLOCKED");
assert.ok(dump.deadlock?.some((l) => l.includes("Worker-2")), "the deadlock is read");

// Units of `jfr print`.
assert.equal(bytesOf("1.5 kB"), 1536);
assert.equal(msOf("1 m 5 s"), 65_000);
assert.equal(msOf("250 us"), 0.25);

// `jfr print` text: samples of the server thread (half of them in the mod), an allocation, a GC, heap and CPU.
const sample = (top: string) => `jdk.ExecutionSample {
  startTime = 10:00:00.000
  sampledThread = "Server thread" (javaThreadId = 45)
  state = "STATE_RUNNABLE"
  stackTrace = [
    ${top}
    net.minecraft.server.MinecraftServer.tickServer(BooleanSupplier) line: 900
  ]
}`;
const text = [
  ...Array(60).fill(sample("com.example.hello.procedures.TickProcedure.execute(Entity) line: 42")),
  ...Array(60).fill(sample("net.minecraft.world.level.Level.tickBlockEntities() line: 10")),
  `jdk.ObjectAllocationSample {
  objectClass = java.util.ArrayList (classLoader = bootstrap)
  weight = 64.0 MB
  eventThread = "Server thread" (javaThreadId = 45)
  stackTrace = [
    com.example.hello.procedures.TickProcedure.execute(Entity) line: 43
  ]
}`,
  `jdk.GarbageCollection {
  name = "G1New"
  sumOfPauses = 120 ms
  longestPause = 120 ms
}`,
  `jdk.GCHeapSummary {
  when = "Before GC"
  heapUsed = 512.0 MB
}`,
  `jdk.CPULoad {
  jvmUser = 20.00%
  jvmSystem = 5.00%
  machineTotal = 40.00%
}`,
].join("\n");
const reader = new RecordingReader();
text.split("\n").forEach((l) => reader.line(l));
assert.equal(reader.result.samples.length, 120);
assert.equal(reader.result.gc.count, 1);
const temp = mkdtempSync(join(tmpdir(), "mcedge-profile-check-"));
try {
  const report = buildReport({ engine: "neoforge-1.21.5", side: "server", outDir: temp, pkg: "com.example.hello", seconds: 2, recording: reader.result, ticks: { mspt: 60, tps: 16.7, worst: 80 } });
  assert.equal(report.samples, 120);
  assert.equal(report.modPct, 50);
  assert.equal(report.heapMb.max, 512);
  assert.equal(report.cpu.jvmPct, 25);
  assert.ok(report.allocation.mbPerSecond > 30, `allocation per second ${report.allocation.mbPerSecond}`);
  const ids = runHints(report).map((h) => h.id);
  for (const id of ["slowTicks", "gcPause"]) assert.ok(ids.includes(id), `${id} among ${ids.join(", ")}`);
  assert.ok(!ids.includes("fewSamples"));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
console.log("PASS profile-check");
