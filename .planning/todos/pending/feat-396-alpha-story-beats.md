---
id: FEAT-396
type: feature
status: open
severity: major
opened: 2026-12-12
source: owner chat 2026-12-12 (DEC-692, column B)
relates: FEAT-395, FEAT-184, FEAT-325, FEAT-326, data/dialogue.js, src/dialogue.js
---

# FEAT-396: alpha story beats through the run (world building and character, never hints)

## Next steps
- The owner edits the `[DEFAULT]` lines in `data/dialogue.js` `BEATS` (a comment marks each).
- Later: first shop-type visits, the other first items (gear, cooler), first camp, Dell on the boss run (DEC-716).

## Summary
DEC-692 column B, alpha only (one region). Short, nonintrusive dialogue at threshold moments and on first acquisitions,
for world building and character depth. A beat never explains the object; that is FEAT-395's hints.

## Description
**Main beats (the run's spine):** getting fired · first job · the first 3 mornings · first camp (maybe) · 6 good deeds ·
starting the road to the expedition camp · at the expedition camp (hint at the slides) · the final mission's start.

**Optional, nonlinear beats** (not story context, flavour): first tow; a big purchase; the first of each unique item class
— a tire type, a suspension type, a diff type, an exhaust, etc. (not every niche item); camping gear (the biggest pack,
the cooking kit), the cooler, "all the good stuff".

**Shop visits:** the first visit to each shop type gets its own dialogue card (per region; alpha has one region).

Delivery: the chat pane over gameplay where it can (DEC-011); a blocking card only for the main beats. Each line said
once, from the same per-player store as FEAT-395's hints.

## Tracker
- [ ] Second act (FEAT-400 [no-second-act]): Katie mentions offhand better camping supplies; Larry pushes the player toward upgrading the truck. Owner 2026-12-17: "The tutorial definitely explains what food does. We should definitely add Katie mentioning something offhand about better camping supplies. Maybe Larry can be the one who pushes you towards upgrading your truck?"
- [ ] beat list + lines workshopped with the owner (deep dive)
- [x] main triggers (first job, second morning, 6 deeds, the road to the camp, the camp, the final start) and the shopkeeper's
      words (three tire kinds, first upgrade, a big order, two pleasantries, the tow): `src/story-beats.js`
- [ ] the other first-of item classes, first shop-type visit
- [x] said once per run: the dialogue system's seen set, already in the run save (`dialogueSeen`)
- [x] checks: `test/tut-gate.mjs` § 9, `test/service.mjs`, cdp-smoke's store step

## Decisions
- DEC-692, DEC-695 (main beats every run, 1–3 short cards, autoplay or skip while driving; bottom middle or middle left), DEC-011 (in-world beats, the chat pane), DEC-470 (Larry's first meeting explains jobs)

## Open questions
1. Main beats: ANSWERED (DEC-695), every run, short. Still open: the item and shop-visit beats, once per player or per run?
2. Who speaks each beat (mom, Larry, Katie, the shopkeepers, the uncle)?

## Links
- FEAT-395 (hints), FEAT-325/326 (the arc and the boss run), .planning/story-mode/opening.md

## Files
- data/dialogue.js, src/dialogue.js, src/main.js

## Log
- 2026-12-12: minted from the owner's chat (DEC-692).
- 2026-12-12: owner card feat396-beat-scope: main beats every run, always short and non-intrusive, 1–3 cards that autoplay or can be skipped while driving; placement matters, bottom middle or middle left (DEC-695). Item and shop-visit beat scope not yet ruled.
- 2026-12-12: DEC-705: the expedition-camp passenger (mysterious reason: information for someone at the camp), slide comments, Larry names them first.
- 2026-12-13: DEC-705 story dive submitted (8 of 24 answered): DEC-713 (first job forced, no-fail, rank pay + Mom top-up), DEC-714 (tone guide, rewrites), DEC-715 (shopkeeper beats, once per run), DEC-716 (Dell the surveyor, same every run). Unanswered: t-due, t-details, t-deliver, t-result, t-abandon, t-bmenu, b-mornings, b-firstcamp, b-deeds, b-road, b-atcamp, b-final, o-shops, q-firstcamp, misc.
- 2026-12-21 — cut to Later under ship mode (DEC-810 rule 5): second-act flavour beats; a complete run does not need them.
- 2026-12-22 — BACK IN THE ALPHA (DEC-826, owner chat): the main beats (first job done, first upgrade bought, 6 good deeds, the road to and the arrival at the expedition camp, the final mission's start) are built now, on DEC-695's delivery and DEC-715's speakers. Lines are drafts for the owner to edit. Lane B1.
- 2026-12-22 — built (lane B1): the main beats and the shopkeeper's words, live cards through the tutorial's own queue; nobody but the tutorial spoke before. Never parked, on a paper round, or over a card, menu or result. A tire bought is its own line, so the first-upgrade line is for any other part.
