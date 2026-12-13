#!/bin/zsh
# Browser run 16: the self-test (the after build against itself, two browsers, on the quickest editor sample), then every
# sample of both apps, 22 timed edits per build (an even count, each build first in 11), in one invocation; --timeout
# 1800 for the pottery shelf; the scene times from the Node table run 15
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08
R=$S/run16
cd /Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps || exit 1
state() { echo "load $(sysctl -n vm.loadavg), swap $(sysctl -n vm.swapusage | sed 's/  (encrypted)//')"; }
echo "run16 browser start $(date -u +%H:%M:%S) at $(git rev-parse --short HEAD), $(state)" >> $S/runs.log
node scripts/check-page/screens.mjs --app editor,viewer --root . --before $S/check-before --time 22 --scene-times $S/run15/speed.json --timeout 1800 --out $R/times > $R/times.log 2>&1
echo "run16 browser exit $? $(date -u +%H:%M:%S) $(grep -h '^self-test' $R/times.log | cut -c1-200), $(state)" >> $S/runs.log
