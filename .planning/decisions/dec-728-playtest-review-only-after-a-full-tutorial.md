---
id: DEC-728
status: standing
decided: 2026-12-15
area: process
governs: FEAT-400, FEAT-393, test/autoplay.mjs, the autoplay loop, the playtest review, .claude/skills/playtest-review
supersedes: DEC-727
---

# DEC-728: The blind playtest review runs only once the bot clears the tutorial; game findings go on one card

**Ruling.** Owner, chat 2026-12-15, "Do #1" on the orchestrator's proposal: "Pause the reviews until the bot clears the tutorial
end to end. Use the PC's report to find the bot's stalls in the meantime. Then run one full review: its findings would be about
the game, not the bot." And on #3 ("you read the GAME list and decide what becomes work"): "I'd like a card for #3 so I can
access it via mobile over time."

So:
- An autoplay session whose tutorial did not reach its end on its own (a skip, M held) is NOT reviewed. The operator's live
  report finds the bot's stall, and a harness fix follows from it.
- The first session that clears the tutorial end to end gets the full review (four readers + synthesis).
- GAME and BOTH findings collect on ONE owed card (a deep dive, one question per finding), which the owner answers over time.
  They are not filed as separate cards or tickets until the owner says which become work.

**Why.** Over 13 runs the readers mostly quit where the bot got stuck, so each review (~3 M input-equivalent tokens) mostly
re-reported a harness stall that the PC's report already named; the game findings piled up unread on the pages.

**Replaces.** DEC-727 (every autoplay session closes with a review).

**Source.** Owner chat, 2026-12-15, after asking where the usage went. Agent's wording of #1, approved by "Do #1"; #3 in the owner's words.
