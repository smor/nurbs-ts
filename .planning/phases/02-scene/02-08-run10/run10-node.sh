#!/bin/zsh
# Run 10: the whole Node table with 41 runs after 2, each sample in its own invocation (each build in its own process), merged
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08
R=$S/run10
cd /Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps || exit 1
state() { echo "load $(sysctl -n vm.loadavg), swap $(sysctl -n vm.swapusage | sed 's/  (encrypted)//')"; }
echo "run10 node start $(date -u +%H:%M:%S) at $(git rev-parse --short HEAD), $(state)" >> $S/runs.log
node scripts/check-page/speed.mjs --apps viewer --root . --runs 41 --out $R/speed-viewer.json > $R/speed-viewer.log 2>&1
echo "run10 viewer exit $? $(date -u +%H:%M:%S), $(state)" >> $S/runs.log
i=0; files=()
while IFS= read -r t; do
  i=$((i+1)); out=$(printf "%s/%02d.json" $R $i); files+=$out
  if [[ "$t" == Pottery* ]]; then extra=(--edit nodes.EBA_cup.in.outer); else extra=(); fi
  node scripts/check-page/speed.mjs --apps editor --root . --before $S/check-before --runs 41 --only "$t" $extra --out $out > ${out%.json}.log 2>&1
  echo "run10 $i exit $? $(date -u +%H:%M:%S) $(grep -h 'added\|no edit' ${out%.json}.log | cut -c1-110), $(state)" >> $S/runs.log
done < $R/titles.txt
node $S/tools/merge-speed.cjs $R/speed-editor.json $files > $R/join.log 2>&1 && node $S/tools/join-speed.cjs $R/speed.json $R/speed-editor.json $R/speed-viewer.json >> $R/join.log 2>&1
echo "run10 join exit $? $(tr '\n' ' ' < $R/join.log)" >> $S/runs.log
