---
id: DEC-810
status: standing
decided: 2026-12-21
area: process
governs: process, owed cards, deep dives, tickets, landing, lanes, [DEFAULT], MILESTONES.md, release cuts, alpha
supersedes:
---

# DEC-810: Ship mode until the alpha is public

**Ruling.** Owner, chat 2026-12-21, "go" on the orchestrator's proposal, after: "perfect is the enemy of good … lets put in
what is necessary and get it out there so i can learn from others what it actually needs … im happy to lift guardrails and
unhobble you". Until the alpha is public:

1. **Built and green means done.** A ticket closes when its gates pass, the smoke passes and an autoplay run gets through it.
   The owner's look, drive or listen is no longer a gate; it becomes post-alpha feedback.
2. **Every `[DEFAULT]` is final.** Prices, timings and counts stand as built.
3. **The agent decides everything below the owner-only list.** One line in the ticket's Decisions section: no new decision
   record, no owed card, no deep dive.
4. **The owner-only list:** the game name; anything that goes public (Steam page copy, the trailer's final cut, social
   posts); money and accounts; the alpha go/no-go drive.
   **And a new feature** (amended 2026-12-25): the agent keeps considering and proposing them, and puts one in only on the
   owner's approval. Fixes, and anything the owner asks for himself, are not held.
5. **Cut, don't polish.** Anything a complete run (start, tutorial, work, camp win or death, summary) does not need moves to
   Later; so do minor bugs unless autoplay or a fresh player hits them.
6. **Lanes run in parallel** on separate worktrees and separate subsystems, on Opus; the orchestrator lands them itself when
   green. No hold-for-owner branches.

**Amended 2026-12-25.** Owner, chat, after a night of hand play on the playtest branch: "my playtest last night caught a ton
of little things in new work so maybe we try to slow the roll on adding features", then "Continue considering new features.
Just wait for my approval before you put them from now on." Point 4 carries it. Idle lanes test and review built work.

**Why.** 717 records and 237 open tickets in six months; at least ten alpha tickets were built and open only because they
waited on the owner's look. Closure routed through the owner was the bottleneck, not the build.

**Replaces.** Suspends, without superseding, until the alpha is public: DEC-085 (owner calls are never invented: now only the
owner-only list), DEC-099 (screenshot sheets for world-gen calls), DEC-193 (Sonnet for routine work), DEC-194 (everything goes
through the owner). Doc conflicts are settled by DEC-122 (later wins) and noted in the ticket. They stand again after the
alpha. Kept in force: the physics adapter seam, the headless gates, the CPU caps (DEC-096, DEC-565), push only at the
owner's command (DEC-092), never discard work (DEC-116), the SM-INV invariants.

**Source.** Owner, chat 2026-12-21.
