---
id: FEAT-241
type: feature
status: done
severity: minor
opened: 2026-11-16
source: owner, 2026-11-16 — "We should select the factory blue, green, red, black, sliver, champagne and white color. When the jalopy is rolled, it will get one of these. So you start each new run with a random factory color"
relates: FEAT-204, data/vehicle-models.js, src/model-service.js
---
lane: unplaced

# FEAT-241: Each run's truck gets a random factory colour

## Next steps
Built on land/feat-241-factory-colour (roll + save + gate). Owner: run `tools/chrome-slot.sh node test/feat241-sheet.mjs` (-> wip/feat-241/<id>.png), check the seven names/hexes (names and Ford codes were written from memory, unchecked), and answer the three open questions (built to the least-committal defaults).

## Summary
The starting truck (the jalopy, SM-INV-7) is rolled with one of seven factory colours: blue, green, red, black, silver,
champagne, white. A new run starts with a random one.

## Description
- The seven should be the 1998–2003 Ranger's factory paints, from reference photos or paint-code charts, flattened to the
  art style (ART-STYLE.md: flat, saturated man-made objects).
- The recolourable coat is the material `RangerPaint` (`paint` in data/vehicle-models.js).
- The roll is run-layer randomness: fixed for the run, re-rolled on a new run, reset through the per-run reset path
  (BUG-184).
- Applies to story runs. Free roam, the menu stage and the tutorial: see Open questions.

## Tracker
- [x] Seven factory colours in data, each named (data/factory-paints.js; names/codes unverified)
- [x] A new run rolls one; it holds for the run and survives save and resume (gate factory-paint.mjs)
- [ ] The owner has looked at a sheet of the seven on the truck

## Open questions
- Does the tutorial's truck have a fixed colour (first impression), or is it rolled too?
- Free roam and the menu stage: rolled, or today's red?
- Is the roll from the world seed (same seed, same colour) or independent of it?

## Log
- 2026-12-05 f757ea09/0d572fe0: data/factory-paints.js, roll at story go-live (main.js onRegionLive), `paint` id in the run save, gate factory-paint.mjs, sheet script test/feat241-sheet.mjs. Defaults: free roam/menu/tutorial keep #2f6da4; roll = Math.random, saved (independent of seed); old save / tutorial return rolls on resume. Unverified: the picture (browser job), paint names/codes.

- 2026-12-06: LANDED on main 5dd2198a (merge of land/feat-241-factory-colour). Owner answers: DEC-642 (the seven paints stand), DEC-643 (story only, not from the seed). Main-check green: cdp-smoke 48 steps, pad-e2e ALL OK. Resolution: done.
