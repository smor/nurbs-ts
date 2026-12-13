#!/bin/zsh
# The pottery shelf's self-test failure of run 13 (+28.47% / -31.05%): A/A with one pair of processes, 8 runs, the
# predictable schedule; pause 50 then 3000 ms; the memory compressor's counters before and after each
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08
A=/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps
cd $S/trace11
vm() { vm_stat | awk '/Decompressions|Compressions|occupied by compressor|Swapins|Swapouts/ {gsub("\\.","",$NF); printf "%s=%s ", $(NF-1), $NF}'; }
for p in 50 3000; do
  echo "pause $p start $(date -u +%H:%M:%S) $(vm)"
  ST_OUT=pot-p$p.json node st-save.mjs $A $A 'Pottery of ancient Italy, by period and form' 8 nodes.EBA_cup.in.outer $p predictable 1 "pottery p$p" 2>&1 | tail -1 | cut -c1-400
  echo "pause $p end $(date -u +%H:%M:%S) $(vm)"
done
echo end
