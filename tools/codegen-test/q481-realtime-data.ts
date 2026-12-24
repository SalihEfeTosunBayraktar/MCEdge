// Checks the "[clock]" lines of q481-realtime-runtime.sh against the host clock: epoch seconds inside the run, the
// parts equal to that instant's local date and time, seconds until the next full hour, and a negative past date.
// usage: node tools/codegen-test/q481-realtime-data.ts <engine> <log> <epoch before> <epoch after>
import { readFileSync } from "node:fs";

const [engine, log, before, after] = process.argv.slice(2);
const text = readFileSync(log, "utf8");
const parts = text.match(/\[clock\] (\d\S*(?: \S+){6})/)?.[1].split(" ").map(Number) ?? [];
const [, next, past] = text.match(/\[clock\] until (\S+) past (\S+)/) ?? [];
const [year, month, day, hour, minute, second, epoch] = parts;
const problems: string[] = [];
if (!(epoch >= Number(before) && epoch <= Number(after))) problems.push(`epoch ${epoch} outside ${before}..${after}`);
else {
  // The parts are read one after another, so a second may tick between them.
  const near = [-1, 0, 1].some((shift) => {
    const d = new Date((epoch + shift) * 1000);
    return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()].join() === [year, month, day, hour, minute, second].join();
  });
  if (!near) problems.push(`parts ${parts.join(" ")} are not the local time of epoch ${epoch}`);
  const expected = 3600 - minute * 60 - second;
  if (!(Math.abs(Number(next) - expected) <= 2)) problems.push(`until next hour ${next}, expected about ${expected}`);
  const since = new Date(2000, 0, 1).getTime() / 1000 - epoch;
  if (!(Math.abs(Number(past) - since) <= 2)) problems.push(`until 2000 ${past}, expected about ${since}`);
}
console.log(problems.length ? `FAIL ${engine}: ${problems.join("; ")}` : `PASS ${engine}: real time agrees with the host clock`);
process.exit(problems.length ? 1 : 0);
