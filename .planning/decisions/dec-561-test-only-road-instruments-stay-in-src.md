---
id: DEC-561
status: standing
decided: 2026-11-30
area: repo
governs: src/road.js, src/corridor-router.js, _v2PairCensus, merge-skip telemetry, diagnostics, src audit
supersedes:
---
# DEC-561: The test-only road instruments stay in the shipped road build

**Ruling.** The 11-30 code audit found instruments that only tests read running inside every road build (`_v2PairCensus`, the merge-skip telemetry, about 200 lines). The owner: "keep the test only instruments - i use them and there is no dev build right now".

**Why.** The owner uses them, and there is no separate dev build to move them to.

**Replaces.** Nothing. It is an exception to DEC-112 for these instruments; DEC-112 stands for everything else.

**Source.** Owner, chat, 2026-11-30.
