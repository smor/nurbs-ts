#!/bin/zsh
# V8's own schedule with the settling edit: box A/A (42 runs, one pair), box B/A again, then the pottery shelf A/A
# (8 runs, one pair), with page faults per run
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08
A=/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps
cd $S/trace11
AA_SETTLE=1 AA_PAUSE=50 AA_FLAGS="" node aa.mjs $S/vs $A $A 'Box less a cone, rounded' 42 nodes.h.in.value "box A/A settle []" 2>&1 | tail -1
AA_SETTLE=1 AA_PAUSE=50 AA_FLAGS="" node aa.mjs $S/vs $S/check-before $A 'Box less a cone, rounded' 42 nodes.h.in.value "box B/A settle [] again" 2>&1 | tail -1
AA_SETTLE=1 AA_PAUSE=50 AA_FLAGS="" node pot-cpu.mjs $S/vs $A $A 'Pottery of ancient Italy, by period and form' 8 nodes.EBA_cup.in.outer "pottery A/A settle []" 2>&1 | grep -v " j[0-9]"
echo end
