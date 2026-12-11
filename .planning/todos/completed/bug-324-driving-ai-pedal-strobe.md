---
id: BUG-324
type: bug
status: done
severity: minor
opened: 2026-12-10
source: owner inbox 20261211053006-vmw8
relates: FEAT-386, src/autopilot.js
---

# BUG-324: the driving AI strobes throttle and brake near its target speed

## Next steps
- Orchestrator: land land/bug-324-pedal-strobe, then the owner watches the Driving AI (debug panel) on a descent and at
  cruise near a bend: the brake lights should come on once per slow-down, never flicker.

## Summary
Owner: "need to debounce driving ai throttle and brake so it doesnt strobe. maybe a pwm throttle controller when close to
target speed would work better".

## Description
`pedals()` in src/autopilot.js is a PI loop with analog outputs, but three on/off switches in it have no hysteresis: the
brake engages at u < −0.08 and zeroes the throttle; the plan's brake feed-forward switches in at ff > 0.05; the oversteer
cap toggles between `circle` and 0.15. Near the target speed and on descents these chatter. PWM would strobe by design, so
the fix is hysteresis and a minimum brake hold, not PWM.

## Tracker
- [x] a pedal-transition count (throttle↔brake switches and brake on/off per km) in the drive-ai soak
- [x] hysteresis / hold so the count drops sharply with no loss of lane or speed tracking (FEAT-386 table re-run)

## Decisions
- DEC-678 (the default driver), FEAT-386 profiles.

## Open questions

## Links
- FEAT-386

## Files
- src/autopilot.js, test/drive-ai-soak.mjs

## Log
- 2026-12-10: minted from the owner's inbox.
- 2026-12-11: fixed on land/bug-324-pedal-strobe. Causes, all in src/autopilot.js: (1) the brake on/off at u = −0.08 with no
  hysteresis, and the throttle snapping back the frame the brake let go (thrLast kept); (2) the plan's brake feed-forward
  a bang-bang loop (on at 0.7 of the budget, the brake took the need under it, off); (3) the feed-forward read 0.1 m/s over
  a station inside the 0.5 s lag as full pedal (d floored at 1 m), so the plan's station noise pulsed the brake on a
  straight; (4) the target speed and grade jump ±1.5 m/s / ±1 % frame to frame as the 8 m stations slide. Fix: the foot
  has state (brake on −0.12 / off −0.03, 0.5 s minimum hold, 0.3 s coast before the throttle, throttle back from 0 at the
  foot's rate); feed-forward on 0.7 / off 0.3 of the budget, a station inside the lag met within 0.5 s (d ≥ vF/2); grade
  and target RISES through a 0.4 s lag (falls at once: lagging them ran bad drivers wide into bores and a good one past
  its turn-round). PWM not used (switching is the strobe). Soak: `--profiles --km=3`, 2 seeds; pedals per km
  swaps / fast swaps (< 0.5 s apart) / brake presses / throttle presses, near-target share within 1 s of a swap:

  | profile | mean / max km/h | lane bend p50/p99 | bore p50/p99 | off-deck s | trouble | pedals before | pedals after |
  |---|---|---|---|---|---|---|---|
  | default | 51.5→50.3 / 87 | 0.31/2.58 → 0.34/2.63 | 0.14/0.45 → 0.14/0.45 | 0 → 0 | 0/0/0/0 → same | 159/146/83/83 55 % | 14/1/9/9 20 % |
  | good/normal | 55.7→54.9 / 93 | 0.38/2.52 → 0.36/2.52 | 0.15/1.22 → 0.14/1.21 | 0 → 0 | 0/0/0/0 → same | 132/121/74/70 52 % | 11/0/8/9 21 % |
  | bad/reckless | 46.9→43.9 / 85→80 | 1.78/8.47 → 1.88/14.04 | 0.28/1.02 → 0.27/1.03 | 124.6 → 71.0 | 1/2/9/4 → 2/1/8/2 | 28/16/17/21 30 % | 9/1/6/9 22 % |

  bad/reckless is chaotic run to run (FEAT-386's own run: 44.0 km/h, 5 interventions, bend p99 5.56); its bend p99 is one
  excursion. Logs: wip/bug-324/{before,after4}-*.log. Gates 4/4 green (drive-ai p99 2.48 m, unchanged: no re-baseline; drive-ai-manual ×2; rumble-cruise). Physics and player controls untouched (only src/autopilot.js), so no fingerprint run.

## Resolution
2026-12-11: landed on main 00c88698 (merge of land/bug-324-pedal-strobe, with QUAL-41 PHYS-02/03). Pedal swaps/km 159 → 14 (default), fast swaps 146 → 1. Affected gates 4/4 green on main; smoke/pad failures on the branch matched main under the same load (paperScenario fails on main too). Owner look: the Driving AI on a descent and into a bend should show one brake press per slow-down.
