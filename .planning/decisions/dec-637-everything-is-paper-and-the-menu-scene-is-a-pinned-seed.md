---
id: DEC-637
status: standing
decided: 2026-12-04
area: ui
governs: FEAT-365, index.html, src/stage.js, src/main.js, .planning/research/UI-STYLE.md, free roam, HUD, pause, settings, menu scene, menu world, seed
supersedes:
---

# DEC-637: Everything is paper, and the menu scene is a pinned seed

**Ruling.** The owner, chat, 2026-12-04:

"Free Rome's driving HUD should drop the dark look and adopt paper. Everything should be paper. Just get rid of the autos style we were maintaining."

"When building the menu scene, it might be simpler to pre-bake a seed and just drop the truck in that seed in the specified place with a fixed camera. The benefit here is we get roads, ponds, streams, trees, and props for free, and the load time is minimized because the seed is cached. The other nice thing about this is, once a player loads the game and changes the quality level, that quality can be applied on all future menu screens for free and we don't have to maintain a different menu scene for each quality level"

**Why.** One style to maintain, and a menu scene that is the real world, with its roads, water, trees and props, at the player's own quality level.

**Replaces.** It amends DEC-548 point 1 (pause, settings, controls and save & exit no longer wear the AUTOS style: that style is retired) and DEC-063 (one family, paper, not two). It amends DEC-058 for the menu only: the world behind the menu is a pinned seed, not a random one. How "pre-bake" and "cached" square with DEC-057 (every world generated cold) is not settled here.

**Source.** Chat, 2026-12-04.
