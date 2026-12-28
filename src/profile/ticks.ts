import { RconClient, type RconConfig } from "../build/rcon.ts";
import type { TickTimes } from "./report.ts";

/**
 * Tick times of a dedicated server over RCON: `tick query` where the game has it (1.20.3 and later), else the loader's
 * own tps command (Forge 1.16.5). Nothing is generated into the mod for it.
 */
export const TICK_COMMANDS = ["tick query", "neoforge tps", "forge tps"];
const number = (text: string) => Number(text.replace(",", "."));
const N = "(\\d+(?:[.,]\\d+)?)";

/** Reads the answer of one of the commands; undefined when it is none of them. */
export function parseTicks(reply: string): { mspt: number; p95?: number; p99?: number } | undefined {
  const text = reply.replace(/\u00a7./g, "");
  const average = new RegExp(`Average time per tick:\\s*${N}\\s*ms`, "i").exec(text);
  if (average) {
    const p = (n: number) => new RegExp(`P${n}:\\s*${N}`, "i").exec(text)?.[1];
    const p95 = p(95), p99 = p(99);
    return { mspt: number(average[1]), ...(p95 ? { p95: number(p95) } : {}), ...(p99 ? { p99: number(p99) } : {}) };
  }
  // "Overall: Mean tick time: 1.234 ms. Mean TPS: 20.000" (Forge); NeoForge: "Overall: 20.000 TPS (1.234 ms/tick)".
  const overall = text.split(/Overall/i)[1] ?? text;
  const mean = new RegExp(`Mean tick time:\\s*${N}\\s*ms`, "i").exec(overall) ?? new RegExp(`\\(${N}\\s*ms/tick\\)`, "i").exec(overall);
  return mean ? { mspt: number(mean[1]) } : undefined;
}

/** Samples the server's tick times until `until` (epoch ms), every few seconds. */
export async function sampleTicks(rcon: RconConfig, until: number, everyMs = 3000): Promise<TickTimes | undefined> {
  const samples: NonNullable<ReturnType<typeof parseTicks>>[] = [];
  let command: string | undefined;
  const client = await RconClient.open(rcon);
  try {
    do {
      await new Promise((done) => setTimeout(done, Math.min(everyMs, Math.max(0, until - Date.now()))));
      for (const candidate of command ? [command] : TICK_COMMANDS) {
        const sample = parseTicks(await client.command(candidate));
        if (!sample) continue;
        command = candidate;
        samples.push(sample);
        break;
      }
    } while (Date.now() < until);
  } finally {
    client.close();
  }
  if (!samples.length) return undefined;
  const mean = samples.reduce((sum, s) => sum + s.mspt, 0) / samples.length;
  const max = (list: (number | undefined)[]) => (list.some((v) => v !== undefined) ? Math.max(...list.filter((v) => v !== undefined)) : undefined);
  const round = (n: number) => Math.round(n * 100) / 100;
  const p95 = max(samples.map((s) => s.p95)), p99 = max(samples.map((s) => s.p99));
  return { mspt: round(mean), tps: round(Math.min(20, 1000 / Math.max(mean, 0.01))), worst: round(Math.max(...samples.map((s) => s.mspt))), ...(p95 !== undefined ? { p95: round(p95) } : {}), ...(p99 !== undefined ? { p99: round(p99) } : {}) };
}
