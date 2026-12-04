---
id: DEC-625
status: standing
decided: 2026-12-03
area: economy
governs: FEAT-358, data/offers.js, offer board, generalStore, gasStation, autoShop
supersedes:
---

# DEC-625: Store, gas station and auto shop: 2 offers each, 12 h lock, auto shop offers live 24 h

**Ruling.** The owner, in chat, 2026-12-03: "Increase max offers at the store, gas station, and auto shop to 2 if it isn't already. Then shorten the lock after completion to 12 hours for their missions. Shorten AutoShop mission offer life from 48 to 24 hours."

**Why.** Not stated. It followed the owner's question whether the new-stock and mission timers could be simpler.

**Replaces.** For these three sources only, it amends the lock rule of 2026-10-07 (a completion or cancel locks the slot for a fresh full expiry): their lock is 12 h. The cap was already 2 at all three. As built, `lockH` applies to a cancel as well as a completion, because the code has one lock length for both; the owner named completion only.

**Source.** Owner's chat messages, 2026-12-03. Branch `land/feat-358-shop-lock-12h`.
