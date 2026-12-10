---
id: FEAT-121
type: feature
status: open
severity: minor
opened: 2026-10-16
source: owner, 2026-10-16 — "I'd like to be able to see every item that we intend to add… filter by
  items that require building custom effects… at a glance what all I have to build."
relates: FEAT-122 (inventory), FEAT-104 (storefronts), FEAT-66 (camp gear render), FEAT-115 (bed
  upgrades), FEAT-116 (cargo protection), FEAT-112 (load-rating parts), FEAT-67 (reward grants)
---

# FEAT-121: Item tracker — every item we intend to add, and what each one costs to build

**This ticket is the item tracker's data.** `npm run dash` → **Items** reads it live: each `##` below
is a category, each `###` is one item, and the line under the heading is
`status: … · design: … · build: … · needs: … · where: …`. Keep that shape when editing.

**`items.md` is the design catalog and still wins on what an item *is*.** This ticket is the build
burn-down: what each item needs before it is in the game. Add a row here when an item lands in
items.md; cut it here (`status: cut`) when items.md strikes it.

## How to read

- **status** — build state: `todo` · `wip` · `shipped` · `cut`.
- **design** — items.md's status: `ratified` · `proposed` · `idea` · `implied` (a ratified mechanic
  needs it, nobody specified it) · `blocked` (waits on a system that doesn't exist) · `kit` (starting
  kit, already decided).
- **build** — what has to be made, beyond the inventory row and a 2D icon every item gets:
  - `effect` — **new gameplay code**: the thing the item does does not exist yet.
  - `param` — swaps a value the physics already reads (`data/ranger.js`, bed friction). No new code
    beyond the swap.
  - `gate` — the effect already ships; owning the item turns it on.
  - `model` — a `.glb`, because the item is visible (camp pad, bed, bolted on the truck).
- **needs** — a system that must exist first. `hunger` (items.md §1d), `quick slots` (§1c — keys
  1–4), `spoilage` (§1b), `timed effects` (§1a), `fishing` (FEAT-37), `hazards` (FEAT-26/27), `surfaces` (FEAT-38 per-surface μ), `cuts` (FEAT-52), `spirits` (spirits-and-pacts.md), `bed parts`
  (FEAT-115), `cargo protection` (FEAT-116), `load verdicts` (FEAT-112), `camp render` (FEAT-66).
  **Every item needs the inventory (FEAT-122), so it is not listed.**
- **where** — how the player gets it. Storefronts use the POI type id from `src/poi.js`:
  `generalStore` · `gasStation` · `autoShop` · `foodVendor` · `tackleShop`. Otherwise `reward` (an
  offer's bonus item, `data/offers.js` REWARDS), `found`, `kit` (starting kit), `spirit`, `caught`,
  `mission`. **Filter by a storefront to see its stock list** (FEAT-104).

**Not items, so not here:** fuel at the pump and repairs at the auto shop are storefront *services*
(FEAT-104); brands and durability tiers (items.md §3d) are a modifier on every part, not a row of
their own; cargo is `cargo.md`; story keys are knowledge; the campfire spawns to mark camp (only the
cooking kit modifies it).

## Food & drink

### Coffee
status: shipped · design: ratified · build: effect · needs: quick slots · where: foodVendor, generalStore, gasStation, reward
Audit 2026-11-16: sold at the food vendor, general store and gas station (data/shop-stock.js); the "sold nowhere" line above is stale.
In the inventory with its thumbnail; auto-binds to a quick key and drinks on the press (FEAT-122). Sold nowhere yet: reward only until FEAT-104.
Energy now, sleepy earlier tomorrow — a loan against tomorrow. The energy clock ships (`src/day.js`),
so the effect is a debt term on it. Already a REWARDS id (`coffee`), grant stubbed.
**Ruled 2026-10-20:** +5 h / −2 h (`src/day.js`, was −3), $3, reward from the food vendor and gas
station (C–B), never found.

### Energy drink
status: shipped · design: ratified · build: effect · needs: quick slots · where: gasStation, generalStore, reward
Audit 2026-11-16: on the general store and gas station shelves (data/shop-stock.js); the "no shelf" line above is stale.
**Ruled 2026-10-20:** +5 h now, a crash of −2.5 h four hours later. $4. Reward from the gas station
and general store (C–B), never found.
Coffee's short, steep twin: a bigger hit and the crash comes the same day. Must carry a debt or it is
free alertness (fish's job).
**In the game 2026-10-23** (`energyDrink`, 0.5 kg, `use: 'energy'`): +5 h now, the −2.5 h crash lands 4 h later (day.js `drinkEnergy`; a sleep first sleeps it off [DEFAULT]); a C–B reward from the gas station and general store. Not sold yet (no general-store shelf).

### Chili dog
status: shipped · design: ratified · build: effect · needs: hunger · where: foodVendor, reward
Audit 2026-11-16: item, eat, $5 vendor shelf and B–A reward ship. **Spoils in 16 h (FEAT-230 slice 2, `freshH`).**
Already a REWARDS id (`chiliDog`, kind food). A meal: resets the hunger clock.
**Ruled 2026-10-20:** a plain meal that holds hunger 10 h. $5. Food vendor only (B–A), never found.
Spoils in 16 h (2026-10-21). Flavor: "Kinda gross" (owner, 2026-10-22) — the in-game desc since 2026-10-24.

### Dinner meal
status: shipped · design: ratified · build: effect · needs: hunger · where: foodVendor, reward
Renamed from diner meal (owner, 2026-10-21). One generic sit-down meal, a menu item at the food
vendor: holds hunger 8 h, 30 min to eat, $5–10, eat-in only, never found. Flavor: "A hearty meal.
Dine in only" (owner, 2026-10-22). **As a reward it is a dinner invitation** (owner, 2026-10-22): a C–B
reward from residences, the food vendor and farms — the customer asks you to join them for dinner;
optional, 30 min, and you are fully fed. **Built 2026-10-23** (`dinnerMeal`, `dineIn: true` in REWARDS): any
job those givers post, as with every reward (owner); the result card asks "stay for dinner (30 min)" or
"decline" (owner, 2026-10-23). Being fed waits on hunger.

### Burger
status: shipped · design: ratified · build: effect · needs: hunger · where: foodVendor, reward
Audit 2026-12-09: built, shelf and reward ship (data/items.js, data/shop-stock.js, data/offers.js; FEAT-232/FEAT-230).
Audit 2026-11-16: FEAT-232 built the item, $5 vendor shelf and C–B reward. **Spoils in 16 h and chills in a cooler (FEAT-230 slice 2, DEC-338).** The row says C–B; the proposal list said B–A, the row built.
The standard meal, its own item (owner, 2026-10-21): holds hunger ~8 h, so two cover a waking day.
Spoils in 16 h; $5; a C–B reward from the food vendor; never found (2026-10-21). Flavor: "The
classic" (owner, 2026-10-22).

### Packed lunch
status: shipped · design: ratified · build: effect · needs: hunger · where: reward
Audit 2026-12-09: built, reward ships (FEAT-232, FEAT-230).
Audit 2026-11-16: FEAT-232 built the B–A reward row (residence, farm, vendor, worth $6). **Fresh 24 h built and chilled in a cooler (FEAT-230 slice 2, DEC-338).**
Never sold (owner, 2026-10-21): a bonus item from residences, farms and the food vendor (B–A), worth
$6. Holds hunger 8 h; fresh 24 h. Never found. Flavor: "Homemade!" (owner, 2026-10-22).

### Groceries
status: shipped · design: ratified · build: effect · needs: camp render · where: generalStore, farm, reward
Audit 2026-12-09: built end to end (FEAT-230 slice 3); the open timing line is an owner call, not a build gap.
Audit 2026-11-17: re-checked on main (items batch 2): landed; only "evening or morning" and the cooked-meal fresh time stay open (owner).
**In the game 2026-11-16 (FEAT-230 slice 3, `land/feat-230-groceries`):** `groceries` + `groceriesCooked` (hold 10 h, no kit +20 %); the camp card's "cook groceries · 30 min" shows only with the cooking kit deployed; $5 at the general store and the farm; a B–A reward from both. [DEFAULT] mass 2 kg, one bag a slot, reward weight 4. The bag keeps 24 h and chills ×1/6 (slice 2, DEC-338); the cooked meal has no fresh time ruled, so it keeps (DEC-338's reading). Not built: "evening or morning".
A delayed meal (owner, 2026-10-20): bought, carried, cooked into a meal at camp — only with the
cooking kit. Still on the spoilage clock. Ruled 2026-10-21: one meal a bag, holds 10 h, +30 min to cook,
evening or morning; fresh 24 h, and the cooler slows them (×1/6); no kit bonus on top. $5 at the general
store and farms (a farm sells for the first time); a farm and general-store reward (B–A); never found.
Flavor: "Fresh and goes together easy" (owner, 2026-10-22).

### Potato
status: shipped · design: ratified · build: effect · needs: none · where: generalStore, reward
**In the game 2026-11-16 (FEAT-230 slice 1):** `potato` (raw, no `use`, its desc says why) and `potatoCooked` (`use: 'eat'`, hold 4 h), 5 to a slot (`stack`); the camp card's "cook a potato · 30 min" button turns one raw into one cooked; general-store line at a $2 [DEFAULT]; a farm reward at C–B (category `produce`). The cooked one keeps 24 h (slice 2, `freshH`) and chills in a cooler like every food with a fresh time (DEC-338's reading); raw never spoils. The kit's bonus applies (DEC-310, +20 %).
New (owner, 2026-10-21). Inedible raw; cooked on the campfire — the only food you buy that needs no
cooking kit — it is a decent meal. Sold at the general store; a farm reward. **Ruled 2026-10-22:**
holds hunger 4 h; +30 min to cook; raw never spoils, cooked keeps 24 h; the cooking kit's food bonus
applies; stacks 5. Under $5; C–B; never found. Fish cooks on the campfire too. Flavor: "Potato".

