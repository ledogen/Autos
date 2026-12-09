---
id: DEC-662
status: standing
decided: 2026-12-09
area: economy
governs: FEAT-373, src/economy.js, dayTierTable, prices
supersedes:
---

# DEC-662: Every price is 10 % lower

**Ruling.** The owner, chat, 2026-12-09: "I felt like I had just scratched the surface of modding and suddenly ran out of money
and simultaneously had to support myself with maintenance … on day nine they're over 20 bucks a tire though, which starts to
seem kind of extreme. I think the economy is just still a little too stacked against the player. Maybe we should cut all prices
by 10%."

**Why.** Late in a long run, maintenance and upgrades both came due at once, and the money ran out just as modding began.

**Replaces.** Nothing is removed: one price level, 0.9, on the cost curve (economy.js dayTierCurve, which parts, repairs, labor,
fuel, food and tows ride; job pay does not). It stacks with DEC-656 (food × 0.8 × 0.9 = 28 % off, inside the owner's first
"20 to 30 percent"), DEC-657's $2 tire install and DEC-658's rucksack.

**Source.** Chat, 2026-12-09.
