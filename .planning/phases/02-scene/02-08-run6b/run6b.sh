#!/bin/zsh
# Browser run 6 (the balanced verdict, 71058ad or later): 22 timed edits per build (an even count, each build first in 11),
# each sample in its own process with fresh Chromes, pottery last with 1800 s; scene times from the Node table run 12
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08
R=$S/run6b
cd /Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps || exit 1
state() { echo "load $(sysctl -n vm.loadavg), swap $(sysctl -n vm.swapusage | sed 's/  (encrypted)//')"; }
echo "run6b start $(date -u +%H:%M:%S) at $(git rev-parse --short HEAD), $(state)" >> $S/runs.log
i=0
while IFS=$'\t' read -r app id; do
  i=$((i+1)); d=$(printf "%s/%02d-%s-%s" $R $i $app $id)
  node scripts/check-page/screens.mjs --app $app --root . --before $S/check-before --time 22 --scene-times $S/run12/speed.json --only "$id" --out $d > $d.log 2>&1
  echo "  run6b $i $app $id exit $? $(date -u +%H:%M:%S) $(grep -h 'balanced' $d.log | tail -1 | cut -c1-200), $(state)" >> $S/runs.log
done < $R/list.tsv
echo "run6b pottery start $(date -u +%H:%M:%S), $(state)" >> $S/runs.log
node scripts/check-page/screens.mjs --app editor --root . --before $S/check-before --time 22 --scene-times $S/run12/speed.json --only "pottery-of-ancient-italy-by-period-and-form" --timeout 1800 --out $R/99-editor-pottery > $R/99-editor-pottery.log 2>&1
echo "run6b pottery exit $? $(date -u +%H:%M:%S) $(grep -h 'balanced' $R/99-editor-pottery.log | tail -1 | cut -c1-200), $(state)" >> $S/runs.log
node $R/merge-times.mjs $R /Users/mor/dev/nurbs-ts/.claude/worktrees/m1/.planning/phases/02-scene/02-08-times.run5.json $R/times.json >> $S/runs.log 2>&1
echo "run6b merged $?" >> $S/runs.log
