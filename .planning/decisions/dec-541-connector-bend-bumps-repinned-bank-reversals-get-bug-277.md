---
id: DEC-541
status: standing
decided: 2026-11-28
area: roads
governs: BUG-275, BUG-277, BUG-258, test/connector-bend-bumps.mjs, bank reversal
supersedes: 
---
# DEC-541: The connector-bend test moves to another junction; bank reversals on plain road get their own ticket

**Ruling.** "all else approved", on the card's item 4: "Bank reversal bump (BUG-275). One watched junction has a 10 cm bump because one leg is an S-bend whose bank swings from -15 to +13 degrees right through the junction. The two-bank fault at junctions is fixed (0 left on 20 seeds). Recommended: point the test at a different junction of the same kind, and open a ticket for bank reversals on plain road."

**Why.** The bump at the old site (3872516096) is the leg's own bank reversal, a different class from the two-bank node the test watches.

**Replaces.** Nothing. The class-1 row moves to 792126976 (435.9, 109.4); the ticket is BUG-277.

**Source.** Owner, card `bug258-three-limits` (answered 2026-11-28 22:55): picked "Something different", note: "3. sure but with a buffer maybe '10m inside the wall' / all else approved".
