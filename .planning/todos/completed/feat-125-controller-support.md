---
id: FEAT-125
type: feature
status: closed
severity: minor
opened: 2026-10-17
relates: FEAT-124 (drive modes — designed to work with OR without analog input), FEAT-50 (fuel — the
  pedal axis), FEAT-01 (input ramps)
---

# FEAT-125: Controller support — analog throttle, brake and steering

## Request

Owner, 2026-10-17. Today all driving input is keyboard (`src/vehicle.js` `keys`): W and S are
binary, with ramps (`throttleRampRate`, `brakeRampRate`, `releaseRampRate`), and steering is A/D.
Add **gamepad support** through the browser's Gamepad API (a polled `navigator.getGamepads()`, read
each frame; there are no events for axes).

## Scope

- **Analog throttle and brake** on the triggers, written straight to `vehicleState.throttle` /
  `.brake`. The keyboard ramps are a stand-in for a pedal and should not filter a real one. This is
  the input the FEAT-50 fuel map and FEAT-124's Normal mode were built to reward.
- **Analog steering** on the left stick, with a deadzone and a response curve.
- Buttons for the existing actions: handbrake / park latch (Space), ignition (I), reset (R), map
  (M), camp (Z), recovery (X), inventory (Tab / 1–4), and pump (F — hold).
- **Keyboard and controller co-exist.** Whichever moved last drives, so a keyboard player is never
  locked out by a controller resting on the desk.
- Prompts show keycaps today (`park-badge.js keycap`). With a controller active, they should show
  the matching button glyphs.

## Acceptance

- A standard-mapping gamepad drives the truck in free roam and story mode with analog throttle and
  steering.
- A partial trigger produces a partial pedal (visible in the HUD THR readout), and the fuel burn
  follows it.
- Unplugging mid-drive drops cleanly back to the keyboard, with no stuck throttle.
- Every story action reachable on the keyboard is reachable on the pad.

## Follow-up (owner, 2026-10-18)

