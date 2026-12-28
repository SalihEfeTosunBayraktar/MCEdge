#!/bin/bash
# Q288 runtime (server side): on a dedicated server bound to 127.0.0.1, /hologramprobe (hologramprobe/<engine>/
# HologramProbe.java, copied into the built test project for the run and removed afterwards) runs the hologram blocks
# (place at a block, attach to an entity, set a line, remove) and checks the server's store and the holograms.json data
# it reads: the placed hologram keeps the line a procedure set, removing it drops it, and the attached one goes when its
# entity does. Needs the test project built on the engines (build.sh).
# usage: bash tools/codegen-test/hologram-runtime.sh [engines]
cd "$(dirname "$0")/../.."
export RUN_ID=${RUN_ID:-hologram$$}
export RUN_SERVER_PROPERTIES="server-ip=127.0.0.1"
E=${@:-neoforge-26.3}
EXPECT=(
  "[hologram] style shop_sign text:0+10 icon:12+16 item:30+20 text:52+10 height=62 facing=1 view=48 icon=wavethree:textures/hologram/shop_sign_2.png frames=4 key=hologram.wavethree.shop_sign.1 appear=10 tag active=200"
  "[hologram] start shop=shop_sign@2,100,3 entity=false lines={3=Closed} timed=false name_tag=name_tag@0,0,0 entity=true lines={} timed=true"
  "[hologram] check shop=shop_sign@2,100,3 entity=false lines={3=Closed} timed=false name_tag=name_tag@0,0,0 entity=true lines={} timed=true"
  "[hologram] removed name_tag=name_tag@0,0,0 entity=true lines={} timed=true"
  "[hologram] final none"
)
status=0
for e in $E; do
  probe=${RUN_PROJECT:-tools/codegen-test/project}/out/$e/src/main/java/dev/mcedge/wavethree/custom/HologramProbe.java
  mkdir -p "$(dirname $probe)"
  cp tools/codegen-test/hologramprobe/$e/HologramProbe.java $probe
  timeout 400 node tools/codegen-test/run.ts $e runServer tools/codegen-test/commands-hologramprobe.txt > /dev/null 2>&1
  rm -f $probe
  echo "== $e"
  log=tools/codegen-test/logs/run-runServer-$e-$RUN_ID.log
  grep -oE '\[hologram\].*' $log
  for line in "${EXPECT[@]}"; do
    grep -qF "$line" $log || { echo "MISSING: $line"; status=1; }
  done
done
exit $status
