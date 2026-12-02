---
id: FEAT-189
type: feature
status: open
severity: minor
opened: 2026-11-08
source: owner, item setup page (https://claude.ai/artifact/HUjbtiQTyByViNedWtxhpu) answers 2026-11-08 19:27–19:57Z — `powermods` + one card per mod
relates: FEAT-121 (item tracker, § Power mods), FEAT-190 (engine swaps + tank), FEAT-191 (the turbo / supercharger sim), FEAT-192 (rarity tiers), items.md §3b
---
lane: B (build) · C (fold into items.md / FEAT-121 + the page)

# FEAT-189: power mods — ten engine mods, multiplicative, with slots

## Next steps
Owner answered 2026-12-02 (DEC-595). Build: (1) the per-mod `redlineRpm` field (chip +350, cams +250, race ECU +750) with the V6 torque curve extended past 5800 rpm; (2) each exhaust mod gets its own "IR" (read as impulse response for the exhaust sound; confirm the term before building); (3) the office stops giving power mods, gas station, auto shop, residence, motorist and Larry's house keep giving them; (4) a dyno curve graph for the power mods in the shop interface, if it can be rendered.

## Summary
Ten engine mods with the owner's figures. Seven shipped as FEAT-325 (arc trial, DEC-515's figures) on the
`src/parts.js` `engineFor()` modifier layer. The last three (open headers, race exhaust, race ECU) are built on the
same layer (2026-12-01). What is still missing is every effect that is not a torque gain: heat, sound, redline.

## Description

### How a mod works (as built, FEAT-325)
A mod's `torque` field is a gain curve over rpm, read like the engine's own curve (linear between points, flat past
the ends). The engine's torque at every rpm is multiplied by (1 + gain), and fitted mods compound multiplicatively.
So a "+8 %" mod is +8 % torque, and +8 % power, at the rpm where it reaches its full gain. Every mod fits both
engines. A shaped gain (cams: softer low, stronger high) is just a curve with more points. One socket per mod kind
(`intake`, `exhaust`, `flywheel`, `cams`, `chip`, `induction`): fitting a part swaps out what the socket held. That
is the whole exclusivity rule, so the exhaust ladder is four parts in the one `exhaust` socket and the ECU rungs
are two parts in the `chip` socket.

### Rules (owner, 2026-11-08, `powermods` card)

- **They multiply:** "multiplicative power mods is more accurate" (1.03 × 1.30 = +33.9 %).
- **One ECU slot:** chip tune OR race ECU.
- **One forced-induction slot:** turbo OR supercharger.
- **Exhaust ladder:** "stock > sport > open headers > race. the open headers are loudest and a lil sketchy. not
  the most powerful". One exhaust at a time.
- **Power targets**, verbatim: "to give you an idea of how much power overall the mods should add: 4 banger maxed
  out with a turbo should be like 275hp. v6 turbo like 350 max and the v8 turbo like 425. supercharged will sit
  about 25hp lower but have the instant torque".
- Sold at the auto shop. Rewards from the auto shop, stranded motorists and residences (per mod below).
- The old flat "+3 % per rung" (10-22) is superseded by the per-mod gains below.

### The mods (owner's answers, 2026-11-08)

The owner typed rarity into each card's free-text box; FEAT-192 makes rarity its own field.

| Mod | Gain | Other effects | Rank gate | Rarity | Price | Found | Reward from |
|---|---|---|---|---|---|---|---|
| Cold-air intake | +3 % | "wears faster than the paper filter but can be rebuilt for cheap" | C–B | common | $12 | rare roadside find | auto shop, residence, motorist |
| Light flywheel | — | inertia −25 % (0.135 kg·m² on the V6's 0.18) | C–B | common | $15 ("$15 install. flywheel is a pain") | rare roadside find | auto shop, residence, motorist |
| Sport exhaust | +5 % | even across the range; "a little deeper than stock" | C–B | uncommon | $15 | rare roadside find | motorist, residence, auto shop |
| Chip tune | +5 % | redline +350 rpm | B–A | uncommon | $15 | rare roadside find | auto shop, residence, motorist, Larry's house |
| Open headers | +8 % | "slight midrange losses all the power gain at the peak. hotter. sound"; more heat per unit of fuel | C–B | rare | $15 | rare roadside find | auto shop, residence, motorist, Larry's house |
| Cams | +8 % | low end −5 %, redline +250 rpm | B–A | rare | $25 + labour ("getting in the engine is expensive labor. like $15 which is also where engine repair should start") | barn find | auto shop, residence |
| Race exhaust | +12 % | "small midrange bump big top end bump" | A–S | epic | $35 | barn find | motorist, auto shop, residence |
| Race ECU | +8 % | flat gain, redline +750 rpm | A–S | epic | $35 | barn find | motorist, auto shop, residence |
| Supercharger | +20 % | +25 kg; instant torque (FEAT-191) | A–S | legendary | $60 | barn find | auto shop, residence, motorist |
| Turbo | +30 % | +20 kg; boost from ~2500 rpm, ~1 s lag — both "just a guess", the sim decides (FEAT-191) | A–S | legendary | $60 | barn find | motorist, residence, auto shop |

Sold at: the auto shop, every mod.

### As built (2026-12-01, FEAT-189's last three)

| Mod | id | Gain curve `[[rpm, gain], …]` | Rarity | Price | Rank gate | Shelf weight |
|---|---|---|---|---|---|---|
| Open headers | `exhaustHeaders` | `[[2500, 0], [3500, -0.03], [4750, 0.08]]` | rare | $15 | C–B | 1 (Rarely) |
| Race exhaust | `exhaustRace` | `[[1500, 0], [3000, 0.04], [4750, 0.12]]` | rare (epic stand-in) | $35 | A–S | 0.25 (Hardly ever) |
| Race ECU | `chipRace` | `[[0, 0.08]]` | rare (epic stand-in) | $35 | A–S | 0.25 (Hardly ever) |

Rewards: cat `engine` like the shipped seven, so the auto shop, the stranded motorist, a residence's rare pull and
Larry's house hand them out; so do the gas station and the office (the engine category's other givers, as for the
shipped seven). Also on the expedition camp's shelf beside the other mods. Thumbnail: the engine's (`icon: 'engine'`),
the shipped mods' placeholder. Debug sliders: Story · Parts → Engine & power mods.

