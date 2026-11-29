---
id: DEC-503
status: superseded
decided: 2026-11-25
area: economy
governs: FEAT-182, data/items.js, data/shop-stock.js, data/offers.js, daypack, duffel, rucksack, framePack, backpacks, roadside find
supersedes: DEC-500
---

# DEC-503: All four packs are on the general store's shelf; roadside finds are post alpha

**Ruling.** The owner, in the note box of the card `feat182-packs-look`, 2026-11-25: "roadside find is post alpha / can we put duffel and frame pack in as rare rolls for the generalstore shelf instead? since this goes against my item setup picks make sure you ratify it there too. / rucksack always on the shelf".

The table of DEC-500 with those changes (the Roadside column waits for a find system, post alpha):

| Pack | Slots | Reach | Price | Rarity | Sold at | Reward ranks | Reward from | Roadside |
|---|---|---|---|---|---|---|---|---|
| Daypack | 2 | 100 m | $15 | Rare | General store, a rare roll | B-A | Larry's house, General store, Residence, Stranded motorist, Farm | rare roadside find |
| Duffel | 6 | 30 m | $20 | Epic | General store, a rare roll | A-S | Larry's house, Firewood yard, Work site, Residence, Farm, Stranded motorist, General store | (not marked) |
| Rucksack | 4 | 80 m | $20 | Rare | General store only, always on the shelf | A-S | Larry's house, General store, Stranded motorist, Work site, Residence, Farm | rare roadside find |
| Frame pack | 6 | 120 m | $35 | Legendary | General store, a rare roll | S only | Larry's house, General store, Residence, Farm, Stranded motorist | rare roadside find |

Mass was not asked; the built values stand.

**Why.** DEC-500 kept the Rucksack a rolled slot and sold the Frame pack nowhere; the owner never saw a bigger pack for sale in a run.

**Replaces.** DEC-500 (same figures, ranks and givers; the shelf rows change). The Rucksack's $20 (DEC-487) stands.

**Source.** `answered/feat182-packs-look.answer.json` in the owner's private tracker repo, 2026-11-26T00:25Z. The owner's words. The table's unchanged cells are DEC-500's, from the item setup page.
