#!/bin/sh
# A/A sweep of rim and spoke: the GC mode and the pause, three times each, 22 runs (the scratch tool vs/).
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08; A=/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps
cd $S/trace11
R() { node aa.mjs $S/vs $A $S/var-same '507: rim and spoke' 22 nodes.rim.in.outer "$1" 2>&1 | tail -1; }
echo "start $(date -u +%H:%M:%S) load $(sysctl -n vm.loadavg) $(sysctl -n vm.swapusage)"
for i in 1 2 3; do
  AA_FLAGS=--single-threaded-gc R "stgc-p0-$i"
  AA_FLAGS=--single-threaded-gc AA_PAUSE=50 R "stgc-p50-$i"
  AA_PAUSE=50 R "conc-p50-$i"
  AA_PAUSE=80 R "conc-p80-$i"
done
echo "end $(date -u +%H:%M:%S) load $(sysctl -n vm.loadavg) $(sysctl -n vm.swapusage)"
