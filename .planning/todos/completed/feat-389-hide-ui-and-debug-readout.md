---
id: FEAT-389
type: feature
status: done
severity: minor
opened: 2026-12-10
source: owner inbox 20261211055045-ehza, 20261211055143-24d0
relates: N-07
---

# FEAT-389: F2 hides the UI; the top-left debug readout only with debug on

## Next steps
- Orchestrator: smoke + pad on land/feat-389-hide-ui (CarGame-uif2), then land.

## Summary
Owner: "add hide ui on f2"; "debug top left panel shouldnt show in freeroam unless debug is on".

## Description
F2 toggles a body class that hides every 2D layer over the WebGL canvas (visibility, so nothing reflows). The #hud readout
starts hidden and shows only while the debug panel is open, in free roam as in story (N-07 had kept it in free roam).

## Tracker
- [x] built b8727940
- [ ] smoke + pad, land

## Decisions

## Open questions

## Links

## Files
- index.html, src/main.js

## Log
- 2026-12-10: built by the orchestrator.

## Resolution
2026-12-11: landed on main adaa05b2. Smoke PASS, pad ALL OK.
