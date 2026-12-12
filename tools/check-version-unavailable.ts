// Checks config/version-unavailable.json against the type registry and each engine's coverage.
import { engineCoverage, unknownUnavailable, versionUnavailable } from "../src/engines/coverage.ts";
import { listEngines } from "../src/engines/registry.ts";
import { typeRegistry } from "../src/elements/registry.ts";

let bad = 0;
for (const engine of listEngines()) {
  for (const problem of unknownUnavailable(versionUnavailable(engine), engineCoverage(engine), typeRegistry().byId)) {
    console.log(`${engine.id}: ${problem}`);
    bad++;
  }
}
console.log(bad ? `FAIL: ${bad} problems` : "OK");
process.exit(bad ? 1 : 0);
