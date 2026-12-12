#!/bin/bash
# Q401: blocks move energy to and from their neighbours through the energy transfer fields, with no procedure, on a
# dedicated server of each engine (spec.ts energy_* blocks, commands-energy-transfer.txt):
# - generator (push, 10000) -> cable -> cable -> battery: after 5 s the battery holds energy, the generator lost some,
#   and the four together still hold 10000 (nothing made or lost);
# - a puller (pull, west side only) takes from the source on its west, never from the one on its east;
# - block_energy_move moves 300 from a source to a battery, then 1000 of 5000 asked (the source's output limit), returning what moved.
# Needs the test project built on the engines. usage: bash tools/codegen-test/energy-check.sh [engines]
cd "$(dirname "$0")/../.."
export RUN_ID=${RUN_ID:-sh$$}  # own run id: logs/run-<task>-<engine>-$RUN_ID.log, own ports (see run.ts)
E=${@:-forge-1.16.5 neoforge-1.21.5 neoforge-26.3 fabric-1.21.5 fabric-26.3}
status=0
num() { awk '{ for (i = 1; i <= NF; i++) printf "%d ", $i }'; }
for e in $E; do
  timeout 300 node tools/codegen-test/run.ts $e runServer tools/codegen-test/commands-energy-transfer.txt > /dev/null 2>&1
  log=tools/codegen-test/logs/run-runServer-$e-$RUN_ID.log
  echo "== $e"
  grep -oE '\[energy\].*' $log
  read -r g c1 c2 b <<< "$(grep -oE '\[energy\] chain .*' $log | tail -1 | sed 's/\[energy\] chain //' | num)"
  read -r west puller east <<< "$(grep -oE '\[energy\] pull .*' $log | tail -1 | sed 's/\[energy\] pull //' | num)"
  read -r src bat <<< "$(grep -oE '\[energy\] move result .*' $log | tail -1 | sed 's/\[energy\] move result //' | num)"
  m1=$(grep -oE '\[energy\] moved 300 -> [0-9.]+' $log | tail -1 | grep -oE '[0-9.]+$' | num)
  m2=$(grep -oE '\[energy\] moved 5000 -> [0-9.]+' $log | tail -1 | grep -oE '[0-9.]+$' | num)
  if [ -z "$b" ] || [ "$b" -le 0 ] || [ "$g" -ge 10000 ] || [ $((g + c1 + c2 + b)) -ne 10000 ]; then echo "CHAIN: want battery > 0, generator < 10000, sum 10000; got $g $c1 $c2 $b"; status=1; fi
  if [ -z "$puller" ] || [ "$puller" -le 0 ] || [ $((west + puller)) -ne 5000 ] || [ "$east" -ne 5000 ]; then echo "PULL: want puller > 0, west + puller 5000, east 5000; got $west $puller $east"; status=1; fi
  if [ "$m1" != "300 " ] || [ "$m2" != "1000 " ] || [ "$src" != "3700" ] || [ "$bat" != "1300" ]; then echo "MOVE: want 300, 1000, result 3700 1300; got '$m1' '$m2' $src $bat"; status=1; fi
  # Win32Exception: the 26.x server's hardware info lookup (OSHI/JNA) on this machine, unrelated.
  errors=$(grep -nE 'Exception|Crash report' $log | grep -v 'Win32Exception')
  [ -n "$errors" ] && { echo "ERRORS in $log:"; echo "$errors" | head -5; status=1; }
done
[ $status -eq 0 ] && echo "energy-check OK"
exit $status
