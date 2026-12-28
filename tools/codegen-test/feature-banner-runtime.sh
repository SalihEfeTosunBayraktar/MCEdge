#!/bin/bash
# Q342 runtime: on a dedicated forge-1.16.5 server (127.0.0.1), /featureprobe (featureprobe/<engine>/FeatureProbe.java, copied into the
# built test project for the run and removed afterwards) checks that the ruby_ore and ruby_pillar features are registered (feature
# and configured feature), ruby_ore is in plains and not in desert, the configured-only ruby_pillar in no biome, ruby_ore places
# ruby_lamp ore in freshly generated plains chunks and none in desert ones, ruby_pillar places a gold block, and that the ruby_pattern
# banner pattern is in the BannerPattern enum, held by the ruby_banner_pattern item, and applied by a loom with that item.
# Needs the test project built (build.sh forge-1.16.5). usage: bash tools/codegen-test/feature-banner-runtime.sh
cd "$(dirname "$0")/../.."
[ -e C:/BrainOS/.ingame ] && { echo "game mode on (C:/BrainOS/.ingame), not starting a server"; exit 9; }
export RUN_ID=${RUN_ID:-feature$$}
e=forge-1.16.5
status=0
probe=${RUN_PROJECT:-tools/codegen-test/project}/out/$e/src/main/java/dev/mcedge/wavethree/custom/FeatureProbe.java
# World generation is what is tested: real land (the flat test world has no desert and places no features), in a new world.
export MCEDGE_TEST_WORLD=normal
rm -rf "${RUN_PROJECT:-tools/codegen-test/project}/out/$e/run/world"
mkdir -p "$(dirname $probe)"
cp tools/codegen-test/featureprobe/$e/FeatureProbe.java $probe
RUN_SERVER_PROPERTIES="server-ip=127.0.0.1" timeout 400 node tools/codegen-test/run.ts $e runServer tools/codegen-test/commands-featureprobe.txt > /dev/null 2>&1
rm -f $probe
log=tools/codegen-test/logs/run-runServer-$e-$RUN_ID.log
echo "== $e"
grep -oE '\[(feature|banner)\].*' $log
need() { grep -qE "$1" $log || { echo "MISSING: $1"; status=1; }; }
need '\[feature\] registered ore true true pillar true true$'
need '\[feature\] biomes plains true desert false pillar false$'
need '\[feature\] ore lamps plains [1-9][0-9]* desert 0$'
need '\[feature\] pillar placed true block minecraft:gold_block$'
need '\[banner\] pattern WAVETHREE_RUBY_PATTERN item true$'
need '\[banner\] loom minecraft:white_banner wavethree_ruby_pattern color 14$'
grep -q 'Done (' $log || { echo "FAIL: server did not reach Done"; status=1; }
grep -iE 'exception|error.*wavethree' $log | head -5
exit $status
