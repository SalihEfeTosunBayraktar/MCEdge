#!/bin/bash
# Q301 runtime: on a dedicated server bound to 127.0.0.1 (no client), the hook probes of the test project (spec.ts
# Q301_HOOKS, each logs "[hook] <element>.<field>") fire for the hooks that need no player, driven by commands: redstone
# on and off, the block's light, neighbour change and power, bone meal from a dispenser, hoppers into and out of a chest,
# items burning in lava, and a mob hurt, cleared of and killed with the effect. No mixin of the Fabric hooks may fail.
# Not driven: hooks that need a player (held and armor ticks, swing, drop, ranged items, GUI, glint, piglins, harvest
# and drop conditions, placement). Needs the project built (build.sh).
# usage: bash tools/codegen-test/hooks-runtime.sh [engines]
cd "$(dirname "$0")/../.."
export RUN_ID=${RUN_ID:-hook$$}
export RUN_SERVER_PROPERTIES="server-ip=127.0.0.1"
E=${@:-neoforge-26.3}
EXPECT=(hook_redstone_block.onRedstoneOn hook_redstone_block.onRedstoneOff hook_block.luminanceProcedure hook_block.onNeighbourBlockChanges
  hook_block.emittedRedstonePowerProcedure hook_block.isBonemealTargetCondition hook_block.bonemealSuccessCondition hook_block.onBonemealSuccess
  hook_chest.inventoryAutomationPlaceCondition hook_chest.inventoryAutomationTakeCondition hook_item.onItemEntityDestroyed
  hook_pickaxe.onItemEntityDestroyed hook_effect.onMobHurt hook_effect.onMobRemoved hook_effect.onExpired)
status=0
for e in $E; do
  cmds=tools/codegen-test/commands-hooks.txt
  [ "$e" == forge-1.16.5 ] && cmds=tools/codegen-test/commands-hooks-1.16.5.txt
  timeout 500 node tools/codegen-test/run.ts $e runServer $cmds > /dev/null 2>&1
  echo "== $e"
  log=tools/codegen-test/logs/run-runServer-$e-$RUN_ID.log
  echo "fired: $(grep -oE '\[hook\] [a-z_]+\.[A-Za-z]+' $log | sort -u | sed 's/\[hook\] //' | tr '\n' ' ')"
  pat="mixin apply|InvalidInjection|Critical injection|MixinApply|MixinTransformerError|Mixin.*(failed|error)|Exception in server tick"
  if grep -qiE "$pat" $log; then grep -iE "$pat" $log | head -5; echo "ERROR"; status=1; fi
  grep -qE "Done \(|For help, type" $log || { echo "MISSING: server start line"; status=1; }
  for id in "${EXPECT[@]}"; do grep -qF "[hook] $id" $log || { echo "MISSING: $id"; status=1; }; done
done
exit $status
