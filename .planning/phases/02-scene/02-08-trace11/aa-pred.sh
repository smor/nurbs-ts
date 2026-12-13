#!/bin/sh
# A/A runs (22) with V8's predictable collection schedule (--predictable-gc-schedule) in both children: does it remove the
# order effect of the short edits too, with or without the pause, and on the long edits.
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08; A=/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps
cd $S/trace11
R() { node aa.mjs $S/vs $A $S/var-same "$1" 22 "$2" "$3" 2>&1 | tail -1 | sed -E 's/; main-thread GC in a run:/ | gc/; s/back to back/b2b/'; }
echo "start $(date -u +%H:%M:%S) load $(sysctl -n vm.loadavg) $(sysctl -n vm.swapusage)"
AA_FLAGS=--predictable-gc-schedule AA_PAUSE=0 R '507: rim and spoke' nodes.rim.in.outer "rim p0 pred"
AA_FLAGS=--predictable-gc-schedule AA_PAUSE=50 R '507: rim and spoke' nodes.rim.in.outer "rim p50 pred"
AA_FLAGS=--predictable-gc-schedule AA_PAUSE=50 R 'Box less a cone, rounded' nodes.h.in.value "box p50 pred"
AA_FLAGS=--predictable-gc-schedule AA_PAUSE=0 R 'Fern sprout' nodes.a.in.value "fern p0 pred"
AA_FLAGS=--predictable-gc-schedule AA_PAUSE=50 R 'Tulip lamp' nodes.h.in.value "tulip p50 pred"
AA_PAUSE=50 R 'Tulip lamp' nodes.h.in.value "tulip p50"
AA_FLAGS=--predictable-gc-schedule AA_PAUSE=50 R 'Art nouveau vase' nodes.h.in.value "vase p50 pred"
echo "end $(date -u +%H:%M:%S) load $(sysctl -n vm.loadavg) $(sysctl -n vm.swapusage)"
