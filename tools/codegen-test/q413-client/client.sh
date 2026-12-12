#!/bin/bash
# Q413 hidden 26.3 test client (testci, copied from proje/araclar/testci and moved to MCEdge's generated vehicle API) with the
# rebuilt tasit jar. usage: bash client.sh "sv:araba,motosiklet,..."   (or "water")
# Output: kanit/istemci-<name>.log, kanit/istemci-<name>.ozet.log, screenshots into kanit/. Refuses to start in game mode.
[ -e C:/BrainOS/.ingame ] && { echo "game mode on (C:/BrainOS/.ingame): not starting"; exit 2; }
TC=C:/MyProjects/AI-Assisted/MCEdge/.toolchains
P=C:/MyProjects/AI-Assisted/MCEdge-worktrees/q413-proje
T=$P/testci
mkdir -p $T/run/mods $P/kanit
cp $P/tasit_modu/out/neoforge-26.3/build/libs/tasit-1.0.0.jar $T/run/mods/
rm -rf $T/run/screenshots
NAME=${1:-hepsi}; NAME=${NAME//,/-}; NAME=${NAME//:/-}
cd $T
JAVA_HOME="$TC/jdk-25.0.5+8" timeout 1800 "$TC/gradle-9.8.2/bin/gradle" --no-daemon -q --console=plain \
  -Porg.gradle.java.installations.paths="$TC/jdk-25.0.5+8" -Porg.gradle.java.installations.auto-download=false \
  -Ponly="$1" runClient > $P/kanit/istemci-$NAME.log 2>&1
echo "exit $?" >> $P/kanit/istemci-$NAME.log
cp $T/run/screenshots/*.png $P/kanit/ 2>/dev/null
grep "\[tasit-test\]" $P/kanit/istemci-$NAME.log > $P/kanit/istemci-$NAME.ozet.log
tail -3 $P/kanit/istemci-$NAME.log
