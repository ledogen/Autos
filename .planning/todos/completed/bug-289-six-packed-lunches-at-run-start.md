---
id: BUG-289
type: bug
status: closed
severity: minor
opened: 2026-12-01
source: owner inbox note, 2026-12-01
relates: src/story.js, src/main.js (tutorial grants), FEAT-147
---
lane: unplaced

# BUG-289: Every story run starts with six packed lunches (the tutorial grants three twice)

## Next steps
Find the tutorial's packed-lunch grant and why it fires twice. The owner's run log shows it: `packedLunch×3 · tutorial`
at day 0 07:00 and again at day 1 07:00 (log copy: wip/run-logs/autos-run-3536081374-2026-12-01T09-30-42-125Z.jsonl).
Most likely the grant runs at the tutorial's start and again when day 1 begins (or when the tutorial hands over to the
run). Grant once; add a gate case that a fresh run through the tutorial holds exactly three. Check the skip-tutorial
path holds three too.

## Summary
Owner: "There's some sort of glitch that makes you end up with six packed lunches at the start of every story run."

## Tracker
- [ ] Root cause named
- [ ] One grant on both paths (tutorial played, tutorial skipped)
- [ ] Gate case

## Decisions
None.

## Open questions
None.

## Log
- 2026-12-01: minted from the owner's inbox note; evidence found in his run log.
- 2026-12-01 — CLOSED. On main c8c33334 (merged c0d1e973): the skip no longer tops up lunches; the smoke checks 0 after skip and exactly 3 at the intro.
