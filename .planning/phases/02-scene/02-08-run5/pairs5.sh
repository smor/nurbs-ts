#!/bin/zsh
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08
cd /Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps || exit 1
until grep -q "run5 pottery exit" $S/runs.log; do perl -e 'select(undef,undef,undef,10)'; done
echo "pairs 57d1242 start $(date -u +%H:%M:%S) at $(git rev-parse --short HEAD), load $(sysctl -n vm.loadavg)" >> $S/runs.log
node scripts/check-page/screens.mjs --app editor,viewer --root . --before $S/check-before --timeout 1800 --out $S/shots-57d1242 > $S/pairs-57d1242.log 2>&1
echo "pairs 57d1242 exit $? $(date -u +%H:%M:%S), load $(sysctl -n vm.loadavg)" >> $S/runs.log
ORDER=first node $S/trace/circle-order.mjs . > $S/trace/circle-order.txt 2>&1
ORDER=last node $S/trace/circle-order.mjs . >> $S/trace/circle-order.txt 2>&1
echo "circle-order exit $? $(date -u +%H:%M:%S)" >> $S/runs.log
