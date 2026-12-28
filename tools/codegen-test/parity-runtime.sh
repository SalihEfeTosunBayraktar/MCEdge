#!/bin/bash
# Q308 runtime: on a dedicated Fabric server, the parity probe (parityprobe/, copied into the built test project for the
# run and removed afterwards; a mixin calls it 100 and 700 ticks after start) builds brewing stands, a Team Reborn
# Energy tank, an enchanting table with parity blocks and a beacon, then checks: brewing from shift-click, hoppers and
# a tag reagent; EnergyStorage.SIDED limits; honey curing hidden_effect; piglin currency; enchanting power; beam colour.
# Needs the test project built on the engines (build.sh). usage: bash tools/codegen-test/parity-runtime.sh [engines]
cd "$(dirname "$0")/../.."
export RUN_ID=${RUN_ID:-parity$$}
E=${@:-fabric-1.21.5 fabric-26.3}
status=0
expect() { grep -qF "[parity] $1" $log || { echo "MISSING: $1"; status=1; }; }
for e in $E; do
  [ -e C:/BrainOS/.ingame ] && { echo "game mode on (C:/BrainOS/.ingame), not starting a server"; exit 9; }
  out=${RUN_PROJECT:-tools/codegen-test/project}/out/$e
  java=$out/src/main/java/dev/mcedge/wavethree
  mixins=$out/src/main/resources/wavethree.mixins.json
  mkdir -p $java/custom
  cp tools/codegen-test/parityprobe/ParityProbe.java $java/custom/
  cp tools/codegen-test/parityprobe/ParityProbeMixin.java $java/mixin/
  cp $mixins tools/codegen-test/logs/parity-mixins-$RUN_ID.json
  sed -i 's/"mixins": \[/"mixins": ["ParityProbeMixin",/' $mixins
  timeout 500 node tools/codegen-test/run.ts $e runServer tools/codegen-test/commands-parityprobe.txt > /dev/null 2>&1
  rm -f $java/custom/ParityProbe.java $java/mixin/ParityProbeMixin.java
  mv tools/codegen-test/logs/parity-mixins-$RUN_ID.json $mixins
  echo "== $e"
  log=tools/codegen-test/logs/run-runServer-$e-$RUN_ID.log
  grep -oE '\[parity\].*' $log
  expect "brew menu ruby mayPlace=true stick mayPlace=false"
  expect "brew menu slots bottle=minecraft:glass_bottle ingredient=wavethree:ruby"
  expect "brew hopper canPlace ruby=true stick=false"
  expect "brew menu result=minecraft:experience_bottle ingredient=empty"
  expect "brew hopper result=minecraft:experience_bottle ingredient=empty"
  expect "brew potion result=minecraft:honey_bottle ingredient=empty"
  expect "energy mod loaded=true"
  expect "energy start=50 capacity=1000 inserted=200 after=250 extracted=100 end=150"
  expect "honey before=true hidden=false poison=false"
  expect "piglin currency_gem=true ruby=false gold=true"
  grep -qE "\[parity\] beacon sections=.*FF33CC66" $log || { echo "MISSING: beacon section FF33CC66"; status=1; }
  costs=$(grep -oE '\[parity\] enchant costs=[0-9]+,[0-9]+,[0-9]+' $log | grep -oE '[0-9]+$')
  [ -n "$costs" ] && [ "$costs" -ge 20 ] || { echo "MISSING: enchant third cost >= 20 (got '$costs')"; status=1; }
  bad='Mixin apply failed|InvalidInjectionException|InjectionError|Exception in server tick loop'
  grep -qE "$bad" $log && { grep -E "$bad" $log | head -5; status=1; }
done
exit $status
