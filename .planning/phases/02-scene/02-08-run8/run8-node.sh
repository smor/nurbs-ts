#!/bin/zsh
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08
R=$S/run8
cd /Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps || exit 1
state() { echo "load $(sysctl -n vm.loadavg), swap $(sysctl -n vm.swapusage | sed 's/  (encrypted)//')"; }
echo "run8 node start $(date -u +%H:%M:%S) at $(git rev-parse --short HEAD), $(state)" >> $S/runs.log
node scripts/check-page/speed.mjs --apps viewer --root . --runs 21 --out $R/speed-viewer.json > $R/speed-viewer.log 2>&1
echo "run8 speed-viewer exit $? $(date -u +%H:%M:%S), $(state)" >> $S/runs.log
node scripts/check-page/speed.mjs --apps editor --root . --before $S/check-before --runs 21 --out $R/speed-editor.json > $R/speed-editor.log 2>&1
echo "run8 speed-editor exit $? $(date -u +%H:%M:%S), $(state)" >> $S/runs.log
node scripts/check-page/speed.mjs --apps editor --root . --before $S/check-before --runs 21 --only "Pottery of ancient Italy, by period and form" --edit nodes.EBA_cup.in.outer --out $R/speed-pottery.json > $R/speed-pottery.log 2>&1
echo "run8 pottery node exit $? $(date -u +%H:%M:%S), $(state)" >> $S/runs.log
node $S/tools/put-row.cjs $R/speed-editor.json $R/speed-pottery.json > $R/join.log 2>&1 && node $S/tools/join-speed.cjs $R/speed.json $R/speed-editor.json $R/speed-viewer.json >> $R/join.log 2>&1
echo "run8 join exit $? $(tr '\n' ' ' < $R/join.log)" >> $S/runs.log
