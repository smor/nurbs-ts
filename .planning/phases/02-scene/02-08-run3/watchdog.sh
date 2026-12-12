#!/bin/zsh
# Stops a finished screens.mjs --only process of run 3 (its result printed as the log's last line "}", no Chrome left),
# which otherwise lingers for minutes on a pending handle after run() has returned. Logs each stop to run3/watchdog.log.
R=/private/tmp/claude-502/s/546047625057/scratchpad/02-08/run3
while pgrep -f "run3.sh" > /dev/null; do
  for pid in $(pgrep -f "screens.mjs --app .* --only"); do
    out=$(ps -o command= -p $pid | sed -n 's/.*--out \([^ ]*\).*/\1/p')
    [ -n "$out" ] && [ -f "$out.log" ] || continue
    [ "$(tail -1 "$out.log")" = "}" ] || continue
    pgrep -P $pid -f "Google Chrome" > /dev/null && continue
    echo "$(date -u +%H:%M:%S) stopped $pid ($(basename $out)): result printed $(stat -f %Sm -t %H:%M:%S $out/times.json)" >> $R/watchdog.log
    kill $pid
  done
  sleep 10
done
