---
id: PERF-59
type: perf
status: open
severity: major
opened: 2026-12-14
source: owner inbox, 2026-12-14 — "There must be more tricks we can use to render further without any added performance cost. Lots of games have extremely far draw distances, we just need to create more LODs and potentially derez terrain generation. Send me a card with options and proposals."
relates: FEAT-188 (ridge silhouettes), FEAT-180, PERF-41, src/terrain.js
---

# PERF-59: render much further at no added cost (options for the owner)

## Next steps
- Lane (research, no build): measure today's view distance and its cost per quality level. Survey how long-draw games do
  it: terrain LOD rings or clipmaps, coarse far heightfields, impostors and billboards for trees and props, merged far
  meshes, horizon cards, fog and atmosphere tricks. Then write one owner card of options, each with its expected cost
  in ms and draw calls and its visual limits.

## Summary
The world ends about 160 m out on Normal (FEAT-188's survey). The owner wants a far horizon without a performance cost.

## Tracker
- [ ] today's view distance and cost measured per quality level
- [ ] the options card answered by the owner
- [ ] the pick built and benched (PERF-40 bench)

## Links
- FEAT-188 (ridge silhouettes, the far-terrain idea), FEAT-180 (fog)

## Log
- 2026-12-14: minted from the owner's inbox note.
- 2026-12-14: options card perf59-far-draw answered: A → C → B → D (DEC-726). A built on land/perf-59-far-draw (CarGame-content): far ring to the haze (Normal 494 m, Ultra 989 m), trees/POIs/roads fade over the last 64 m, +6–7 % GPU on Normal, +2–3 % High/Ultra, −8 % Low, one draw call; boulders, bushes and logs still pop. Waiting on card perf59-far-ring-look (shots page in the card).
- 2026-12-15: owner refined the request (chat): "I'm hoping for better perf, to be able to see further and for better billboards and terrain lods". So the goal is three things, not only distance: a lower frame cost, a further horizon, and better far trees/props (billboards) and terrain LODs. A–D cover the horizon only; billboards and near/mid terrain LOD for perf are not yet options.
- 2026-12-15: card perf59-far-ring-look answered "Not right yet": "Seems like there's a weird terrain stripe out by the ring most visible on the seed 194162654 normal quality setting". Lane: find and fix the stripe on land/perf-59-far-draw, then new shots for the owner.
- 2026-12-15: OWNER BRIEF (chat), the research ask in the owner's words: "when we originally implemented billboards, it was just a means to an end to get the world to look less empty without destroying frame rate. We still only have one version of the billboard and it's a simple 2D. I know there are more advanced techniques where they do, like eight different views and blend them together. … I want to take our simple LOD system that keeps the game playable and is the bare minimum for visual fidelity and turn it into an actual strategic guided LOD system to maximize visual fidelity as well as performance. I'm looking for an investigation on the performance cost of multiple different billboards for different distances: for one terrain ring out at the far reaches versus multiple terrain rings. … maximize view distance … clever modern graphics tricks to make it extremely performant in the browser. If the takeaway ends up being our current system is fine, that's okay. … my main priority right now is getting a bigger view distance on normal and low. I think the fog is fine but it is obvious what it's doing. The game looks a lot more beautiful if you can see distant landscapes instead of just a bunch of teal fog."
- 2026-12-15: measured on the Air after e9bbbf74 (dive § 0): A vs main Low −5 to −10 %, Normal +3.8 %, High ±1 %, Ultra +1 to +3 % (was +6.5 % on Normal before the fix). GPU split: near terrain chunks 28–57 %, cover 6–15 %, props 4–11 %, 3D trees + billboards < ~5 %, far ring 0–5 %. Grass discard: inside the noise (< ~4 %).
- 2026-12-15: A′ part 1 c646b80a (land/perf-59-far-draw): NO_EDGE_DISSOLVE on the cover and litter materials (they end below the band on every tier: Normal 110 vs 120 m, High 150 vs 312, Ultra 190 vs 440; Low has no cover); roadside-cover gate section 6 holds the invariant (extraDeps main.js). 16 gates green, fingerprint identical. Not benched yet.
- 2026-12-17 owner, card perf59-stripe-look: "Looks right: bench and land it"
- 2026-12-17 orchestrator: 4-rep view-cost F vs main (wip/perf-59/view-cost-f4b.log, 0/192 invalid): High +2.5 % near / -5.1 % vista, Normal +3.8/+2.7, Low -5.0/-9.7; High@550 +10/+12 is main's own swing. Reaches stay 450/700/1000 (DEC-733 met). Card perf59-far-forest-look (sheet https://claude.ai/artifact/PgNNezGD1aoFJL1LVnUoKc).
