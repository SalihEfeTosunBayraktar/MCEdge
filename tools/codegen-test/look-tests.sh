#!/bin/bash
# Every look scene in one client start: block models, armor and items, a fluid's overlay, holograms, falling leaves, the
# mobs, the skies and three GUIs. A server builds one flat world with all places (look-project.ts), and a data pack moves the player from place to
# place, 10 seconds each, while the client's window is photographed every few seconds: logs/look-<engine>-<n>.png. The action
# bar names the view. The server also goes through every view with an armor stand in the player's place and says what is wrong.
#   bash tools/codegen-test/look-tests.sh --server [engines]     only the server's part: opens no window
# With the client: on a hidden desktop, one engine at a time:
#   powershell -File tools/codegen-test/rpshot/hidden_run.ps1 <desktop name> <repo> <git bash> tools/codegen-test/look-tests.sh <engine>
# LOOK=<regex> keeps only the views whose name matches. 1.16.5, whose client cannot open a world by itself, joins the
# server and sees the holograms and the overlay only; its other scenes are in models-tests.sh and sky-tests.sh.
T=$(cd "$(dirname "$0")" && pwd)
cd "$T"
only=; [ "$1" = --server ] && { only=1; shift; }
export RUN_ID=${RUN_ID:-look$$} RUN_SERVER_PROPERTIES="level-type=flat;generate-structures=false;gamemode=creative"
E=${@:-neoforge-1.21.1}
export RUN_PROJECT=logs/look-project
mkdir -p logs
node make.ts > /dev/null && node look-project.ts $RUN_PROJECT > /dev/null || exit 1
ITEMS="ruby_scepter ruby_lamp ruby_gem_block ruby_statue ruby_idol ruby_buckler ruby_charm crown_armor_helmet crown_armor_boots"
VIEWS=$(cat <<VIEWS
models minecraft:overworld 8.0 100 4.0 0 12 noon creative
fluid minecraft:overworld 8.0 101 48.0 0 0 noon creative
hologram_from_north minecraft:overworld 9.5 100 75.5 0 -5 noon spectator
hologram_from_east minecraft:overworld 14.5 100 81.5 90 -5 noon spectator
hologram_from_west minecraft:overworld 4.5 100 82.5 -90 -5 noon spectator
hologram_on_pig_overlay_on_cow minecraft:overworld 9.2 100 81.0 -90 -5 noon spectator
leaves_particle_left_plain_right minecraft:overworld 8.5 100 113.0 0 -15 noon spectator
mobs_own minecraft:overworld 8.0 103 139.5 0 18 noon spectator
mobs_vanilla_models minecraft:overworld 8.0 103 169.5 0 18 noon spectator
mobs_project_models minecraft:overworld 8.0 103 199.5 0 18 noon spectator
realm_north_east_up wavethree:sky_realm 8.5 200 8.5 -135 -35 noon spectator
realm_south_west_down wavethree:sky_realm 8.5 200 8.5 45 35 noon spectator
realm_moon wavethree:sky_realm 8.5 200 8.5 180 -80 midnight spectator
bodies_sun wavethree:sky_bodies 8.5 200 8.5 180 -80 noon spectator
bodies_moon wavethree:sky_bodies 8.5 200 8.5 180 -80 midnight spectator
end_north_west_up wavethree:sky_end 8.5 200 8.5 135 -35 noon spectator
end_south_east_down wavethree:sky_end 8.5 200 8.5 -45 35 noon spectator
overworld_moon minecraft:overworld 8.5 200 8.5 180 -80 midnight spectator
look_ruby_gui minecraft:overworld 8.5 100 113.0 0 -15 noon creative
look_styled_gui minecraft:overworld 8.5 100 113.0 0 -15 noon creative
look_trade_gui minecraft:overworld 8.5 100 113.0 0 -15 noon creative
VIEWS
)
[ -n "$LOOK" ] && VIEWS=$(echo "$VIEWS" | grep -E "$LOOK")
COUNT=$(echo "$VIEWS" | wc -l)
SHOTS=$((COUNT*2+4))  # one every 5 to 6 seconds: the whole round once
OWN="ruby_bat ruby_beast ruby_blob ruby_cube ruby_fish ruby_golem ruby_raider ruby_sheep ruby_wolf ruby_worker ruby_zombie hurt_guard_mob"
VANILLA="base_bat base_blaze base_chicken base_cow base_creeper base_enderman base_horse base_irongolem base_magmacube base_ocelot base_pig base_skeleton base_spider base_squid base_villager base_witch"
MODELS="model_chicken model_creeper model_pig model_piglin model_salmon model_silverfish model_villager"
mobs() { # <z> <mob...>: rows of five that rise to the back, under a lit roof that keeps the sun off; each has its id as its name
  z=$1; shift; n=0
  echo "fill 0 99 $((z-2)) 15 99 $((z+14)) minecraft:smooth_stone"
  echo "fill 0 110 $((z-2)) 15 110 $((z+14)) minecraft:sea_lantern"
  for r in 1 2 3; do echo "fill 0 $((99+r)) $((z+r*4-1)) 15 $((99+r)) $((z+14)) minecraft:smooth_stone"; done
  for mob in "$@"; do
    r=$((n/5)); echo "summon wavethree:$mob $((2+n%5*3)).0 $((100+r)) $((z+r*4)).5 {NoAI:1b,NoGravity:1b,Silent:1b,Invulnerable:1b,PersistenceRequired:1b,Rotation:[180f,0f],CustomNameVisible:1b,CustomName:'\"$mob\"'}"; n=$((n+1))
  done
}
pack() { # <engine> <world dir> <who is moved>
  P=$2/datapacks/looktest
  mkdir -p $P/data/looktest/function $P/data/minecraft/tags/function
  case $1 in
    *26.3) echo '{"pack":{"description":"look test","min_format":121,"max_format":121}}' > $P/pack.mcmeta;;
    *1.21.1) echo '{"pack":{"description":"look test","pack_format":48}}' > $P/pack.mcmeta;;
    *) echo '{"pack":{"description":"look test","pack_format":71}}' > $P/pack.mcmeta;;
  esac
  {
    echo 'scoreboard objectives add look dummy'
    echo "execute if entity $3 run scoreboard players add #t look 1"
    echo "execute if score #t look matches $((COUNT*200)).. run scoreboard players set #t look 0"
    i=0
    while read -r name dim x y z yaw pitch time mode; do
      [ $time = noon ] && t=6000 || t=18000
      at="execute if score #t look matches $((i*200))..$((i*200+199))"
      # Every tick: the test project opens a GUI every 200 ticks of the day, which would cover the scene.
      echo "$at run time set $t"
      echo "$at in $dim run tp $3 $x $y $z $yaw $pitch"
      [ "$3" = @a ] && echo "$at run gamemode $mode @a" && echo "$at run title @a actionbar {\"text\":\"$name\"}"
      if [ $name = models ]; then
        n=0; for item in $ITEMS; do [ "$3" = @a ] && echo "$at run item replace entity @a hotbar.$n with wavethree:$item"; n=$((n+1)); done
      elif [ "$3" = @a ]; then echo "$at run clear @a"; fi
      # A hologram lives as long as its server, so each run shows them again.
      [ $name = hologram_from_north ] && echo "execute if score #t look matches $((i*200+5)) as @e[tag=look_pig,limit=1] run lookholo"
      case $name in look_*) echo "execute if score #t look matches $((i*200+5)) as @a run $name";; esac
      i=$((i+1))
    done <<< "$VIEWS"
    echo 'execute if score #t look matches 1 as @a run look_close'
  } > $P/data/looktest/function/views.mcfunction
  echo '{"values":["looktest:views"]}' > $P/data/minecraft/tags/function/tick.json
}
ANIMALS='fill 0 99 72 15 99 90 minecraft:grass_block
summon minecraft:cow 12.5 100 79.3 {NoAI:1b,Silent:1b,PersistenceRequired:1b}
summon minecraft:pig 12.5 100 82.5 {NoAI:1b,Silent:1b,PersistenceRequired:1b,Tags:["look_pig"]}'
joined() { # 1.16.5: the server's console moves the player who joins, round after round
  printf 'forceload add 0 64 15 95\ngamerule doDaylightCycle false\ngamerule spawnRadius 0\ntime set 6000\nweather clear\nsetworldspawn 8 100 76\nfill 0 100 72 15 112 90 minecraft:air\n%s\n' "$ANIMALS"
  for round in $(seq 12); do
    while read -r name dim x y z yaw pitch time mode; do
      printf 'gamemode %s @a\ntp @a %s %s %s %s %s\ntitle @a actionbar {"text":"%s"}\n' $mode $x $y $z $yaw $pitch $name
      [ $name = hologram_from_north ] && echo 'execute as @e[tag=look_pig,limit=1] run lookholo'
      echo '@wait 6'
    done <<< "$(echo "$VIEWS" | grep -E '^hologram')"
  done
  printf 'stop\n@wait 15\n@kill\n'
}
world() { # <engine>: the commands of the server
  w=commands-models-world.txt; [ $1 = neoforge-1.21.1 ] && w=commands-models-world-1.21.1.txt
  grep -v -E '^(@|stop|setworldspawn)' $w
  cat <<WORLD
setworldspawn 8 100 4
forceload add 0 32 15 127
forceload add 0 128 15 223
fill 0 99 40 15 99 55 minecraft:glass
fill 5 100 45 11 104 51 wavethree:ruby_water
$ANIMALS
fill 0 99 110 15 99 125 minecraft:smooth_stone
fill 0 100 122 15 108 122 minecraft:black_concrete
fill 10 105 117 14 105 120 wavethree:look_leaves[persistent=true]
fill 2 105 117 6 105 120 wavethree:look_leaves_plain[persistent=true]
$(mobs 146 $OWN)
$(mobs 176 $VANILLA)
$(mobs 206 $MODELS)
execute in wavethree:sky_realm run forceload add 8 8
execute in wavethree:sky_bodies run forceload add 8 8
execute in wavethree:sky_end run forceload add 8 8
summon minecraft:armor_stand 8 100 4 {NoGravity:1b,Marker:1b,Tags:["look_cam"]}
@wait 5
execute if blocks 10 105 117 14 105 120 10 105 117 all
execute if block 12 105 118 wavethree:look_leaves
execute if block 4 105 118 wavethree:look_leaves_plain
execute if block 8 101 48 wavethree:ruby_water
WORLD
  i=0
  while read -r name rest; do
    printf 'say VIEW %s\nscoreboard players set #t look %s\n@wait 2\ndata get entity @e[tag=look_cam,limit=1] Pos\ndata get entity @e[tag=look_cam,limit=1] Rotation\n' $name $((i*200))
    case $name in hologram*) echo 'hologramprobe check';; esac
    i=$((i+1))
  done <<< "$VIEWS"
  printf 'kill @e[tag=look_cam]\nscoreboard players set #t look 0\n@wait 2\nsave-all flush\nstop\n@wait 15\n@kill\n'
}
status=0
for e in $E; do
  [ -e C:/BrainOS/.ingame ] && { echo "game mode on (C:/BrainOS/.ingame), not starting"; exit 9; }
  node ../../src/cli.ts build $RUN_PROJECT --target $e --no-gradle > logs/look-build-$e.log 2>&1 || { echo "$e: generation failed"; status=1; continue; }
  out=$RUN_PROJECT/out/$e
  if [ $e = forge-1.16.5 ]; then
    s=logs/run-runServer-$e-$RUN_ID.log; c=logs/run-runClient-$e-$RUN_ID.log
    rm -rf $out/run/world logs/look-$e-*.png $s
    joined > logs/look-server.txt
    { echo '@wait 60'; for i in $(seq 1 14); do echo "@shot look$i"; echo '@wait 4'; done; echo '@kill'; } > logs/look-client.txt
    node run.ts $e runServer logs/look-server.txt > /dev/null 2>&1 &
    for i in $(seq 1 200); do grep -q 'Done (' $s 2>/dev/null && break; sleep 2; done
    [ -z "$only" ] && node run.ts $e runClient logs/look-client.txt --join > /dev/null 2>&1
    wait
    for i in $(seq 1 14); do mv -f logs/look$i-$RUN_ID.png logs/look-$e-$i.png 2>/dev/null; done
    echo "$e: joined $(grep -c 'joined the game' $s), command errors: $(grep -c -E 'Unknown or incomplete command|Incorrect argument|Expected .* at position|No entity was found|An unexpected error' $s), shots $(ls logs/look-$e-*.png 2>/dev/null | wc -l), client errors: $(grep -c -E 'Crash report|Missing texture|DimensionSk' $c 2>/dev/null)"
    continue
  fi
  # Adds a command that prints the holograms the server holds (hologram-runtime.sh); it draws nothing.
  mkdir -p $out/src/main/java/dev/mcedge/wavethree/custom
  cp hologramprobe/$e/HologramProbe.java $out/src/main/java/dev/mcedge/wavethree/custom/ || exit 1
  rm -rf $out/run/world logs/look-$e-*.png
  mkdir -p $out/run/world; pack $e $out/run/world "@e[tag=look_cam]"
  world $e > logs/look-server.txt
  node run.ts $e runServer logs/look-server.txt > /dev/null 2>&1
  s=logs/run-runServer-$e-$RUN_ID.log
  node look-server-log.ts $s "$VIEWS" || { status=1; continue; }
  [ -n "$only" ] && continue
  pack $e $out/run/world @a
  opt=$out/run/options.txt
  touch $opt; sed -i '/^pauseOnLostFocus/d;/^renderDistance/d;/^fov:/d;/^tutorialStep/d;/^guiScale/d' $opt; printf 'pauseOnLostFocus:false\nrenderDistance:4\nfov:0.5\ntutorialStep:none\nguiScale:2\n' >> $opt
  { echo '@wait 30'; for i in $(seq 1 $SHOTS); do echo "@shot look$i"; echo '@wait 4'; done; echo '@kill'; } > logs/look-client.txt
  t0=$SECONDS
  node run.ts $e runClient logs/look-client.txt --world > /dev/null 2>&1
  for i in $(seq 1 $SHOTS); do mv -f logs/look$i-$RUN_ID.png logs/look-$e-$i.png 2>/dev/null; done
  c=logs/run-runClient-$e-$RUN_ID.log
  echo "$e client: $((SECONDS-t0)) s, joined $(grep -c 'logged in with entity id' $c), shots $(ls logs/look-$e-*.png 2>/dev/null | wc -l), crash: $(grep -c 'Crash report\|---- Minecraft Crash' $c), model errors: $(grep -c -i -E 'Unable to load model|Unable to bake|Missing textures|missing texture|Exception loading blockstate|Could not read OBJ|Failed to load model|Unable to resolve texture' $c), sky errors: $(grep -c -E 'DimensionSk|environment/sky_' $c)"
done
exit $status
