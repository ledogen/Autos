---
id: BUG-296
type: bug
status: open
severity: minor
opened: 2026-12-02
source: owner, tracker inbox 2026-12-02 — "I don't like how when I switch modes on the main menu, they jump up a line or down a line. So I can't just click through all the modes really fast."
relates: FEAT-156, FEAT-281, src/main.js, index.html
---
lane: unplaced

# BUG-296: Main menu mode buttons move up or down a line when the mode changes

## Next steps
A UI lane gives the mode buttons a fixed position, so the content below a mode switch never changes height. Measure the layout shift per mode before and after.

## Summary
Switching the mode on the main menu changes the number of lines, so the mode buttons jump and the owner cannot click through the modes quickly.

## Tracker
- [x] The mode row stays at the same screen position in every mode
- [ ] Measured: layout shift per mode switch, before and after
- [ ] Owner can click through all modes fast

## Log
- 2026-12-02: minted by the intake scribe from the owner's inbox note. No code touched.
- 2026-12-02: cause = scenarios hid su-start (display:none) and story/saved showed mm-save-note above the mode row; both now keep their line (visibility:hidden; menu-nav skips hidden). Measured after: rect identical in all 4 modes at 1600x900 and 1280x720, Small and Big (smoke step menuModes). Before not measured. Owner click-through unverified.
