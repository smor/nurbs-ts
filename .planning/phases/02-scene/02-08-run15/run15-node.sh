#!/bin/zsh
# Run 15: the whole Node table with the tool's defaults (42 runs over 21 pairs of processes, the predictable collection
# schedule, a 50 ms pause, a settling edit before each timed one), one sample per invocation, each with its own self-test first (the build against itself); the
# pottery shelf with its edit named by hand and 3 pairs of processes; the viewer's scene times; merged
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08
R=$S/run15
cd /Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps || exit 1
state() { echo "load $(sysctl -n vm.loadavg), swap $(sysctl -n vm.swapusage | sed 's/  (encrypted)//')"; }
echo "run15 node start $(date -u +%H:%M:%S) at $(git rev-parse --short HEAD), $(state)" >> $S/runs.log
node scripts/check-page/speed.mjs --apps viewer --root . --out $R/speed-viewer.json > $R/speed-viewer.log 2>&1
echo "run15 viewer exit $? $(date -u +%H:%M:%S), $(state)" >> $S/runs.log
i=0; files=()
while IFS= read -r t; do
  i=$((i+1)); out=$(printf "%s/%02d.json" $R $i); files+=$out
  if [[ "$t" == Pottery* ]]; then extra=(--edit nodes.EBA_cup.in.outer --processes 3); else extra=(); fi
  node scripts/check-page/speed.mjs --apps editor --root . --before $S/check-before --only "$t" $extra --out $out > ${out%.json}.log 2>&1
  echo "run15 $i exit $? $(date -u +%H:%M:%S) $(grep -h '^self-test' ${out%.json}.log | sed 's/ (the build against itself, 42 runs)//' | cut -c1-170) | $(grep -h 'added\|no edit\|^refused' ${out%.json}.log | cut -c1-150), $(state)" >> $S/runs.log
done < $R/titles.txt
node $R/merge-speed2.cjs $R/speed.json $R/speed-viewer.json $files > $R/join.log 2>&1
echo "run15 join exit $? $(tr '\n' ' ' < $R/join.log)" >> $S/runs.log
