#!/bin/bash
# Q309 runtime: on a dedicated server, the spec's dimension ruby_realm and its portal block register; an armor stand put in a portal (it has gravity, so it moves through blocks each tick; a NoAI mob does not)
# (gold frame at 0 100 0, cells placed by command, as the igniter needs a player) travels to the dimension and arrives in a
# portal built there; a second stand put in that portal travels back to the overworld portal; breaking a frame block puts the
# portal out. Entity tests are limited to one dimension with a distance (a bare @e selects in every dimension). Expected order of results: passed, failed, passed, passed, failed, passed, passed, passed.
# Needs the test project built on the engines (build.sh). usage: bash tools/codegen-test/portal-runtime.sh [engines]
cd "$(dirname "$0")/../.."
export RUN_ID=${RUN_ID:-portal$$}
E=${@:-forge-1.16.5 neoforge-1.21.1 neoforge-1.21.5 neoforge-26.3 fabric-1.21.5 fabric-26.3}
EXPECT="passed failed passed passed failed passed passed passed"
status=0
for e in $E; do
  [ -e C:/BrainOS/.ingame ] && { echo "game mode on (C:/BrainOS/.ingame), not starting a server"; exit 9; }
  timeout 400 node tools/codegen-test/run.ts $e runServer tools/codegen-test/commands-portal.txt > /dev/null 2>&1
  log=tools/codegen-test/logs/run-runServer-$e-$RUN_ID.log
  got=$(grep -oE 'Test (passed|failed)' $log | awk '{print $2}' | tr '\n' ' ' | sed 's/ $//')
  echo "== $e: $got"
  [ "$got" = "$EXPECT" ] || { echo "FAIL: expected $EXPECT"; status=1; }
  grep -iE 'exception|unknown block|Unknown dimension' $log | grep -vE 'Build failed with an exception|Win32Exception' | head -3
done
exit $status