Peak power, measured on the 10 rpm grid idle → redline (`test/parts.mjs` § 9):

| Fitted | V6 (Vulcan 3.0) | I4 (detuned 2.3) |
|---|---|---|
| stock | 157.0 hp @ 5200 | 129.4 hp @ 5250 |
| Open headers | 169.6 hp @ 5200 (×1.08) | 139.7 hp @ 5250 (×1.08) |
| Race exhaust | 175.8 hp @ 5200 (×1.12) | 144.9 hp @ 5250 (×1.12) |
| Race ECU | 169.6 hp @ 5200 (×1.08) | 139.7 hp @ 5250 (×1.08) |
| Best stack: race exhaust, intake, cams, race ECU, turbo | 277.3 hp @ 5200 (×1.766) | 228.5 hp @ 5250 (×1.766) |

The peak rpm does not move: every gain is at its full value from 4750 rpm up, below both power peaks.

## Tracker

- [ ] A modifier layer: the fitted mods patch the engine entry (torque curve shape, redline, inertia, heat per
      fuel), multiplicatively, and the fuel table rebuilds from the patched entry (FEAT-50 contract). Built: torque
      curve shape and inertia (FEAT-325, `src/parts.js` `engineFor`). Not built: redline, heat per fuel.
- [x] Slots enforced: one exhaust, one ECU, one forced induction (one socket each; `test/parts.mjs` § 9).
- [x] ITEMS + REWARDS + shop rows for all ten (the three new ones 2026-12-01; turbo and supercharger stay reward-only, FEAT-325).
- [x] A headless gate: each new mod's peak-power change matches its card; the best stack multiplies (`test/parts.mjs` § 9).
- [ ] items.md §3b and FEAT-121 § Power mods carry the figures (FEAT-121 done 2026-12-01; items.md not touched).

## Decisions
- 2026-11-25, owner (DEC-504): power mods are alpha work. "build power mods or explicitly tell me what you need from me in a card".
- 2026-11-27, owner (DEC-515): "dont chase the targets. intake 10, +4%. flywheel $10 inertia 75%. chip +5%. cams $15 +8%.
  turbo +30%". Rows he did not name keep the arc trial's figures; the last three were never in the trial, so they take 11-08's.
- 2026-12-02, owner (card feat189-redline-heat-noise, DEC-595): "each exhaust should get its own IR
office should not provide power mods. gas station auto shop residence motorist and larry yes. also build the per-mode redline field. can we render a dyno curve graph for the power mods in the shop interface? if so do it too".

## Open questions

- **Race ECU's limiter +750 rpm, the chip tune's +350, the cams' +250: not built.** No mod has a redline field. The
  V6's curve also ends at 5800 rpm and reads flat past its last point, so a higher limiter needs the curve extended
  too. Build a `redlineRpm` field on the mods (and extend the curves), or keep them as pure torque gains?
- **Open headers: "hotter" and "the loudest" are not built.** No mod has a heat or sound field. Build them (a heat-per-fuel
  factor in the cooling model, a louder exhaust chain in `src/engine-audio.js`), or ship the headers as a torque shape only?
- **Epic.** The race rungs are epic on the 11-08 cards, but there is no epic tier until FEAT-192; they read rare. [DEFAULT]
- **The [DEFAULT]s of the build:** the headers' −3 % dip at 3500 rpm and its 2500/4750 corners; the race exhaust's +4 % at
  3000 rpm and its 1500/4750 corners; masses 8 / 10 / 1 kg; shelf weights 1 / 0.25 / 0.25; the expedition camp's 10 each.
- Which V6 a later V6 swap is (FEAT-190); the power targets themselves are not chased (DEC-515).
- Engine labour $15 is also "where engine repair should start": that's the FEAT-69 repair re-price.

## Files
`data/parts.js` · `data/offers.js` · `data/stock-weights.js` · `data/shop-stock.js` · `src/parts.js` · `test/parts.mjs`

## Log

- 2026-11-25: DEC-504: alpha. Owner: build the power mods, or say in a card what is needed.
- 2026-12-01: open headers, race exhaust, race ECU on the FEAT-325 layer (`land/feat-189-last-three-mods`, 7288f87a),
  stacked on `qual/37-fallbacks-3`. `test/parts.mjs` § 9 pins price, gates, shelf, one-per-socket and peak power (table
  above). Not built: limiter, heat, sound (Open questions). Unverified in the browser (no Chrome on a lane).
- 2026-12-02: owner answered the redline/heat/noise card (DEC-595). Open: what "IR" means for the exhaust (impulse response assumed), and the heat question was not answered. Not built.
