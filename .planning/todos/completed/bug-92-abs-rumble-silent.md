---
id: BUG-92
type: bug
status: closed
severity: minor
opened: 2026-10-21
lane: B → Spare (2026-11-01: Lane B has no session; Spare took it)
relates: FEAT-135 (ABS — the pulse that should rumble), FEAT-125 (pad)
---

# BUG-92: ABS kick-back never rumbles the pad

## Next steps
Closed 2026-12-07: the owner drove the fix on main (card bug-drives-1201, "done", none listed as failing).

## Report
Owner play-test 2026-10-21, after FEAT-135 merged: ABS "feels great", but the controller does not
vibrate while it cycles.

## What the code does
`src/vehicle.js` calls `padKick()` (`src/gamepad.js`) on every step after `src/abs.js` sets
`abs.pulse` (a cylinder dump onset, ~7/s per front channel on dry). `padKick` plays a 40 ms
`dual-rumble` (strong 0.4, weak 0.7), or `trigger-rumble` where the pad lists it. Only while the pad
drives. This is the game's first and only use of `vibrationActuator`, so no rumble path had ever
been proven on the owner's setup (Mac, Xbox One BT / 8BitDo Ultimate 2C BT).

## Two suspects — split them first
1. **The browser never reaches the motors.** Chrome on macOS may not pass rumble through to
   Bluetooth Xbox-protocol pads, and Firefox has no `vibrationActuator` at all.
2. **The pulses are too short or weak to feel.** A rumble motor needs tens of ms to spin up, so a
   40 ms buzz at 0.4/0.7 may not register.

Split them with a forced long buzz, typed into the DevTools console with the pad connected:
```js
navigator.getGamepads().filter(Boolean).map(g => [g.id, g.vibrationActuator?.effects ?? 'no actuator'])
navigator.getGamepads().find(Boolean).vibrationActuator.playEffect('dual-rumble', { duration: 1000, strongMagnitude: 1, weakMagnitude: 1 }).then(console.log)
```
- Buzzes → suspect 2: lengthen and strengthen `padKick` (try 80–100 ms, magnitude 1).
- No actuator, or silent → suspect 1: try Safari or a USB cable to find a path that works. No
  code fix applies.

## Acceptance
On the owner's pad and browser, cycling ABS is felt as pulsation, and it stops when ABS releases.

## Finding 2026-10-21
Owner ran the probe in Chrome on the Mac over Bluetooth. `vibrationActuator` is **null**, so Chrome exposes no rumble for that pad. It is suspect 1, and no code change in `padKick` can fix it. `padKick` already skips a pad with no actuator, so it stays as is for setups that do support rumble. Next: run the same probe in Safari, and with the pad on a USB cable.
Safari: the pad does not drive the truck at all (FEAT-136), so rumble cannot be tested there. Only a USB cable in Chrome is left to try.

## Spare, 2026-11-01 — nothing to code until the USB probe

Re-laned B → Spare. No code change can make Chrome expose an actuator it reports as null, and
guessing at `padKick`'s length or strength (suspect 2) can't be checked without a pad that rumbles.
**Owed by the owner:** the same two console lines in Chrome with the pad on a USB cable.
- If it buzzes there, suspect 2 is live: lengthen `padKick` to 80–100 ms at magnitude 1, and check it on the cable.
- If it is null or silent there too, close this as a platform limit: macOS Chrome + this pad has no rumble path.

- 2026-11-20: owner on the USB card: "is this necessary anymore? rumble confirmed works on windows". Card dropped; ticket stays open only for the ABS kick itself.

## Log
- 2026-12-01 — orchestrator: both suspects are out of date. Rumble reaches the owner's pad (he felt the shoulder rumble, FEAT-247). ABS no longer plays a 40 ms `padKick`: `src/vehicle.js` calls `padHit('abs')` into the mixer in `src/pad-rumble.js` (gain 0.40/0.70, decay 0.06 s, left trigger too). Left: the owner feels it (card `bug-drives-1201`, item 14). Not felt by an agent.
- 2026-12-02 — lane: traced headless. Real `stepPhysics` full-pedal stop from 25 m/s sets `abs.pulse` 25 times in 4 s; the `vehicle.js:214` hook (`padHit('abs')`) into the mixer yields `playEffect` peak magnitude 0.53 (strong 0.4, weak 0.7 decayed over the 50 ms send); vibration off sends 0; low (0.5) sends 0.27. Not broken in code. New gate `test/abs-rumble.mjs` pins it. Unverified: the `main.js` flush gate `pad.active` on a real pad (felt by the owner only).
- 2026-12-07: owner drive on card bug-drives-1201: "done", nothing listed as still failing. Closed.
