#!/bin/bash
# Q319: custom skybox, sun and moon of dimensions, seen by a game client: a data pack moves the player through the sky
# dimensions of the test project, 10 seconds each, and the client's window is photographed every 5 seconds:
# logs/sky-<engine>-<n>.png. The action bar names the view. 1.16.5 joins a dedicated server, the others open the world
# (quick play). It builds a project of its own (logs/sky-project) with the sky dimensions of the spec. Opens a client: run it on a hidden desktop, one engine at a time:
#   powershell -File tools/codegen-test/rpshot/hidden_run.ps1 <desktop name> <repo> <git bash> tools/codegen-test/sky-tests.sh <engine>
T=$(cd "$(dirname "$0")" && pwd)
cd "$T"
export RUN_ID=${RUN_ID:-sky$$} RUN_SERVER_PROPERTIES="level-type=flat;generate-structures=false;gamemode=spectator;force-gamemode=true"
E=${@:-forge-1.16.5 neoforge-1.21.1 neoforge-1.21.5 neoforge-26.3 fabric-1.21.5 fabric-26.3}
export RUN_PROJECT=logs/sky-project
mkdir -p logs $RUN_PROJECT/elements/dimensions
node make.ts > /dev/null || exit 1
cp -r project/mcedge.json project/textures $RUN_PROJECT/
cp project/elements/dimensions/sky_*.json $RUN_PROJECT/elements/dimensions/
pack() { # <engine> <world dir>
  P=$2/datapacks/skytest
  F=function; [ $1 = forge-1.16.5 ] && F=functions
  mkdir -p $P/data/skytest/$F $P/data/minecraft/tags/$F
  case $1 in
    *26.3) echo '{"pack":{"description":"sky test","min_format":121,"max_format":121}}' > $P/pack.mcmeta;;
    *1.21.1) echo '{"pack":{"description":"sky test","pack_format":48}}' > $P/pack.mcmeta;;
    *1.21.5) echo '{"pack":{"description":"sky test","pack_format":71}}' > $P/pack.mcmeta;;
    *) echo '{"pack":{"description":"sky test","pack_format":6}}' > $P/pack.mcmeta;;
  esac
  {
    echo 'scoreboard objectives add sky dummy'
    echo 'scoreboard players add #t sky 1'
    echo 'execute if score #t sky matches 1600.. run scoreboard players set #t sky 0'
    echo 'gamemode spectator @a'
    i=0
    while read -r name dim time yaw pitch; do
      [ $time = noon ] && t=6000 || t=18000
      echo "execute if score #t sky matches $((i*200)) run time set $t"
      echo "execute if score #t sky matches $((i*200))..$((i*200+199)) in $dim run tp @a 8 200 8 $yaw $pitch"
      echo "execute if score #t sky matches $((i*200))..$((i*200+199)) run title @a actionbar {\"text\":\"$name\"}"
      i=$((i+1))
    done <<VIEWS
realm_north_east_up wavethree:sky_realm noon -135 -35
realm_south_west_down wavethree:sky_realm noon 45 35
realm_moon wavethree:sky_realm midnight 180 -80
bodies_sun wavethree:sky_bodies noon 180 -80
bodies_moon wavethree:sky_bodies midnight 180 -80
end_north_west_up wavethree:sky_end noon 135 -35
end_south_east_down wavethree:sky_end noon -45 35
overworld_moon minecraft:overworld midnight 180 -80
VIEWS
  } > $P/data/skytest/$F/views.mcfunction
  echo '{"values":["skytest:views"]}' > $P/data/minecraft/tags/$F/tick.json
}
shots() { # <seconds before the first>
  echo "@wait $1"
  for i in $(seq 1 18); do echo "@shot sky$i"; echo "@wait 4"; done
  echo "@kill"
}
for e in $E; do
  [ -e C:/BrainOS/.ingame ] && { echo "game mode on (C:/BrainOS/.ingame), not starting"; exit 9; }
  node ../../src/cli.ts build $RUN_PROJECT --target $e > logs/sky-build-$e.log 2>&1 || { echo "$e: build failed" | tee -a logs/sky-results.txt; continue; }
  rm -rf $RUN_PROJECT/out/$e/run/world logs/sky-$e-*.png
  mkdir -p $RUN_PROJECT/out/$e/run
  opt=$RUN_PROJECT/out/$e/run/options.txt
  touch $opt; sed -i '/^pauseOnLostFocus/d;/^renderDistance/d;/^fov:/d' $opt; printf 'pauseOnLostFocus:false\nrenderDistance:4\nfov:1.0\n' >> $opt
  if [ $e = forge-1.16.5 ]; then
    mkdir -p $RUN_PROJECT/out/$e/run/world; pack $e $RUN_PROJECT/out/$e/run/world
    printf '@wait 330\nstop\n@wait 15\n@kill\n' > logs/sky-server.txt
    shots 70 > logs/sky-client.txt
    node run.ts $e runServer logs/sky-server.txt > /dev/null 2>&1 &
    for i in $(seq 1 150); do grep -q 'Done (' logs/run-runServer-$e-$RUN_ID.log 2>/dev/null && break; sleep 2; done
    node run.ts $e runClient logs/sky-client.txt --join > /dev/null 2>&1
    wait
  else
    printf '@wait 3\nstop\n@wait 15\n@kill\n' > logs/sky-server.txt
    shots 30 > logs/sky-client.txt
    node run.ts $e runServer logs/sky-server.txt > /dev/null 2>&1
    pack $e $RUN_PROJECT/out/$e/run/world
    node run.ts $e runClient logs/sky-client.txt --world > /dev/null 2>&1
  fi
  for i in $(seq 1 18); do mv -f logs/sky$i-$RUN_ID.png logs/sky-$e-$i.png 2>/dev/null; done
  c=logs/run-runClient-$e-$RUN_ID.log
  echo "$e client: shots $(ls logs/sky-$e-*.png 2>/dev/null | wc -l), crash: $(grep -c 'Crash report\|---- Minecraft Crash' $c), sky errors: $(grep -c -E 'DimensionSk|environment/sky_' $c)" | tee -a logs/sky-results.txt
done
