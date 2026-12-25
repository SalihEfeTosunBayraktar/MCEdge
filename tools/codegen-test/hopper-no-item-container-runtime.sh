#!/bin/bash
# Q405: on a dedicated server of each engine a hopper above a block with energy only (energy_battery) or a tank (ruby_tank)
# keeps its 3 stone (no item container to insert into), while a hopper above an inventory block (ruby_chest) empties
# into it (commands-q405-*.txt). Needs the test project built on the engines (build.sh).
# usage: bash tools/codegen-test/hopper-no-item-container-runtime.sh [engines]
cd "$(dirname "$0")/../.."
export RUN_ID=${RUN_ID:-hop$$}
E=${@:-forge-1.16.5 neoforge-1.21.1 neoforge-1.21.5 neoforge-26.3 fabric-1.21.5 fabric-26.3}
status=0
for e in $E; do
  cmds=tools/codegen-test/commands-q405-modern.txt
  [ "$e" = forge-1.16.5 ] && cmds=tools/codegen-test/commands-q405-legacy.txt
  timeout 300 node tools/codegen-test/run.ts $e runServer $cmds > /dev/null 2>&1
  log=tools/codegen-test/logs/run-runServer-$e-$RUN_ID.log
  echo "== $e"
  # <<< answers in command order: battery hopper, tank hopper, chest hopper, chest itself
  mapfile -t out < <(grep -E '^<<< .*(block data|Found no elements)' $log | sed 's/^<<< //')
  printf '%s\n' "${out[@]}"
  stone() { echo "$1" | grep -oE '(count|Count): [0-9]+' | grep -oE '[0-9]+$' | awk '{ s += $1 } END { if (NR) print s }'; }
  [ "$(stone "${out[0]}")" = 3 ] || { echo "BATTERY: hopper above energy_battery should keep 3 stone"; status=1; }
  [ "$(stone "${out[1]}")" = 3 ] || { echo "TANK: hopper above ruby_tank should keep 3 stone"; status=1; }
  [ -z "$(stone "${out[2]}")" ] || [ "$(stone "${out[2]}")" = 0 ] || { echo "CHEST: hopper above ruby_chest should be empty"; status=1; }
  [ "$(stone "${out[3]}")" = 3 ] || { echo "CHEST: ruby_chest should hold the 3 stone"; status=1; }
  errors=$(grep -nE 'Exception|Crash report' $log | grep -v 'Win32Exception')
  [ -n "$errors" ] && { echo "ERRORS in $log:"; echo "$errors" | head -5; status=1; }
done
[ $status -eq 0 ] && echo "hopper-no-item-container-runtime OK"
exit $status
