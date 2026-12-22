#!/usr/bin/env bash
# Run a headless-Chrome job (cdp-smoke, pad-e2e, run-soak, CDP screenshots) in one of $CHROME_SLOTS (default 1)
# machine-wide slots, so parallel lanes never stack browsers past what the box can judge. Waits for a free slot.
# The lock is lockf(1)'s, released when the job exits (crash included), so a slot never goes stale.
#   tools/chrome-slot.sh node test/cdp-smoke.mjs
# ponytail: a job that itself exits 75 (EX_TEMPFAIL, lockf's "busy") would be re-queued; none of ours do.
n=${CHROME_SLOTS:-1}   # default 1 (2026-12-22): two browsers at once starve each other, and "chrome-slot.sh env CHROME_SLOTS=1 cmd" never reached this line
# FIRST COME, FIRST SERVED (2026-12-04): each waiter takes a ticket (a file named by arrival time + pid) and only tries
# for a slot while its ticket is among the $n oldest whose process is still alive. Polling alone let late arrivals win
# the 5 s race: with twelve waiting, early jobs sat 45 min while newcomers ran.
q=/tmp/cargame-chrome-queue; mkdir -p "$q"
me="$q/$(date +%s)-$(printf %07d $$)"; echo $$ > "$me"; trap 'rm -f "$me"' EXIT
sleep 6   # a job still running the older, ticketless script gets one try first
while :; do
  ahead=0
  for t in $(ls "$q" | sort); do
    [ "$q/$t" = "$me" ] && break
    if kill -0 "$(cat "$q/$t" 2>/dev/null)" 2>/dev/null; then ahead=$((ahead + 1)); else rm -f "$q/$t"; fi
  done
  if [ "$ahead" -lt "$n" ]; then
    for i in $(seq 1 "$n"); do
      lockf -s -t 0 "/tmp/cargame-chrome-slot.$i" "$@"; rc=$?
      [ "$rc" -ne 75 ] && exit "$rc"
    done
  fi
  sleep 5
done
