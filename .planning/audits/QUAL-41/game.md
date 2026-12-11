# QUAL-41 — slice `game` (GAME-NN)

Covered, in depth: the map's new Path2D cache (b54d5b5c) traced against every input it reads, plus the older PERF-38 road
memo and the camp-casing memo; the day clock (`day.js`) across update, held steps, camp time skips, sleep, start/restore;
the economy's arithmetic (`economy.js` payout line, base/tip split, card range, fragile split, demolition shares,
spend/refusal, day/region tiers, `difficulty.js` writes) with a numeric sweep; mission state (`mission.js` accept / launch /
snapshot / resume / cancel / expire / spendParked / settle) and the offer board's clock (`offer-board.js` advance, take,
lock, spend, deadline); inventory stacks and slot limits (`inventory.js` grant / fits / restoreEntry / consume / convert /
use / tick / spoil readers). Read more lightly: `shop-stock.js`, `service.js` (the cart and checkout), `recovery.js`,
`fuel.js` / `fuel-stop.js`, `rank-timer.js` + `run-hud.js` rank bar, `job-card.js`, `paper-route.js` pricing, `alerts.js`,
`fragile.js`, `load-verdict.js`, `jalopy.js`, `leaderboard.js`, `map-cover.js`, `gps.js` re-bake key. Not read: most of
`damage.js` / `damage-screen.js`, `camp.js` grading internals, `dialogue*.js`, `scenario*.js`, `throw.js`, `hilift.js`,
`ignition.js`, `pump-face.js`, `tut-gate.js`, `boss-prep.js`, `requisition.js`, `hit-feedback.js`. Repros (pure node,
one process, `nice -n 19`) are in `/private/tmp/claude-501/s/776535502374/scratchpad/qual41-game/`.

**Note: `src/inventory.js` is being changed tonight by another lane for FEAT-387 (rotten food).** GAME-02 is in
`restoreEntry`/`fits`, not the rot path, but re-check the line numbers after that lands.

### GAME-01: the doze premonition (FEAT-375 vignette) freezes on a held clock and survives a time skip
- severity: wrong result a player sees
- where: src/day.js:160 (`finishBlink`), src/day.js:427 (`_endSkip`), src/day.js:85 (`start`); read at src/main.js:11328 and src/main.js:11476
- what happens: a doze is announced by `_warn` (a 1–3 s real-time lead, DEC-661). Only `_updateBlinks` advances it, and
  that runs only inside `update()`. Two consequences:
  1. Held clock. When the clock is held (the parking-brake latch, the map opened at rest, a pitched camp, the service
     screen), main.js calls `finishBlink` only, which is BUG-278's fix for the eyelid. That fix does not cover the
     premonition. A premonition caught mid-pulse stays frozen at its current strength, near full, for as long as the
     player sits parked. `premonition()` is pushed straight to the vignette's opacity every frame (main.js:11476).
  2. Time skip. `_endSkip` is documented as "no blink survives it, no blink is owed for it". It clears `_blink` and
     `_nextBlinkH` but not `_warn`. So a doze that was announced before the make-camp chore (`advanceMinutes(30)`) is
     delivered about 2.9 s after the skip. `start()` and `restore()` don't clear `_warn` either. Only
     `setBlinksEnabled(false)` does.
- evidence: `node warn2.mjs` (tired, warn advanced 40 steps, then 30 s of held steps, as main.js runs them):
  ```
  mid-warn premonition 0.984
  after 30 s with the clock held (parked latch / map at rest / camp): premonition 0.984
  ```
  `node warn.mjs` (warn pending, then `advanceMinutes(30)`, then normal steps):
  ```
  after advanceMinutes(30): warn {"t":0,"leadMs":2912.9144625056815} stage tired
  first blink 175 steps ( 2.92 s) after the skip: {"closeMs":90,"holdMs":697.7...,"loss":true,"t":0} loss=doze true
  ```
- fix sketch: in `finishBlink`, also step `_warn.t` (or clear it, which is the simplest choice). Add `this._warn = null`
  to `_endSkip` and `start`. This only affects feel: a held clock fades the warning out, and a skip delivers no doze.
