#!/bin/bash
# Q347 runtime: on a dedicated server, the potion probe (potionprobe/<engine>/, copied into the built test project for
# the run and removed afterwards; on Fabric a mixin runs it 100 ticks after start, elsewhere the /potionprobe command)
# asks the recipe manager which recipe each input makes. The potion_water_* recipes must load without a datapack error,
# match a water bottle and not an awkward potion; potion_brew_cutting must match a ruby_brew tipped arrow, not a poison one.
# Needs the test project built on the engines (build.sh). usage: bash tools/codegen-test/potion-runtime.sh [engines]
cd "$(dirname "$0")/../.."
export RUN_ID=${RUN_ID:-potion$$}
E=${@:-forge-1.16.5 neoforge-26.3 fabric-26.3}
status=0
for e in $E; do
  [ -e C:/BrainOS/.ingame ] && { echo "game mode on (C:/BrainOS/.ingame), not starting a server"; exit 9; }
  out=${RUN_PROJECT:-tools/codegen-test/project}/out/$e
  custom=$out/src/main/java/dev/mcedge/wavethree/custom
  mkdir -p $custom
  cp tools/codegen-test/potionprobe/$e/PotionProbe.java $custom/
  commands=tools/codegen-test/commands-potionprobe.txt
  case $e in fabric-*)
    mixins=$out/src/main/resources/wavethree.mixins.json
    cp $mixins tools/codegen-test/logs/potion-mixins-$RUN_ID.json
    cp tools/codegen-test/potionprobe/$e/PotionProbeMixin.java $out/src/main/java/dev/mcedge/wavethree/mixin/
    sed -i 's/"mixins": \[/"mixins": ["PotionProbeMixin",/' $mixins
    commands=tools/codegen-test/commands-potionprobe-fabric.txt ;;
  esac
  timeout 400 node tools/codegen-test/run.ts $e runServer $commands > /dev/null 2>&1
  rm -f $custom/PotionProbe.java
  case $e in fabric-*)
    rm -f $out/src/main/java/dev/mcedge/wavethree/mixin/PotionProbeMixin.java
    mv tools/codegen-test/logs/potion-mixins-$RUN_ID.json $out/src/main/resources/wavethree.mixins.json ;;
  esac
  echo "== $e"
  log=tools/codegen-test/logs/run-runServer-$e-$RUN_ID.log
  grep -oE '\[potion\].*' $log
  errors=$(grep -iE 'potion_(water|brew)_[a-z]+' $log | grep -iE 'error|exception|failed|couldn.t')
  [ -z "$errors" ] || { echo "$errors" | head -5; echo "FAIL: recipe load error"; status=1; }
  grep -qE '\[potion\] shapeless water=wavethree:potion_water_shapeless awkward=none$' $log || { echo "MISSING shapeless line"; status=1; }
  grep -qE '\[potion\] shaped water=wavethree:potion_water_shaped awkward=none$' $log || { echo "MISSING shaped line"; status=1; }
  grep -qE '\[potion\] smelting water=wavethree:potion_water_smelting awkward=none$' $log || { echo "MISSING smelting line"; status=1; }
  grep -qE '\[potion\] cutting brew=wavethree:potion_brew_cutting poison=none$' $log || { echo "MISSING cutting line"; status=1; }
done
exit $status
