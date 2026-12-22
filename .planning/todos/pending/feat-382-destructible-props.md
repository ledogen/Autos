---
id: FEAT-382
type: feature
status: open
severity: minor
opened: 2026-12-09
source: owner, 2026-12-09 — "Add a post-alpha feature for destructible props. Signs, the crate, and mailboxes are prime candidates. We should take the simple approach first and prefab a couple different post-collision fragments. When a prop is struck with sufficient force to break it, maybe that's a single-frame delta-V or G-value acceleration over a couple frames. We swap the prop out for its fragments so that it seems like it breaks on contact. I literally pulled that method out of my ass. If there's something that games do typically that is smarter, we do that instead."
relates: BUG-317, BUG-108, DEC-671, FEAT-120, ASSET-22, ASSET-31, asset-crate, src/debris.js, src/physics-engine.js, data/prop-models.js
---
lane: unplaced

# FEAT-382: Destructible props (signs, the crate, mailboxes): break into prefab pieces on a hard hit

## Next steps
Post alpha (owner, 2026-12-09). Nothing to do until the release cut reaches it; then a lane designs the break trigger and one prop
end to end (the crate), and the owner looks at it before signs and mailboxes follow.

## Summary
A prop struck hard enough breaks: it is swapped, inside the same physics step, for a few hand-made pieces that carry its motion on.
Signs, the crate and mailboxes first. This is the standard game method, "pre-fractured" destruction, so the owner's approach stands;
the one refinement is the trigger (below).

## Description
### The method: pre-fractured swap (what games do)
Most games break props exactly as the owner described. The intact model has authored broken pieces, and a break event swaps
one for the other. Unreal's Chaos (geometry collections), Havok Destruction and most racing games' signs and fences work this way.
The alternative is cutting the mesh at runtime (Voronoi fracture: random cells split at the hit point). It costs more, and its
cuts look random, which fights ART-STYLE.md's faceted, art-directed look. So: authored pieces, two or three variants per prop.

### The trigger: the hit's impulse, not the prop's Δv or g
Break when the contact impulse the prop takes in one step passes its break threshold [N·s] (impulse = force × time, what breaks a
board). The adapter already reports it: `contactImpulseOn(body, …)` / `maxContactImpulse`. That beats the prop's Δv or g:
- A PINNED prop barely changes speed while taking a huge impulse. BUG-317's crate at the wheel line, pressed into the road, took
  3551 N·s from the ground in one step while moving 0.4 m/s. A Δv trigger would leave it whole; an impulse trigger breaks it,
  which is what a real wooden crate does.
- For a free prop, impulse and Δv are the same thing (J = m·Δv), so nothing is lost.
- Optional, later: accumulated damage (several medium hits add up), if one threshold feels wrong in play.

### Doing it without a hitch (Newton kept)
- Swap in the step the threshold is crossed. Each piece spawns at its place in the intact prop's pose, with the intact body's
  velocity at that point (v + ω × r) and its spin. The pieces' masses sum to the prop's mass.
- A breaking prop resists only up to its strength: the truck should lose LESS than on an unbroken hit. The honest version caps
  the impulse the prop passes on at its break threshold. That needs the engine's contact solve to know the cap, so the first
  version just swaps after the step (the truck takes that one step's full hit) and says so. Measure the difference with
  test/strike-hitch.mjs's harness.
- Pieces sleep, then fade and despawn; a cap on live pieces keeps the physics cost bounded (PERF: GROUP_DEBRIS bodies).

### Per prop (first guesses; the owner sets the look)
- **Road sign** (ASSET-31, 13–18 kg, a 4×4 timber post): the post snaps near the base. Pieces: the stump (stays), the post, the blank.
- **Crate** (asset-crate, the fragile-cargo crate, 18 kg): 4–6 boards.
- **Mailbox** (ASSET-22): the post snaps, the box pops off. Pieces: stump, post, box, maybe the door.
Pieces live in the prop's own .glb as separate named objects (e.g. `frag_*`), per ASSETS.md; the loader keeps them out of the
intact prop.

### Ties
- Sound: a crack or splinter per material (FEAT-120's library).
- Damage: the truck's damage model already reads the contact impulses; a breaking hit should read no worse than today's.
- Cold generation: a broken prop is world state; it comes back whole when its chunk is rebuilt (no worldgen data in saves). Owner
  question below.

## Tracker
- [ ] Break trigger in the adapter seam: per-prop threshold [N·s], swap in the same step, pieces inherit v + ω × r
- [ ] Crate end to end: 2–3 piece variants modelled, swap, fade/despawn, cap; the owner looks
- [ ] Road signs and mailboxes
- [ ] Sounds (FEAT-120)
- [ ] A headless gate: a strike above the threshold breaks, one below does not; the truck's loss is no worse than unbroken

## Decisions
- 2026-12-09, owner: post alpha. Pre-fractured prefab pieces, swapped on a hard enough hit ("If there's something that games do
  typically that is smarter, we do that instead": the standard IS the prefab swap; the trigger is the hit's impulse).

## Open questions
- Does a broken prop come back when its area is rebuilt (cold generation), or stay broken for the run (that is world state in the save)?
- Which other props break: lawn furniture, barrels, fences?

## Files
`src/physics-engine.js` · `src/debris.js` · `data/prop-models.js` · `assets/models/*.glb` · `test/strike-hitch.mjs`

## Log
- 2026-12-09: minted from the owner's chat request (orchestrator).
- 2026-12-21 — cut to Later under ship mode (DEC-810 rule 5): post-alpha polish.
