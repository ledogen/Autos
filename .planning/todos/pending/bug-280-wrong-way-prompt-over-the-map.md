---
id: BUG-280
type: bug
status: open
severity: minor
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: wrong-way prompt, map overlay
---
lane: unplaced

# BUG-280: The wrong-way / turn-around prompt shows over the map

## Next steps
Hide the prompt while the map is open; one check.

## Summary
Owner: "Wrong way turnaround should never display over the map"

## Tracker
- [x] No wrong-way prompt while the map is open (code; main.js has no pure check, only cdp-smoke covers it; owner look pending)

## Log
- 2026-11-28 — minted from the inbox note.
- 2026-11-28 — lane u: the one place the prompt opens is main.js _paintAlerts (per-frame mirror of gps.wrongWay), which never looked at the map. It now opens only while !map2d.isOpen(); the open alert closes the same frame the map opens. Not run: no gate reaches main.js.
