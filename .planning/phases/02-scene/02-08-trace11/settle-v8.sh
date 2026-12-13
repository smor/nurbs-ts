#!/bin/zsh
# The settling edit (an untimed edit of the same process right before each timed one) with V8's own collection
# schedule, A/A (the after build against itself, one pair of processes, 42 runs): rim and spoke, fern sprout; then box B/A
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08
A=/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps
cd $S/trace11
for g in "" "--predictable-gc-schedule"; do
  AA_SETTLE=1 AA_PAUSE=50 AA_FLAGS="$g" node aa.mjs $S/vs $A $A '507: rim and spoke' 42 nodes.rim.in.outer "rim A/A settle [$g]" 2>&1 | tail -1
  AA_SETTLE=1 AA_PAUSE=50 AA_FLAGS="$g" node aa.mjs $S/vs $A $A 'Fern sprout' 42 nodes.a.in.value "fern A/A settle [$g]" 2>&1 | tail -1
  AA_SETTLE=1 AA_PAUSE=50 AA_FLAGS="$g" node aa.mjs $S/vs $S/check-before $A 'Box less a cone, rounded' 42 nodes.h.in.value "box B/A settle [$g]" 2>&1 | tail -1
done
echo end
