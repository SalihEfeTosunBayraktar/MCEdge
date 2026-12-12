#!/bin/bash
# Q288/Q289: builds the codegen test project for neoforge-26.3 and runs RpShot in a client on a private Windows desktop
# (no window on the user's screen, no focus, no cursor grab). Screenshots go to design/288-289/.
# usage: bash tools/codegen-test/rpshot/run.sh
cd "$(dirname "$0")/../../.."
[ -e C:/BrainOS/.ingame ] && { echo "INGAME: stop"; exit 2; }
e=neoforge-26.3
root=$(pwd)
logs=tools/codegen-test/logs
export RUN_ID=rpshot$$ RUN_SERVER_PROPERTIES="server-ip=127.0.0.1"
mkdir -p $logs design/288-289
node tools/codegen-test/make.ts > /dev/null || exit 1
bash tools/codegen-test/build.sh $e
out=tools/codegen-test/project/out/$e
custom=$out/src/main/java/dev/mcedge/wavethree/custom
stop=$(cygpath -w "$root/$logs/rpshot-$$.stop")
cleanup() {
  : > "$root/$logs/rpshot-$$.stop"
  [ -n "$watch" ] && wait "$watch" 2>/dev/null
  rm -f "$root/$custom/RpShot.java" "$root/$logs/rpshot-$$.stop"
}
trap cleanup EXIT
mkdir -p $custom
cp tools/codegen-test/rpshot/$e/RpShot.java $custom/
rm -rf $out/run/world $out/run/screenshots
printf '@wait 3\nstop\n@wait 15\n@kill\n' > $logs/rpshot-world.txt
printf '@wait 420\n@kill\n' > $logs/rpshot-client.txt
timeout 400 node tools/codegen-test/run.ts $e runServer $logs/rpshot-world.txt > /dev/null 2>&1
[ -e C:/BrainOS/.ingame ] && { echo "INGAME: stop"; exit 2; }
powershell.exe -NoProfile -File "$(cygpath -w tools/codegen-test/rpshot/focus_watch.ps1)" "$(cygpath -w "$root/design/288-289/focus-watch.txt")" "$stop" &
watch=$!
powershell.exe -NoProfile -File "$(cygpath -w tools/codegen-test/rpshot/hidden_run.ps1)" mcedge_hidden_$$ "$(cygpath -w "$root")" "$(cygpath -w "$(which node)")" tools/codegen-test/run.ts $e runClient $logs/rpshot-client.txt --world > $logs/rpshot-client.out 2>&1 &
client=$!
log=$logs/run-runClient-$e-$RUN_ID.log
for i in $(seq 450); do
  grep -q '\[rpshot\] done' "$log" 2>/dev/null && break
  [ -e C:/BrainOS/.ingame ] && { echo "INGAME: stopping client"; break; }
  kill -0 $client 2>/dev/null || break
  sleep 1
done
sleep 3
for pid in $(powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='java.exe'\" | Where-Object { \$_.CommandLine -match 'MCEdge-worktrees.q291.tools.codegen-test.project' -and \$_.CommandLine -notmatch 'GradleDaemon' } | ForEach-Object { \$_.ProcessId }" | tr -d '\r'); do
  taskkill //PID $pid //T //F > /dev/null 2>&1
done
wait $client 2>/dev/null
cp $out/run/screenshots/rp_*.png design/288-289/ 2>/dev/null
grep -h '\[rpshot\]' "$log" | sed 's/.*\[rpshot\]/[rpshot]/'
grep -E 'Exception|Caused by' "$log" | grep -vE 'Realms|Win32Exception|FileSystemException' | cut -c1-200 | sort | uniq -c | sort -rn | head -8
ls design/288-289
