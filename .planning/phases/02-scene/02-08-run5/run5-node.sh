#!/bin/zsh
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08
cd /Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps || exit 1
state() { echo "load $(sysctl -n vm.loadavg), swap $(sysctl -n vm.swapusage | sed 's/  (encrypted)//')"; }
echo "run5 node start $(date -u +%H:%M:%S) at $(git rev-parse --short HEAD), $(state)" >> $S/runs.log
node scripts/check-page/speed.mjs --apps editor --root . --before $S/check-before --runs 9 --out $S/run5/speed-editor.json > $S/run5/speed-editor.log 2>&1
echo "run5 speed-editor exit $? $(date -u +%H:%M:%S), $(state)" >> $S/runs.log
node scripts/check-page/speed.mjs --apps viewer --root . --runs 9 --out $S/run5/speed-viewer.json > $S/run5/speed-viewer.log 2>&1
echo "run5 speed-viewer exit $? $(date -u +%H:%M:%S), $(state)" >> $S/runs.log
node $S/tools/join-speed.cjs $S/run5/speed.json $S/run5/speed-editor.json $S/run5/speed-viewer.json > $S/run5/join.log 2>&1
echo "run5 join exit $? $(cat $S/run5/join.log)" >> $S/runs.log
