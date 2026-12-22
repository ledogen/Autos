---
id: FEAT-395
type: feature
status: closed
severity: major
opened: 2026-12-12
source: owner chat 2026-12-12 (DEC-692, column A)
relates: FEAT-184, FEAT-394, FEAT-396, data/dialogue.js, src/tut-gate.js, src/settings.js
---

# FEAT-395: the job loop in the tutorial, once-only first-time hints, and a "how to" page

## Next steps
- Part 1 (the tutorial's first job, DEC-713) BUILT on land/feat-395-first-job: orchestrator runs cdp-smoke's opening/tutorial walk (it now takes mom's job, declines once, accepts, reads the result card) and pad-e2e. Owner: the [DEFAULT] numbers (TUT_JOB.pay $1-$5 by rank; every run starts on the paycheck + $5 = $15) and the new lines (Log 12-13).

## Summary
DEC-692 column A. (1) The tutorial day gains one lesson: the job loop. (2) A first-time hint shows once when a feature first
becomes relevant. (3) The pause menu gets a "how to" page listing the hints seen, plus the controls chart.

## Description
1. **Tutorial job lesson.** Katie or Larry gives a small first job. Park at the giver, open the offer card, accept, see the
   job-details row (N / hold B, first row), and hear how to abandon (J twice / hold B, last row). One lesson, two at most.
2. **Hints.** A table in data/: id, trigger (a game event), one short line, the keycaps for keyboard and pad (the park
   prompts' keycap helper). Shown once, never blocks input, a settings on/off switch and a "reset hints". Remembered per
   PLAYER, beside the settings (not in the save slot), so a new run does not repeat them. Retired when the player USES the
   feature; a dismissed-but-unused hint may come back once, a few runs later. Hints the tutorial already taught start as
   seen; a player who skipped the tutorial gets them live. First set = the tutorial-coverage sweep's gaps (12-12):
   offer card and jobs (Q/E flip, accept/decline), camp card extras (cook, fish, relight, break camp), hi-lift, quick slots
   1–4, paper throw, map pan/recenter/open a shop, pause → save & exit, camera view, the HUD rank tape and job-due meter,
   and the partials (pad map button, RT/LT, Tab for inventory, the hold-B gesture, the phone card's advance key).
3. **"How to" page** in the pause menu: every hint seen, and the controls chart now in settings.

## Tracker
- [ ] Loading-screen hints replace the developer loading note ("the whole region is routed once, up front..."): delete the note, show hints from the same table (DEC-746). Also first-time hints and handbook entries for: the hunger/energy rate arrows and "Camp Vibe" (FEAT-409). Owner 2026-12-17: "We will want to replace it with loading screen hints. This is another source where players can learn about the game mechanics that aren't explained super well or only once."
- [~] tutorial job lesson: mom's forced, no-fail job to Larry's, paid by rank, her top-up the morning after (DEC-713); built, browser walk unrun
- [x] hint table + trigger hooks (5 of the list) + per-player seen/used store + settings switch and reset
- [x] "how to" page in the pause menu
- [~] cdp-smoke step `hints` written, not yet run: a hint fires once and not again; the tutorial still passes (tutorial-seed gate)

## Decisions
- DEC-705, DEC-713 (the first job: casual, forced, no-fail, rank pay, mom's top-up), DEC-714 (tone)
- DEC-692; DEC-321 (no reset is taught: no reset hint either, unless the owner says so)

## Open questions
1. Voice: ANSWERED, System for all hints (DEC-694).
2. A run-end tip tied to how the run ended (proposed 12-12): in, or later?

## Links
- FEAT-394 (jobs button placement: settle it before the job lesson points at it), FEAT-396 (story beats share the
  per-player "said once" store), FEAT-184 (tutorial)

## Files
- data/dialogue.js, src/tut-gate.js, src/settings.js, src/main.js, a new data/hints.js

## Log
- 2026-12-12: minted from the owner's chat (DEC-692).
- 2026-12-12: owner card feat395-hint-voice: System voice for all hints (DEC-694). The job lesson waits on FEAT-394's placement card.
- 2026-12-12 f395: built parts 2+3: data/hints.js, src/hints.js, test/hints.mjs gate, cdp-smoke step `hints` (unrun). Hints: offers, camp, hilift, quick, saveExit (quick not hooked yet, see code). Hint toast sits over windows (z 101).
- 2026-12-12 f395: 20 affected gates green (incl. new hints.mjs); quick hooked via InventoryScreen onOpen/onQuick. Smoke step `hints` unrun (BROWSER JOB). Unverified: look of #hint-toast over windows.
- 2026-12-12: parts 2–3 built on land/feat-395-hints (5 hints, toast bottom-left clear of the dash, how-to page; smoke step `hints` PASS). Owner wording round 1 (DEC-701): drop fishing from the camp hint (the button stays as a tease); the save & exit line must match how it really works. Job lesson (part 1) unblocked by DEC-700 once FEAT-394 lands.
- 2026-12-12 f395 round 2 (DEC-701): camp line drops fishing; saveExit line states the real rule (park, pause menu, save & exit); 10 more hints hooked (mapPan, mapShop, camera, rank, due, paperThrow, padMap, padDrive, holdB, advance); holdB + advance flagged taught. 15 affected gates green; smoke unrun.
- 2026-12-12: owner card feat395-hint-wording-2: round 3, button-forward and very direct; 4 and 5 sit beside the meter/timer (DEC-704). Part 1 job lesson per DEC-705.
- 2026-12-13: hints + how-to page landed on main (merge 3113a2c1; smoke/pad expectations a83fba1b, eca575fc): 20 gates, smoke 50 steps, pad-e2e green; 8002 rebuilt. Open: round 3 wording (DEC-704) and the job lesson (DEC-705).
- 2026-12-13: round 3 (DEC-704) landed on main c0d7f26c: inline keycaps, kb/pad lines, due/rank hints anchored above the job block (screenshots at 100 and 160 %). 15 gates, smoke 50, pad-e2e green (a first pad run timed out under load; rerun clean); 8002 rebuilt. Open: the job lesson (DEC-705, waits on the dive).
- 2026-12-13: DEC-705 story dive submitted (8 of 24 answered): DEC-713 (first job forced, no-fail, rank pay + Mom top-up), DEC-714 (tone guide, rewrites), DEC-715 (shopkeeper beats, once per run), DEC-716 (Dell the surveyor, same every run). Unanswered: t-due, t-details, t-deliver, t-result, t-abandon, t-bmenu, b-mornings, b-firstcamp, b-deeds, b-road, b-atcamp, b-final, o-shops, q-firstcamp, misc.
- 2026-12-13 f395j: part 1 built (DEC-713): board's fixed tutorial offer (offer-board postTutorial, a logged save op), stop 'offer' at mom's, cards tut-joboffer/tut-abandon/tut-details/tut-topup, noFail job on the world clock, pay TUT_JOB.pay by letter (money only), forced fill keeps the tip, start money paycheck + pay.S on both paths. offer-board +8 checks; smoke walk edited, unrun.
- 2026-12-14: LANDED the first job on main (land/feat-395-first-job, c27e89ed): Larry's-pack job pays $1 (D) to $5 (S), Mom tops up
  to $15 every run (DEC-721); the tutorial pump sells exactly $3 (DEC-719, lines "put three dollars in her" / "put the whole three
  dollars in"); parked clock as free roam (DEC-720). 106 gates green, smoke PASS, pad OK; 8002 rebuilt.
- 2026-12-21 — closed under ship mode (DEC-810): the first-job part landed c27e89ed; the hints were done in FEAT-403 slice 1 (land/feat-403-s1-hints, merged); every [DEFAULT] pay is final (rule 2).
