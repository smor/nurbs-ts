#!/bin/sh
# Is the long-edit order effect the processor coming back from idle? A/A runs (22) of fern sprout and rim and spoke:
# the 50 ms pause alone, with another core kept busy the whole time (a spinning Node process), and with a 300 ms pause.
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08; A=/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps
cd $S/trace11
R() { node aa.mjs $S/vs $A $S/var-same "$1" 22 "$2" "$3" 2>&1 | tail -1 | sed -E 's/; main-thread GC in a run:/ | gc/'; }
spin() { node -e 'const end = Date.now() + 120000; while (Date.now() < end) {}' & SPIN=$!; }
echo "start $(date -u +%H:%M:%S) load $(sysctl -n vm.loadavg) $(sysctl -n vm.swapusage)"
AA_PAUSE=50 R 'Fern sprout' nodes.a.in.value "fern p50"
spin; AA_PAUSE=50 R 'Fern sprout' nodes.a.in.value "fern p50 spin"; kill $SPIN
AA_PAUSE=300 R 'Fern sprout' nodes.a.in.value "fern p300"
AA_PAUSE=50 R '507: rim and spoke' nodes.rim.in.outer "rim p50"
spin; AA_PAUSE=50 R '507: rim and spoke' nodes.rim.in.outer "rim p50 spin"; kill $SPIN
AA_PAUSE=300 R '507: rim and spoke' nodes.rim.in.outer "rim p300"
spin; AA_PAUSE=0 R '507: rim and spoke' nodes.rim.in.outer "rim p0 spin"; kill $SPIN
echo "end $(date -u +%H:%M:%S) load $(sysctl -n vm.loadavg) $(sysctl -n vm.swapusage)"
