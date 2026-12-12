#!/bin/bash
# Q413 multiplayer sanity test (copied from proje/araclar/mp.sh): dedicated 26.3 server (runServer of the generated mod project, offline, 127.0.0.1:25599,
# config in out/neoforge-26.3/run/server.properties + ops.json) and the hidden test client joining it with scene "mp".
# The client stops the server with /stop at the end. Logs: proje/kanit/sunucu-mp.log, istemci-mp.log. Refuses in game mode.
[ -e C:/BrainOS/.ingame ] && { echo "game mode on (C:/BrainOS/.ingame): not starting"; exit 2; }
TC=C:/MyProjects/AI-Assisted/MCEdge/.toolchains
P=C:/MyProjects/AI-Assisted/MCEdge-worktrees/q413-proje
S=$P/tasit_modu/out/neoforge-26.3
T=$P/testci
GRADLE="$TC/gradle-9.8.2/bin/gradle --no-daemon -q --console=plain -Porg.gradle.java.installations.paths=$TC/jdk-25.0.5+8 -Porg.gradle.java.installations.auto-download=false"
export JAVA_HOME="$TC/jdk-25.0.5+8"
rm -rf $S/run/mp-test
(cd $S && timeout 1200 $GRADLE runServer > $P/kanit/sunucu-mp.log 2>&1) &
SPID=$!
for i in $(seq 1 180); do grep -q "Done (" $P/kanit/sunucu-mp.log 2>/dev/null && break; sleep 2; done
grep -q "Done (" $P/kanit/sunucu-mp.log || { echo "server did not start"; kill $SPID; exit 1; }
mkdir -p $T/run/mods $P/kanit
cp $P/tasit_modu/out/neoforge-26.3/build/libs/tasit-1.0.0.jar $T/run/mods/
rm -rf $T/run/screenshots
(cd $T && timeout 900 $GRADLE -Ponly=mp -Pmp=127.0.0.1:25599 runClient > $P/kanit/istemci-mp.log 2>&1)
echo "client exit $?" >> $P/kanit/istemci-mp.log
for i in $(seq 1 60); do kill -0 $SPID 2>/dev/null || break; sleep 2; done
kill -0 $SPID 2>/dev/null && { echo "server still running after the client: stopping it"; kill $SPID; }
wait $SPID 2>/dev/null
cp $T/run/screenshots/*.png $P/kanit/ 2>/dev/null
grep "\[tasit-test\]" $P/kanit/istemci-mp.log > $P/kanit/istemci-mp.ozet.log
echo "server log: $(grep -c -i 'exception\|error' $P/kanit/sunucu-mp.log) exception/error lines"
