#!/bin/bash
# Q289 runtime (server side): on a dedicated server bound to 127.0.0.1, /toastprobe (toastprobe/<engine>/ToastProbe.java,
# copied into the built test project for the run and removed afterwards) runs the toast blocks with two recording fake
# players: "show toast" reaches the one player, "show toast to all players" reaches both, a non-player and an empty id
# send nothing, the ToastShow payload survives its codec, and toasts.json holds what the client reads. The client side
# (receiving, drawing, the sound) needs a game client and is not run here. Needs the test project built (build.sh).
# usage: bash tools/codegen-test/toast-runtime.sh [engines]
cd "$(dirname "$0")/../.."
export RUN_ID=${RUN_ID:-toast$$}
export RUN_SERVER_PROPERTIES="server-ip=127.0.0.1"
E=${@:-neoforge-26.3}
EXPECT=(
  "[toast] first [quest_done||3 rubies, server_news|Restart|] second [server_news|Restart|]"
  "[toast] stand ok, empty id 2"
  "[toast] codec quest_done||3 rubies id=wavethree:toast"
  "[toast] data quest_done icon=wavethree:textures/toast/quest_done_icon.png frames=4 sound=minecraft:ui.toast.challenge_complete server_news corner=bottom_left active=60 key=toast.wavethree.server_news.title"
)
status=0
for e in $E; do
  probe=${RUN_PROJECT:-tools/codegen-test/project}/out/$e/src/main/java/dev/mcedge/wavethree/custom/ToastProbe.java
  mkdir -p "$(dirname $probe)"
  cp tools/codegen-test/toastprobe/$e/ToastProbe.java $probe
  timeout 400 node tools/codegen-test/run.ts $e runServer tools/codegen-test/commands-toastprobe.txt > /dev/null 2>&1
  rm -f $probe
  echo "== $e"
  log=tools/codegen-test/logs/run-runServer-$e-$RUN_ID.log
  grep -oE '\[toast\].*' $log
  grep -E "Exception|Caused by" $log | grep -v "^\s*at " | head -5
  for line in "${EXPECT[@]}"; do
    grep -qF "$line" $log || { echo "MISSING: $line"; status=1; }
  done
done
exit $status
