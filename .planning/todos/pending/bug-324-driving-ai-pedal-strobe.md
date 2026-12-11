---
id: BUG-324
type: bug
status: open
severity: minor
opened: 2026-12-10
source: owner inbox 20261211053006-vmw8
relates: FEAT-386, src/autopilot.js
---

# BUG-324: the driving AI strobes throttle and brake near its target speed

## Next steps
- Lane (Opus, CarGame-p50pad, land/bug-324-pedal-strobe): measure pedal flips per km, add hysteresis, re-measure.

## Summary
Owner: "need to debounce driving ai throttle and brake so it doesnt strobe. maybe a pwm throttle controller when close to
target speed would work better".

## Description
`pedals()` in src/autopilot.js is a PI loop with analog outputs, but three on/off switches in it have no hysteresis: the
brake engages at u < −0.08 and zeroes the throttle; the plan's brake feed-forward switches in at ff > 0.05; the oversteer
cap toggles between `circle` and 0.15. Near the target speed and on descents these chatter. PWM would strobe by design, so
the fix is hysteresis and a minimum brake hold, not PWM.

## Tracker
- [ ] a pedal-transition count (throttle↔brake switches and brake on/off per km) in the drive-ai soak
- [ ] hysteresis / hold so the count drops sharply with no loss of lane or speed tracking (FEAT-386 table re-run)

## Decisions
- DEC-678 (the default driver), FEAT-386 profiles.

## Open questions

## Links
- FEAT-386

## Files
- src/autopilot.js, test/drive-ai-soak.mjs

## Log
- 2026-12-10: minted from the owner's inbox.
