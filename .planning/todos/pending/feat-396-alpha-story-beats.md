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
- Owner workshops the beats themselves ("im happy to workshop the story beats themselves"): a deep dive with a draft line
  set per beat and the open questions below.
- Then a Sonnet lane builds the triggers on the existing dialogue system.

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
- [ ] triggers: run events (fired, job, morning n, camp, deeds = 6, road to camp, at camp, final start), first-of item
      classes, first shop-type visit
- [ ] said-once store; beats never repeat within the scope the owner picks (open question 1)
- [ ] cdp-smoke: a beat fires once; the tutorial still passes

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
