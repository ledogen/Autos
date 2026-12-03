---
id: BUG-295
type: bug
status: closed
severity: minor
opened: 2026-12-02
source: owner, tracker inbox 2026-12-02 — "FreeROM should not have a story mode button in the pause menu."
relates: src/main.js, index.html, FEAT-319, FEAT-205
---
lane: unplaced

# BUG-295: The free roam pause menu has a story mode button

## Next steps
Closed. On main since 2026-12-02 (481afc87).

## Summary
The owner wrote "FreeROM" and means free roam. The pause menu in free roam shows a story mode button, which should not be there.

## Tracker
- [x] No story mode button in the free roam pause menu
- [x] Other modes checked for the same button
- [x] Smoke step covers it

## Log
- 2026-12-02: minted by the intake scribe from the owner's inbox note. "FreeROM" read as free roam. No code touched.
- 2026-12-02: free roam hides pm-story in main.js _syncPauseSave (BUG-295). Checked: lab and scenario keep "story mode" (works: leads to the setup page); story/tutorial hide it unless the debug panel is open. Smoke step menuModes asserts the free-roam row list. Not run on main.
- 2026-12-02: on main (481afc87). BUG-295 landed; free roam hides the button, smoke step menuModes covers it. Closed.