- decisions: DEC-661 (the vignette), DEC-357 (the tutorial's blinkOnly), DEC-497 (map at rest holds the clock); BUG-278 is the sibling fix.

### GAME-02: picking a stack up off the ground can put the truck one slot over its cap
- severity: wrong result a player sees
- where: src/inventory.js:306–323 (`restoreEntry`) against src/inventory.js:179–184 (`_need` / `fits`)
- what happens: `fits()` counts slots as if the incoming units fill every partial stack first:
  `ceil((have + n) / cap) − stacks`. `grant()` does fill them that way. `restoreEntry()` (FEAT-143 pickup) does not. It
  merges only into ONE stack that can take the WHOLE ground entry, and otherwise pushes the ground entry as a new slot.
  Example: two partial stacks of a capped food, with the truck full, and a ground entry that fits only when split.
  `fits` says yes, and the pickup adds a 9th slot to an 8-slot truck. Candy bars (stack 4) get there by ordinary play.
  Buy 7 and you have [4, 3]. Eat 1 (consume takes from the first stack) and you have [3, 3]. Then pick up a dropped 2-bar.
- evidence: `node inv.mjs`
  ```
  slots 8 / 8 pack:1 candyBar:3 candyBar:3 pack:1 pack:1 pack:1 pack:1 pack:1
  fits(candyBar, 2)? true
  restoreEntry -> true
  slots 9 / 8 pack:1 candyBar:3 candyBar:3 pack:1 pack:1 pack:1 pack:1 pack:1 candyBar:2
  ```
- fix sketch: in `restoreEntry`, for a stacking kind, spread `e.n` over the open stacks the way `grant` does, carrying
  the per-unit `ages`. The other option is to make the merge test match `fits`. No gameplay change beyond the slot limit
  holding. (The rotten-twin path's documented "one slot over" is separate, and tonight's FEAT-387 is rewriting it.)
- decisions: none govern pickup slot accounting; FEAT-122 (slots), FEAT-143 (ground), DEC-338 (ages) checked.

### GAME-03: the offer card's "most it pays" is a cent off the S payout on tip-scaled jobs (freight)
- severity: wrong result a player sees (one cent)
- where: src/economy.js:305–309 (`payRange`) against src/economy.js:319–325 (`splitPayout`)
- what happens: `payRange` (the card's max) computes `_cents(base + (line − base) × tipMult)` in float dollars.
  `splitPayout` (what an S drive is actually paid) computes `round((lineC − baseC) × tipMult)` in integer cents. When the
  tip pool is an odd number of cents and tipMult is 0.5 (freight, FREIGHT_TIP_MULT), the half cent rounds up in the
  settle. In the card it rounds down, because the float sum lands just under the half. So the card quotes "$x – $3.97"
  and an S drive pays $3.98. payRange's own docblock promises the card and the result card agree to the cent.
- evidence: `node pay3.mjs` (region 1, payMult 1, ratio 0 = S):
  ```
  freight (tipMult 0.5): 33/481 whole-second pars disagree; e.g. par 124: card max 3.97, S drive pays 3.98; par 135: card max 4.32, S drive pays 4.33
  big tipper courier (pay 0.8, tip 1.6): 0/481 whole-second pars disagree
  ```
  Over a wider sweep (`pay.mjs`: pars 60–900 in 0.5 s steps, six payMults, tipMult 0.5 / 0.75 / 1.5), 1735 of 30258 cases disagree.
- fix sketch: `payRange` returns `{ base, max: splitPayout(par, 0, payTier, payMult, tipMult).total }`, so there is one
  rounding path. No gameplay change.
- decisions: DEC-572 (tip per band), FEAT-343's log (payRange max "unchanged"), FEAT-96 (freight tip mult).

## Checked and fine
- map2d `_mapRoadGeometry` (b54d5b5c): the key (road, network Map identity, `_networkRev`, flag hash) covers every input:
  `points` / `polyCum` / `tunnelSpans` and `_surfaceSlices` depend on nothing else. Zoom is applied at stroke time
  (`/ this._zoom`), `reset()` drops it, and the map's own RoadSystem gets its flags only through `adoptNetwork` (a rev
  bump). Latent only: the flag hash folds a 0..3 digit in base 3, so two edges changing flags in the same frame can cancel
  out (edge k gains `mapOpen` while edge k+1 loses both flags). Nothing mutates the map's flags in place today, so it is
  unreachable.
- map2d `_drawTunnels` / `_drawFog` rewrite: the same edge filters as the old code (`mapHidden` skipped, the open set =
  `mapOpen` and not hidden). `_worldXf` uses `setTransform` from the dpr base, which matches `_sx` / `_sy`.
- map2d `_roadPathMemo` (road + rev + size) and `_campRunsMemo` (camp.js replaces the zones array, never mutates it).
- `day.js`: `sleep()` shifts `_fedUntilH` by the hours slept. `outlookAfter` mirrors `advanceMinutes` (drain, hunger
  integral, crashes). `previewWake` is sleep's own arithmetic. Midnight wrap in `_advanceHours` / `update`. `clockH`
  continuity.
- economy: `splitPayout` / `splitFragilePayout` sum to the cent. `basePay` matches settle at a D. Degenerate par or
  ratio pays 0. Demolition `payTarget` + settle pays base + tip exactly once (same `par`, the same terms). `spend`
  refuses rather than going negative. `dayTier` / `regionTier` clamps. `econDayOf` is used by every caller of
  `tierNow` / `getDay`. `expeditionGrade` clamps. `formatDeeds` with halfPoints from 'extraHalf'.
- difficulty.js `applyRules`: every key is written absolutely from BASE or the row, and Classic restores the
  `DAY_PARAMS` / `DAMAGE_PARAMS` defaults. A trait's `thresholdScale` (max 1.1) never pushes C past `tipZero` 1.348.
- paper-route `scoreRoute`: the fare is rounded by `settleFlat`, base + tip from `splitPayout`, and spot money is shown
  as the banked `spotPaid`, not re-priced.
- mission.js: terms are frozen at accept. `spendParked` moves `_t0H` and `dueH` together. Snapshot / resume
  round-trips state, elapsed, t0H, leg, dropped, terms, dueH, sitePaid. The `_settled` double-pay guard. Cancel and
  expire keep the demolition shares. The expiry check holds on a held clock.
- offer-board: `advance` replays budget events in time order. Taken slots lock at `dueH`. Larry's never-expiring slot
  has `lockH 12`, so it never locks forever. `formatDue` floored modulo. `formatGameDuration` at the 24 h edge.
- inventory: `_need` and greedy `grant` agree for any fragmentation of open stacks. `consume` / `use` drop the oldest
  age. `use`'s refund path re-inserts at the same index. `takePads` only protects with the pads it actually consumed.
- shop-stock: the shelf catch-up rebuild (absence > 68 h) cannot drop a placed upgrade (the longest stay is 30 h).
  `nextStockH`. `take`.
- service.js cart: `short()` vs `checkout`'s earn-then-spend cannot refuse after `short() === 0`. Discard and remove
  restore from the snapshot.
- recovery.js `recoveryCard` cheapest cure set. `fitRoadside` / `fitSpare` free a slot before granting the part that came off.
- fuel.js `fuelMapFor` key covers every param `buildFuelMap` reads (including mepToNm / frictionNm's).
  `fuelDeliveryQuote` stays a cent under each tow.
- rank-timer `rankTimerLayout` / `rankTimerFrame` crossings; run-hud's rank bar latches per job object (a resumed job re-latches).
- gps.js re-bake key (mission identity, plus rev while partial).

## Known (already ticketed)
- known: PERF-56 — MAIN-06 food ageing moved to a 10 Hz tick left the spoil time stale after a skip. Already reverted
  (480eec94). `inventory.tick` is back on every fixed step.
- FEAT-387 (rotten food, in flight tonight) owns the rotten-twin path in `inventory.tick`. Not audited here.
