---
id: DEC-601
status: standing
decided: 2026-12-02
area: repo
governs: QUAL-38, src/main.js, main.js split
supersedes:
---

# DEC-601: main.js is split in steps 1 to 7 only, then stop and look

**Ruling.** The owner, on card `qual38-split-depth`, 2026-12-02, chose: "Steps 1 to 7, then stop and look (Recommended)". No note.

**Why.** Steps 1 to 7 are the safe part (main.js 12,575 to 11,771 lines). Step 8 (profiler handles) is risk with no player-visible gain, and the story-run code needs a new shared-flags pattern in the area where bugs are fixed weekly.

**Replaces.** Nothing standing.

**Source.** Owed card `qual38-split-depth`, answered 2026-12-02.
