---
id: ASSET-96
type: asset
status: done
severity: minor
opened: 2026-12-10
source: owner, owed card feat387-thumb (2026-12-11 06:50 UTC)
relates: FEAT-387, DEC-680
---

# ASSET-96: Rotten food — a small round garbage bag tied at the top

Role: **item** (an inventory item model; its Items-tab thumbnail is rendered from it, like the other `item-*.glb`).

## Next steps
- Owner look: art board `.planning/dives/ASSET-96-rotten-bag.html`.
- Wiring, once FEAT-387 (land/feat-387-rotten-food) is on main: drop `thumb: 'groceries'` from `ITEMS.rottenFood`
  (data/items.js) so it uses its own `rottenFood.png` and ground model; add `rottenFood: { url: 'assets/models/item-rotten-food.glb',
  collision: { shape: 'hull-from-mesh', size: [0.25, 0.27, 0.24] } },   // 486 tris` to the FEAT-143 item block of data/prop-models.js.

## Summary
Owner: "model a "rotten food" item its just a small round garbage bag tied at the top."

## Description
| | |
|---|---|
| File | assets/models/item-rotten-food.glb |
| Size | about a grocery-bag of rubbish: ~0.25 m across, ~0.3 m tall with the knot |
| Tri budget | ~300–600 (a small item; match the other item-*.glb) |
| Origin / forward | base-seated, centred; −Z forward (convention) |
| Style | ART-STYLE.md: flat colour, faceted, no textures; a dark bin-bag black/green, the gathered neck and a two-ear knot as geometry |

## Tracker
- [x] .glb ships (assets/models/item-rotten-food.glb)
- [x] thumbnail rendered from the same builder (assets/items/rottenFood.png)
- [ ] rottenFood (data/items.js, FEAT-387's branch) points at it

## Decisions
- DEC-680

## Open questions

## Links
- FEAT-387

## Files
- assets/models/item-rotten-food.glb
- assets/items/rottenFood.png
- assets/models/src/items.py (`build_rottenFood`, the generator of every item-*.glb and thumbnail; no .blend, as for every item)

## Log
- 2026-12-10: minted from the owner's card.
- 2026-12-10: built in items.py, headless Blender. 486 tris, 1 material (BinBag), 0.254 x 0.243 x 0.272 m (H), base-seated.
  3 passes: ears from thin horns to wide floppy lobes, a lumpy knot not a hex nut, uneven pleats + sag. Load check
  (node GLTFLoader.parse) PASS, windings 296/296 rays front-face; gates dist-assets + model-palette green.

## Resolution
2026-12-11: the .glb shipped 23d973d3; wired into data/items.js + data/prop-models.js c7230669.
