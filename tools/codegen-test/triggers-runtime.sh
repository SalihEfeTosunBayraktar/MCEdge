#!/bin/bash
# Q300 runtime: on a dedicated server bound to 127.0.0.1 (no client), the test project's trigger probes
# (spec.ts Q300_TRIGGERS, each logs "[trigger] <id>") fire for a sample of the new global triggers, driven by
# commands (summon, effect, lightning, tnt, tp between dimensions...), and no mixin of the Fabric hooks fails to apply.
# Not driven: triggers that need a player (clicks, xp, bed, item use, command_executed: console has no entity, the
# probe returns on a null entity), client triggers (minecraft_world_loaded...), and on 1.16.5 entity_pre_hurt (no /damage) and, there and on 1.21.1, entity_travels_to_dimension (/tp does not call changeDimension).
# Triggers that need a player (clicks, xp, bed, item use...) are not driven here. Needs the project built (build.sh).
# usage: bash tools/codegen-test/triggers-runtime.sh [engines]
cd "$(dirname "$0")/../.."
export RUN_ID=${RUN_ID:-trig$$}
export RUN_SERVER_PROPERTIES="server-ip=127.0.0.1"
E=${@:-neoforge-26.3}
EXPECT=(entity_spawns entity_ticks entity_change_equipment entity_pre_hurt entity_healed
  entity_struck_by_lightning explosion_occurs entity_falls entity_travels_to_dimension)
status=0
for e in $E; do
  cmds=tools/codegen-test/commands-triggers.txt
  [ "$e" == forge-1.16.5 ] && cmds=tools/codegen-test/commands-triggers-1.16.5.txt
  # Forge 1.16.5 fires entity_spawns for natural and spawner spawns only (triggers.ts): it needs real land, in a new world.
  world=flat
  [ "$e" == forge-1.16.5 ] && world=normal && rm -rf "${RUN_PROJECT:-tools/codegen-test/project}/out/$e/run/world"
  MCEDGE_TEST_WORLD=$world timeout 500 node tools/codegen-test/run.ts $e runServer $cmds > /dev/null 2>&1
  echo "== $e"
  log=tools/codegen-test/logs/run-runServer-$e-$RUN_ID.log
  echo "fired: $(grep -oE '\[trigger\] [a-z_]+' $log | sort -u | sed 's/\[trigger\] //' | tr '\n' ' ')"
  pat="mixin apply|InvalidInjection|Critical injection|MixinApply|MixinTransformerError|Mixin.*(failed|error)"
  if grep -qiE "$pat" $log; then grep -iE "$pat" $log | head -5; echo "MIXIN ERROR"; status=1; fi
  grep -qE "Done \(|For help, type" $log || { echo "MISSING: server start line"; status=1; }
  for id in "${EXPECT[@]}"; do
    [ "$e" == forge-1.16.5 ] && [ "$id" == entity_pre_hurt -o "$id" == entity_travels_to_dimension ] && continue
    [ "$e" == neoforge-1.21.1 ] && [ "$id" == entity_travels_to_dimension ] && continue
    grep -qF "[trigger] $id" $log || { echo "MISSING: $id"; status=1; }
  done
done
exit $status
