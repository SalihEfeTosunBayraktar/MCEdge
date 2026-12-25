// Reads the server log of look-tests.sh: every command worked, every block of the scenes is there, the camera stood at each
// view and the server held both holograms. usage: node look-server-log.ts <log> <views, one per line>
import { readFileSync } from "node:fs";

const log = readFileSync(process.argv[2], "utf8");
const views = process.argv[3].trim().split(/\r?\n/).map((line) => line.trim().split(/\s+/));
const problems: string[] = [];
if (!log.includes("Done (")) problems.push("the server did not start");
for (const m of log.matchAll(/Failed to load function[^\n]*|Couldn't load[^\n]*looktest[^\n]*/g)) problems.push(m[0]);
// ">>> command" and the lines up to the next one that start with "<<<": the reply.
const replies = [...log.matchAll(/^>>> (.*)\r?\n(?:(?!>>> |<<< ).*\r?\n)*<<< (.*(?:\r?\n(?!>>> |\[).*)*)/gm)].map((m) => ({ command: m[1], reply: m[2] }));
const bad = /Unknown or incomplete command|Incorrect argument|Expected .* at position|No entity was found|Unknown block|Test failed|not loaded|HERE\]|\(no reply\)/;
for (const { command, reply } of replies) if (bad.test(reply)) problems.push(`${command}: ${reply.trim().slice(0, 200)}`);
const sections = new Map<string, { command: string; reply: string }[]>();
let current: { command: string; reply: string }[] | undefined;
for (const r of replies) {
  const name = /^say VIEW (\S+)/.exec(r.command)?.[1];
  if (name) sections.set(name, (current = []));
  else current?.push(r);
}
const numbers = (section: { command: string; reply: string }[] | undefined, what: string) =>
  [...(section?.find((r) => r.command.endsWith(` ${what}`))?.reply.match(/\[[^\]]*\]\s*$/)?.[0] ?? "").matchAll(/-?\d+(?:\.\d+)?/g)].map(Number);
const near = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.01);
for (const [name, , x, y, z, yaw, pitch] of views) {
  const at = numbers(sections.get(name), "Pos");
  const turned = numbers(sections.get(name), "Rotation");
  if (!near(at, [x, y, z].map(Number))) problems.push(`${name}: the camera is at ${at.join(" ") || "no place"}, not ${x} ${y} ${z}`);
  // 180 and -180 are the same way.
  else if (!near([Math.abs(turned[0]) === 180 ? 180 : turned[0], turned[1]], [yaw, pitch].map(Number))) problems.push(`${name}: the camera looks ${turned.join(" ")}, not ${yaw} ${pitch}`);
}
// One that follows an entity ends with it, so in all three views it also shows that the pig is there.
for (const part of ["shop=shop_sign@8,100,80 ", "tag=name_tag@0,0,0 "])
  if ((log.match(new RegExp(`\\[hologram\\] check.*${part.replaceAll(".", "\\.")}`, "g")) ?? []).length < 3) problems.push(`the server does not hold the hologram ${part}`);
console.log(`${process.argv[2]}: ${replies.length} commands, ${views.length} views, ${problems.length ? `${problems.length} problems` : "OK"}`);
for (const p of problems) console.log(`  ${p}`);
process.exit(problems.length ? 1 : 0);
