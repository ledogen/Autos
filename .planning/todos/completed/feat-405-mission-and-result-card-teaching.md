---
id: FEAT-405
type: feature
status: closed
severity: major
opened: 2026-12-17
source: owner, 2026-12-17 — "it is a cost. For what it's worth I think this is pretty clear already but feel free to propose an improvement ... nothing really suggests that you can or should hover it"
relates: FEAT-131, FEAT-359, FEAT-395, FEAT-400, FEAT-417, BUG-334
---
lane: A/Spare, Sonnet, UI/text

# FEAT-405: Mission, result and choice cards teach the score (text and rows)

## Next steps
Dive answers applied (DEC-790..793, 2026-12-20). Owner look: BROWSER JOB `node test/feat405-shots.mjs` (adds failure-j-armed.png). Open: the offer card's arrows are the real previous/next offer buttons (DEC-469), kept; owner decides if they go.
Sonnet lane: one pass over the result card, the job panel, the choice cards and the failure/sleep cards. Propose, build; owner looks at the result card and the choice card.

## Summary
Eight card-text problems from the playtest, merged: the result card hides how you did, two clocks in two scales, choice cards, modifier tags, failure cards, sleep card, fragile pay text.

## Description
Source: .planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets).

1. [result-card-no-letter] Result card shows a time and no rank letter, no target times, no gap to the next rank; the heading is STORY MODE (art-pass fix 10 is delivered: check it). Owner: make it work.
2. [two-clocks] "Due in 6h 48m" is game time, "Clock S rank - 02:13" real time, one panel, the scale never stated. Owner: make it work.
3. [choice-cards] "Optional item: Dinner invitation (-$1.60) - if C or better" reads like a cost; "take $6.65" vs "take 3.55 final drive + $0.65" gives no value; a tick on an earned item reads as taken. Owner: "I mean it is a cost. ... pretty clear already but feel free to propose an improvement."
4. [modifier-tags] GENEROUS / STINGY / IMPATIENT / THE RIGHT THING TO DO / OFF THE BOOKS carry a [+] nobody opens. Owner: "The intention was for it to be a hover, but nothing really suggests that you can or should hover it." Add the affordance.
5. [failure-cards-no-how] "OUT OF TIME / CARGO DESTROYED - park and sign off / clean up" say what, not which key, how long, what cost; destroyed cargo shows "Abandoned". Owner: make it work.
6. [sleep-card-job] The sleep slider ("8 h - wake 04:00") and the job ("Due in 1h 37m") are not joined; a red line such as "your job is due before you wake" would stop a silent expiry. Owner: make it work.
7. [fragile-pays-on-speed] "Pays $7.70-$15.40 based on speed" on a job scored on cargo, with no clock shown. Owner: "I agree, still unclear."
8. [fragile-type] The type word repeats: "Fragile type Fragile". Owner: make it work.

The +1.5 vs +1 deed number is BUG-334; the shock-meter flash (cargo-hit-silent) is in QUAL-42.

## Tracker
- [x] Result card: rank cell shown like the scroller (DEC-768; target times and gap NOT built: owner found it cluttered)
- [x] Two clocks: LEFT AS IS (owner 2026-12-18: no two-clock labels; a 1 real s = 1 game min idea is his, not built)
- [x] Choice cards: LEFT AS IS (owner 2026-12-18: "leave it")
- [x] Modifier tags wear "?" (proposal; dive FEAT-405-cards, q mods)
- [x] Failure cards name the key and cost; destroyed fragile is headed "Cargo destroyed" (proposal; dive q failure)
- [x] Sleep card red line "your job is due before you wake" (proposal; dive q sleep)
- [x] Fragile jobs: no "based on speed" text, or a clock shown (pay line is the bare range)
- [x] "Fragile type Fragile" fixed (label is now 'Type')

## Decisions
DEC-768 (rank on the result card, supersedes DEC-118). Rows 2 and 6 left as is, owner 2026-12-18.

## Links
.planning/dives/FEAT-400-playtest-game-findings.html (entry ids in brackets)

## Files
src/hud.js · src/result-card*.js · src/sleep*.js · data/modifiers.js

## Log
- 2026-12-18: lane rc1218 built rows 1,3,4,5 as proposals + DEC-768; dive .planning/dives/FEAT-405-cards.html; shots via test/feat405-shots.mjs (browser job pending).
- 2026-12-17: lane uc1217 built rows 7 and 8 only; the rest needs owner words or conflicts DEC-118 (no letter on a result card). Questions in the lane report.
- 2026-12-17: minted by lane t1217 from the FEAT-400 findings dive and the art-pass card (artpass-5k). Bookkeeping only; nothing built.
- 2026-12-20 lane c405: applied the FEAT-405-cards answers: pane 700 px nowrap + rank 30 px (DEC-790); destroyed card heading 'job failed', Continue only (DEC-791); armed J reads 'abandon job · 1 h', no back glyph (DEC-792; narrows DEC-574); help mark a circled ?, dark tooltip look, sleep line reworded (DEC-793).
- 2026-12-21 — closed under ship mode (DEC-810): card-dive answers merged (089990ab, DEC-790..793); the remaining card polish is post-alpha (Later).
