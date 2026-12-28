#!/bin/bash
# Q528: lets up to three heavy jobs run at once on this computer when their memory fits, instead of one after another.
# usage: HEAVY_LOCK=<lock dir> bash tools/heavy-slot.sh <GB the job needs> <command...>
# Works beside scripts that still take the one lock (mkdir HEAVY_LOCK): the jobs started here hold that lock together. The
# first one in makes it, the last one out removes it, so an old script waits for all of them and they wait for it. Nobody joins
# after the group has held the lock for 15 minutes, so the old scripts get their turn.
LOCK=${HEAVY_LOCK:?set HEAVY_LOCK to the shared lock directory}
SLOTS=$LOCK.slots; GUARD=$LOCK.guard; BUDGET=${HEAVY_BUDGET_GB:-24}; MAX=${HEAVY_SLOTS:-3}
gb=$1; shift
[[ $gb =~ ^[0-9]+$ && $# -gt 0 ]] || { echo "usage: heavy-slot.sh <GB> <command...>"; exit 2; }
mkdir -p "$SLOTS"
me=$SLOTS/$$.job; held=
guard() { until mkdir "$GUARD" 2>/dev/null; do sleep .1; done; }
unguard() { rmdir "$GUARD"; }
# Jobs of this script that still run: count and GB; entries of ended ones are dropped.
alive() {
  jobs=0; used=0
  for f in "$SLOTS"/*.job; do
    [ -e "$f" ] || continue
    if kill -0 "$(basename "$f" .job)" 2>/dev/null; then jobs=$((jobs + 1)); used=$((used + $(cat "$f"))); else rm -f "$f"; fi
  done
}
take() {
  guard; alive
  if [ $jobs -eq 0 ]; then
    # Ours already when a group ended without cleaning up.
    if { [ -e "$SLOTS/since" ] && [ -d "$LOCK" ]; } || mkdir "$LOCK" 2>/dev/null; then date +%s > "$SLOTS/since"; held=1; fi
  elif [ $jobs -lt "$MAX" ] && [ $((used + gb)) -le "$BUDGET" ] && [ $(($(date +%s) - $(cat "$SLOTS/since"))) -lt 900 ]; then held=1; fi
  [ -n "$held" ] && echo "$gb" > "$me"
  unguard
}
release() {
  [ -n "$held" ] || return
  guard; rm -f "$me"; alive
  [ $jobs -eq 0 ] && { rm -f "$SLOTS/since"; rmdir "$LOCK"; }
  unguard; held=
}
trap release EXIT; trap 'exit 130' INT TERM
until [ -n "$held" ]; do [ -e C:/BrainOS/.ingame ] || take; [ -n "$held" ] || sleep .5; done
"$@"
