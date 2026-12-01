---
id: PERF-57
type: perf
status: open
severity: minor
opened: 2026-11-30
source: main-code audit 2026-11-30, owner: "bench the suspected wasted work"
relates: DEC-232, src/engine-audio.js, src/tire-audio.js, src/physics.js, src/main.js, src/rank-timer.js, test/playtest-bench.mjs
---
lane: engine & world

# PERF-57: Bench the audit's suspected wasted work

## Next steps
Owner: one call per suspect. Audio is the only measured win: −1.1 % of main-thread work driving, −1.7 % parked. Land it or not. Physics allocations and the HUD: recommend no fix. The suspect 2 bench was stopped at hand-off: the machine stopped being quiet (FEAT-342 lane), so the session is void. It is OWED on a quiet machine: from `../CarGame-perf57-base`, run `node test/playtest-bench.mjs --b=../CarGame-perf57-2 --reps=2 --seeds=1 --fake-audio --out=perf-runs/p57-alloc`, then fill the row below.

## Summary
Three suspects, all from reading only: (1) about 100 audio parameter writes per frame, mostly repeats; (2) 250 to 350 throwaway objects per physics step; (3) HUD work redone every frame (rank timer styles, job-promise rows, the offer card rebuilt 10 times a second while parked; note FEAT-342's branch rewrites the rank timer).

## Description
Method: a cheap pass first. In headless Chrome with `--disable-audio-output`, count AudioParam calls and DOM mutations per frame, and read a sampled CPU profile (inclusive ms/s per update function, taken without the counters). For physics, a node harness on fingerprint-physics' drive measures heap bytes, µs and GC per step. Then the bench: `playtest-bench --b=<trial> --reps=2 --seeds=1 --fake-audio`, A-B-A-B on seed 1768572700. Each session is valid at 3.5–3.75 km and 363–405 chunks; no sleep during it.
`--fake-audio` does NOT hide suspect 1. The fake sink pulls samples at 1.0 s/s and the context runs, so every setTargetAtTime is made on the main thread as with speakers. It cannot show the audio RENDER thread, which is not in `mainMi`, and the patch does not change it.

### Suspect 1: audio, trial `perf/57-audio` @ 72e742fc (helper `setT` skips a repeat target + time constant; behaviour-identical)
| | base d6e49dd7 | trial | |
|---|---|---|---|
| AudioParam calls / frame, rolling | 103 (56–63 repeats) | 39–45 | counted |
| same, at rest | 101 (90–95 repeats) | 2.2 | counted |
| one call | 0.245 µs | | micro-benchmark in page, labelled |
| audio updates, inclusive | 2.6–3.6 ms/s | 2.0–3.0 ms/s | profile |
| drive mainMi | 1759 ± 1 | 1739 ± 5 | **−20, outside noise** |
| park mainMi | 935 ± 2 | 919 ± 4 | **−16, outside noise** |
| map mainMi | 1078 ± 2 | 1074 ± 15 | noise |
| drive physMi p99 | 975 ± 33 | 996 ± 132 | noise |
| fps per-s p50 / p99 frame / worst | 60 / 17.7 / 39, 184 | 60 / 17.7 / 39, 39 | the 184 is one A rep's single spike |

Verdict: **worth landing, small** (measurable, unlike DEC-232's lever 2). Fix: the helper in engine-audio.js + call sites in the engine/tire/wind/ambient modules. Risk is low. The cache is only valid while every write goes through `setT`; today the only other writes are at construction. A future setValueAtTime on such a param must clear it. Check by ear + cdp-smoke.
Not in the trial, and not identical: skipping SILENT voices' playbackRate would save about 30 more writes a frame. A voice fading back in would then glide 50 ms from a stale pitch.

### Suspect 2: physics allocations, trial `perf/57-alloc` @ 819d077f (scratch for qcPlus's query args; `out` for _rotateVector/mountLocal in getWheelPosition)
fingerprint-physics base vs trial: **ALL IDENTICAL**.
| | base | trial |
|---|---|---|
| heap allocated / step (node) | 151.5–152.2 KB | 144.3–144.7 KB (−5 %, ≈ 190 objects) |
| µs / step, 3 interleaved runs | 63.2–64.1 | 64.1–64.7 (no change) |
| GC / step for ALL physics garbage | 0.71–0.82 µs | same (≈ 0.05 ms/s) |
| bench drive mainMi / physMi p99 | OWED (the session was void, stopped when the machine stopped being quiet) | |

47 % of the step's bytes (68 KB) are attributed to `stepSuspensionSubsteps` itself, which makes no object literals. That is most likely number boxing: doubles stored as small heap objects in mid-tier (Maglev) code. The function never reached the top tier (TurboFan) in node. The audit's named sites are about 24 % of the bytes.
Verdict (pending the bench): **not worth it** unless the bench shows a drop outside noise. Fix touches physics.js, suspension.js and physics-engine.js. Risk: fingerprint-physics plus the debris gates.

### Suspect 3: HUD, read and profiled on `land/feat-342-roamer-ui` @ 7c7c9c1f
The audit's churn is already gone there. Job promise: innerHTML only on a label change, and the text is change-checked (0.03–0.08 ms/s). Rank timer: the transform is change-checked, and one same-value `style.display` write a frame is left (0.03–0.05 ms/s). Offer card: `_setHtml` writes only on change, but the string is still rebuilt at 10 Hz, **1.3 ms/s while the card is up** and 0.6 ms/s on a job.
The bench cannot see it: no phase holds an offer or a job. There is no trial branch, because nothing over 0.1 ms/s is a change check.
Verdict: **not worth it.** A real fix would key the offer branch of `_renderMissionUI` on offer id, clock minute, pay tier and haul pick. Risk: a stale card.

## Tracker
- [x] A number for each suspect, or "not measurable"
- [x] A recommendation per suspect for the owner

## Log
- 2026-11-30 — minted by the orchestrator.
- 2026-11-30 — p57: trials perf/57-audio 72e742fc (bench −20/−16 Minstr/s drive/park, outside noise) and perf/57-alloc 819d077f (fingerprint identical, heap −5 %, no node time change; bench owed: void, stopped when the machine stopped being quiet). HUD on feat-342: churn already gone. Not measured: audio render thread, in-browser GC.
- 2026-11-30 — owner: 'Land the audio fix'. Suspects 2 and 3 dropped.
