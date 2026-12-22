---
id: FEAT-411
type: feature
status: closed
severity: major
opened: 2026-12-17
source: owner, 2026-12-17 — "power figure would be nice. We could also build a dyno graph that sits to the left of the shopping menu but only on power items ... put the shop on one side of the screen and show the truck on the other side"
relates: FEAT-212, FEAT-167, FEAT-104, FEAT-400, src/auto-shop*
---
lane: Opus (graph and camera) or Sonnet at medium, shop UI

# FEAT-411: Shop: power figures, a dyno graph on power items, the truck on the other half of the screen

## Next steps
Dyno polish built (lane f411d, branch land/feat-411-dyno-legend, DEC-798): strokes 2.5 → 1.5 px, key = before/after columns x power/torque rows with peak figures, no rpm. Look owed: `node test/feat411-shots.mjs --fake-audio`.
Item 2 built (lane f411b, branch land/feat-411-preview): owner look via `node test/feat411-truck-shots.mjs --fake-audio` (wip/FEAT-411/truck-*.png, UI 100 % and 140 %). Still owed: the dyno look (`node test/feat411-shots.mjs`) and draft DEC-758. Then items 3 and 4.

## Summary
The parts shop shows what a part does: a power figure, a dyno graph for power items, and the truck visibly changed beside the menu (off-road suspension raises it).

## Description
Sources: .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets) and the art-pass artifact [link removed] and owed card artpass-5k.

1. [parts-no-numbers] Power mods read "Stock" with no price or power figure; shelf rows "3.45 final drive 43% $4.59" say nothing of the effect. Owner: "power figure would be nice. We could also build a dyno graph that sits to the left of the shopping menu but only on power items. There should be two curves plotted, one for current and one for after the mod. Current can be black and after the mod can be dark green or orange maybe."
2. Art fix 24 (camera inside the shop building): owner: "The original idea was to put the shop on one side of the screen and show the truck on the other side of the screen. That way when you fit off-road suspension you can see how much taller it gets." Builds the backdrop fix as a feature.
3. Art fix 22 (item name cut off, "Sport front anti-ro..."): owner: "Horizontal scroll on hover. Once it gets to the end, it waits half a second and then snaps back to the beginning and starts over."
4. [engine-row] (unanswered, ticketed) "filter 55% oil 69% 79%" three unlabelled figures with no word on which is bad.
Art fixes 21 (thumbnail styles) and 23 (tab focus) were not picked: leave on the artifact.

## Tracker
- [x] Power items show a power figure (shelf row "+13 hp"; Maintenance › Power mods shows the truck's peak hp)
- [x] Dyno graph left of the menu for power items: current curve black, after-mod dark green or orange (ink / olive; awaiting the owner's look)
- [x] Truck shown on the other half of the shop screen, and it reflects fitted parts (ride height) (a lens shift; the hover preview already fit parts live; awaiting the owner's look)
- [x] Overflowing item names scroll on hover, 0.5 s hold at the end, snap back (CSS keyframe, distance measured in update(); awaiting a look)
- [x] Engine row figures labelled ("air filter life / oil life / engine" + bar; awaiting a look)
- [x] Dyno tick numbers at the 12 px floor, 100 % and 140 % (svg font sized from its rendered width; awaiting a look)

## Decisions
DEC-798 (dyno key + thin strokes; owner 12-20) · DEC-758 (draft: the figures and the now-vs-after dyno; conflicts with DEC-010 for power items) · DEC-595 (the dyno) · DEC-010.

## Links
the art-pass artifact [link removed] and owed card artpass-5k

## Files
src/auto-shop*.js · src/shop*.js · src/car-model*.js · UI-STYLE.md

## Log
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-17: lane f411 — src/dyno.js plots the fitted set (ink) vs that set with the part (olive) in a panel left of the card (src/service-screen.js `_dynoPanel`), `hpFigure` on power shelf rows, peak hp on Power mods. Gate test/parts.mjs §11: 20 sheets, every plotted point equals the torque PartsSystem.fit leaves (8698 points ≤ 0.25). Unverified in a browser; truck split screen not started (camera work, not small).
- 2026-12-17: lane f411b — main.js `_shopLens`: while an auto shop's screen is open, filmOffset puts the views' look point (the truck) mid-way across the screen left of the card, measured off the card per frame; off under a quarter-screen of room. The preview needed nothing new: hovering a shelf part already fits it live (ServiceCenter.preview), so a lift kit raises the truck in view. The dyno panel overlaps the free half's right side on power items. Unverified in a browser (BROWSER JOB: test/feat411-truck-shots.mjs).
- 2026-12-18: lane f411c (branch land/feat-411-names) — items 3 and 4 + dyno floor. Names: `.sv-slide` wrapper, `.sv-scroll` set on the hovered/pad-highlighted shelf row when scrollWidth > clientWidth (40 px/s, 0.5 s hold, snap). Engine row: "air filter life 55% · oil life 69% · engine [bar] 79%". Dyno ticks: font-size set per frame from svg.clientWidth so they draw at 12 px; DYNO_BOX L 36 / B 20, panel drops under the card below 280 px. npm test (affected) green. BROWSER JOB: node test/feat411-shots.mjs --fake-audio.
- 2026-12-20: lane f411d — owner note on the dyno look (DEC-798): src/dyno.js legend is now a dyno-sheet key (before/after x power/torque, peak figures), service-screen.js CSS `.sv-dykey`, stroke 2.5 → 1.5. test/parts.mjs updated.
- 2026-12-21 — closed under ship mode (DEC-810): dyno key and truck preview merged (59ffb6b5, DEC-798); the owner's look becomes post-alpha feedback.
