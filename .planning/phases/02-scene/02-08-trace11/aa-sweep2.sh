#!/bin/sh
# A/A at the table's 42 runs: concurrent GC against single-threaded GC, both with a 50 ms pause, on three edit lengths.
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08; A=/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps
cd $S/trace11
R() { node aa.mjs $S/vs $A $S/var-same "$1" 42 "$2" "$3" 2>&1 | tail -1; }
echo "start $(date -u +%H:%M:%S) load $(sysctl -n vm.loadavg) $(sysctl -n vm.swapusage)"
for i in 1 2 3 4; do
  AA_PAUSE=50 R '507: rim and spoke' nodes.rim.in.outer "rim conc-p50-$i"
  AA_FLAGS=--single-threaded-gc AA_PAUSE=50 R '507: rim and spoke' nodes.rim.in.outer "rim stgc-p50-$i"
  AA_PAUSE=50 R 'Box less a cone, rounded' nodes.h.in.value "box conc-p50-$i"
  AA_FLAGS=--single-threaded-gc AA_PAUSE=50 R 'Box less a cone, rounded' nodes.h.in.value "box stgc-p50-$i"
done
AA_PAUSE=50 R 'Fern sprout' nodes.a.in.value "fern conc-p50-1"
AA_FLAGS=--single-threaded-gc AA_PAUSE=50 R 'Fern sprout' nodes.a.in.value "fern stgc-p50-1"
AA_PAUSE=50 R 'Art nouveau vase' nodes.h.in.value "vase conc-p50-1"
AA_FLAGS=--single-threaded-gc AA_PAUSE=50 R 'Art nouveau vase' nodes.h.in.value "vase stgc-p50-1"
echo "end $(date -u +%H:%M:%S) load $(sysctl -n vm.loadavg) $(sysctl -n vm.swapusage)"
