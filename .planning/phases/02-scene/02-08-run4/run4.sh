#!/bin/zsh
# Run 4 (the owner's decisions of 2026-12-12, after the cuts): 21 timed edits per build, each sample in its own process, pottery last with 1800 s
S=/private/tmp/claude-502/s/546047625057/scratchpad/02-08
R=$S/run4
cd /Users/mor/dev/nurbs-ts/.claude/worktrees/194-scene-apps || exit 1
state() { echo "load $(sysctl -n vm.loadavg), swap $(sysctl -n vm.swapusage | sed 's/  (encrypted)//')"; }
echo "run4 start $(date -u +%H:%M:%S) at $(git rev-parse --short HEAD), $(state)" >> $S/runs.log
node -e 'const t=require(process.argv[1]);for(const r of t.rows)if(r.id!=="pottery"&&!/Pottery/.test(r.title))console.log(r.app+"\t"+r.id)' $S/times/times.json > $R/list.tsv
i=0
while IFS=$'\t' read -r app id; do
  i=$((i+1)); d=$(printf "%s/%02d-%s-%s" $R $i $app $id)
  node scripts/check-page/screens.mjs --app $app --root . --before $S/check-before --time 21 --scene-times $S/speed.json --only "$id" --out $d > $d.log 2>&1
  echo "  $i $app $id exit $? $(date -u +%H:%M:%S)" >> $S/runs.log
done < $R/list.tsv
echo "run4 others done $(date -u +%H:%M:%S), $(state)" >> $S/runs.log
POT=$(node -e 'const t=require(process.argv[1]);const r=t.rows.find(r=>/Pottery/.test(r.title));console.log(r.id)' $S/times/times.json)
echo "run4 pottery start $(date -u +%H:%M:%S) ($POT), $(state)" >> $S/runs.log
node scripts/check-page/screens.mjs --app editor --root . --before $S/check-before --time 21 --scene-times $S/speed.json --only "$POT" --timeout 1800 --out $R/99-editor-pottery > $R/99-editor-pottery.log 2>&1
echo "run4 pottery exit $? $(date -u +%H:%M:%S), $(state)" >> $S/runs.log
