#!/bin/zsh
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08
R=$S/run7
cd /Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps || exit 1
state() { echo "load $(sysctl -n vm.loadavg), swap $(sysctl -n vm.swapusage | sed 's/  (encrypted)//')"; }
for t in "Helix frames: planes facing every way" "Box less a cone, rounded"; do
  f=$(echo "$t" | tr -cd 'a-zA-Z' | cut -c1-12)
  echo "run7 $f start $(date -u +%H:%M:%S) at $(git rev-parse --short HEAD), $(state)" >> $S/runs.log
  node scripts/check-page/speed.mjs --apps editor --root . --before $S/check-before --runs 21 --only "$t" --out $R/speed-$f.json > $R/speed-$f.log 2>&1
  echo "run7 $f exit $? $(date -u +%H:%M:%S), $(state)" >> $S/runs.log
done
