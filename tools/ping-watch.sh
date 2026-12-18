#!/bin/sh
# Exits (one notification) when the owner pings OR a new answer / inbox note / submitted dive lands, after 3 min of quiet
# (answers autosave as the owner types). The orchestrator intakes, then re-arms this.
D=${TRACKER_DIR:-$(node "$(dirname "$0")/tracker-dir.mjs")}
snap () { (stat -f '%m' "$D/ping.json" 2>/dev/null; ls "$D"/owed/*.answer.json "$D"/inbox/*.json "$D"/dives/*.answers.json 2>/dev/null | xargs stat -f '%N %m' 2>/dev/null) | shasum; }
base=$(snap)
while [ "$(snap)" = "$base" ]; do sleep 15; done
last=$(snap); quiet=0
while [ $quiet -lt 180 ]; do sleep 15; now=$(snap); if [ "$now" = "$last" ]; then quiet=$((quiet+15)); else last=$now; quiet=0; fi; done
echo "INTAKE: owner activity in the tracker folder (ping or answers), quiet 3 min"
