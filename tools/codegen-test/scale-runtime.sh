#!/bin/bash
# Q297 runtime (server side): on a dedicated server bound to 127.0.0.1, /scaleprobe (scaleprobe/<engine>/ScaleProbe.java,
# copied into the built test project for the run and removed afterwards) places the scaled test blocks and checks that
# the game uses the scaled values: the half size chair's outline and collision are its scaled boxes (4..12 across, its
# seat box 8.5 px high), the half size lamp's are its scaled boxes, the half size single-texture cube's are 4..12 across
# and 8 px high and it no longer hides its neighbours' faces, the doubled lamp spans 10 cells, and a player sits on the
# chair at the scaled seat (8.5 px high, z 8.5 px), feet 0.6 below.
# Needs the test project built on the engines (build.sh).
# usage: bash tools/codegen-test/scale-runtime.sh [engines]
cd "$(dirname "$0")/../.."
export RUN_ID=${RUN_ID:-scale$$}
export RUN_SERVER_PROPERTIES="server-ip=127.0.0.1"
E=${@:-neoforge-26.3}
EXPECT=(
  "[scale] chair outline 0.2500,0.0000,0.2500..0.7500,1.0000,0.7500 collision 0.2500,0.0000,0.2500..0.7500,1.0000,0.7500"
  "[scale] lamp outline 0.3438,0.0000,0.3438..0.6563,0.5000,0.6563 collision 0.3438,0.0000,0.3438..0.6563,0.5000,0.6563"
  "[scale] brick outline 0.2500,0.0000,0.2500..0.7500,0.5000,0.7500 collision 0.2500,0.0000,0.2500..0.7500,0.5000,0.7500 occludes=false"
  "[scale] big parts=10"
  "[scale] use a=true"
  "[scale] seat dx=0.5000 dz=0.5313 height=0.5313 drop=0.6000"
)
status=0
for e in $E; do
  [ -e C:/BrainOS/.ingame ] && { echo "INGAME: stop"; exit 2; }
  probe=${RUN_PROJECT:-tools/codegen-test/project}/out/$e/src/main/java/dev/mcedge/wavethree/custom/ScaleProbe.java
  mkdir -p "$(dirname $probe)"
  cp tools/codegen-test/scaleprobe/$e/ScaleProbe.java $probe
  timeout 400 node tools/codegen-test/run.ts $e runServer tools/codegen-test/commands-scaleprobe.txt > /dev/null 2>&1
  rm -f $probe
  echo "== $e"
  log=tools/codegen-test/logs/run-runServer-$e-$RUN_ID.log
  grep -oE '\[scale\].*' $log
  for line in "${EXPECT[@]}"; do
    grep -qF "$line" $log || { echo "MISSING: $line"; status=1; }
  done
done
exit $status
