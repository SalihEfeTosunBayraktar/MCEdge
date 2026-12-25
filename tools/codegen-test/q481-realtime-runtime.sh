#!/bin/bash
# Q481 runtime: on a dedicated server bound to 127.0.0.1 (no client), /clockprobe (spec.ts) logs the real time blocks;
# they must agree with this machine's clock. Needs the test project built (build.sh).
# usage: bash tools/codegen-test/q481-realtime-runtime.sh [engines]
cd "$(dirname "$0")/../.."
export RUN_ID=${RUN_ID:-clk$$}
export RUN_SERVER_PROPERTIES="server-ip=127.0.0.1"
E=${@:-forge-1.16.5 neoforge-1.21.1 neoforge-1.21.5 neoforge-26.3 fabric-1.21.5 fabric-26.3}
status=0
for e in $E; do
  before=$(date +%s)
  timeout 600 node tools/codegen-test/run.ts $e runServer tools/codegen-test/commands-clock.txt > /dev/null 2>&1
  after=$(date +%s)
  echo "== $e"
  log=tools/codegen-test/logs/run-runServer-$e-$RUN_ID.log
  grep -oE '\[clock\].*' $log
  node tools/codegen-test/q481-realtime-data.ts "$e" $log $before $after || status=1
done
exit $status
