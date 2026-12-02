---
id: DEC-574
status: standing
decided: 2026-12-01
area: ui
governs: FEAT-342, src/hud-menu.js, src/main.js, side menu, abandon job, controller bindings
supersedes:
---
# DEC-574: B never confirms an abandon; the abandon button names its own control

**Ruling.** The owner, in chat: "When I abandoned a mission with the side menu, tapping B confirmed the abandon, but tapping B should always back out. We should be explicit about what the controls for abandoning are with a glyph on the actual button."

**Why.** DEC-573 makes a tap of B the back-out everywhere. A destructive confirm on the same button breaks that.

**Replaces.** Nothing. It narrows the side menu's abandon confirm built in FEAT-342 rounds two and three.

**Source.** Owner, chat, 2026-12-01, after playing main.
