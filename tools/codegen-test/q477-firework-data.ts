// Reads the "/data get" answer of q477-firework-runtime.sh: the rocket's explosions and flight time, in the component
// form (1.21.5 and later) or the item tag form (1.16.5). usage: node tools/codegen-test/q477-firework-data.ts <engine> <line>
const [engine, line = ""] = process.argv.slice(2);
const legacy = engine.endsWith("1.16.5");
const text = line.replace(/\s+/g, "");
const list = (key: string) => {
  const at = text.indexOf(`${key}:[`);
  if (at < 0) return [];
  // The explosion compounds: brace groups up to the list's closing bracket.
  const out: string[] = [];
  let depth = 0, start = 0;
  for (let i = at + key.length + 2; i < text.length; i++) {
    const c = text[i];
    if (c === "{" && depth++ === 0) start = i;
    else if (c === "}" && --depth === 0) out.push(text.slice(start, i + 1));
    else if (c === "]" && depth === 0) break;
  }
  return out;
};
const found = list(legacy ? "Explosions" : "explosions").map((e) => {
  const ints = (key: string) => e.match(new RegExp(`(?<![a-z_])${key}:\\[(?:I;)?([0-9,]*)\\]`))?.[1] ?? "";
  const flag = (key: string) => new RegExp(`${key}:(1b|true)`).test(e);
  const shape = legacy ? ["small_ball", "large_ball", "star", "creeper", "burst"][Number(e.match(/Type:(\d)b/)?.[1])] : e.match(/shape:"(\w+)"/)?.[1];
  return `${shape} [${ints(legacy ? "Colors" : "colors")}] [${ints(legacy ? "FadeColors" : "fade_colors")}] ${flag(legacy ? "Trail" : "has_trail")} ${flag(legacy ? "Flicker" : "has_twinkle")}`;
});
// Vanilla's firework colour of the blue dye.
const expected = [
  "large_ball [16711680,2437522] [16777215] true false",
  "star [65280] [] false true",
  "creeper [16777215] [] false false",
  "burst [16711680] [] false false",
  "small_ball [16711680] [] false false",
];
const flight = text.match(legacy ? /Flight:(\d+)b/ : /flight_duration:(\d+)b?/)?.[1];
const problems = [
  ...(JSON.stringify(found) === JSON.stringify(expected) ? [] : [`explosions ${JSON.stringify(found)}`]),
  ...(flight === "2" ? [] : [`flight ${flight}`]),
];
console.log(problems.length ? `FAIL ${engine}: ${problems.join("; ")}` : `PASS ${engine}: rocket with 5 explosions, flight 2`);
process.exit(problems.length ? 1 : 0);
