---
id: DEC-930
status: standing
decided: 2026-12-24
area: process
governs: process, testing, gates, test/run-all.mjs, test/cdp-smoke.mjs, test/pad-e2e.mjs, tools/pc-test.sh, the Windows PC, lanes, landing, DEC-761, DEC-810, DEC-834
supersedes:
---

# DEC-930: Test less; clean up later what a skipped test would have caught

**Ruling.** Owner, chat 2026-12-24, on learning that the PC ran a 45 minute smoke and pad test on every new bundle before a playtest: "Holy crap, that seems like a really dumb rule. Let's get rid of that. In general, I feel like we're being absolutely slaughtered by CPU use in terms of development speed. I would rather not test wherever possible. I think if we end up having to spend a couple more tokens to clean up a mess that not testing didn't catch until we test it later, that is totally a price I'm happy to pay for faster development time on the CPUs that we have."

**Why.** Two machines are shared by every lane, the playtests and the owner's own play. Test time, not build time, was setting the pace.

**Replaces.** The PC's standing instruction "smoke and pad once on every new bundle before the next playtest" (the owner's, given in the PC session's window; that session takes his word only there). No record is superseded.

**Source.** Owner's words above. How the orchestrator applies them is the agent's reading, not the owner's wording:
- A lane runs the gates that cover the lines it changed, seconds to a few minutes, and nothing else. No full suite, no browser smoke, no pad test per lane or per merge.
- A merge into a work branch is checked by a build and nothing more unless it touches the same code as another open merge.
- The full suite, the smoke and the pad test run once per landing on main, on the sum, not per tip.
- On the PC a new bundle goes straight to the playtest or the measurement it was sent for; a playtest that breaks is the test.
- Measurements the owner asked for (frame runs, A/Bs) are the work, not tests, and are not cut by this.
- A check that takes under a minute is still run; the ruling is about CPU hours, not about care.
