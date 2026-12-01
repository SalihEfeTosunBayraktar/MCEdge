#!/bin/bash
# Q346: builds the codegen test project for neoforge-26.3 and runs SlotLayerShot in a client on a private Windows
# desktop (rpshot/hidden_run.ps1: no window on the user's screen, no focus, no cursor grab; rpshot/focus_watch.ps1
# counts violations). The screenshot goes to design/346/.
# usage: bash tools/codegen-test/slotlayershot/run.sh
cd "$(dirname "$0")/../../.."
[ -e C:/BrainOS/.ingame ] && { echo "INGAME: stop"; exit 2; }
e=neoforge-26.3
root=$(pwd)
logs=tools/codegen-test/logs
export RUN_ID=slotlayer$$ RUN_SERVER_PROPERTIES="server-ip=127.0.0.1"
mkdir -p $logs design/346
node tools/codegen-test/make.ts > /dev/null || exit 1
bash tools/codegen-test/build.sh $e
out=tools/codegen-test/project/out/$e
custom=$out/src/main/java/dev/mcedge/wavethree/custom
stop=$(cygpath -w "$root/$logs/slotlayershot-$$.stop")
cleanup() {
  : > "$root/$logs/slotlayershot-$$.stop"
  [ -n "$watch" ] && wait "$watch" 2>/dev/null
  rm -f "$root/$custom/SlotLayerShot.java" "$root/$logs/slotlayershot-$$.stop"
}
trap cleanup EXIT
mkdir -p $custom
cp tools/codegen-test/slotlayershot/$e/SlotLayerShot.java $custom/
rm -rf $out/run/world $out/run/screenshots
printf '@wait 3\nstop\n@wait 15\n@kill\n' > $logs/slotlayershot-world.txt
printf '@wait 300\n@kill\n' > $logs/slotlayershot-client.txt
timeout 400 node tools/codegen-test/run.ts $e runServer $logs/slotlayershot-world.txt > /dev/null 2>&1
[ -e C:/BrainOS/.ingame ] && { echo "INGAME: stop"; exit 2; }
powershell.exe -NoProfile -File "$(cygpath -w tools/codegen-test/rpshot/focus_watch.ps1)" "$(cygpath -w "$root/design/346/focus-watch.txt")" "$stop" &
watch=$!
powershell.exe -NoProfile -File "$(cygpath -w tools/codegen-test/rpshot/hidden_run.ps1)" mcedge_hidden_$$ "$(cygpath -w "$root")" "$(cygpath -w "$(which node)")" tools/codegen-test/run.ts $e runClient $logs/slotlayershot-client.txt --world > $logs/slotlayershot-client.out 2>&1 &
client=$!
log=$logs/run-runClient-$e-$RUN_ID.log
for i in $(seq 330); do
  grep -q '\[slotlayershot\] done' "$log" 2>/dev/null && break
  [ -e C:/BrainOS/.ingame ] && { echo "INGAME: stopping client"; break; }
  kill -0 $client 2>/dev/null || break
  sleep 1
done
sleep 3
# Only this checkout's game (not Gradle daemons, not other worktrees).
here=$(cygpath -w "$root" | sed 's/[\.]/./g')
for pid in $(powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='java.exe'\" | Where-Object { \$_.CommandLine -match '$here.tools.codegen-test.project' -and \$_.CommandLine -notmatch 'GradleDaemon' } | ForEach-Object { \$_.ProcessId }" | tr -d '\r'); do
  taskkill //PID $pid //T //F > /dev/null 2>&1
done
wait $client 2>/dev/null
cp $out/run/screenshots/slot_layer.png design/346/game-26.3.png 2>/dev/null
grep -h '\[slotlayershot\]' "$log" | sed 's/.*\[slotlayershot\]/[slotlayershot]/'
grep -E 'Exception|Caused by' "$log" | grep -vE 'Realms|Win32Exception|FileSystemException' | cut -c1-200 | sort | uniq -c | sort -rn | head -8
ls design/346