### Bag of peanuts
status: shipped · design: ratified · build: effect · needs: hunger · where: gasStation, reward, found
Audit 2026-12-09: only the roadside find is missing; find is post alpha (DEC-504) and this table counts a find-only gap as shipped.
Audit 2026-11-16: FEAT-232 built the item, shelf, C–B reward and stack cap. Missing: the roadside find (the find system does not exist).
A gas-station snack (split from one row, owner 2026-10-21). Holds hunger 3 h, stacks 3. Under $5;
a C–B reward from the gas station and general store; less rare as a find than the others; found roadside near gas stations, rarely. All food can be
eaten while driving. Flavor: "Mmm, salty" (owner, 2026-10-22).

### Gummy worms
status: shipped · design: ratified · build: effect · needs: hunger · where: gasStation, reward, found
Audit 2026-12-09: only the roadside find is missing; find is post alpha (DEC-504).
Audit 2026-11-16: FEAT-232 built the item, shelf, C–B reward and stack cap. Missing: the roadside find (the find system does not exist).
A gas-station snack (split from one row, owner 2026-10-21). Holds hunger 2 h, stacks 5. Under $5;
a C–B reward from the gas station and general store; found roadside near gas stations, rarely. All food can be
eaten while driving. Flavor: "Only a couple blue ones" (owner, 2026-10-22).

### Spicy chips
status: shipped · design: ratified · build: effect · needs: hunger · where: gasStation, reward, found
Audit 2026-12-09: only the roadside find is missing; find is post alpha (DEC-504).
Audit 2026-11-16: FEAT-232 built the item, shelf, C–B reward and stack cap. Missing: the roadside find (the find system does not exist).
A gas-station snack (split from one row, owner 2026-10-21). Holds hunger 3 h, stacks 3. Under $5;
a C–B reward from the gas station; found roadside near gas stations, rarely. All food can be
eaten while driving. Flavor: "Almost too hot" (owner, 2026-10-22).

### Candy bar
status: shipped · design: ratified · build: effect · needs: hunger · where: gasStation, reward, found
Audit 2026-12-09: only the roadside find is missing; find is post alpha (DEC-504).
Audit 2026-11-16: FEAT-232 built the item, shelf, C–B reward and stack cap. Missing: the roadside find (the find system does not exist).
A gas-station snack (split from one row, owner 2026-10-21). Holds hunger 3 h, stacks 4. Under $5;
a C–B reward from the gas station; found roadside near gas stations, rarely. All food can be
eaten while driving. Flavor: "A bit melty" (owner, 2026-10-22).

### Salmon
status: todo · design: proposed · build: effect, model · needs: fishing, spoilage · where: caught
**Scope: post alpha** (owner 2026-11-25, DEC-504). (needs fishing)
A fish species (owner, 2026-10-21 — fish split into four). Alertness that is not repaid; ~6 h fresh
uncooled, ~36 h in the cooler. Species carry different effects — which, is open.

### Rainbow trout
status: todo · design: proposed · build: effect, model · needs: fishing, spoilage · where: caught
**Scope: post alpha** (owner 2026-11-25, DEC-504). (needs fishing)
A fish species (owner, 2026-10-21 — fish split into four). Alertness that is not repaid; ~6 h fresh
uncooled, ~36 h in the cooler. Species carry different effects — which, is open.

### Brown trout
status: todo · design: proposed · build: effect, model · needs: fishing, spoilage · where: caught
**Scope: post alpha** (owner 2026-11-25, DEC-504). (needs fishing)
A fish species (owner, 2026-10-21 — fish split into four). Alertness that is not repaid; ~6 h fresh
uncooled, ~36 h in the cooler. Species carry different effects — which, is open.

### Catfish
status: todo · design: proposed · build: effect, model · needs: fishing, spoilage · where: caught
**Scope: post alpha** (owner 2026-11-25, DEC-504). (needs fishing)
A fish species (owner, 2026-10-21 — fish split into four). Alertness that is not repaid; ~6 h fresh
uncooled, ~36 h in the cooler. Species carry different effects — which, is open.

## Consumables

### Mounted tire
status: shipped · design: ratified · build: effect · where: autoShop, reward, found
Renamed from *Spare tire* (owner, 2026-10-23); the id stays `spareTire`.
Fitting it is a 2 h timeskip that clears the flat (owner, 2026-10-22 — supersedes 90 min, 2026-10-20);
the compressor takes 30 min off and the quick-jack 1 h, and they stack. Real mass all the time: **21 kg**, the 12 kg tire + 9 kg wheel (owner, 2026-10-23, reversing 10-22's 18 kg). Already a REWARDS id
(`spareTire`). Flats ship (`flat[]`, FEAT-94). **Ruled 2026-10-21:** self-contained (factory jack always
aboard), full-size only; worn (50–80%) and new variants in different pools; auto shop;
reward from the auto shop and stranded motorist (A–S); rare roadside find. **Priced as its parts** (owner,
2026-10-23): on the shelf, the tire's price × its condition + a new wheel + the $2 bead job, so new is $25;
sold back, half the tire's value plus half the wheel's, each at its own condition. The fit (`use: 'spare'`) is
built on feature/parts, not merged. **An ordinary inventory part, one slot** (owner, 2026-10-21: parts go
in the inventory, never the bed). The swapped-off pair goes into the slot the spare left, as a flat
spare (tire id + both wears); a plug kit or the shop restores it; the shop can swap any mounted pair per
corner (a bead job $2/15 min, a hub swap $1/10 min — items.md §3g). Jalopies start with one 60% of the time, at 40–80%. Desc: "A tire mounted on a wheel."
(owner, 2026-10-23; was "This could help out in a pinch", 2026-10-22). The owner's world-drop / proximity-inventory idea is FEAT-143 (world items +
proximity inventory, in progress on feature/stranded-spare).

### Tire plug kit
status: shipped · design: ratified · build: effect · where: autoShop, reward, found
Renamed from tire patches (owner, 2026-10-21). In ITEMS as `tirePlugKit` (`use: 'plug'`) with its
thumbnail and a REWARDS row (auto shop, gas station, work site; B–A). One plug per kit, $5–10, rare
roadside find. It fixes the hole and restores no condition. The whole repair, plugging and
inflating, is 2 h by hand (bike pump) or 30 min with the compressor (owner, 2026-10-21). **The effect is built on feature/parts (08baccc5, unmerged):** the buttons sit in the inventory's detail strip.
Flavor: "I hope I don't have to use this" (owner, 2026-10-22) — the in-game desc since 2026-10-24.

### Spare air filter
status: shipped · design: ratified · build: effect · where: autoShop, reward, found
Sets the `airFilter` track in `src/damage.js` to the spare's own condition at the roadside, in 15 min.
Each spare carries a condition like the mounted tire: new from the auto shop ($10), never great as a
roadside find. A reward from the auto shop and gas station (B–A). Ruled 2026-10-21. It is the
air filter part, `airFilterStock`, built to this row on feature/parts (f5fa9cf9, 2026-10-22): $10, "Fit it
— 15 min" from the inventory, the old filter comes off into the inventory with its own condition, and a
REWARDS row (auto shop, gas station; B–A). Icon `airFilter.png`.

### Zip ties
status: shipped · design: ratified · build: effect · where: generalStore, autoShop, reward, found
Audit 2026-11-16: effect, general-store and auto-shop shelves and B–A reward all ship; only the roadside find is missing.
Field repair, 10% on the `armor*` / `headlight*` tracks and the radiator. 5 per pack. 15 min per use;
holds for the run (2026-10-20). $5–10; an auto-shop reward (B–A); a rare roadside find (2026-10-21).
Flavor: "A mechanic's best friend" (owner, 2026-10-22).
**In the game 2026-10-23** (`zipTies`, 0.2 kg): a live B–A auto-shop reward. **The repair is built on feature/parts** (`use: 'fieldRepair'`, 5 uses): picked on the damage screen, 15 min a use, capped at 80% [DEFAULT]. Shelf: Sometimes, **$10** (owner, 2026-10-24).

