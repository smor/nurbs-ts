#!/bin/sh
# The tool's self-test (speed.mjs selfTest, the working tree of the code worktree) on every sample whose edit is under a
# second, 42 runs, the default settings (predictable schedule, 50 ms pause, 3 pairs of processes), <rounds> times: the A/A
# data the tolerance is chosen from. Usage: st-all.sh <rounds> [pause] [gc] [pairs of processes]
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08; A=/Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps
P=${2:-50}; G=${3:-predictable}; N=${4:-3}
cd $S/trace11
echo "start $(date -u +%H:%M:%S) pause $P gc $G pairs $N load $(sysctl -n vm.loadavg) $(sysctl -n vm.swapusage)"
for i in $(seq 1 $1); do
  while IFS='	' read -r title edit; do
    node st.mjs $A $A "$title" 42 "$edit" $P $G $N "round $i" 2>&1 | tail -1
  done <<LIST
Box less a cone, rounded	nodes.h.in.value
Helix frames: planes facing every way	nodes.R.in.value
507: rim and spoke	nodes.rim.in.outer
Crank and connecting rod	nodes.crank.in.value
Wall bracket, with options (switches, a component)	nodes.width.in.value
Fern sprout	nodes.a.in.value
507: six windows	nodes.disc.in.radius
Tulip lamp	nodes.h.in.value
LIST
done
echo "end $(date -u +%H:%M:%S) load $(sysctl -n vm.loadavg) $(sysctl -n vm.swapusage)"