- **Pedal-aware shift schedule, once analog throttle lands.** The automatic upshifts only at the
  engine's `shiftUpRPM` (data/engines.js), whatever the pedal. So at a light foot the truck holds 2nd
  at 55 mph (4000–5100 rpm), and the top gears (4th on the 4R44E, 4th–5th on the 5R55E) need ~110–120
  mph. Light pedal should upshift early, full pedal late. Deliberately deferred until a real
  part-throttle exists to tune it against (feat-vehicle-drivetrain-architecture's "ideally
  throttle-dependent shift points").

## Hardware findings (2026-10-18, Mac M4 + Chrome, via `test/pad-test.html`)

- **Xbox One pad, Bluetooth:** `mapping: standard`, all analog inputs clean.
- **8BitDo Ultimate 2C Wireless, 2.4 GHz dongle:** NOT visible to the browser on macOS. In that mode the
  dongle's HID interfaces declare a keyboard (usage 0x01/0x06; this is what pops macOS's "set up your
  keyboard" wizard) and a vendor page (0xFF7A). There is no gamepad/joystick usage, so the Gamepad API never
  lists it. It is X-input, which macOS has no driver for. Expected to work on Windows.
- **8BitDo Ultimate 2C Wireless, Bluetooth (mode switch → BT):** `mapping: standard`, analog triggers and
  sticks correct. Pairing dropped twice; power-cycling the controller fixed it, and it has been stable since.
  The two extra back shoulder buttons report nothing — out of scope (most pads lack them).
- Both pads use the W3C standard layout, so FEAT-125 binds against standard indices only. There is no
  per-device remap table until a pad that reports `mapping: ""` actually needs one.

## Build state (2026-10-19, `feature/feat-125-controller`, commit 859e44b)

SHIPPED on the branch:
- `src/gamepad.js`:
  - Analog triggers go straight to the pedals.
  - Position steering with a slew limit.
  - Buttons replay as synthetic key events.
  - Last-moved wins.
  - Unplug-safe.
- Steering-assist toggle (`PAD_PARAMS.steerAssist`).
- Right-stick orbit as a RATE, handing back to chase 2 s after release (also hood look and camp
  orbit).
- `test/pad-test.html`.
- Debug folder Vehicle → Controller.

## Pad layout — ruling (owner, 2026-10-19), Forza-style

**Replaces the first-cut layout in `src/gamepad.js` BUTTON_KEYS:**

| Button | Action |
|---|---|
| RT / LT | throttle / brake (analog) |
| Left stick | steer |
| Right stick | orbit cam |
| **RB** | handbrake (hold) / park (tap) |
| **LB** | clutch (hold) — manual gearbox only (FEAT-126) |
| **A / X** | upshift / downshift — manual only; nothing in the automatic. **A (hold) pumps while the pump is open** (2026-10-21) |
| **B** (hold) | ~~pump / aim~~ **icon menu**: D-pad ↑/↓ walks the HUD column, release opens (2026-10-21) |
| Y (hold) | ignition |
| Start | ~~map~~ **pause** (2026-10-19 re-map, below) |
| View tap | ~~inventory~~ **map** |
| **View hold 1 s** | reset truck |
| D-pad ↑ / ↓ / ← / → | ~~headlights~~ ~~inventory / camp / damage screen / recovery~~ **free** while driving (2026-10-21); B + ←/→ reserved |
| Right-stick click | camera mode |
| Left-stick click | **headlights** (was unbound) |

**Re-map — ruling (owner, 2026-10-19, with FEAT-41's run setup): Start = pause, View = map.** That
displaced View's tap (the inventory). The owner's placement: "plan as written but headlights on left
stick … inventory on D-pad up, damage on left" — **this keeps the D-pad strictly to screens.**
SHIPPED in 31507cb. The live table is `BINDINGS` in `src/gamepad.js`; the Controls & Assists page's
binding chart is generated from it, so the two cannot drift.

**Re-map — ruling (owner, 2026-10-21): the side menu behind B.** Hold B in the drive layout and the
HUD icon column becomes a menu (`src/hud-menu.js`): it opens on the top icon, nearest the HOLD Ⓑ
prompt (owner, 2026-10-22; was recovery, else camp, else the last pick), D-pad ↑/↓ walks it, releasing B opens the pick, a
tap opens the pre-selection. The park zone's icons are OFF the menu while it is locked and the cursor
wraps round what is left; nothing usable → no menu, PARK pulses. B stays "back" in menus, cards and
the map, and a back never opens the icon menu. The D-pad is free while driving; B + ←/→ is reserved.
The pump moved to A (open pump only). B's free-roam practice-throw aim is gone (routes throw with the
right stick + RB tap). The keyboard is unchanged.

**Why B and not the D-pad — ruling (owner, 2026-10-21): spend as few buttons as possible on menus.**
A D-pad quick-select (Horizon Zero Dawn: ↑/↓ cycle, ← use, B back only) was weighed and rejected:
it costs three D-pad directions for four icons, and more tabs and more actions needing a button are
expected — the budget is being kept free for them. Mashing B into the menu by accident is accepted:
one more B closes whatever opened. A stationary-frame "drum" of scrolling icons is parked until the
column grows past ~5 items (at 2–3 it reads A–B–A).

**Menu navigation (SHIPPED 31507cb):** while a menu owns the screen (`src/menu-nav.js` sets
`pad.menuActive`), the pad speaks the menu's keys — A = Enter, B = Escape (back), Start = Escape
(unpause), D-pad and left stick = arrows with hold-repeat — and every other button is silent, with
sticks and triggers zeroed. `node test/pad-e2e.mjs --port=3775` covers the layout and a pad-only menu
run.

## Still open on this ticket

- ~~Button glyphs in prompts (`park-badge.js keycap`).~~ Done — see the audit below. ~~The tutorial's lesson cards are
  the one place left~~ — done in 49f8f24b: a `dlg-key` with one pad button (W S M V Tab Space) renders as `keycap()`,
  A / D and F carry their own `kc-kb` / `kc-pad` halves (FEAT-174), pinned in cdp-smoke's `pad` step. (alpha audit, Lane A, 2026-11-07)
- ~~Pad navigation of the in-game screens (inventory, map, offer board, damage).~~ Done (FEAT-133 / BUG-109 / the audit).
- Acceptance re-check in story mode with real hardware (the owner).

## Pad-only audit — Lane B, 2026-11-06 (orchestrator)

Every screen a run touches, driven on a fake pad alone (`wip/pad-audit/`, then pinned as cdp-smoke's `pad` step):
the menus and settings (a selector on ←/→), the new-game page, the opening's cards (A fills, A turns) and its View-hold
skip, ignition (Y), park / drive (RB, RT, LT), the B menu and every screen on it (inventory, damage, recovery, camp),
the map (the cursor on the right stick, zoom on the triggers, a giver's offers on LB / RB, B out), the offer card,
the result card, the shop (rows, LB / RB tabs), the pump (A held pumps, RB pays), mom's camp card and its sleep
slider, pause, settings, give up, its confirm, the summary, back to the main menu. Two gaps, both fixed:

1. **RB re-sent Space when a card opened or closed mid-press** (gamepad.js). RB's handbrake is the drive layout's
   own path (a press can be held back to tell a paper throw from a brake). When a card appeared under the press, the
   card layout sent RB through the generic path as well — a second Space. Parking at mom's (her sleep card) or a
   giver (the offer) latched the brake and let it go again. Now a press keeps the meaning it went down with until it
   is let go, as every other button already did.
2. **"abandon job" was mouse-only** — on the keyboard too, and it is the only way to clear an expired job.
   `[DEFAULT]`, the orchestrator's go: the B menu's LAST entry while it can act (parked), never the pre-selection, so
   no B tap arms it; J on the keyboard; its keycap on the button; a `BINDINGS` row, so the controls chart lists it.
   Its two-press confirm stands.

**Glyphs.** `keycap()` already draws both labels from `BINDINGS` and `body.pad-on` swaps them. Every literal
`keycap()` call has its pad glyph. Two fixes: the inventory's quick-slot numbers (1–4) are keyboard-only and now hide
while the pad drives (`keycap(label, false)`); the result card's "Tab to make room" was plain text.

- 2026-11-24: DEC-489 center softening defaults to 100 %; DEC-490 stick dead zone 0-20 % in 2 % steps, default 10 %.

## Log
- 2026-12-21 — closed under ship mode (DEC-810): controller support on main; Safari/Firefox pads are FEAT-136, cut to Later.
