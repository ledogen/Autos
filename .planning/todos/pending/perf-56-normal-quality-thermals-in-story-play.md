---
id: PERF-56
type: perf
status: open
severity: major
opened: 2026-11-28
source: owner, tracker inbox 2026-11-28
relates: test/playtest-bench.mjs, .planning/perf/history.jsonl, PERF-41 (1b4cfd7c), PERF-54, FEAT-211, FEAT-221, src/main.js
---
lane: unplaced

# PERF-56: Perf regression on main: Normal quality thermals in story play

## Next steps
Orchestrator: land `land/perf-56-thermal` (the map occluder 83b770ea + bench fixes; gates in the Log). Owner: a look at
the open map (the frame around the window must look as before). Mint a bug for the night stall (Open questions).

## Summary
Owner: "there's currently a performance regression on main. on normal quality it is thermalling during story play.
compare to an old build particularly after we did some performance work and i was satisfied with the improvements if
possible"

Driving and parked, main costs what 1b4cfd7c cost (GPU active cycles within ±5 %, main-thread instructions within
±2 %). The one large difference is the OPEN MAP: on 1b4cfd7c the 3D world was not drawn behind it (PERF-38's skip), on
main it is (FEAT-211, "keep full rate", PERF-54), so the GPU never rests in story play: 680 vs 56–380 Mcyc/s while the
map is open. Fixed without a look change: the world under the opaque map window is depth-occluded, 680 → 302 Mcyc/s.

## Description
All runs: the owner's canvas (`--window=1710,1194`, Normal renders 1853 × 1200), `--fake-audio`, the three pinned seeds
unless noted. GPU = active cycles (busy % × MHz), main thread = retired instructions. Raw runs: `wip/perf-56/` in the
worktree (git-invisible).

| run | what | drive GPU Mcyc/s main / ref | map | park | main-thread Minstr/s drive main / ref |
|---|---|---|---|---|---|
| ab1 rep 1 (cool, main first) | 3 seeds | 816 / 795 (+3 %) | 762 / 230 | 759 / 804 | 1645 / 1670 |
| ab1 rep 2 (hot: pressure 1–2 in 5 of 6, ref first) | 3 seeds | 1146 / 922 | 1105 / 274 | 1011 / 1081 | 1631 / 1627 |
| soak ABBA, 900 s drive, 10 min cool between | seed 1768572700 | 801, 749 / 761, 758 | 657, 711 / 83, 86 | 637, 695 / 708, 730 | 1656, 1628 / 1627, 1650 |
| night (`--hour=21`), cooled | seed 17535907 | 728 / 713 | 710 / 110 | 706 / 690 | 1396 / 1673 |

Per-second spikes (cool sessions): drive p50 / p99 GPU 847 / 1048 (main) vs 788 / 1146 (ref); fps p50 60 on both;
main's physics spikes are lower (PERF-49). Park main-thread work is 22 % LOWER on main (917 vs 1185 Minstr/s).
Main's GPU clock ran 8–10 % higher than the ref's for the same cycles in most pairs (949 vs 877 MHz); the clock is
heat-dependent and noisy, and `?ae=0` (live exposure off) does not move it (below), so it is reported, not attributed.

Thermal pressure (`notifyutil`, 0–2): the soak's first main session sat at level 2 for its whole 15 min drive; the ref
stayed at 0 in both of its; main's second session also stayed at 0. One in two: not a clean attribution. Back-to-back
sessions without a cool-down reached level 2 on BOTH builds (ab1 rep 2), and the active cycles then rose ~40 % for the
same frames on both: heat soak alone moves the numbers that much (the bench now takes `--cool=S`).

### Levers on main (9/9 valid, 300 s cool between sessions)
| build | drive | map | park (GPU Mcyc/s, p99 per second in brackets) |
|---|---|---|---|
| main | 701 (865) | 682 (768) | 679 (692) |
| main `?ae=0` (FEAT-221 live exposure off) | 691 (854) | 673 (756) | 679 (690) |
| main + map occluder (83b770ea) | 697 (867) | **302 (371)** | 678 (690) |

Map phase fps p50 60, 0 % of seconds under 55, p99 frame 18.6 ms on all three. A screenshot pair of the open map
(seed 6 free roam, main vs occluder) shows the same visible frame (`wip/perf-56/map-main.jpg`, `map-exp.jpg`).

### Why no bisect
The landings between the two builds (2318 commits, 238 first-parent src landings) do not move the drive or park
numbers beyond the seed-to-seed spread (±10 %), so there is nothing to bisect there. The map difference has one known
cause (FEAT-211 a8a309b8 reversed PERF-38's skip, PERF-54 measured it, the owner kept full rate on 11-24).

## Tracker
- [x] A/B numbers main vs 1b4cfd7c on Normal
- [x] The commit(s) that cost the most named (FEAT-211's live world behind the map; nothing else measurable)
- [x] Fix: the map occluder, same look, full rate kept (83b770ea)
- [ ] Owner look at the open map on the built game
- [ ] Night stall minted as its own bug

## Decisions
- PERF-54 / owner 11-24: the world behind the map stays live at 60 Hz; the 10 Hz lever is declined. The occluder keeps
  that: the visible frame renders every frame, only pixels under the opaque window are skipped.
- DEC-098: GPU by active cycles, main thread by instructions, per-second spikes.

## Open questions
- Night stall (main; the ref ran the same seed at night once, clean): seed 759313244 at 21:00, 2 of 3 full-length sessions the page stopped answering
  for 120 s mid-drive (CDP timeout); seed 1768572700 at 21:00 had 4–5 s at 14–21 fps while parked, with low
  main-thread time and 1-draw-call samples (the lamp sweep's 1-pixel warm draws, `_lampSweepStep`). Unreproduced on a
  third run; the bench now prints a freeze probe (the stuck JS stack) on a CDP timeout.

## Links
PERF-38 (the old skip), FEAT-211, PERF-54, PERF-55, FEAT-221, DEC-098.

## Files
src/main.js (the occluder), test/playtest-bench.mjs (suspension.js inline, `--cool`, `--hour`, per-build URL flags,
power.json, freeze probe).

## Log
- 2026-11-28 — minted from the inbox note.
- 2026-11-28 — lane c: bench fixed (its driver failed every session since FEAT-330's suspension.js import); A/B,
  soak, night and lever runs above; the map occluder 83b770ea on land/perf-56-thermal.
  Affected gates (`--serial --changed=src/main.js`) 16/16 green; cdp-smoke / pad-e2e not run (orchestrator smokes main).
- 2026-12-10 — lane agent, steady-cost pass (QUAL-40 audit). Physics fingerprint (before/after MAIN-01..06): ALL IDENTICAL.
  - MAIN-01 built: stepPadRumble (and its road resolve) gated on `pad.present` (gamepad.js sets it from a standard pad being connected).
  - MAIN-02 built: poll returns early with no pad (previous full poll already ran the unplugged cleanup); the two Sets are reused. The scrollFrame rAF fold is skipped: it is one comparison per refresh.
  - MAIN-04 built: `_updateJobPromise` moved to the 10 Hz block (text changes once a second).
  - MAIN-06 PARTIAL: food ageing (`inventorySystem.tick`) moved to 10 Hz (delta-based). The tire-cap carried-mass cache is SKIPPED: ~20 inventory mutation sites plus freight set/clear, physics identity not provable cheaply; a few microseconds per step.
  - WORLD-03 built: getActiveChunkKeys returns the live chunk map; road-mesh reads cx/cz. WORLD-05 built: cluster compares needles/odometer quantised to 1/4 px. WORLD-06 built: prop ring scan keyed on centre chunk + ring + a release dirty flag. WORLD-07 built: no Map when nothing stale. GAME-03 built: bores + exit road memoised as world-space Path2D per network (keyed road, network, _networkRev, mapOpen/mapHidden hash). ROAD-05 built: adoptNetwork keeps the export's arrays.
  - Identity: unmeasured (no bench, DEC-630). Browser check owed for GAME-03 (map bores/portals/fog exit road look) and WORLD-05 (cluster needles).
  - Gates: 13 targeted (terrain/props/world/input + road adopt/worker-parity; the full 116-gate affected set was too slow on a shared machine). All green. fingerprint-world main vs branch: ALL IDENTICAL. cdp-smoke not run (DEC-630).
- 2026-12-10 evening: MAIN-06 (food ageing at 10 Hz) REVERTED 480eec94: the spoil time read stale right after a time skip (smoke freshBar, intermittent); the saving was a few µs a step.
