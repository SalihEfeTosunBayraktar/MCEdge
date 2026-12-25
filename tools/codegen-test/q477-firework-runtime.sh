#!/bin/bash
# Q477 runtime: on a dedicated server bound to 127.0.0.1 (no client), /skyprobe (spec.ts) runs the firework blocks; the
# rocket entity it spawns must carry the five explosions (shape, colours, fade, trail, twinkle) and the flight time, and
# be gone once it has exploded. Needs the test project built (build.sh).
# usage: bash tools/codegen-test/q477-firework-runtime.sh [engines]
cd "$(dirname "$0")/../.."
export RUN_ID=${RUN_ID:-fw$$}
export RUN_SERVER_PROPERTIES="server-ip=127.0.0.1"
E=${@:-forge-1.16.5 neoforge-1.21.1 neoforge-1.21.5 neoforge-26.3 fabric-1.21.5 fabric-26.3}
status=0
for e in $E; do
  timeout 600 node tools/codegen-test/run.ts $e runServer tools/codegen-test/commands-firework.txt > /dev/null 2>&1
  echo "== $e"
  log=tools/codegen-test/logs/run-runServer-$e-$RUN_ID.log
  data=$(grep -E '^<<< .*entity data' $log | head -1)
  echo "$data"
  node tools/codegen-test/q477-firework-data.ts "$e" "$data" || status=1
  grep -A1 '^>>> execute if entity' $log | grep -q 'Test failed' || { echo "MISSING: rocket gone after exploding"; status=1; }
done
exit $status