### Duct tape
status: shipped · design: ratified · build: effect · where: generalStore, reward, found
Audit 2026-11-16: effect, general-store shelf and reward ship; only the roadside find is missing.
Field repair, 20% on body panels. 3 uses per roll. 15 min per use; holds for the run (2026-10-20). $5–10;
a reward from the auto shop, gas station and general store (B–A); a rare roadside find (2026-10-21).
**In the game 2026-10-23** (`ductTape`, 0.35 kg): the reward is live on main. **The repair is built on feature/parts** (`use: 'fieldRepair'`, 3 uses): picked on the damage screen, 15 min a use, capped at 80% [DEFAULT].

### Coolant jug
status: cut · design: proposed · build: effect · where: autoShop, gasStation
Struck in items.md (owner, 2026-10-16): FEAT-51 has no coolant to top up — radiator condition is the
cooling capacity. Replaced by stop-leak.

### Stop-leak
status: shipped · design: ratified · build: effect · where: autoShop, gasStation, reward
Field repair: restores 15% radiator condition (owner, 2026-10-16), never past 50%. Under FEAT-51 that
is cooling capacity directly — aimed at the overheat → power loss → engine wear chain. One use per
bottle; 15 min; holds for the run (2026-10-20). $5–10; a reward from both (B–A); never found (2026-10-21).
Flavor: "Maybe this will keep 'er going" (owner, 2026-10-22).
**In the game 2026-10-23** (`stopLeak`, 0.5 kg, `use: 'stopLeak'`): parked, +15% radiator up to 50%, a 15 min stop (main.js `_pourStopLeak`); a B–A reward from the auto shop and gas station. Shelf (feature/parts): Sometimes, **$10** (owner, 2026-10-24).

### Emergency gas
status: shipped · design: ratified · build: effect, model · where: gasStation, reward
A 2 gal RotoPax, single-use — the mid-tier fuel reward (B–A). REWARDS id `emergencyGas` exists; granted into the inventory with its thumbnail (FEAT-122). Fuel shipped (FEAT-50, 2026-10-17); the pour itself is still unbuilt. Ruled 2026-10-21: parked only, a 10 min timeskip; $5–10; a gas-station and stranded-motorist reward (B–A); never found.
The pour sounds like a glug glug glug, same as the jerry can (owner, 2026-10-22; FEAT-120).
**The pour is now parked only and a 10 min stop** (2026-10-23, as ruled 10-21).

### Jerry can
status: shipped · design: ratified · build: effect · where: gasStation, reward, found
Audit 2026-11-16: built, gas-station shelf (rarely, $30) and A–S reward ship; only the roadside find is missing.
New (owner, 2026-10-21): a refillable 5 gal can — pour it, refill it at any pump. A top-tier reward.
Shares the emergency-gas pour. **Ruled 2026-10-22:** parked, a 10 min pour; **16 kg full (14 kg of gas +
a 2 kg plastic can** — owner, 2026-10-24, matching the reference photo; was a 4 kg steel can, 18 kg); an A–S reward from the gas station; sold at the gas station, rarely, $30; a very
rare roadside find. The pour sounds like a glug glug glug (FEAT-120).
**Built 2026-10-23 on feature/parts** (`jerryCan`, tool, 4 kg empty, 5 gal × 2.82 kg = 18.1 kg full, `use: 'jerry'`; **owed: 2 kg empty, 16.1 kg full, a plastic can**):
poured parked in 10 min, the can stays; the pump fills it after the tank on one counter; an A–S gas-station
reward. Not built: the gas-station sale (no shelf there) and the roadside find (no find system).

### Bubble wrap
status: shipped · design: ratified · build: effect · needs: cargo protection · where: generalStore, reward
Audit 2026-12-09: FEAT-116 closed 2026-11-27 (completed/feat-116-cargo-protection.md; DEC-514, DEC-522): `protect` in data/items.js, shelf, reward, applied from the inventory.
**In the game as an item (FEAT-116, land/feat-116-cargo-protection, 2026-11-26):** `bubbleWrap` in data/items.js, shelf, reward row and thumbnail are live and the effect function is gated; the pad is not yet applied to a job: the owner owes how (card wip/feat-116/card.json).
**Scope: alpha** (owner 2026-11-25, DEC-504).
1 use, any fragile item: thresholds ×2 (FEAT-116). Spent by the job it protects; how it is put on is open
(the job card, or on the load in the bed). A reward from work sites and fragile jobs (A–S) (2026-10-21).
Under $5; never found (2026-10-22). Flavor: "Pop, pop, pop" (owner, 2026-10-22).

### Furniture pad
status: shipped · design: ratified · build: effect · needs: cargo protection · where: generalStore, reward
Audit 2026-12-09: FEAT-116 closed 2026-11-27 (DEC-514, DEC-522): built, applied from the inventory.
**In the game as an item (FEAT-116, land/feat-116-cargo-protection, 2026-11-26):** `furniturePad` in data/items.js, shelf, reward row and thumbnail are live and the effect function is gated; the pad is not yet applied to a job: the owner owes how (card wip/feat-116/card.json).
**Scope: alpha** (owner 2026-11-25, DEC-504).
3 uses, `furniture`-tagged items: thresholds ×1.3 and 25% less damage (FEAT-116; owner, 2026-10-22).
A use is spent when you take the job. $10 at the general store; a B–A reward from farms, work sites,
the general store, gas stations, the auto shop, and freight jobs; never found. Flavor: "Covered in
fiberglass for some reason".

### Heavy-duty pad
status: shipped · design: ratified · build: effect · needs: cargo protection · where: reward
Audit 2026-12-09: FEAT-116 closed 2026-11-27 (DEC-514, DEC-522): built, applied from the inventory; never sold, rewards only.
**In the game as an item (FEAT-116, land/feat-116-cargo-protection, 2026-11-26):** `heavyDutyPad` in data/items.js, shelf, reward row and thumbnail are live and the effect function is gated; the pad is not yet applied to a job: the owner owes how (card wip/feat-116/card.json).
**Scope: alpha** (owner 2026-11-25, DEC-504).
3 uses, any fragile item: 50% less damage (FEAT-116; owner, 2026-10-22). A use is spent when you take
the job. **Never sold:** an A–S reward from farms, work sites, gas stations, the auto shop, the general
store, and freight jobs (rare); worth $10–30; never found. Flavor: "Not very padded".

