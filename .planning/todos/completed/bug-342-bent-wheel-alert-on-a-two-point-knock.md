---
id: BUG-342
type: bug
status: completed
severity: major
opened: 2026-12-23
closed: 2026-12-23
source: blind playtest review, 2026-12-23, blind spot 4 — "'The rear-right wheel is bent' is close to a false alarm"
relates: FEAT-216, FEAT-377, BUG-215, BUG-227, src/alerts.js, src/main.js, src/damage-screen.js
---
lane: BW

# BUG-342: "The wheel is bent" fires on a two-point knock to a wheel the run started worn

## Next steps
None. Fixed; the next playtest review will show whether readers still stumble on it.

## Summary
The truck starts with worn wheels (70 to 100 %). A small knock took the rear-right one from 71 % to 70 %, and the
game announced it as freshly bent. Alerts now count what was LOST since they last spoke, not lines on a fixed grid.

## Description
The value is the WHEEL track (`wheelRR`, the rim's roundness), not alignment as first read: the run log has `wheelRR`
0.7138 at the start and 0.6957 after the crash, with `alignRR` at 0.99 throughout.

Cause: DEC-327's "re-report every 10 %" was built as steps on a fixed 90 / 80 / 70 % grid, with no memory of the
condition last reported. A part sitting just above a step spoke on any tiny loss. The "bent" word also had a line of
its own at 90 %, so a wheel rolled at 91 % did the same there.

Fix, in `pollWords` / `wordAction` where every slot routes through: each slot remembers the condition it last reported
(or took in at the start), and re-reports at 10 points below that. "Bent" has no line any more, only that rule.
Shared by the springs, shocks, oil, air filter, worn-tire and "wheel is damaged" re-reports. Their first line (50 %, 40 %,
20 %) still speaks when it is first crossed. Criticals (flat, failed, knocking, seized) are unchanged.

A side effect: oil and filter still speak at 50 / 40 / 30 % when they wear down past 50 %. A truck loaded at 45 % speaks
at 35 % and 30 %, no longer at 40 %.

The follow-up: the alert now carries the number the damage page and the shop show ("the rear-right wheel is bent: 60%"),
and the damage page names the part the same way ("Rear right wheel", "Bent, 4.2 mm out of round"). The shop already
lists it under "Rear right", "Wheel", with the repair.

## Tracker
- [x] 71 % losing one or two points says nothing
- [x] A real bend says it once, and the next small hit does not repeat it
- [x] The alert's words are found on the damage page
- [ ] Seen in a browser (not run by this lane)

## Files
`src/alerts.js` · `src/main.js` · `src/damage-screen.js` · `test/alert-reports.mjs`

## Log
- 2026-12-23: fixed; `alert-reports` extended with the run's own numbers. No physics code touched.
