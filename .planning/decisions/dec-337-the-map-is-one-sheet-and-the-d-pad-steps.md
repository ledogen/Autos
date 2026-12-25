---
id: DEC-337
status: standing
decided: 2026-11-16
area: ui
governs: FEAT-428, FEAT-239, FEAT-211, FEAT-133, BUG-219, src/gamepad.js, src/map2d.js, src/main.js, index.html, map, pad, D-pad, mission cards, offer card, shop shelf, legend, waypoint
supersedes:
absorbs: DEC-132, DEC-175, DEC-587
---
# DEC-337: The map is one sheet with no side list; the D-pad steps from place to place and the shoulders flip offers

**Ruling.** The map takes 90 % of the window over the live game, all of it sheet: no list, no tabs, no shopping mode. The legend sits in its top-right corner. Opening centers on the truck and tracks it.
Every place that gives work, sells or pumps gas shows its card when pointed at or stepped to: its offers, and what it sells with prices.
- The D-pad (the keyboard's arrows) steps: the place nearest the truck first, then the nearest one in the pressed direction. The map centers on it and its card shows.
- LB / RB (Q / E) flip the card's offers, as at a giver.
- Y (N, or a click) sets the waypoint, on the place stepped to.
- B lets go of the place and leaves the map where it is, then closes it. The left stick pans.
- X does nothing on the map.
- Parked at a giver browsing its offers, no other place's card shows and LB / RB flip the giver's.
- The pad's priority rule (menu over card over map over drive) and the D-pad's drive-mode actions (down pick up, left set spawn, right reset) stand.

Amended 2026-12-24, owner: "Thoughts on removing shopping mode versus mission mode? I feel like it'd be nice to reclaim that map space and I don't really use those modes, I just hover the shops and give those that I want to see." Then, on the proposal to have the D-pad step from place to place, nearest first, with the card following: "Players who wonder if there's any nearby work need only to look at the backgrounds of the icons on the map. They might not know that at first, but it's very quick to learn. For the map. Deep Head Stepping approved." ("Deep Head" is dictation for "D-pad".)

**Why.** The lists took a fifth of the map and repeated what the icons and their cards say. One control does one thing at a giver and on the map.

**Replaces.** Its own earlier wording and the three records it absorbs: the list on the right swapping between Missions and Shopping (DEC-132, 2026-11-13; DEC-175, 2026-11-14), X as the tab button (DEC-337, 2026-11-16), and the list hidden only at a giver (DEC-587, 2026-12-02: "when you browse missions at a POI. You should not have the option of switching between missions and shopping ... the legend should be put on the corner of the map and that whole pane disappeared"). The arrows flipped the keyboard's cards only because Q / E were the tabs (DEC-175: "replace q/e on the mission cards on the map with left/right arrows. q/e are the tabs now").

**Source.** Owner, chat, 2026-12-24 (FEAT-428); card feat239-card-switching, 2026-11-16; card feat211-controls and the custom-waypoint note, 2026-11-13; card feat211-look and inbox, 2026-11-14; chat, 2026-12-02. The bullets are the agent's wording. The map growing into the freed space, and Q / E flipping on the keyboard, are the orchestrator's and the lane's defaults.