### Ice
status: shipped · design: ratified · build: effect · needs: none · where: gasStation, generalStore
**In the game (FEAT-230 slice 2):** `ice`, 3.6 kg [DEFAULT], on the fresh clock: melts in 24 h in the inventory (owner 11-16, DEC-338); `use: 'ice'` puts it in the owned cooler with the least ice left, which then holds 72 h (Ice King 120 h) scaled by what the bag had left; kept if no cooler. $5 at both shelves.
The cooler's running cost (owner, 2026-10-21): a bag lasts 72 h, so the cooler is refilled every 3 days
(the Ice King's ice lasts 5 days). $5 at the gas station and the general store; never a reward; never
found (2026-10-22). Flavor: "Cold and wet".

### Dynamite
status: todo · design: blocked · build: effect · needs: hazards, cuts · where: found
Clears one hazard on one cut, once.

## Tools

### Bike pump
status: shipped · design: ratified · build: effect · where: kit
Audit 2026-11-16: the repair card's "Pump it up by hand" ships (main.js).
Always in the truck, not bought, not in the inventory. Plug + pump is 2 h in all. The repair card's
*Pump the tire by hand* button carries its pictogram, `assets/items/bikePump.png` (2026-10-21).

### Compressor
status: shipped · design: ratified · build: effect · where: autoShop, reward
Makes a plug repair 30 min in all instead of 2 h. In ITEMS as `compressor` (tool, 4 kg) with its
thumbnail (2026-10-21); owning it adds the *Inflate tire* button. **Ruled 2026-10-22:** it also takes
30 min off the 2 h spare change, stacking with the quick-jack. No engine needed; 4 kg. $20 (replaces
the shop session's $15 stand-in); sold at the auto shop, rarely; an A–S reward from the auto shop and
work sites (rare); never found.

### Quick-jack
status: shipped · design: ratified · build: effect · where: autoShop, reward
In ITEMS as `quickJack` (tool, 15 kg stand-in; cf60e9a4) with its thumbnail; the reward row, $30 shelf price and time saving are built on feature/parts.
Roadside lift. **Ruled 2026-10-22:** takes 1 h off changing a whole tire (the spare's 2 h fit), and
stacks with the compressor's 30 min. The spare does not need it — the factory jack is always in the
truck. It does not shorten a plug repair: "you don't need to jack to plug" (owner, 2026-10-22). $30; sold at the auto shop; an A–S reward from the auto shop and stranded motorists; never found.

### Hi-lift jack
status: shipped · design: proposed · build: effect, model · where: autoShop, reward
Audit 2026-11-16: src/hilift.js, auto-shop shelf and A–S reward ship.
Rights a rolled truck where it lies; the mechanic is **FEAT-138** (the parts session's). Icon `hiLiftJack.png`. **Ruled 2026-10-22:** usable on any roll the death check did not
end (the SM-INV-1 answer). It applies a roll torque for a set time (2–5 s) to a truck that is not on
its wheels, in the direction the player picks; live in the physics, not a timeskip; a cooldown stops
abuse; it will not flip the truck in every case. 13 kg. Sold at the auto shop; a reward from the auto
shop and stranded motorists. **Ruled 2026-10-24:** A–S, $10–30, never found. Open: torque and cooldown figures.

### Breaker bar
status: cut · design: implied · build: effect · where: autoShop
Cut by the owner (2026-10-22, the item setup page). Struck in items.md §2.

### Cooler
status: wip · design: ratified · build: model · needs: a find system · where: tackleShop, generalStore, reward, found
Audit 2026-11-17: re-checked on main (items batch 2): every data source ships (general store + tackle shop shelf, A–S reward). Left: the model and the roadside find (no find system). Nothing data-only remains.
**In the game (FEAT-230 slice 2):** `cooler`, 3 kg [DEFAULT], ×1/6 on every food with a fresh time while iced (72 h a bag), 4 units, each unit on its own clock (DEC-338); its thumbnail shows the ice left; $20 [DEFAULT] at the general store and tackle shop (now a storefront); A–S tackle-shop reward (cat `cooler`). Not built: the find, the model.
×1/6 spoilage rate: fish keeps ~36 h instead of ~6 h; holds 4 fish (owner, 2026-10-21). **Runs on ice,
refilled every 3 days** (Ice row). General store + tackle shop, $10–30; tackle-shop reward A–S; a
roadside find rarer than the common ones. Flavor: "Keeps stuff cold" (owner, 2026-10-22).

### Ice King
status: wip · design: ratified · build: model · needs: none · where: tackleShop, generalStore, reward
Audit 2026-11-17: re-checked on main (items batch 2): shelf and S reward ship. Left: the model, and the [DEFAULT] numbers await the owner. Nothing data-only remains.
**In the game (FEAT-230 slice 2):** `iceKing`, 8 kg [DEFAULT], ×1/8, ice 120 h, 4 units (owner approved 11-16, DEC-338); $65 [DEFAULT], shelf weight 0.25 at the general store and tackle shop [DEFAULT]; S reward from the tackle shop and residences (cat `iceKing`). PLACEHOLDER desc. Not built: the model.
Renamed from better cooler (owner, 2026-10-22). ×1/8 spoilage rate: fish keeps ~48 h; its ice lasts 5
days. Both coolers can be carried. $30–100; sold at the tackle shop and general store, very rarely; an
S-only reward from the tackle shop and residences; never found. Open: how many fish it holds.

### Fishing gear
status: todo · design: implied · build: effect · needs: fishing · where: tackleShop
**Scope: post alpha** (owner 2026-11-25, DEC-504).
Required for the fishing minigame (FEAT-37). Proposed by the owner (2026-10-22, "prob"): three rods —
Basic, Advanced and Professional.

### Rubber bed mat
status: shipped · design: ratified · build: param, model · where: autoShop, reward
Audit 2026-12-09: bed visual built (src/vehicle-model.js, FEAT-231/DEC-352).
Audit 2026-11-16: in ITEMS and REWARDS (bed, B–A). FEAT-231 (2026-11-16): μ 0.30 built (owned = on the bed floor; data/items.js bedMu), auto shelf $8 [DEFAULT] at Sometimes [DEFAULT]. Missing: the in-game visual.
Raises cargo-to-floor friction in the bed: stops sliding, not bouncing. The lesser bedliner: it grips
less, μ 0.30 (owner, 2026-10-22). $5–10 at the auto shop; a B–A reward from the firewood yard; never
found. Still needs an in-game visual.

### Chain
status: todo · design: ratified · build: effect, model · where: mission
**Scope: cut** (owner 2026-11-25, DEC-504): killed with the log-drag mission.
The log drag's one-sided distance constraint. Open: carried item, or supplied by the mission?

### Chainsaw
status: todo · design: blocked · build: effect, model · where: autoShop
Not a general item — possibly a region-2 choice: tow the log *or* cut it.

### Cargo net
status: todo · design: blocked · build: effect, model · where: generalStore
Light items caught, heavy ones break through. Candidate physics: a drag field over the bed opening.

## Navigation

### Paper map
status: shipped · design: kit · where: kit
FEAT-16 (`M`). Listed so the navigation ladder reads whole.

### GPS unit
status: todo · design: ratified · build: gate, effect · where: autoShop, reward, found
**Scope: post alpha** (owner 2026-11-25, DEC-504).
Audit 2026-11-16: not in ITEMS; src/gps.js overlay is always on, no minimap, no gate.
FEAT-39's route overlay already ships; story mode boots with it off until the item is owned. Never
an ETA. **Owner, 2026-10-22: "it's a minimap."** No minimap exists in `src/`, hence `effect`. It shows
**alongside** the in-world chevrons, not instead of them (owner, 2026-10-22). Strictly per run; uncommon; $10–30; sold at
the auto shop, rarely; an A–S reward from the auto shop and stranded motorists. Roadside find: open.

### Destination beacon
status: todo · design: idea · build: effect · where: found, generalStore
A beam of light rising from the destination — bearing, not route. A sky shader that must respect
fog and night.

### Shortcut GPS
status: todo · design: ratified · build: effect · needs: cuts, spirits · where: found
FEAT-39's overlay applied to the cuts the Shortcut has revealed. Very rare.

### CB radio
status: todo · design: proposed · build: effect, model · needs: hazards · where: autoShop
Hazard reports on the Highway's roads (FEAT-119).

## Camp gear

### Bedroll
status: shipped · design: kit · build: model · needs: camp render · where: kit
Audit 2026-11-16: model and camp render ship (src/camp-gear.js).
In the inventory, packed in the starter Pack, with its thumbnail (FEAT-122). The camp-render model is still owed.
The baseline sleeping item, no bonus. Fills one of the starter Pack's 2 slots.

### Air mattress
status: shipped · design: ratified · build: effect, model · needs: camp render · where: generalStore
Audit 2026-12-09: status word `done` normalised to `shipped`.
Audit 2026-11-16: item, rest bonus, model and reward ship. Missing: the general-store shelf (STOREFRONT.generalStore has no camp lines).
Audit 2026-11-17: on the general-store shelf, always stocked, $5 [DEFAULT] (= its reward worth), land/camp-gear-shelf.
Sleeping item: +5% recovery rate. Swaps for the bedroll in its slot and in the render.
**In the game 2026-10-23**: the row and its `rest` bonus on camp sleep (day.js `recoveryRate` × (1 + the packed gear's rest), summed [DEFAULT]; not in the cab or at mom's). No way to get it yet: the general store has no shelf and no reward is ruled. Mass [DEFAULT]. The camp model is still owed.

### Sleeping pad
status: shipped · design: ratified · build: effect, model · needs: camp render · where: generalStore
Audit 2026-12-09: status word `done` normalised to `shipped`.
Audit 2026-11-16: item, rest bonus, model and reward ship. Missing: the general-store shelf.
Audit 2026-11-17: on the general-store shelf, always stocked, $8 [DEFAULT] (= its reward worth), land/camp-gear-shelf.
Sleeping item: +10% recovery rate. Swaps for the bedroll.
**In the game 2026-10-23**: the row and its `rest` bonus on camp sleep (day.js `recoveryRate` × (1 + the packed gear's rest), summed [DEFAULT]; not in the cab or at mom's). No way to get it yet: the general store has no shelf and no reward is ruled. Mass [DEFAULT]. The camp model is still owed.

### Deluxe sleeping pad
status: shipped · design: ratified · build: effect, model · needs: camp render · where: generalStore
Audit 2026-12-09: status word `done` normalised to `shipped`.
Audit 2026-11-16: item, rest bonus, model and reward (S) ship. Missing: the general-store shelf.
Audit 2026-11-17: on the general-store shelf, rolled (Hardly ever), $15 [DEFAULT] (= its reward worth), land/camp-gear-shelf.
Sleeping item: +15% recovery rate, the best bed. Swaps for the bedroll.
**In the game 2026-10-23**: the row and its `rest` bonus on camp sleep (day.js `recoveryRate` × (1 + the packed gear's rest), summed [DEFAULT]; not in the cab or at mom's). No way to get it yet: the general store has no shelf and no reward is ruled. Mass [DEFAULT]. The camp model is still owed.

### Blanket
status: shipped · design: ratified · build: effect, model · needs: camp render · where: generalStore
Audit 2026-12-09: status word `done` normalised to `shipped`.
Audit 2026-11-16: item, rest bonus, model and reward ship. Missing: the general-store shelf.
Audit 2026-11-17: on the general-store shelf, always stocked, $4 [DEFAULT] (= its reward worth), land/camp-gear-shelf.
Add-on, own slot, not required to sleep: +5% recovery rate, adding to the bed and the sleeping bag.
**In the game 2026-10-23**: the row and its `rest` bonus on camp sleep (day.js `recoveryRate` × (1 + the packed gear's rest), summed [DEFAULT]; not in the cab or at mom's). No way to get it yet: the general store has no shelf and no reward is ruled. Mass [DEFAULT]. The camp model is still owed.

### Sleeping bag
status: shipped · design: ratified · build: effect, model · needs: camp render · where: generalStore
Audit 2026-12-09: status word `done` normalised to `shipped`.
Audit 2026-11-16: item, rest bonus, model and reward ship. Missing: the general-store shelf.
Audit 2026-11-17: on the general-store shelf, always stocked, $10 [DEFAULT] (= its reward worth), land/camp-gear-shelf.
Add-on, own slot, not required to sleep: +10% recovery rate, adding to the bed and the blanket.
Renders with the bed, not in place of it.
Camp render (owner, 2026-10-20): shown unrolled, corner unzipped and turned back; layered variants
for bag + blanket (and the other pairings) are owed so the stack looks natural. Pads likewise render
unrolled, which is why their thumbnails are unrolled inflatables.
**In the game 2026-10-23**: the row and its `rest` bonus on camp sleep (day.js `recoveryRate` × (1 + the packed gear's rest), summed [DEFAULT]; not in the cab or at mom's). No way to get it yet: the general store has no shelf and no reward is ruled. Mass [DEFAULT]. The camp model is still owed.

### Tent
status: shipped · design: idea · build: effect · needs: camp render · where: generalStore
Audit 2026-12-09: item, model, rest bonus and general-store shelf ship (6baf6e5b, DEC-594); design stays `idea` (the owner has not ratified the multiplier).
Audit 2026-11-16: item, rest bonus, model, $15 auto-shop shelf and A–S reward ship. General-store shelf: always, $15 (owner, 2026-12-02); design still `idea`.
A multiplier on the night (open: flat like the bag and blanket?). Model done (ASSET-23); placement is FEAT-66.

### Cot
status: todo · design: idea · build: effect, model · needs: camp render · where: generalStore
Vibe axis — fills part of the site's flatness deficit.

### Canopy / tarp
status: shipped · design: ratified · build: effect, model · where: autoShop, reward, found
The shade tarp (`shadeTarp`, ASSET-26): fills the whole shade deficit (owner, 2026-11-02). A `camp`-category
reward and on the shop shelf (owner, 2026-11-06, "camp + shelf"). The owner's setup-page answers of 2026-10-24,
folded 2026-11-08: **B–A, $15** (replaces FEAT-168's $6 [DEFAULT]), a rare roadside find. **Open:** the same
answers said "sold at the general store"; 11-06 put it on the auto shop's shelf, and nothing stocks it at the
general store.

### Binoculars
status: todo · design: idea · build: effect, model · where: generalStore, tackleShop
Vibe axis — view deficit (`1 − viewScore`). The cheapest camp row: its whole dependency chain ships.

### Shovel
status: todo · design: idea · build: effect · where: generalStore, reward, found
**Scope: post alpha** (owner 2026-11-25, DEC-504).
Renamed from camp shovel (owner, 2026-10-22). Raises `campGateUnevenM` (1.2 m → ~1.6 m, ≈11–15°).
Folded into the 30 min make-camp chore. $10–30 at the general store; a B–A reward from the general
store, farms and work sites; a rare roadside find (2026-10-22).

### Long-handled shovel
status: todo · design: idea · build: effect · where: generalStore, reward
**Scope: post alpha** (owner 2026-11-25, DEC-504).
Raises it to ~2.2 m (≈20°). Both shovels can be carried, no extra effect (2026-10-22). $10–30 at the
general store; an A–S reward from farms, work sites and the general store; never found.

### Cooking kit
status: shipped · design: ratified · build: effect · needs: none · where: generalStore, reward
Audit 2026-12-09: assets/models/cooking-kit.glb ships and items.js names the model; nothing left to build.
Audit 2026-11-17: re-checked on main (items batch 2): item, $15 general-store shelf, A–S reward (farm, firewood yard, general store, tackle shop), the 20 % food bonus and the groceries cook all ship. Left: the ASSET-25 model, and the farm-reward line reads as a camp-cat pull (no dedicated row). Nothing data-only remains.
**Audit 2026-11-16:** the groceries half is built (FEAT-230 slice 3): the card offers "cook groceries" only with the kit deployed, and groceries skip the +20 %.
**DEC-310 / FEAT-230 (2026-11-16):** deployed at camp it makes any food hold hunger 20 % longer (`COOKING_KIT_FOOD_MULT`); groceries are cooked with it, without the 20 % on top (slice 3).
≈23 kg always carried; flat bonus to food effects; the only way to cook groceries (2026-10-20). Model is ASSET-25 (A-frame + Dutch oven).

## Backpacks

### Pack
status: shipped · design: ratified · build: effect · needs: camp render · where: kit
Audit 2026-11-16: reach is wired (camp.js reachM).
In the inventory (FEAT-122): equipped at run start with the bedroll, pack/unpack/equip in the Tab screen, thumbnail. Reach is not wired to `campRoadEdgeM` yet — the starter's 40 m is today's tether, so it waits on a second pack.
The starter pack: 2 slots, the bedroll in one, one open. Reach 40 m (today's tether). The equipped pack must always hold a sleeping item.

### Daypack
status: shipped · design: idea · build: effect · needs: camp render · where: generalStore
Audit 2026-12-09: FEAT-182 closed; shelf and rewards ship (DEC-503).
**Scope: in the game** (DEC-503, owner 2026-11-25): a rolled (rare) General store shelf item, $15; no roadside find in alpha (post alpha).
Audit 2026-11-16: in ITEMS (FEAT-182, [DEFAULT] slots/reach/mass). Missing: every source (no shelf, no reward; debug grant only).
Few slots, far reach (cap 120 m). Holds the camp gear you bring, one item per slot, shovels included; sets `campRoadEdgeM` for the
night (items.md §2c). The walk is inside the 30 min make-camp chore.

### Duffel
status: shipped · design: idea · build: effect · needs: camp render · where: generalStore
Audit 2026-12-09: FEAT-182 closed; shelf and rewards ship (DEC-503).
**Scope: in the game** (DEC-503, owner 2026-11-25): a rolled (epic) General store shelf item, $20; no roadside find in alpha (post alpha).
Audit 2026-11-16: in ITEMS (FEAT-182, [DEFAULT] numbers). Missing: every source (no shelf, no reward).
Many slots, barely past the shoulder. More kit on near ground.

### Rucksack
status: shipped · design: ratified · build: effect · needs: camp render · where: generalStore
Audit 2026-12-09: FEAT-182 closed; shelf and rewards ship (DEC-503).
**Scope: in the game** (DEC-503, owner 2026-11-25): always on the General store shelf, $20; no roadside find in alpha (post alpha).
Audit 2026-11-16: in ITEMS (FEAT-182, [DEFAULT] numbers). Missing: every source (no shelf, no reward).
Audit 2026-11-17: on the general-store shelf, rolled (weight 1), $25 [DEFAULT] ("mid-priced"); still no reward row, land/camp-gear-shelf.
Between the Duffel and the Frame pack: fewer slots than the Duffel, less reach than the Frame pack.

### Frame pack
status: shipped · design: idea · build: effect · needs: camp render · where: generalStore
Audit 2026-12-09: FEAT-182 closed; shelf and rewards ship (DEC-503).
**Scope: in the game** (DEC-503, owner 2026-11-25): a rolled (legendary) General store shelf item, $35; no roadside find in alpha (post alpha).
Audit 2026-11-16: in ITEMS (FEAT-182, [DEFAULT] numbers). Missing: every source (no shelf, no reward).
Many slots and far reach — the "good at both" pack, priced to match.

## Vehicle upgrades

### Welded differential
status: shipped · design: ratified · build: param · where: autoShop
Replaces the locker (owner, 2026-10-22): "You never go slow enough in my game to need a locker for
offroad purposes but I do want a silly locked diff option to show up occasionally and we already built
the part." The spider gears welded, both rear wheels always together. The locked-diff part on
feature/parts (`diffLocked`) is renamed; cheaper than the locker's $35. Shelf likelihood Sometimes.
Price, sources and rank gate open on the setup page. Icon `diff.png`.

### Limited-slip differential
status: shipped · design: ratified · build: param · where: autoShop, reward, found
Audit 2026-11-16: `diffClutchLSD` and `diffLSD` ship on the shelf and as rewards; only the barn-find event is missing.
`rearDiffMode: 'lsd'` already exists in `data/ranger.js` (debug panel). The barn find. **Ruled
2026-10-22:** use the LSD already built — nothing new. A barn-find event; $30–100; sold at the auto
shop; an S-only reward from the auto shop, stranded motorists and residences, very rare.

### Power mods
status: partial · design: ratified · build: effect · where: autoShop, reward, found
**Scope: alpha** (owner 2026-11-25, DEC-504).
Audit 2026-11-16: none of the ten exist; no modifier layer in data/engines.js. Ticket: FEAT-189 (open).
**2026-12-01: all ten exist as parts.** Seven shipped as FEAT-325 (DEC-515's figures); open headers ($15, C–B, +8 % at the
top with a −3 % midrange dip), race exhaust ($35, A–S, +12 % top, +4 % mid) and race ECU ($35, A–S, +8 % flat) are on
the same `src/parts.js` `engineFor()` layer (FEAT-189, `land/feat-189-last-three-mods`). One socket per kind is the slot
rule: the exhaust ladder is four parts in the `exhaust` socket, the ECU two in `chip`. Not built: every redline change
(chip +350, cams +250, race ECU +750), the headers' heat and loudness, the intake's wear and the sport exhaust's sound;
epic reads rare until FEAT-192. Open in FEAT-189.
A worse car without the literacy — the cursed item nobody had to author. Ten pieces, each its own item,
with the owner's figures from the setup page (2026-11-08). **FEAT-189 builds them** (lane B): the first
modifier layer on `data/engines.js`.

Rules (owner, 2026-11-08): the gains **multiply** ("more accurate": 1.03 × 1.30 = +33.9 %); **one ECU slot**
(chip tune or race ECU); **one forced-induction slot** (turbo or supercharger); **one exhaust**, on the ladder
stock → sport → open headers → race ("the open headers are loudest and a lil sketchy. not the most powerful").
The flat +3 % a rung (10-22) is superseded. Power targets: the I4 maxed out with a turbo ~275 hp, the V6 turbo
~350, the V8 turbo ~425; supercharged ~25 hp lower with instant torque. The gains below multiply to ×1.75 at
most, short of those targets: open in FEAT-189. All ten are sold at the auto shop.

| Mod | Gain | Other effects | Rank | Rarity | Price | Found | Reward from |
|---|---|---|---|---|---|---|---|
| Cold-air intake | +3 % | wears faster than the paper filter, rebuilds cheaply | C–B | common | $12 | rare roadside find | auto shop, residence, motorist |
| Light flywheel | — | inertia −25 % of the fitted engine | C–B | common | $15 (install; "flywheel is a pain") | rare roadside find | auto shop, residence, motorist |
| Sport exhaust | +5 % | even across the range; a little deeper than stock | C–B | uncommon | $15 | rare roadside find | motorist, residence, auto shop |
| Chip tune | +5 % | limiter +350 rpm | B–A | uncommon | $15 | rare roadside find | auto shop, residence, motorist, Larry's house |
| Open headers | +8 % | all at the peak, slight midrange loss; hotter (more heat per unit of fuel); the loudest | C–B | rare | $15 | rare roadside find | auto shop, residence, motorist, Larry's house |
| Cams | +8 % | low end −5 %, limiter +250 rpm | B–A | rare | $25 + $15 engine labour | barn find | auto shop, residence |
| Race exhaust | +12 % | small midrange bump, big top-end bump | A–S | epic | $35 | barn find | motorist, auto shop, residence |
| Race ECU | +8 % | flat gain, limiter +750 rpm | A–S | epic | $35 | barn find | motorist, auto shop, residence |
| Supercharger | +20 % | +25 kg; instant torque; no belt cost | A–S | legendary | $60 | barn find | auto shop, residence, motorist |
| Turbo | +30 % | +20 kg; boost from ~2500 rpm, ~1 s lag, both "just a guess": the sim decides (FEAT-191) | A–S | legendary | $60 | barn find | motorist, residence, auto shop |

The rarities are the owner's five tiers (FEAT-192). Engine labour $15 is also "where engine repair should
start" (FEAT-69).

### V6 engine swap
status: todo · design: proposed · build: effect · where: autoShop, reward
**Scope: post alpha** (owner 2026-11-25, DEC-504).
Audit 2026-11-16: not built. Ticket: FEAT-190 (open).
FEAT-190 (owner, 2026-11-08): the I4 is the default engine now and the V6 is a mod. **A–S, epic.** The swap
carries the engine's own mass. Open on the setup page: which V6 — the 3.0 Vulcan (145 hp, today's
`vulcan30`) or the 4.0 SOHC (207 hp) — and its price and sources.

### V8 engine swap
status: todo · design: proposed · build: effect · where: autoShop, reward
**Scope: post alpha** (owner 2026-11-25, DEC-504).
Audit 2026-11-16: not built. Ticket: FEAT-190 (open).
FEAT-190 (owner, 2026-11-08): **S only, legendary.** The Ford 5.0 L V8 from the 1996–2001 Explorer: 215 hp at
4200 rpm, 288 lb·ft at 3300. A new `ENGINES` entry with its own fuel map. Open on the setup page: its mass and
price and sources.

### Bigger fuel tank
status: todo · design: proposed · build: param · where: autoShop
**Scope: post alpha** (owner 2026-11-25, DEC-504).
Audit 2026-11-16: not built. Ticket: FEAT-190 (open).
FEAT-190 (owner, 2026-11-08): a mod. Stock is 16.5 gal (`fuelTankGal`). Capacity, mass, price, rarity, rank
and sources are open on the setup page (proposed 19.5 / 23 / 30 gal).

### Tire compound
status: cut · design: proposed · build: param · where: autoShop
Replaced by the named tire types (Old / Standard / Sport / Off-road / LT), items.md §3g.

### Brake pads (per axle)
status: shipped · design: proposed · build: param · where: autoShop
Audit 2026-11-16: standard/sport/race pads and shoes ship in data/parts.js.
Pad grade per axle sets bias. **Pads are front-only; the rear axle has drum shoes** (owner, 2026-10-21) —
feature/parts already names its rear slot "Rear brake shoes". Icons: `pads.png` (front), `shoes.png` (rear).

### Sport anti-roll bars
status: shipped · design: ratified · build: param · where: autoShop
Audit 2026-11-16: `arbFrontSport` 9500 and `arbRearSport` 6500 ship, shelf and reward.
`arbStiffness{Front,Rear}` 9500 / 6500 vs stock 5000 / none.

### Heavy-duty springs
status: shipped · design: ratified · build: param · needs: load verdicts · where: autoShop
Audit 2026-11-16: `springsHD` with its load rating ships (src/load-verdict.js).
Raises the spring rating (FEAT-112). Harsher empty, less squat loaded.

### Heavy-duty dampers
status: shipped · design: ratified · build: param · needs: load verdicts · where: autoShop
Audit 2026-11-16: `dampersHD` ships.
Raises the damper rating (FEAT-112).

### Sport springs
status: shipped · design: proposed · build: param · where: autoShop
A sport suspension tier (owner, 2026-10-22), front and rear, §3d Sport character (wears faster).
Rate, ride height and load ratings open on the setup page. **$15 per part (owner, 2026-10-24; folded
2026-11-08 — the game already charges it).** Icon `springs.png`.

### Sport shocks
status: shipped · design: proposed · build: param · where: autoShop
The sport tier's shocks (owner, 2026-10-22), front and rear. Damping and load ratings open on the
setup page. **$15 per part (owner, 2026-10-24; folded 2026-11-08 — the game already charges it).** Icon
`dampers.png`.

### LT load-range-E tires
status: shipped · design: ratified · build: param, effect · needs: load verdicts · where: autoShop
Audit 2026-11-16: `tireLT` with load rating (pop 850 kg) ships.
Raises the tire rating; overloaded, they shift down the puncture curve (the effect half).
Desc: "Stiff sidewalls built to carry a load. A little less grip." (owner, 2026-10-23).

### ABS / traction control
status: cut · design: proposed · build: effect · where: autoShop
Killed as items (owner, 2026-10-22): "these are assists available in the settings menu. not parts".
FEAT-57 still frames them as parts.

### Bedliner
status: shipped · design: ratified · build: param, model · where: autoShop, reward
Audit 2026-12-09: bed visual built (src/vehicle-model.js, DEC-352); its own thumbnail still reuses the mat's.
Audit 2026-11-16: not in parts or ITEMS; no `bedliner.png` thumbnail. FEAT-231 (2026-11-16): an ITEMS tool like the mat, μ 0.60 (wins over the mat), auto shelf $20 [DEFAULT] at Hardly ever, REWARDS A–S (bed); the mat's thumbnail. Missing: its own thumbnail, the in-game visual.
The mat's friction, done properly; never wears out. μ 0.60 (owner, 2026-10-22). $10–30 at the auto
shop, very rarely; an A–S reward from the firewood yard (haul jobs); never found. Still needs an
in-game visual.

### Extended bed
status: todo · design: ratified · build: effect, model · needs: bed parts · where: autoShop, reward
**Scope: post alpha** (owner 2026-11-25, DEC-504).
Audit 2026-11-16: not built. Ticket: FEAT-115 (open).
Long loads fit (FEAT-115).

### Flatbed
status: todo · design: ratified · build: effect, model · needs: bed parts · where: autoShop, reward
**Scope: post alpha** (owner 2026-11-25, DEC-504).
Audit 2026-11-16: not built. Ticket: FEAT-115 (open).
Wider deck, no sides — loose haul spills (FEAT-115).

### Stake bed
status: todo · design: ratified · build: effect, model · needs: bed parts · where: autoShop, reward
**Scope: post alpha** (owner 2026-11-25, DEC-504).
Audit 2026-11-16: not built. Ticket: FEAT-115 (open).
Bigger deck, stakes keep most of a loose load in (FEAT-115).

### Roof rack
status: shipped · design: ratified · build: effect, model · needs: bed parts · where: autoShop, reward
Audit 2026-12-09: built as a part: data/parts.js `roofRack` (4 slots) + assets/models/mod-roof-rack.glb. FEAT-115 bed parts still open for the bed variants (post alpha, DEC-504).
**Scope: post alpha** (owner 2026-11-25, DEC-504).
Audit 2026-11-16: not built. Ticket: FEAT-115 (open).
A second space for long, light loads (FEAT-115).

### Light bar
status: shipped · design: proposed · build: effect, model · where: autoShop, reward
Audit 2026-12-09: built as a part: data/parts.js `lightBar` + mod-light-bar-solo/-rack.glb (DEC-504 records it as built).
Audit 2026-11-16: not built. Ticket: FEAT-115 (open).
See further at night (FEAT-115).

### Steel wheel
status: shipped · design: ratified · build: param, model · where: autoShop, reward, found
Its own part (owner, 2026-10-21): wheels and tires are separate (items.md §3g). The stock wheel,
`wheelSteel` on feature/parts: one socket per corner (30 min), $8, 9 kg; a bent rim is its damage.
**Set 2026-10-22:** $5–10; a B–A reward from the auto shop, farms and residences; a rare roadside find.
Icon `wheel.png`. Model ticket exists (asset-steel-wheels).
Shop-mounted only: a flat at the roadside needs the spare, since there are no tools to seat a bead
(owner, 2026-10-21). Desc: "Standard. Heavy. Bends before it breaks." (owner, 2026-10-23).

### Skid plates
status: todo · design: idea · build: effect, model · needs: hazards · where: autoShop
§3c's "space for more" — counters the sharp-rock line.

### Stock engine
status: wip · design: proposed · build: param · where: autoShop
Audit 2026-11-16: part ships, but is still 180 kg and described "the factory six"; the I4's own mass is not in data/engines.js.
New part on feature/parts-shop (2026-10-22), `engineStock`: the engine bay had damage tracks and no part,
so exchange and the shelf had nothing to sell. 8 h to swap, $60 (owner, 2026-10-22). **The stock engine
is the 2.3 I4 from 2026-11-08** (FEAT-190: `duratec23`, 143 hp, 209 N·m); the part was a 180 kg V6 crate and
gets the I4's own mass. The V6 and V8 are mods (Power mods).
Icon `engine.png`. Owner, 2026-10-22: "This would make for a sweet freight delivery as well" — a
candidate row in cargo.md (Freight).

### Stock radiator
status: shipped · design: proposed · build: param · where: autoShop
New part on feature/parts-shop (2026-10-22), `radiatorStock`: 7 kg, 1.5 h to swap, $22 stand-in. Icon
`radiator.png`, shared with the heavy-gauge radiator below.

### Headlight
status: shipped · design: proposed · build: param · where: autoShop
New part on feature/parts-shop (2026-10-22), `headlightStock`: one unit, either side, 1.5 kg, 30 min to
swap, $4 stand-in. Icon `headlight.png`.

### Heavy-gauge radiator
status: todo · design: idea · build: param · where: autoShop
§3c's "space for more" — survives the front hit. (FEAT-51 shipped: radiator condition is the cooling capacity.)

### Old tires
status: shipped · design: ratified · build: param · where: autoShop, reward, found
items.md §3g. The bottom rung: −10% grip on pavement and dirt (owner, 2026-10-22). They show up found
or in a junkyard (a rare roadside find), and the auto shop sells them, $5–10; a C–B reward from the
auto shop and farms. Desc: "Cracked and dry rotted rubber. Slippery and fragile." (owner, 2026-10-23).

### Standard tires
status: shipped · design: ratified · build: param · where: kit, autoShop, reward, found
items.md §3g. The tire the truck runs today (P235/75R15). A part of its own since 2026-10-21 (12 kg,
tire only; sold at the auto shop). **Set 2026-10-22:** $10–30; a B–A reward from the auto shop,
stranded motorists and farms; a rare roadside find. Shop-mounted only. Desc: "The factory all-season.
Fine everywhere, great nowhere." (owner, 2026-10-23; each tire now has its own, items.md §3g). When dirt lands it loses a tiny bit of dirt
grip against today's single value (FEAT-38).

### Sport tires
status: wip · design: proposed · build: param · where: autoShop, reward
Audit 2026-11-16: +10 % grip, wear ship. Missing: the −10 % dirt half (no per-family surface μ).
items.md §3g. Better than standard on pavement, worse on dirt, wears out faster (§3d Sport): +10% /
−10%, wear ×1.25 (owner, 2026-10-22). $10–30 at the auto shop; an A–S reward from the auto shop and
stranded motorists. Roadside find: open. Desc: "Sticky. Great grip on pavement, not so good on dirt. Wears fast."

### Off-road tires
status: wip · design: proposed · build: param · needs: surfaces · where: autoShop, reward
Audit 2026-11-16: part ships at standard grip. Missing: +15 % dirt grip and the taller radius/gearing (no per-family surface μ).
items.md §3g. Same pavement grip as standard, +15% on dirt (owner, 2026-10-22). Taller, wider,
heavier: clearance and taller gearing; fits without the lift. The dirt half waits on per-surface grip
(FEAT-38, `muScale` in `src/tire.js`). $10–30 at the auto shop; an A–S reward from farms, the auto
shop and work sites. Roadside find: open. Desc: "Chunky tread. At home on dirt, no worse on pavement. Heavy."

### Off-road suspension
status: shipped · design: ratified · build: param · where: autoShop, reward
Audit 2026-11-16: `liftKit` (5 cm, +travel) ships on the shelf and as a B–A reward.
items.md §3g — the lift kit, 2 in (owner, 2026-10-22). $10–30 at the auto shop; a B–A reward from
work sites, the auto shop and farms; never found. Ride height + travel (`suspensionBodyOffset*`, `suspensionTravel*`,
`suspensionRestLength*`). Cost is emergent: higher CG, more roll, earlier rollover.

## Spirit gifts

### Host's charm
status: todo · design: proposed · build: effect · needs: spirits, quick slots · where: spirit
Timed damage reduction only (owner, 2026-10-22 — the invulnerability window is dropped). Never shown
as a number.

### Highway amulet
status: todo · design: idea · build: effect · needs: spirits · where: spirit
Carry banked camber onto roads for a while. ⚠ Reverses items.md §1a-H — owner's call.

### Confluence lure
status: todo · design: idea · build: effect · needs: spirits, fishing · where: spirit
A lure, or fords held down for a day.

## Oddments

### Radio tapes
status: todo · design: idea · where: found
No stat (owner, 2026-10-15). Story content only, if they survive.

## Acceptance

- Every live row in items.md has a row here; struck items are `cut`.
- The dashboard's Items tab shows them all with no parser warnings.

## Audit 2026-11-16

Every row checked against `data/items.js`, `data/parts.js`, `data/engines.js`, `data/shop-stock.js`, `data/stock-weights.js`,
`data/offers.js` (REWARDS, REWARD_VALUE), `src/inventory.js`, the `effects:` map in `src/main.js`, and `assets/items/`.
Counts after the audit: **33 shipped · 17 wip (partly built) · 47 todo (not built) · 4 cut** (101 rows).
Convention: the roadside **find** channel does not exist (world spawns, phase 3, are not built), so a row whose only gap
is `found` stays `shipped`; every other ruled channel (effect, shelf, reward, model, number) counts. No stack caps exist
anywhere (`inventory.js` stacks without limit), so every ruled "stacks N" is unbuilt. Rows I did not touch: Potato,
Groceries, Cooking kit (FEAT-230 / DEC-310, another agent).

Items in the game with no row here: School lunch, Quilt, Awning, Tire iron (placeholder thumbnail). Add rows when next touched. Row-vs-code drift worth an owner glance: Tent's design is still `idea` though it ships;
Shovel row says `campGateUnevenM` 1.2 m but the code value is 1.5 m.

### Ratified and not fully shipped

Re-checked against main on 2026-12-01 (lane `docs/feat-121-table-truth`): most rows below had shipped since the audit. Evidence is `file:line`
on main; "owner scope" is DEC-504 (2026-11-25).

| Row | State and evidence | Blocker | Buildable now? |
|---|---|---|---|
| Chili dog, Burger | built: `data/items.js:30,55` (16 h spoil), shelf `data/shop-stock.js:70,103`, reward rows `data/offers.js:354,362` | none | built |
| Dinner meal | built: `data/items.js:59` (`eatIn`, 0.5 h), vendor shelf $4 `data/shop-stock.js:70,103`, `eatIn` purchase `src/service.js:453`, invitation reward `data/offers.js:409`. The price is $4, not the $5–10 range the old row waited on (DEC-377 re-priced it by meal) | none | built |
| Packed lunch; Bag of peanuts; Gummy worms, Spicy chips, Candy bar; Air mattress, Sleeping pad, Deluxe sleeping pad, Blanket, Sleeping bag | built (corrected 2026-12-01, FEAT-232 / FEAT-348). Peanuts' find channel is post alpha | find (post alpha) | built |
| Rubber bed mat, Bedliner | built (`data/items.js:109,112`, shelf `data/shop-stock.js:58`, rewards `data/offers.js:374,375`, DEC-352). Bedliner thumbnail reuses the mat's (`thumb: 'rubberBedMat'`) | none | built |
| Rucksack, Daypack, Duffel, Frame pack | built: `data/items.js:177-183` (slots 2/6/4/6, reach 100/30/80/120 m, mass 0.8/3/2/3.5 kg), prices `data/shop-stock.js:76-77` ($20/15/20/35), shelf `:97-100,118`, rewards `data/offers.js:434-437`; FEAT-182 closed (`completed/feat-182-bigger-backpacks.md`), DEC-503 / DEC-487 / DEC-530 | none | built |
| Bubble wrap, Furniture pad, Heavy-duty pad | built: `data/items.js:126-130` (`protect`), shelf `data/shop-stock.js:47-48,97` (heavy-duty never sold), rewards `data/offers.js:430-432`; FEAT-116 closed (`completed/feat-116-cargo-protection.md`), DEC-514 / DEC-522. Owner scope: "build it" (DEC-504) | none | built |
| Ice, Cooler, Ice King | built (FEAT-230 slice 2): `data/items.js:163,167`, shelf `data/shop-stock.js:72-73,97,104`. Left: the cooler find (post alpha, DEC-504) and models | find (post alpha) | built |
| Potato, Groceries, Cooking kit | built: `data/items.js:64` (stack 5), `:222`, shop `data/shop-stock.js:52`, reward `data/offers.js:424`. FEAT-230 still reads `open` in `pending/`; the ticket's own bookkeeping, not this table's | none | built |
| Power mods (10) | all ten built (the last three, open headers / race exhaust / race ECU, as FEAT-189 on 2026-12-01, `data/parts.js`). Not built on any mod: the limiter raise (chip +350, cams +250, race ECU +750), headers' heat and loudness, the epic tier | owner card `feat189-redline-heat-noise` | built; the three effects wait on the owner |
| Extended bed, Flatbed, Stake bed | not built (no `parts.js` entry). Roof rack and Light bar are built (`data/parts.js:340,350`) | system: bed parts (FEAT-115, open). Owner scope: post alpha (DEC-504) | no (post alpha) |
| GPS unit | not built: no `gps` item in `data/items.js`; `src/gps.js` overlay always on, no minimap | ruling: post alpha (DEC-504, "1&2 are post alpha"); also a missing number (price $10-30 is a range) and a missing system (the minimap UI). No open ticket for the minimap | no (post alpha) |
| Shortcut GPS | not built | system: cuts and spirits. Spirits are beta (DEC-037); FEAT-26/27/52 are not in `pending/` or `completed/` under those ids, so the cuts system has no open ticket to point at. DEC-504: everything not named is post alpha | no (post alpha / beta) |
| Chain | not built, and cut | DEC-504 ("kill since we killed the log drag mission") | cut; the row's open question is moot |
| Stock engine mass | built: V6 180 kg `data/parts.js:311` (the part carries mass; `data/engines.js` entries hold none by design). The I4's mass is also set, 150 kg `parts.js:313` (a draft, not a recorded owner figure) | an owner glance at 150 kg only | built |
| Sport tires (-10 % dirt), Off-road tires (+15 % dirt, taller radius, gearing) | partly built. Off-road radius 0.394 m built (`data/parts.js:163`, DEC-506 / DEC-521). Sport and off-road dirt multipliers not built: `grip` is one number per tire (`parts.js:160,163`) and the file's own comment says dirt waits on FEAT-38. Off-road gearing not built and no ruling found | system: per-surface mu (FEAT-38, open: `pending/feat-dirt-roads.md`; the hook is `src/physics.js:1263`, `_tireMuScale`). Numbers are in hand (-10 %, +15 %); a gearing figure is not | no: waits on FEAT-38 |

### Open ruled rows, what would unblock them

Nothing else in the table needs owner input to start. The power mods' three missing rungs can be built from the owner's own 11-08 figures. The
rest wait on a system the owner has put after alpha (DEC-504) or on FEAT-38. Only open number: the off-road tire's gearing change (no figure, no
ruling found). Only open ruling: whether the arc trial's cheaper power-mod prices or the 11-08 prices stand for the three new rungs.

### Missing systems, by rows blocked

1. **Spoilage** (items.md §1b, no ticket) — Ice, Cooler, Ice King, 4 fish, plus the spoil clause of Chili dog, Burger, Packed lunch, Groceries: 7 rows fully blocked, 4 partly. **Built 2026-11-16 (FEAT-230 slice 2)**; fish wait on FEAT-37.
2. **Find system** (world spawns, phase 3) — every `found` channel: about 20 rows lose only that channel.
3. **Bed parts** (FEAT-115) — 5 rows (Extended bed, Flatbed, Stake bed, Roof rack, Light bar).
4. **Cargo protection** (FEAT-116) — 3 rows (Bubble wrap, Furniture pad, Heavy-duty pad).
5. **Spirits** — 4 rows (Shortcut GPS, 3 spirit gifts), with cuts/hazards (FEAT-26/27/52) blocking Dynamite, CB radio, Skid plates, Shortcut GPS.
6. **Fishing** (FEAT-37) — 4 fish, Fishing gear, Confluence lure.
7. **Stack caps** (small, no ticket) — every ruled stack size; fold into proposal 1.

## Decisions
- 2026-12-02, owner (card feat121-tent-shelf, DEC-594): "Sell it at the general store, always on the shelf, $15".

## Log

- 2026-11-16 — item audit (lane B, `land/items-audit`): every row's status set from the game; per-row "Audit" lines added; the Audit section above lists what is ratified and unbuilt, the buildable groups and the blocking systems. Docs only.
2026-11-16 (bookkeeping sweep): landed since the audit: camp gear + Rucksack on the general-store shelf (9b81847c, merge d4189fbb, prices [DEFAULT]; Rucksack $25 invented), bedliner/mat (c7231fb2, FEAT-231), groceries (56a949e8), fresh clock rows (e22a2d35). Look card `groceries-campgear-look`.
- 2026-12-01 - table re-check (`docs/feat-121-table-truth`): every row of "Ratified and not fully shipped" re-read against main; 12 rows were already built (packs, protection pads, coolers, camp food, mat/bedliner, dinner meal, stock engine); power mods are 7 of 10 (FEAT-325); the "Proposed tickets" section was deleted as stale. Docs only.
- 2026-12-02: owner ruled the tent: general store, always on the shelf, $15 (DEC-594). Not built: add the shelf row to the general store data, update the tent row in this table.
- 2026-12-02: owner: tent sold at the general store, always on the shelf, $15. `data/shop-stock.js` generalStore.always gains 'tent' (ITEM_PRICE.tent was already 15); `test/shop-stock.mjs` pins it.
- 2026-12-02: tent shelf row + data/shop-stock.js landed on main (6baf6e5b, DEC-594).
- 2026-12-09 - bookkeeping audit (lane agent): 25 rows set to shipped against main (food/snacks, protection pads, packs, camp gear `done` normalised, mat/bedliner, cooking kit, tent, roof rack, light bar); each carries an `Audit 2026-12-09` line. Left unchanged: Cooler, Ice King (no model), Power mods, Stock engine, Sport/Off-road tires. Docs only.
