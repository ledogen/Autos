// Item setup sheet — the questions. Buckets: F = what it does (function), L = how strong (levels),
// S = where it comes from / where it goes (source & destination). Every item with `src` (not false)
// also gets the standard source block (sold at / reward from / rank gate / price / found).
const one  = (k, b, q, o, x = {}) => ({ k, b, t: 'one', q, o, ...x })
const many = (k, b, q, o, x = {}) => ({ k, b, t: 'many', q, o, ...x })

const HOLD_PER_USE = ['When you take the job (the item is wrapped for that job)', 'On the first hit it absorbs', 'At delivery']

const GLOBAL = [
  one('hungerAfter', 'F', 'Hunger: how long after a meal before the energy drain speeds up?', ['4 h', '6 h', '8 h'], { pre: ['6 h'], hint: 'items.md §1d. Shape is ruled (a rate on energy, not a meter); figures are open.' }),
  one('hungerRate', 'L', 'Hunger: how much faster does energy drain once you are hungry?', ['×1.25, flat', '×1.25 rising to ×1.5', '×1.5, flat'], { pre: ['×1.25 rising to ×1.5'] }),
  one('repairHold', 'F', 'Field repairs (zip ties, duct tape, stop-leak): does the patch last?', ['Lasts the run', 'Falls off after some hours', 'Falls off on a hard hit', 'Lasts until a shop repairs that part'], { hint: 'items.md §7 leaves this open for duct tape; one rule for all three keeps it legible.' }),
  one('repairClock', 'L', 'Field repairs: how much clock does one use cost?', ['None', '10 min', '15 min', '30 min']),
  one('handOff', 'F', 'Using a quick-slot item while driving: one hand off the wheel for a moment?', ['Yes — steering is weaker for about a second', 'No — free action']),
  one('rewardWho', 'S', 'Bonus-item rewards: who hands the item over?', ['The giver (source) — part of the job offer', 'The receiver (destination) — a tip at delivery', 'Either, set per offer'], { hint: 'Today REWARDS pools are keyed by the giver (data/offers.js).' }),
  one('rewardDest', 'S', 'Can the destination add its own reward pool?', ['No — giver pools only', 'Yes — the destination class adds a pool (a farm tips food, an auto shop tips parts)', 'Later, not now']),
  one('priceRule', 'S', 'Pricing conflict. DESIGN.md (10), ratified 10-14: parts cost what the furthest unlocked region charges. DESIGN.md (11): the day (dayTier) scales costs. You recalled costs being tied to the clock only, with a region giving better income. Which stands?', ['Clock only — retire the furthest-region rule', 'Both: the clock scales every price, the region step applies to parts on top', 'As written: furthest region for parts, clock for the rest'], { hint: 'design-amendments-2026-10-14 §10–11. Nothing is changed until you pick.' }),
  one('patchInflate', 'F', 'Patching is 30 min (ruled). Does that include re-inflating?', ['No — inflating is still extra (bike pump 2 h, compressor 30 min)', 'Yes — 30 min total; the pump and compressor times retire', 'With the compressor it is 30 min total; with only the pump, +2 h']),
  one('eatDriving', 'F', 'Can food be eaten while driving?', ['Snacks only', 'All food']),
  one('protectApply', 'F', 'Cargo protection (bubble wrap, furniture pad, heavy-duty pad): how do you put it on? Your note on bubble wrap, 10-21.', ['A choice on the fragile job card, when you take the job', 'Use it on the load once it is in the bed; spent at delivery']),
  one('vibeCap', 'L', 'Cot + canopy + binoculars together: the most vibe they can add to a bad site', ['+0.3 (of the 0–1 vibe)', '+0.5', 'No shared cap — each item caps itself']),
]
const GLOBAL_RULED = {
  hungerAfter: 'Per food. A standard meal (a burger) holds ~8 h: energy does not drain asleep, so two cover a 16 h day.',
  hungerRate: '×1.25 rising to ×1.5.',
  repairHold: 'Lasts the run — it just adds to the part’s percentage.',
  repairClock: 'Zip ties, duct tape, stop-leak 15 min. Tire patch 30 min. Changing a whole tire (the spare) 2 h; the compressor takes 30 min off, the quick-jack 1 h, and they stack (10-22; was 90 min).',
  handOff: 'No — a free action.',
  rewardWho: 'The receiver, as a tip at delivery.',
  rewardDest: 'Yes: the pool is a 50/50 roll between the giver’s and the destination’s. A fetch uses the giver’s only.',
  vibeCap: '+0.3 of the 0–1 vibe.',
  priceRule: 'Clock only. The furthest-region rule is retired: costs scale with the day; a region gives better income and rewards (10-21).',
  patchInflate: 'Whole-repair times, plugging included: 2 h in all with the bike pump, 30 min in all with a compressor (10-21).',
  eatDriving: 'Yes — all food can be eaten while driving (10-21).',
  shelfSlots: '4 slots per auto shop; every game hour each empty slot rolls (10-22).',
  lifeH: '6–48 h, any length in between equally likely; buying it empties the slot (10-22).',
  repairCap: 'Up to 80%, in 5% steps (10-22).',
  stockWeights: 'Often 10 · sometimes 4 · rarely 1 · hardly ever 0.25 (10-22).',
  stockShared: 'One likelihood per item, shared by the shelf and the rewards (10-22).',
  pFill: '6% an hour — about 2.5 of the 4 slots full on average (10-22).',
  usedCond: '40–85% (10-22).',
  priceEngine: '$60 (10-22).',
  priceRebuild: '$64 — repairing an engine should cost more than swapping in a used one (10-22).',
  priceRadiator: '$22 (10-22).',
  priceWeld: '$22 (10-22).',
  priceHeadlight: '$6 (10-22).',
  pricePlug: '$7 (10-22).',
  priceShopPatch: '$5 (10-22).',
  priceCompressor: '$20 (10-22) — replaces the shop session’s $15 stand-in.',
  priceTireOld: '$7 (10-24).', priceTireStd: '$15 (10-24).', priceTireSport: '$20 (10-24).', priceTireOffroad: '$25 (10-24).',
  priceWelded: '$15 (10-24).', priceZipTies: '$10 (10-24).', priceStopLeak: '$10 (10-24).',
  priceSportSprings: '$15 (10-24).', priceSportShocks: '$15 (10-24).',
}

// FEAT-192 (lane C, 2026-11-08): the four calls before the shelf words switch to rarity tiers. db doc answers/_rarity.
const RARITY_QS = [
  one('legendaryWeight', 'S', '1. Legendary’s weight', ['(A) 0.0625, a quarter of epic: 1 run in 105 at one auto shop (recommended)', '(B) 0.125, half of epic: 1 run in 53'],
    { hint: 'Either way each old shelf word keeps its weight as a tier, so nothing in the game changes odds. Legendary is new and stays empty until the turbo, the supercharger and the V8 arrive. In a reward pool, a legendary under (A) is 1/160 as likely as a common.' }),
  one('doubledRows', 'S', '2. The doubled spring and shock rows', ['(a) Tier them by their word: stock uncommon, sport rare, heavy-duty epic. Half as often as now (recommended)', '(b) Keep a ×2 on those six rows'],
    { hint: 'FEAT-176 merged front and rear into one part each and gave it the pair’s weight: stock 8, sport 2, heavy-duty 0.5. A tier cannot say ×2. Under (a), stock springs at one auto shop go from about 1.2 times a run to about 0.65.' }),
  one('tints', 'S', '3. The icon tint follows the new rarity', ['Accept: the stock engine is tinted epic (recommended)', 'Raise the stock engine to common, so it stays grey'],
    { hint: 'Rarity becomes frequency, so the colour behind each icon follows it. The stock engine goes grey → epic and the helical LSD blue → epic: both are hardly ever on the shelf. Heavy-duty springs and shocks and the sport anti-roll bars go green → epic. About ten more parts move one tier (the list is in FEAT-192). Tools, consumables and camp gear get a tint for the first time.' }),
  one('epicColour', 'S', '4. The epic colour', ['Purple #9b5fd1, between blue and orange (recommended)', 'Another colour: say which in the box'],
    { hint: 'Today’s four are yours (10-20): grey, green, blue, orange. Rarity tints sit outside the UI token palette on purpose. Like the rank colours, rarity is a domain palette with one owner (src/ui-colors.js RARITY_COLOR); UI-STYLE.md lists it.' }),
]
// [old word, weight, tier, weight, one auto shop over a 12-day run, tint (null = new)]
const RARITY_MAP = [['Often', '10', 'common', '10', '~1.5 times', '#8a929b'], ['Sometimes', '4', 'uncommon', '4', '~0.6 times', '#4fa35a'],
  ['Rarely', '1', 'rare', '1', '1 run in 7', '#3f7fd6'], ['Hardly ever', '0.25', 'epic', '0.25', '1 run in 26', '#9b5fd1'],
  ['—', '—', 'legendary', '0.0625 (A)', '1 run in 105', '#e0892c']]

const ITEMS = [
  // ── Food & drink ──
  { name: 'Coffee', cat: 'Food & drink', status: 'shipped', design: 'ratified', sum: 'Shipped: +5 h of energy now, −2 h off the next wake-up (src/day.js, ruled 10-20).',
    ruled: { loan: '+5 h / −2 h (was −3): five hours awake costs about three of sleep, so the cup has to beat that.', sold: 'General store, gas station, food vendor.', rewardFrom: 'Food vendor, gas station.', gate: 'C–B.', price: '$3.', found: 'Never.' }, where: ['foodVendor', 'generalStore', 'gasStation'], reward: { pools: ['foodVendor', 'generalStore'], gates: 'C–B' },
    qs: [one('loan', 'L', 'Keep the loan at +5 h now / −3 h tomorrow?', ['Keep +5 / −3', 'Softer: +4 / −3', 'Steeper: +5 / −4'], { pre: ['Keep +5 / −3'] })] },
  { name: 'Energy drink', cat: 'Food & drink', status: 'wip', design: 'ratified',
    ruled: { debt: 'A crash later the same day.', hit: '+5 h.', crashAfter: '4 h.', crashSize: 'Half the hit (−2.5 h).', sold: 'General store, gas station.', rewardFrom: 'Gas station, general store.', gate: 'C–B.', price: '$4.', found: 'Never.' }, sum: "Coffee's short, steep twin. Must carry a debt, or it is free energy (fish's job).", where: ['gasStation', 'generalStore'],
    qs: [one('debt', 'F', 'What is the debt?', ['A crash later the same day', 'Borrows from tomorrow like coffee, but bigger', 'Both: a crash today and a smaller dock tomorrow']),
         one('hit', 'L', 'Energy back now', ['+3 h', '+5 h (same as coffee)', '+7 h']),
         one('crashAfter', 'L', 'The crash arrives after', ['2 h', '4 h', '6 h']),
         one('crashSize', 'L', 'Crash size', ['Half the hit', 'Equal to the hit', '1.5× the hit'])] },
  { name: 'Chili dog', cat: 'Food & drink', status: 'todo', design: 'ratified', needs: 'hunger',
    ruled: { extra: 'Nothing — a plain meal.', holds: '10 h.', sold: 'Food vendor.', rewardFrom: 'Food vendor.', gate: 'B–A.', price: '$5.', found: 'Never.' }, sum: 'A meal: resets the hunger clock. Already a REWARDS id. Spoils in 16 h (10-21). In the game (10-23): +5 h, the crash 4 h later; a reward from the gas station and general store.', where: ['foodVendor'], reward: { pools: ['foodVendor'], gates: 'B–A' },
    qs: [one('extra', 'F', 'Beyond resetting hunger, what does it do?', ['Nothing — a plain meal', 'Greasy: sleepy a few hours later', 'A small energy bump now']),
         one('holds', 'L', 'How long it holds off hunger', ['4 h', '6 h', '8 h'])] },
  { name: 'Dinner meal', cat: 'Food & drink', status: 'wip', design: 'ratified', needs: 'hunger', sum: 'Renamed from diner meal (10-21). One generic sit-down meal, a menu item at the food vendor; eaten there. As a reward it is a dinner invitation (10-22). Built (10-23): a reward on any job from residences, farms and the food vendor; the result card asks stay for dinner (30 min) or decline. Being fed waits on hunger.', where: ['foodVendor'], reward: { pools: ['residence', 'foodVendor', 'farm'], gates: 'C–B' },
    ruled: { menu: 'One generic meal — a menu item at the food vendor.', holds: '8 h.', eatTime: '30 min.', toGo: 'Eat-in only: a stop with a purpose.', sold: 'Food vendor.', price: '$5–10.', found: 'Never.', gate: 'C–B.',
      rewardFrom: 'Residence, food vendor, farm — as an invitation: the customer asks you to join them for dinner. Optional; 30 min; you are fully fed (10-22).' },
    qs: [one('menu', 'F', 'Menu shape', ['One generic meal', 'Breakfast / lunch / dinner by time of day', 'Hearty or greasy (two choices)']),
         one('holds', 'L', 'How long it holds off hunger', ['6 h', '8 h', '10 h', '12 h']),
         one('eatTime', 'L', 'Time to eat (clock cost)', ['15 min', '30 min', '45 min', '1 h']),
         one('toGo', 'S', 'Eat-in only, or to go?', ['Eat-in only (a stop with a purpose)', 'To go allowed (it goes on the spoilage clock)'])] },
  { name: 'Burger', cat: 'Food & drink', status: 'todo', design: 'ratified', needs: 'hunger', sum: 'New (you, 10-21): the standard meal, its own item at the food vendor. Two of them cover a waking day.', where: ['foodVendor'],
    ruled: { holds: '~8 h — the standard meal every other hold is measured against.', sold: 'Food vendor.', fresh: '16 h, like the chili dog (10-21).', price: '$5.', gate: 'C–B.', rewardFrom: 'Food vendor.', found: 'Never.' },
    qs: [one('holds', 'L', 'How long it holds off hunger', ['6 h', '8 h', '10 h']),
         one('fresh', 'L', 'Spoils after', ['8 h', '16 h (like the chili dog)', '24 h'])] },
  { name: 'Packed lunch', cat: 'Food & drink', status: 'todo', design: 'ratified', needs: 'hunger, spoilage', sum: 'Never sold: a reward from homes, farms and the food vendor. Fresh for a day; a standard meal’s hold.', where: [], reward: { pools: ['residence', 'farm', 'foodVendor'], gates: 'B–A' },
    ruled: { fresh: '24 h.', holds: '8 h.', sold: 'Not sold.', price: 'Not sold — worth $6.', rewardFrom: 'Residence, farm, food vendor.', gate: 'B–A.', found: 'Never.' },
    qs: [one('fresh', 'L', 'Fresh for', ['6 h (turns by afternoon)', '8 h', '12 h', '24 h']),
         one('holds', 'L', 'How long it holds off hunger', ['4 h', '6 h', '8 h'])] },
  { name: 'Groceries', cat: 'Food & drink', status: 'todo', design: 'ratified', needs: 'hunger, spoilage', sum: 'A delayed meal (you, 10-20): bought at the general store or a farm, cooked into a meal at camp with the cooking kit. Still spoils. Every figure set 10-21.', where: ['generalStore'],
    ruled: { needsKit: 'Cooked at camp, only with the cooking kit.', sold: 'General store and farms (10-21).', fresh: '24 h.', meals: '1.', cookTime: '+30 min.', price: '$5.', rewardFrom: 'Farm, general store.', gate: 'B–A.', found: 'Never.', holds: '10 h (10-21).', cooler: 'Yes — the same ×1/6 as fish.', when: 'Evening or morning, before you break camp.', kitBonus: 'No — cooking groceries is the kit’s whole bonus; the kit is the only way to cook them.' },
    qs: [one('needsKit', 'F', 'Without the cooking kit', ['Can’t be eaten', 'Eaten cold: a weaker meal']),
         one('holds', 'L', 'How long the cooked meal holds off hunger', ['6 h', '8 h (a standard meal)', '10 h', '12 h']),
         one('fresh', 'L', 'Fresh for (uncooled)', ['24 h', '48 h', '72 h'], { hint: 'Fish keeps ~6 h; a packed lunch 24 h.' }),
         one('cooler', 'F', 'Does the cooler slow it?', ['Yes — the same rate multiplier as fish', 'No — groceries keep on their own clock']),
         one('meals', 'L', 'Meals per bag', ['1', '2 (dinner + breakfast)', '3']),
         one('when', 'F', 'When you can cook it', ['Evening only, when you make camp', 'Evening or morning, before you break camp']),
         one('cookTime', 'L', 'Clock cost to cook', ['Inside the 30 min make-camp chore', '+30 min', '+1 h']),
         one('kitBonus', 'F', 'The kit’s flat bonus to food effects', ['Applies to the cooked meal too', 'No — cooking groceries is the kit’s whole bonus'])] },
  { name: 'Potato', cat: 'Food & drink', status: 'todo', design: 'ratified', needs: 'hunger', sum: 'New (you, 10-21): inedible raw. Cooked on the campfire — the only food you can cook without the cooking kit — it is a decent meal. Every figure set 10-22.', where: ['generalStore'], reward: { pools: ['farm'] },
    ruled: { raw: 'Inedible until cooked.', sold: 'General store.', rewardFrom: 'Farm.', holds: '4 h.', cookTime: '+30 min.', fresh: 'Raw never spoils; cooked keeps 24 h.', kit: 'The kit’s food bonus applies to it.', fish: 'Yes — fish cooks on the campfire too.', stack: '5.', gate: 'C–B.', price: 'Under $5.', found: 'Never.' },
    qs: [one('raw', 'F', 'Raw', ['Inedible until cooked', 'Edible raw, a weak snack']),
         one('holds', 'L', 'How long the cooked potato holds off hunger', ['4 h', '6 h', '8 h (a standard meal)'], { hint: 'A burger holds ~8 h, a snack 2–3 h, groceries 10 h.' }),
         one('cookTime', 'L', 'Clock cost to cook it', ['Inside the 30 min make-camp chore', '+30 min', '+1 h']),
         one('fresh', 'L', 'Keeps for', ['72 h', '1 week', 'Never spoils']),
         one('kit', 'F', 'With the cooking kit', ['The kit’s food bonus applies to it', 'No difference']),
         one('fish', 'F', 'items.md §1b has you build a fire and cook a fresh catch on the spot. Does that stay?', ['Yes — fish cooks on the campfire too', 'No — the potato is the only campfire food; fish needs the cooking kit']),
         one('stack', 'L', 'How many per slot', ['1', '3', '5'])] },
  { name: 'Bag of peanuts', cat: 'Food & drink', status: 'todo', design: 'ratified', needs: 'hunger', sum: 'A gas-station snack (split out 10-21). Eaten on the move, like all food. Holds 3 h, stacks 3 (10-21).', where: ['gasStation'],
    ruled: { sold: 'Gas station.', holds: '3 h.', stack: '3.', price: 'Under $5.', rewardFrom: 'Gas station, general store.', gate: 'C–B.', found: 'Rare roadside find, near gas stations — less rare than the other snacks.' },
    qs: [one('holds', 'L', 'How long it holds off hunger', ['2 h', '3 h', '4 h'], { hint: 'My guess at the pairing: peanuts 4 h × 3, candy bar 3 h × 4, spicy chips 3 h × 4, gummy worms 2 h × 5.' }),
         one('stack', 'L', 'How many per slot', ['3', '4', '5'])] },
  { name: 'Gummy worms', cat: 'Food & drink', status: 'todo', design: 'ratified', needs: 'hunger', sum: 'A gas-station snack (split out 10-21). Eaten on the move, like all food. Holds 2 h, stacks 5 (10-21).', where: ['gasStation'],
    ruled: { sold: 'Gas station.', holds: '2 h.', stack: '5.', price: 'Under $5.', rewardFrom: 'Gas station, general store.', gate: 'C–B.', found: 'Rare roadside find, near gas stations.' },
    qs: [one('holds', 'L', 'How long it holds off hunger', ['2 h', '3 h', '4 h'], { hint: 'My guess at the pairing: peanuts 4 h × 3, candy bar 3 h × 4, spicy chips 3 h × 4, gummy worms 2 h × 5.' }),
         one('stack', 'L', 'How many per slot', ['3', '4', '5'])] },
  { name: 'Spicy chips', cat: 'Food & drink', status: 'todo', design: 'ratified', needs: 'hunger', sum: 'A gas-station snack (split out 10-21). Eaten on the move, like all food. Holds 3 h, stacks 3 (10-21).', where: ['gasStation'],
    ruled: { sold: 'Gas station.', holds: '3 h.', stack: '3.', price: 'Under $5.', rewardFrom: 'Gas station.', gate: 'C–B.', found: 'Rare roadside find, near gas stations.' },
    qs: [one('holds', 'L', 'How long it holds off hunger', ['2 h', '3 h', '4 h'], { hint: 'My guess at the pairing: peanuts 4 h × 3, candy bar 3 h × 4, spicy chips 3 h × 4, gummy worms 2 h × 5.' }),
         one('stack', 'L', 'How many per slot', ['3', '4', '5'])] },
  { name: 'Candy bar', cat: 'Food & drink', status: 'todo', design: 'ratified', needs: 'hunger', sum: 'A gas-station snack (split out 10-21). Eaten on the move, like all food. Holds 3 h, stacks 4 (10-21).', where: ['gasStation'],
    ruled: { sold: 'Gas station.', holds: '3 h.', stack: '4.', price: 'Under $5.', rewardFrom: 'Gas station.', gate: 'C–B.', found: 'Rare roadside find, near gas stations.' },
    qs: [one('holds', 'L', 'How long it holds off hunger', ['2 h', '3 h', '4 h'], { hint: 'My guess at the pairing: peanuts 4 h × 3, candy bar 3 h × 4, spicy chips 3 h × 4, gummy worms 2 h × 5.' }),
         one('stack', 'L', 'How many per slot', ['3', '4', '5'])] },
  { name: 'Salmon', cat: 'Food & drink', status: 'todo', design: 'proposed', blocked: 'fishing', src: false, sum: 'A fish species (split out 10-21). Energy that is never repaid. ~6 h fresh uncooled, ~36 h in the cooler. Species carry different effects.',
    qs: [many('effect', 'F', 'What sets it apart from the other fish', ['More energy back', 'Holds hunger longer', 'Keeps longer before it turns', 'Worth more sold or delivered']),
         one('water', 'S', 'Where it bites', ['Fast cold rivers', 'Lakes and ponds', 'Slow, warm, muddy water', 'Anywhere'])] },
  { name: 'Rainbow trout', cat: 'Food & drink', status: 'todo', design: 'proposed', blocked: 'fishing', src: false, sum: 'A fish species (split out 10-21). Energy that is never repaid. ~6 h fresh uncooled, ~36 h in the cooler. Species carry different effects.',
    qs: [many('effect', 'F', 'What sets it apart from the other fish', ['More energy back', 'Holds hunger longer', 'Keeps longer before it turns', 'Worth more sold or delivered']),
         one('water', 'S', 'Where it bites', ['Fast cold rivers', 'Lakes and ponds', 'Slow, warm, muddy water', 'Anywhere'])] },
  { name: 'Brown trout', cat: 'Food & drink', status: 'todo', design: 'proposed', blocked: 'fishing', src: false, sum: 'A fish species (split out 10-21). Energy that is never repaid. ~6 h fresh uncooled, ~36 h in the cooler. Species carry different effects.',
    qs: [many('effect', 'F', 'What sets it apart from the other fish', ['More energy back', 'Holds hunger longer', 'Keeps longer before it turns', 'Worth more sold or delivered']),
         one('water', 'S', 'Where it bites', ['Fast cold rivers', 'Lakes and ponds', 'Slow, warm, muddy water', 'Anywhere'])] },
  { name: 'Catfish', cat: 'Food & drink', status: 'todo', design: 'proposed', blocked: 'fishing', src: false, sum: 'A fish species (split out 10-21). Energy that is never repaid. ~6 h fresh uncooled, ~36 h in the cooler. Species carry different effects.',
    qs: [many('effect', 'F', 'What sets it apart from the other fish', ['More energy back', 'Holds hunger longer', 'Keeps longer before it turns', 'Worth more sold or delivered']),
         one('water', 'S', 'Where it bites', ['Fast cold rivers', 'Lakes and ponds', 'Slow, warm, muddy water', 'Anywhere'])] },

  // ── Consumables ──
  { name: 'Mounted tire', key: 'sparetire', cat: 'Consumables', status: 'wip', design: 'ratified', sum: 'Renamed from Spare tire (you, 10-23); the id stays spareTire. In the game (FEAT-122). Fitting is a 2 h timeskip that clears the flat (10-22, was 90 min; the compressor takes 30 min off, the quick-jack 1 h); the fit is built on feature/parts (parked only), where a new spare costs $25 at the service center, as ruled. Two items: worn and new. Priced as its parts (you, 10-23): shelf = tire price × condition + a new wheel + the $2 bead job (new $25); sold back, half of each part’s value at its own condition. Desc: “A tire mounted on a wheel.” Wheels and tires are separate parts now (10-21), so the spare is the mounted pair, 21 kg (the 12 kg tire + the 9 kg wheel; you, 10-23: “whichever is the realistic one” — was 18), and fitting it fixes a bent rim too. Shop tire work (10-23): a bead job (mount or unmount) is $2 and 15 min, a hub swap $1 and 10 min. A mounted tire onto a corner is 2 hub swaps; a loose tire or wheel onto a corner is 2 hub + 2 bead; splitting or combining a mounted tire is 1 bead job. It is an ordinary inventory part, one slot (parts never go in the bed); after a swap the flat pair takes the slot the spare left.', where: ['autoShop'], reward: { pools: ['autoShop', 'strandedMotorist'], gates: 'A–S' },
    ruled: { jack: 'Self-contained — the truck always has the factory jack.', cond: 'Two items in different pools: worn (50–80%) and new.', donut: 'No — full-size only.', sold: 'Auto shop.', rewardFrom: 'Auto shop, stranded motorist.', gate: 'A–S.', price: 'New ~$25, worn ~$15.', found: 'Rare roadside find.' },
    qs: [one('jack', 'F', 'Does fitting need the jack?', ['No — self-contained', 'Needs the quick-jack', 'The jack shortens the 90 min']),
         one('cond', 'L', 'Condition of a spare', ['New (100%)', 'Half-worn, like the jalopy', 'Rolled per find']),
         one('donut', 'F', 'A space-saver too?', ['No — full-size only', 'Yes — a cheap donut, slow and short-lived'])] },
  { name: 'Tire plug kit', cat: 'Consumables', status: 'wip', design: 'ratified', sum: 'In the game files (10-21): catalog row tirePlugKit and its thumbnail. Fixes the hole, not the wear. The whole repair is 2 h by hand, 30 min with the compressor. The repair is built (08baccc5), on main since 10-24.', where: ['autoShop'], reward: { pools: ['autoShop', 'gasStation', 'workSite'], gates: 'B–A' },
    ruled: { plugs: 'Renamed from tire patches — same function.', perKit: 'One plug.', sold: 'Auto shop.', rewardFrom: 'Auto shop, gas station, work site.', gate: 'B–A.', price: '$5–10.', found: 'Rare roadside find.' },
    qs: [one('plugs', 'F', 'Patches or plugs?', ['Rename to Tire plug kit — same function', 'Keep patches, add plugs as a second item', 'Keep patches only']),
         one('perKit', 'L', 'Uses per kit', ['1', '3', '5'])] },
  { name: 'Spare air filter', thumb: 'airFilter', cat: 'Consumables', status: 'wip', design: 'ratified', sum: 'Built as you ruled it on feature/parts (f5fa9cf9), as the air filter part: “Fit it — 15 min” from the inventory, and the old filter comes off into the inventory with its own condition. $10; a B–A reward from the auto shop and the gas station.', where: ['autoShop'], reward: { pools: ['autoShop', 'gasStation'], gates: 'B–A' },
    ruled: { fitTime: '15 min.', restore: 'The spare’s own condition: each spare filter carries one, like the spare tire. New from the shop.', sold: 'Auto shop.', rewardFrom: 'Auto shop, gas station.', gate: 'B–A.', price: '$10.', found: 'Rare roadside find — never in great condition.' },
    qs: [one('fitTime', 'F', 'Fitting time', ['None', '15 min', '30 min']),
         one('restore', 'L', 'Restores the filter to', ['100%', '75%'])] },
  { name: 'Zip ties', cat: 'Consumables', status: 'wip', design: 'ratified', sum: 'Field repair on light parts and the radiator: 10% per use, 5 per pack; 15 min, lasts the run. In the game (10-23): a live auto-shop reward. The repair is built on feature/parts: picked on the damage screen, 15 min a use, never past 80% (a stand-in: no cap was ruled).', where: ['generalStore', 'autoShop'],
    ruled: { restore: '10%.', uses: '5.', tracks: 'Headlights, body panels and the radiator.', sold: 'General store, auto shop.', rewardFrom: 'Auto shop.', gate: 'B–A.', price: '$5–10.', found: 'Rare roadside find.' },
    qs: [one('restore', 'L', 'Restore per use', ['5%', '10%', '15%'], { pre: ['10%'] }),
         one('uses', 'L', 'Uses per pack', ['3', '5', '10']),
         many('tracks', 'F', 'Which damage tracks can it patch?', ['Headlights', 'Body panels', 'Bed parts'], { pre: ['Headlights', 'Body panels'] })] },
  { name: 'Duct tape', cat: 'Consumables', status: 'wip', design: 'ratified', sum: 'Field repair on body panels: 20% per use, 3 per roll; 15 min, lasts the run. In the game (10-23): a live reward from the general store, gas station and auto shop. The repair is built on feature/parts: picked on the damage screen, 15 min a use, never past 80% (a stand-in: no cap was ruled).', where: ['generalStore'],
    ruled: { restore: '20%.', uses: '3.', sold: 'General store.', rewardFrom: 'Auto shop, gas station, general store.', gate: 'B–A.', price: '$5–10.', found: 'Rare roadside find.' },
    qs: [one('restore', 'L', 'Restore per use', ['15%', '25%', '35%'], { pre: ['25%'] }),
         one('uses', 'L', 'Uses per roll', ['2', '4', '6'])] },
  { name: 'Stop-leak', cat: 'Consumables', status: 'wip', design: 'ratified', sum: 'Restores 15% radiator condition = cooling capacity under FEAT-51, never past 50%; one use; 15 min, lasts the run. In the game (10-23): parked, a 15 min stop; a reward from the auto shop and gas station.', where: ['autoShop', 'gasStation'],
    ruled: { cap: '50%.', uses: '1.', sold: 'Gas station, auto shop.', rewardFrom: 'Auto shop, gas station.', gate: 'B–A.', price: '$5–10.', found: 'Never.' },
    qs: [one('cap', 'L', 'The most it can patch the radiator up to', ['No cap', '60%', '75%']),
         one('uses', 'L', 'Uses per bottle', ['1', '2'])] },
  { name: 'Emergency gas', cat: 'Consumables', status: 'wip', design: 'ratified', sum: '2 gal RotoPax, single use — the mid-tier fuel reward (B–A). In the inventory; fuel shipped 10-17, the pour is unbuilt.', where: ['gasStation'], reward: { pools: ['gasStation', 'strandedMotorist'], gates: 'B–A' },
    ruled: { pour: 'Parked only, a 10 min timeskip.', refill: 'Gone — single use.', sold: 'Gas station.', rewardFrom: 'Gas station, stranded motorist.', gate: 'B–A.', price: '$5–10.', found: 'Never.' },
    qs: [one('pour', 'F', 'Pouring it', ['Instant from the quick slot (stopped)', '5 min timeskip', '15 min timeskip']),
         one('refill', 'F', 'After it is poured', ['Gone — single use', 'The can stays; refill at a pump for the fuel price', 'Becomes a separate refillable jerry can item'])] },
  { name: 'Jerry can', cat: 'Consumables', status: 'wip', design: 'ratified', sum: 'New (you, 10-21): a refillable 5 gal can — pour it into the tank, refill it at any pump. A top-tier reward, rarely sold. Pouring makes a glug glug glug, like the emergency gas (your note, 10-22). Built on feature/parts (10-23): poured parked in 10 min, the can stays; a pump fills it after the tank; an A–S gas-station reward. Not built: the gas-station sale (no shelf there) and the roadside find.', where: [], reward: { pools: ['gasStation'], gates: 'A–S' },
    ruled: { refill: 'Refill at any pump, for the fuel price.', cap: '5 gal.', pour: 'Parked, 10 min, like the emergency gas.', mass: '16 kg full: 14 kg of gas + a 2 kg plastic can (10-24; was a 4 kg steel can).', sold: 'Gas station, rarely.', rewardFrom: 'Gas station.', gate: 'A–S.', price: '$30.', found: 'Very rare roadside find.' },
    qs: [one('cap', 'L', 'Holds', ['5 gal']),
         one('refill', 'F', 'After it is poured', ['Refill at any pump, for the fuel price']),
         one('pour', 'F', 'Pouring it', ['Parked, 10 min (like the emergency gas)', 'Parked, 15 min (more fuel)', 'Parked, 20 min']),
         one('mass', 'L', 'Mass when full', ['16 kg (14 kg of gas + a 2 kg plastic can)', 'Ignore the fuel mass — the can only'])] },
  { name: 'Bubble wrap', cat: 'Consumables', status: 'todo', design: 'ratified', needs: 'cargo protection', sum: '1 use, any fragile item: thresholds ×2 (FEAT-116). Effects scale the item’s own shockFloorG / breakG.', where: ['generalStore'],
    ruled: { mult: '×2.', spent: 'Spent by the job it protects. How you put it on is the cross-cutting question at the top.', sold: 'General store.', rewardFrom: 'Work site, and fragile jobs.', gate: 'A–S.', price: 'Under $5.', found: 'Never.' },
    qs: [one('mult', 'L', '"High threshold increase" means', ['×1.5', '×2', '×3']),
         one('spent', 'F', 'When is a use spent?', HOLD_PER_USE)] },
  { name: 'Furniture pad', cat: 'Consumables', status: 'todo', design: 'ratified', needs: 'cargo protection', sum: '3 uses, furniture-tagged items: thresholds ×1.3 and 25% less damage (10-22). A use is spent when you take the job.', where: ['generalStore'],
    ruled: { mult: '×1.3.', red: '25%.', spent: 'When you take the job — it is wrapped for that job.', sold: 'General store.', rewardFrom: 'Farm, work site, general store, gas station, auto shop, and freight jobs.', gate: 'B–A.', price: '$10.', found: 'Never.' },
    qs: [one('mult', 'L', '"Low threshold increase" means', ['×1.2', '×1.3', '×1.5']),
         one('red', 'L', '"Low damage reduction" means', ['15%', '25%', '35%']),
         one('spent', 'F', 'When is a use spent?', HOLD_PER_USE)] },
  { name: 'Heavy-duty pad', cat: 'Consumables', status: 'todo', design: 'ratified', needs: 'cargo protection', sum: '3 uses, any fragile item: 50% less damage (10-22). Never sold — a reward only. A use is spent when you take the job.', where: ['generalStore', 'autoShop'],
    ruled: { red: '50%.', spent: 'When you take the job — it is wrapped for that job.', sold: 'Not sold.', rewardFrom: 'Farm, work site, gas station, auto shop, general store, and freight jobs (rare).', gate: 'A–S.', price: '$10–30.', found: 'Never.' },
    qs: [one('red', 'L', '"Medium damage reduction" means', ['30%', '40%', '50%']),
         one('spent', 'F', 'When is a use spent?', HOLD_PER_USE)] },
  { name: 'Ice', cat: 'Consumables', status: 'todo', design: 'ratified', needs: 'spoilage', sum: 'The cooler’s running cost (10-21): refill it every three days. $5 at the gas station and the general store; never a reward (10-22).', where: ['gasStation', 'generalStore'],
    ruled: { coolerCost: 'Ice — the cooler needs refilling every three days (10-21).', lasts: '72 h (three days).', sold: 'Gas station, general store.', rewardFrom: 'None.', gate: 'Not a reward.', price: '$5.', found: 'Never.' },
    qs: [one('coolerCost', 'F', 'The cooler’s running cost (items.md §2, your call)', ['Ice — bought, melts on the clock', 'Bed volume — competes with freight', 'Ice and volume', 'A slot and nothing else']),
         one('lasts', 'L', 'A bag of ice lasts', ['12 h', '24 h', '36 h'])] },
  { name: 'Dynamite', cat: 'Consumables', status: 'todo', design: 'blocked', blocked: 'hazards, cuts', src: false, sum: 'Clears one hazard on one cut, once.',
    qs: [one('keep', 'F', 'Keep it on the list?', ['Keep — build after hazards and cuts', 'Cut'])] },

  // ── Tools ──
  { name: 'Bike pump', cat: 'Tools', status: 'todo', design: 'ratified', src: false, sum: 'Always in the truck, never an item. Plug + pump is 2 h in all. Its icon (rendered 10-21) goes on the repair card’s button.',
    ruled: { shown: 'No — the repair offers a “Pump the tire by hand” button with a small pump pictogram: always there, 2 h.' },
    qs: [one('shown', 'F', 'Shown in the inventory?', ['Yes, taking no slot', 'No — the action just exists'])] },
  { name: 'Compressor', priceIn: 'shelf', cat: 'Tools', status: 'wip', design: 'ratified', sum: 'In the game files (10-21): catalog row compressor and its thumbnail. If you own it, an “Inflate tire” button with its icon sits beside the hand pump: the whole repair is 30 min instead of 2 h. It also takes 30 min off the 2 h spare change, stacking with the quick-jack (10-22). $20.', where: ['autoShop'],
    ruled: { mass: '4 kg (12 V portable).', engine: 'No.', sold: 'Auto shop, rarely.', rewardFrom: 'Auto shop, work site (rare).', gate: 'A–S.', found: 'Never.' },
    qs: [one('mass', 'L', 'Mass', ['4 kg (12 V portable)', '8 kg', '15 kg (pancake tank)'], { pre: ['4 kg (12 V portable)'] }),
         one('engine', 'F', 'Needs the engine running?', ['Yes — idles, burns a little fuel', 'No'])] },
  { name: 'Quick-jack', cat: 'Tools', status: 'wip', design: 'ratified', sum: 'Roadside lift: takes 1 h off the 2 h spare change, and stacks with the compressor’s 30 min (10-22). It does not shorten a plug repair — you don’t need to jack to plug (10-22).', where: ['autoShop'],
    ruled: { what: '−1 h off changing a whole tire (the spare): 2 h → 1 h, stacking with the compressor (10-22).', sold: 'Auto shop.', rewardFrom: 'Auto shop, stranded motorist.', gate: 'A–S.', price: '$30.', found: 'Never.' },
    qs: [one('mass', 'L', 'Mass', ['11 kg (aluminium racing jack)', '15 kg (small steel trolley jack)', '25 kg (big floor jack)'], { pre: ['15 kg (small steel trolley jack)'], hint: 'In the game files now (data/items.js) at 15 kg as a stand-in.' }), one('what', 'F', 'What is it for?', ['Required to fit the spare or patch', 'Halves roadside timeskips', 'Merge into the hi-lift — one tool', 'Cut'])] },
  { name: 'Hi-lift jack', cat: 'Tools', status: 'todo', design: 'proposed', sum: 'Rights a rolled truck where it lies: a roll torque for 2–5 s, live in the physics, in the direction you pick, with a cooldown (10-22).', where: ['autoShop'],
    ruled: { gate: 'A–S (10-24).', price: '$10–30 (10-24).', found: 'Never (10-24).', when: 'Any roll the death check did not end. It applies a roll torque for a set time (2–5 s) to a truck that is not on its wheels; a cooldown stops abuse; it will not flip the truck in every case; you pick the direction (10-22).', time: 'No timeskip — it happens live in the physics, before your eyes (10-22).', mass: '13 kg (a real 48″ hi-lift).', sold: 'Auto shop.', rewardFrom: 'Auto shop, stranded motorist.' },
    qs: [one('when', 'F', 'When is a rollover recoverable? (SM-INV-1: death is crash or breakdown)', ['At rest with no part below a damage threshold', 'The engine still runs after the roll', 'Low-speed rolls only', 'Any roll the death check did not end']),
         one('time', 'L', 'Righting the truck takes', ['30 min', '1 h', '2 h']),
         one('mass', 'L', 'Mass', ['13 kg (a real 48″ hi-lift)', '20 kg'])] },
  { name: 'Cooler', cat: 'Tools', status: 'todo', design: 'ratified', needs: 'spoilage', sum: 'A rate multiplier on the spoilage clock. Its running cost is asked on the Ice row.',
    ruled: { mult: '×1/6 — fish keeps ~36 h instead of ~6 h.', holds: '4 fish.', sold: 'General store, tackle shop.', price: '$10–30.', rewardFrom: 'Tackle shop.', gate: 'A–S.', found: 'Rare roadside find — rarer than the common ones.', notes: 'Runs on ice: refill it every three days (Ice row).' }, where: ['tackleShop', 'generalStore'],
    qs: [one('mult', 'L', 'Spoilage rate multiplier', ['×0.2 (fish keeps ~24 h)', '×0.25', '×0.33'], { pre: ['×0.2 (fish keeps ~24 h)'] }),
         one('holds', 'F', 'How much it holds', ['4 fish', '8 fish', 'No limit'])] },
  { name: 'Ice King', cat: 'Tools', status: 'todo', design: 'ratified', needs: 'spoilage', sum: 'The second cooler, renamed from better cooler (10-22): fish keeps ~48 h, and its ice lasts 5 days. Both coolers can be carried.', where: ['tackleShop'],
    ruled: { mult: '×1/8 — fish keeps ~48 h; and its ice lasts 5 days (10-22).', stack: 'Both can be carried.', sold: 'Tackle shop, general store — very rare.', rewardFrom: 'Tackle shop, residence.', gate: 'S only.', price: '$30–100.', found: 'Never.' },
    qs: [one('mult', 'L', 'Spoilage rate multiplier (the first cooler is now ×1/6, 36 h)', ['×1/8 (fish keeps ~48 h)', '×1/10 (~60 h)', '×1/12 (~72 h)']),
         one('stack', 'F', 'Replaces the cooler, or both can be carried?', ['Replaces', 'Both can be carried'])] },
  { name: 'Fishing gear', cat: 'Tools', status: 'todo', design: 'post-alpha', blocked: 'fishing', sum: 'Required for fishing (FEAT-37). Your note (10-22): probably three rods — Basic, Advanced and Professional. Tap it to confirm.', where: ['tackleShop'],
    qs: [one('tiers', 'F', 'Shape', ['One rod', 'Rod tiers (cheap / good)', 'Three rods: Basic, Advanced, Professional', 'Rod + lures as consumables'], { pre: ['Three rods: Basic, Advanced, Professional'] })] },
  { name: 'Rubber bed mat', cat: 'Tools', status: 'todo', design: 'ratified', sum: 'Raises cargo-to-bed friction: stops sliding, not bouncing. The lesser bedliner: μ 0.30 against its 0.60. Still needs an in-game visual (10-22).', where: ['generalStore', 'autoShop'],
    ruled: { lesser: 'Grips less than the bedliner.', mu: '0.30.', sold: 'Auto shop.', rewardFrom: 'Firewood yard.', gate: 'B–A.', price: '$5–10.', found: 'Never.' },
    qs: [one('lesser', 'F', 'Why it is the lesser option (undecided in items.md)', ['Grips less than the bedliner', 'Wears out', 'Both']),
         one('mu', 'L', 'Bed friction μ (today 0.15)', ['0.30', '0.45', '0.60'])] },
  { name: 'Chain', cat: 'Tools', status: 'cut', design: 'cut', src: false, sum: 'Cut (DEC-504, 11-25): the log-drag mission is gone. Was the log drag’s one-sided distance constraint.',
    qs: [one('who', 'F', 'Carried item, or supplied by the mission?', ['Supplied by the log-drag mission — not an item', 'An item you must own to take the job', 'The mission lends one; owning yours opens more jobs']),
         many('from', 'S', 'If it is an item, where from?', ['Auto shop', 'General store', 'Haul yard'])] },
  { name: 'Chainsaw', cat: 'Tools', status: 'todo', design: 'blocked', blocked: 'region 2', src: false, sum: 'Not a general item.',
    qs: [one('keep', 'F', 'Keep it?', ['Region-2 choice: tow the log or cut it', 'Cut'])] },
  { name: 'Cargo net', cat: 'Tools', status: 'todo', design: 'blocked', blocked: 'physics idea', src: false, sum: 'Light items caught, heavy ones break through.',
    qs: [one('keep', 'F', 'Keep it?', ['Keep as an idea (a drag field over the bed opening)', 'Cut'])] },

  // ── Navigation ──
  { name: 'GPS unit', cat: 'Navigation', status: 'todo', design: 'post-alpha', sum: 'Your note (10-22): it is a minimap, shown alongside FEAT-39’s in-world chevrons, not instead of them. The overlay ships; story mode boots with it off until owned. Never an ETA. Strictly per run; uncommon.', where: ['generalStore', 'autoShop'],
    ruled: { persist: 'Strictly per run — re-find it every run.', rarity: 'Uncommon.', sold: 'Auto shop, rarely.', rewardFrom: 'Auto shop, stranded motorist.', gate: 'A–S.', price: '$10–30.' },
    qs: [one('persist', 'F', 'Per run, or literacy?', ['Strictly per run — re-find it every run', 'Per run, but where one sells is literacy that carries over']),
         one('rarity', 'S', 'How common?', ['Common — the convenience item', 'Uncommon'])] },
  { name: 'Destination beacon', cat: 'Navigation', status: 'todo', design: 'idea', sum: 'A beam rising from the destination — bearing, not route.', where: ['generalStore'],
    qs: [one('mode', 'F', 'Always on, or activated?', ['Always on while carried', 'A timed charge from a quick slot', 'Lights for one job']),
         one('fog', 'F', 'At night and in fog', ['Fades with fog like everything else', 'Cuts through fog — that is its job', 'Brighter at night'])] },
  { name: 'Shortcut GPS', cat: 'Navigation', status: 'todo', design: 'ratified', blocked: 'cuts, spirits', src: false, sum: 'Draws the cuts the Shortcut has revealed. Very rare.',
    qs: [one('from', 'S', 'Where it comes from', ['A barn-find event only', 'A rare mission reward', 'The Shortcut gives it'])] },
  { name: 'CB radio', cat: 'Navigation', status: 'todo', design: 'proposed', blocked: 'hazards', sum: 'Hazard reports on the Highway’s roads (FEAT-119).', where: ['autoShop'], qs: [] },

  // ── Camp gear ──
  { name: 'Bedroll', cat: 'Camp gear', status: 'wip', design: 'kit', src: false, sum: 'Starting kit, no bonus. In the inventory; the camp-render model is still owed.', qs: [] },
  { name: 'Air mattress', cat: 'Camp gear', status: 'wip', design: 'ratified', sum: 'Sleeping item, +5% recovery. Replaces the bedroll. In the game (10-23): the bonus works at camp; no way to get it until the general store sells.', where: ['generalStore'],
    qs: [one('downside', 'F', 'Any catch?', ['None', 'Can puncture on rough sites', 'Must be inflated (pump time)'])] },
  { name: 'Sleeping pad', cat: 'Camp gear', status: 'wip', design: 'ratified', sum: 'Sleeping item, +10% recovery. Replaces the bedroll. In the game (10-23): the bonus works at camp; no way to get it until the general store sells.', where: ['generalStore'], qs: [] },
  { name: 'Deluxe sleeping pad', cat: 'Camp gear', status: 'wip', design: 'ratified', sum: 'Sleeping item, +15% recovery — the best bed. In the game (10-23): the bonus works at camp; no way to get it until the general store sells.', where: ['generalStore'], qs: [] },
  { name: 'Blanket', cat: 'Camp gear', status: 'wip', design: 'ratified', sum: 'Add-on, own slot: +5% recovery. In the game (10-23): the bonus works at camp; no way to get it until the general store sells.', where: ['generalStore'], qs: [] },
  { name: 'Sleeping bag', cat: 'Camp gear', status: 'wip', design: 'ratified', sum: 'Add-on, own slot: +10% recovery. Renders with the bed — layered variants with the blanket are owed (your note, 10-20). In the game (10-23): the bonus works at camp; no way to get it until the general store sells.', where: ['generalStore'], qs: [] },
  { name: 'Tent', cat: 'Camp gear', status: 'todo', design: 'idea', needs: 'camp render', sum: 'Model done (ASSET-23). Open since 10-16: is it a % bonus like the bed?', where: ['generalStore'],
    qs: [one('shape', 'F', 'What the tent does', ['+% recovery, add-on slot like the bag', 'Vibe assist (shelter from an exposed site)', 'Both']),
         one('size', 'L', 'If a % bonus', ['+10%', '+15%', '+20%', '+25%']),
         one('render', 'F', 'In the rendered camp', ['The bed goes inside the tent', 'The tent stands beside the bed kit'])] },
  { name: 'Cot', cat: 'Camp gear', status: 'todo', design: 'idea', needs: 'camp render', sum: 'Vibe: fills part of the site’s flatness deficit.', where: ['generalStore'],
    qs: [one('fill', 'L', 'Share of the flatness deficit it fills', ['25%', '50%', '75%'])] },
  { name: 'Canopy / tarp', cat: 'Camp gear', status: 'wip', design: 'ratified', sum: 'The shade tarp (ASSET-26): fills the whole shade deficit (you, 11-02). A camp-category reward and on the shop shelf (you, 11-06: “camp + shelf”). Your 10-24 answers, folded 11-08: B–A, $15, a rare roadside find. Open: you also said sold at the general store; 11-06 put it on the auto shop’s shelf. Both?', where: ['generalStore'],
    ruled: { fill: 'The whole shade deficit (11-02; your 10-24 answer was 50%).', rewardFrom: 'The camp reward category: farm, firewood yard, residence, general store, tackle shop (11-06; your 10-24 list was firewood yard, general store, farm, work site).', gate: 'B–A (10-24).', price: '$15 (10-24).', found: 'Rare roadside find (10-24).' },
    qs: [one('fill', 'L', 'Share of the shade deficit it fills', ['25%', '50%', '75%'])] },
  { name: 'Binoculars', cat: 'Camp gear', status: 'todo', design: 'idea', sum: 'Vibe: fills part of the view deficit. The cheapest camp row to build.', where: ['generalStore', 'tackleShop'],
    qs: [one('fill', 'L', 'Share of the view deficit it fills', ['25%', '50%', '75%'])] },
  { name: 'Shovel', cat: 'Camp gear', status: 'todo', design: 'post-alpha', sum: 'Renamed from camp shovel (10-22). Dig a pad on a slope: raises the campable gate from 1.2 m.', where: ['generalStore'],
    ruled: { sold: 'General store.', rewardFrom: 'General store, farm, work site.', gate: 'B–A.', price: '$10–30.', found: 'Rare roadside find.' },
    qs: [one('campGate', 'L', 'Campable gate it raises to', ['1.6 m (≈11–15°, ~10% of the map)', '1.8 m'], { pre: ['1.6 m (≈11–15°, ~10% of the map)'] })] },
  { name: 'Long-handled shovel', cat: 'Camp gear', status: 'todo', design: 'post-alpha', sum: 'The second rung. Both shovels can be carried; owning both adds nothing (10-22).', where: ['generalStore'],
    ruled: { stack: 'Both can be carried, no extra effect.', sold: 'General store.', rewardFrom: 'Farm, work site, general store.', gate: 'A–S.', price: '$10–30.', found: 'Never.' },
    qs: [one('campGate', 'L', 'Campable gate it raises to', ['2.2 m (≈20°, ~20% of the map)', '2.6 m', '3.0 m (≈25°, ~35%)'], { pre: ['2.2 m (≈20°, ~20% of the map)'] }),
         one('stack', 'F', 'With the shovel', ['Replaces it', 'Both can be carried, no extra effect'])] },
  { name: 'Cooking kit', cat: 'Camp gear', status: 'todo', design: 'idea', needs: 'hunger, camp render', sum: '≈23 kg; a flat bonus to food effects; the only way to cook groceries (10-20). Model is ASSET-25.', where: ['generalStore'],
    qs: [one('bonus', 'L', 'Bonus to food effects', ['+25%', '+50%', '+100%']),
         one('breakfast', 'F', 'Does waking count as a meal if you ate at camp?', ['Yes — that is the kit’s real job', 'No'])] },

  // ── Backpacks ──
  { name: 'Pack', cat: 'Backpacks', status: 'wip', design: 'ratified', src: false, sum: 'Starter: 2 slots (bedroll + one), 40 m reach.', qs: [] },
  { name: 'Daypack', cat: 'Backpacks', status: 'todo', design: 'ratified', sum: 'Few slots, far reach. DEC-503 (owner, 11-25): ratified.', where: ['generalStore'],
    ruled: { slots: '2.', reach: '100 m.', sold: 'General store, a rare roll.', rewardFrom: 'Larry’s house, General store, Residence, Stranded motorist, Farm.', gate: 'B–A.', price: '$15.', rarity: 'Rare.', found: 'Never: roadside finds are post alpha (DEC-503).' },
    qs: [one('slots', 'L', 'Slots', ['2', '3']), one('reach', 'L', 'Reach past the road edge', ['80 m', '100 m', '120 m'])] },
  { name: 'Duffel', cat: 'Backpacks', status: 'todo', design: 'ratified', sum: 'Many slots, barely past the shoulder. DEC-503 (owner, 11-25): ratified.', where: ['generalStore'],
    ruled: { slots: '6.', reach: '30 m.', sold: 'General store, a rare roll.', rewardFrom: 'Larry’s house, Firewood yard, Work site, Residence, Farm, Stranded motorist, General store.', gate: 'A–S.', price: '$20.', rarity: 'Epic.', found: 'Never: roadside finds are post alpha (DEC-503).' },
    qs: [one('slots', 'L', 'Slots', ['5', '6', '7']), one('reach', 'L', 'Reach', ['40 m', '50 m', '60 m'])] },
  { name: 'Rucksack', cat: 'Backpacks', status: 'todo', design: 'ratified', sum: 'Between the Duffel and the Frame pack. DEC-503 (owner, 11-25): ratified.', where: ['generalStore'],
    ruled: { slots: '4.', reach: '80 m.', sold: 'General store only, always on the shelf.', rewardFrom: 'Larry’s house, General store, Stranded motorist, Work site, Residence, Farm.', gate: 'A–S.', price: '$20.', rarity: 'Rare.', found: 'Never: roadside finds are post alpha (DEC-503).' },
    qs: [one('slots', 'L', 'Slots', ['3', '4', '5']), one('reach', 'L', 'Reach', ['60 m', '80 m'])] },
  { name: 'Frame pack', cat: 'Backpacks', status: 'todo', design: 'ratified', sum: 'Many slots and far reach — priced to match. DEC-503 (owner, 11-25): ratified.', where: ['generalStore'],
    ruled: { slots: '6.', reach: '120 m.', sold: 'General store, a rare roll.', rewardFrom: 'Larry’s house, General store, Residence, Farm, Stranded motorist.', gate: 'S only.', price: '$35.', rarity: 'Legendary.', found: 'Never: roadside finds are post alpha (DEC-503).' },
    qs: [one('slots', 'L', 'Slots', ['5', '6']), one('reach', 'L', 'Reach', ['100 m', '120 m'])] },

  // ── Vehicle upgrades ──
  { name: 'Limited-slip differential', thumb: 'diff', cat: 'Vehicle upgrades', status: 'todo', design: 'ratified', sum: "rearDiffMode: 'lsd' already exists — use it as built (10-22). The barn find, S only.", where: ['autoShop'],
    ruled: { lock: 'Use the LSD already in the game (rearDiffMode lsd) — nothing new to build (10-22).', sold: 'Auto shop.', rewardFrom: 'Auto shop, stranded motorist, residence — very rare.', gate: 'S only.', price: '$30–100.', found: 'Barn-find event.' },
    qs: [one('lock', 'L', 'Lock behaviour', ['Mild (low preload)', 'Aggressive (high preload)', 'Two variants'])] },
  { name: 'Power mods', cat: 'Power mods', status: 'todo', design: 'ratified', src: false, sum: 'A worse car without the literacy: on an open-diff RWD truck, more power is more wheelspin. Split into its pieces 10-24 (you), one card each below, so every piece gets its own price and figures. All ten carry your figures now (11-08; FEAT-189 builds them). Heat and engine wear already follow the fuel burned (FEAT-51), so every extra horsepower costs cooling and engine life with no extra rule. Your power targets (11-08): the I4 maxed out with a turbo ~275 hp, the V6 turbo ~350, the V8 turbo ~425; supercharged sits ~25 hp lower with instant torque. Open in FEAT-189: the gains below multiply to ×1.75 at most, short of those targets. For scale, the stock engine is now the 2.3 I4 (FEAT-190): 143 hp at 5250 rpm, 209 N·m at 3750, limiter 6250.',
    ruled: { which: 'Exhaust ladder stock → sport → open headers → race: open headers are the loudest and a little sketchy, not the most powerful. Added: cold-air intake, cams, light flywheel, turbo, supercharger, chip tune, race ECU (10-22).', perRung: 'Superseded 11-08: each mod has its own gain (cards below).', stack: 'They multiply (1.03 × 1.30 = +33.9%): “more accurate” (11-08).', fiSlot: 'One forced-induction slot: turbo or supercharger (11-08).', ecuSlot: 'One ECU slot: chip tune or race ECU (11-08).', sold: 'Auto shop.', rewardFrom: 'Auto shop, stranded motorist, residence.' },
    qs: [one('stack', 'F', 'Two mods that both add power: how do they combine?', ['They add (+3% and +30% is +33%)', 'They multiply (1.03 × 1.30 is +33.9%)'], { pre: ['They add (+3% and +30% is +33%)'], hint: 'The same answer to within a percent at these sizes. Adding is easier to read off a card.' }),
         one('fiSlot', 'F', 'Turbo and supercharger', ['One forced-induction slot: one or the other', 'Both can fit (twin-charged)'], { pre: ['One forced-induction slot: one or the other'] }),
         one('ecuSlot', 'F', 'Chip tune and race ECU', ['One ECU slot: one or the other', 'Both can fit'], { pre: ['One ECU slot: one or the other'] })] },
  { name: 'Sport exhaust', cat: 'Power mods', status: 'todo', design: 'ratified', sum: 'Rung 1 of the exhaust ladder (stock → sport → open headers → race). Cat-back pipe and a freer muffler.', where: ['autoShop'], reward: { pools: ['autoShop', 'strandedMotorist', 'residence'] }, priceIn: true,
    ruled: { gain: '+5%.', band: 'Even across the range.', sound: 'A little deeper than stock.', price: '$15.', sold: 'Auto shop.', rewardFrom: 'Stranded motorist, residence, auto shop.', rarity: 'Uncommon.', gate: 'C–B.', found: 'Rare roadside find.' },
    qs: [one('gain', 'L', 'Power gain at the peak', ['+3%', '+5%', '+8%'], { pre: ['+3%'] }),
         one('band', 'F', 'Where in the rev range the gain lands', ['Even across the range', 'Mostly the top end']),
         one('sound', 'F', 'Sound', ['A little deeper than stock', 'Noticeably louder']),
         one('price', 'S', 'Price on the shelf', ['$10', '$15', '$20'])] },
  { name: 'Open headers', cat: 'Power mods', status: 'todo', design: 'ratified', sum: 'Rung 2 of the ladder (10-22: the loudest, and a little sketchy, but not the most powerful).', where: ['autoShop'], reward: { pools: ['autoShop', 'strandedMotorist', 'residence'] }, priceIn: true,
    ruled: { gain: '+8%, all of it at the peak, with a slight loss in the midrange.', sketchy: 'They run hotter (more heat per unit of fuel), and the sound: the loudest exhaust.', price: '$15.', sold: 'Auto shop.', rewardFrom: 'Auto shop, residence, stranded motorist, Larry’s house.', rarity: 'Rare.', gate: 'C–B.', found: 'Rare roadside find.' },
    qs: [one('gain', 'L', 'Power gain at the peak (the ladder puts rung 2 at +6%)', ['+4%', '+6%', '+8%'], { pre: ['+6%'] }),
         one('sketchy', 'F', 'What makes them sketchy?', ['Sound only: pops and crackles off the throttle', 'They run the engine hotter (more heat per unit of fuel)', 'They crack on a hard hit (a damage track of their own)']),
         one('price', 'S', 'Price on the shelf', ['$15', '$20', '$30'])] },
  { name: 'Race exhaust', cat: 'Power mods', status: 'todo', design: 'ratified', sum: 'Rung 3, the top of the ladder and the most powerful exhaust (10-22).', where: ['autoShop'], reward: { pools: ['autoShop', 'strandedMotorist', 'residence'] }, priceIn: true,
    ruled: { gain: '+12%.', band: 'A small midrange bump, a big top-end bump.', price: '$35.', sold: 'Auto shop.', rewardFrom: 'Stranded motorist, auto shop, residence.', rarity: 'Epic.', gate: 'A–S.', found: 'Barn-find event.' },
    qs: [one('gain', 'L', 'Power gain at the peak (the ladder puts rung 3 at +9%)', ['+6%', '+9%', '+12%'], { pre: ['+9%'] }),
         one('band', 'F', 'Where in the rev range the gain lands', ['Even across the range', 'Top end only, a little weaker below 2500 rpm']),
         one('price', 'S', 'Price on the shelf', ['$25', '$35', '$50'])] },
  { name: 'Cold-air intake', cat: 'Power mods', status: 'todo', design: 'ratified', sum: 'Draws cooler, denser air from outside the engine bay.', where: ['autoShop'], reward: { pools: ['autoShop', 'strandedMotorist', 'residence'] }, priceIn: true,
    ruled: { gain: '+3%.', catch: 'It wears faster than the paper filter, but rebuilds cheaply.', price: '$12.', sold: 'Auto shop.', rewardFrom: 'Auto shop, residence, stranded motorist.', rarity: 'Common.', gate: 'C–B.', found: 'Rare roadside find.' },
    qs: [one('gain', 'L', 'Power gain at the peak', ['+2%', '+3%', '+5%']),
         one('catch', 'F', 'Any catch?', ['None', 'Dust wears the air filter faster', 'Deep water at a crossing can stall the engine (hydrolock)']),
         one('price', 'S', 'Price on the shelf', ['$8', '$12', '$15'])] },
  { name: 'Cams', cat: 'Power mods', status: 'todo', design: 'ratified', sum: 'A hotter camshaft profile: trades low-end pull for top-end power, so it suits revving more than hauling.', where: ['autoShop'], reward: { pools: ['autoShop', 'strandedMotorist', 'residence'] }, priceIn: true,
    ruled: { gain: '+8%.', lowLoss: '−5%.', redline: '+250 rpm.', price: '$25, plus $15 of engine labour: “getting in the engine is expensive labor”. $15 is also where engine repair should start (FEAT-69).', sold: 'Auto shop.', rewardFrom: 'Auto shop, residence.', rarity: 'Rare.', gate: 'B–A.', found: 'Barn-find event.' },
    qs: [one('gain', 'L', 'Power gain above 3500 rpm', ['+5%', '+8%', '+12%']),
         one('lowLoss', 'L', 'Pull lost below 2500 rpm', ['None', '−5%', '−10%']),
         one('redline', 'L', 'Rev limiter (stock 5500 rpm)', ['Unchanged', '+250 rpm', '+500 rpm']),
         one('price', 'S', 'Price on the shelf', ['$25', '$40', '$60'])] },
  { name: 'Light flywheel', cat: 'Power mods', status: 'todo', design: 'ratified', sum: 'No power. A lighter flywheel lets the engine rev up and drop faster: snappier throttle and quicker shifts. In the manual it stalls more easily and launches with less stored energy (the clutch model already carries the flywheel, FEAT-126).', where: ['autoShop'], reward: { pools: ['autoShop', 'strandedMotorist', 'residence'] }, priceIn: true,
    ruled: { inertia: '−25% of whichever engine is fitted (0.135 kg·m² on the V6’s 0.18).', price: '$15: “$15 install. flywheel is a pain”.', sold: 'Auto shop.', rewardFrom: 'Auto shop, residence, stranded motorist.', rarity: 'Common.', gate: 'C–B.', found: 'Rare roadside find.' },
    qs: [one('inertia', 'L', 'Engine rotating inertia (stock 0.18 kg·m²: crank, flywheel and clutch)', ['−25% (0.135 kg·m²)', '−40% (0.11 kg·m²)', '−55% (0.08 kg·m²)']),
         one('price', 'S', 'Price on the shelf', ['$15', '$25', '$35'])] },
  { name: 'Turbo', cat: 'Power mods', status: 'todo', design: 'ratified', sum: 'Exhaust-driven boost. Big gain at the top, nothing at low rpm, and a delay before it arrives (lag). Your note (11-08): no straight delay and ramp; estimate the exhaust flow from throttle and turbo speed, and model a different virtual turbo per engine so the gain is about the same on each. One item for all engines (FEAT-191).', where: ['autoShop'], reward: { pools: ['autoShop', 'strandedMotorist', 'residence'] }, priceIn: true,
    ruled: { gain: '+30%.', boostFrom: '~2500 rpm, “just a guess”: the turbo sim decides (FEAT-191).', lag: '~1 s, “just a guess, go off the sim” (FEAT-191).', mass: '+20 kg.', price: '$60.', sold: 'Auto shop.', rewardFrom: 'Stranded motorist, residence, auto shop.', rarity: 'Legendary.', gate: 'A–S.', found: 'Barn-find event.' },
    qs: [one('gain', 'L', 'Power gain at the peak', ['+20%', '+30%', '+40%']),
         one('boostFrom', 'L', 'Boost starts building at', ['2500 rpm', '3000 rpm', '3500 rpm']),
         one('lag', 'L', 'Lag: time for the boost to arrive after you floor it', ['0.5 s', '1 s', '1.5 s']),
         one('mass', 'L', 'Added mass', ['+10 kg', '+15 kg', '+20 kg']),
         one('price', 'S', 'Price on the shelf', ['$60', '$90', '$120'])] },
  { name: 'Supercharger', cat: 'Power mods', status: 'todo', design: 'ratified', sum: 'Belt-driven boost: the gain is there at every rpm with no lag, but the belt takes some engine power to spin it.', where: ['autoShop'], reward: { pools: ['autoShop', 'strandedMotorist', 'residence'] }, priceIn: true,
    ruled: { gain: '+20%.', belt: 'None.', mass: '+25 kg.', price: '$60.', sold: 'Auto shop.', rewardFrom: 'Auto shop, residence, stranded motorist.', rarity: 'Legendary.', gate: 'A–S.', found: 'Barn-find event.' },
    qs: [one('gain', 'L', 'Power gain, across the whole range', ['+15%', '+20%', '+25%']),
         one('belt', 'F', 'The belt’s cost', ['None', 'Burns a little more fuel at a steady cruise']),
         one('mass', 'L', 'Added mass', ['+15 kg', '+20 kg', '+25 kg']),
         one('price', 'S', 'Price on the shelf', ['$60', '$90', '$120'])] },
  { name: 'Chip tune', cat: 'Power mods', status: 'todo', design: 'ratified', sum: 'A reflashed stock computer: more ignition advance and fuel. The cheap ECU option.', where: ['autoShop'], reward: { pools: ['autoShop', 'strandedMotorist', 'residence'] }, priceIn: true,
    ruled: { gain: '+5%.', redline: '+350 rpm.', price: '$15.', sold: 'Auto shop.', rewardFrom: 'Auto shop, residence, stranded motorist, Larry’s house.', rarity: 'Uncommon.', gate: 'B–A.', found: 'Rare roadside find.' },
    qs: [one('gain', 'L', 'Power gain at the peak', ['+3%', '+5%', '+8%']),
         one('redline', 'L', 'Rev limiter (stock 5500 rpm)', ['Unchanged', '+250 rpm', '+500 rpm']),
         one('price', 'S', 'Price on the shelf', ['$10', '$15', '$25'])] },
  { name: 'Race ECU', cat: 'Power mods', status: 'todo', design: 'ratified', sum: 'A standalone engine computer: the expensive ECU option.', where: ['autoShop'], reward: { pools: ['autoShop', 'strandedMotorist', 'residence'] }, priceIn: true,
    ruled: { gain: '+8%.', redline: '+750 rpm.', needs: 'No, a flat gain.', price: '$35.', sold: 'Auto shop.', rewardFrom: 'Stranded motorist, auto shop, residence.', rarity: 'Epic.', gate: 'A–S.', found: 'Barn-find event.' },
    qs: [one('gain', 'L', 'Power gain at the peak', ['+5%', '+8%', '+12%']),
         one('redline', 'L', 'Rev limiter (stock 5500 rpm)', ['+250 rpm', '+500 rpm', '+750 rpm']),
         one('needs', 'F', 'Does it need other mods to pay off?', ['No, a flat gain', 'Its gain doubles with forced induction fitted']),
         one('price', 'S', 'Price on the shelf', ['$30', '$45', '$60'])] },
  { name: 'V6 engine swap', thumb: 'engine', cat: 'Power mods', status: 'todo', design: 'proposed', sum: 'Your ruling (11-08): the I4 is the default engine now, and the V6 is a mod: A–S, epic. The swap carries the engine’s own mass (“weight needs to change with engines”), which moves the front axle load. FEAT-190 builds it.', where: ['autoShop'], reward: { pools: ['autoShop', 'farm'], gates: 'A–S' }, priceIn: true,
    ruled: { rarity: 'Epic (11-08).', gate: 'A–S (11-08).' },
    qs: [one('which', 'F', 'Which V6?', ['The 3.0 Vulcan: 145 hp, 250 N·m (the default engine until today)', 'The 4.0 SOHC: 207 hp, 323 N·m (the Ranger’s top engine, 2001–11)'],
           { hint: 'Your V6 turbo target is 350 hp. That is ×2.4 on the 3.0 and ×1.7 on the 4.0. The I4’s 275 is ×1.9 and the V8’s 425 is ×2.0, so the 4.0 lines up with the other two.' }),
         one('price', 'S', 'Price on the shelf (a used stock engine is $60; the turbo is $60)', ['$60', '$90', '$120'])] },
  { name: 'V8 engine swap', thumb: 'engine', cat: 'Power mods', status: 'todo', design: 'proposed', sum: 'Your ruling (11-08): S only, legendary. Based on the Ford 5.0 L V8 from the 1996–2001 Explorer: 215 hp at 4200 rpm, 288 lb·ft (390 N·m) at 3300. A new engine with its own fuel map (FEAT-190). Your V8 turbo target is ~425 hp (×2.0).', where: ['autoShop'], reward: { pools: ['autoShop', 'farm'], gates: 'S' }, priceIn: true,
    ruled: { rarity: 'Legendary (11-08).', gate: 'S only (11-08).' },
    qs: [one('mass', 'L', 'Engine mass. FEAT-190 sources every engine’s real figure.', ['Its real mass, about 210 kg dressed', 'Heavier than real: a nose-heavy truck is part of the V8’s price']),
         one('price', 'S', 'Price on the shelf (a used stock engine is $60; the turbo is $60)', ['$90', '$120', '$180'])] },
  { name: 'Brake shoes (rear)', thumb: 'shoes', cat: 'Vehicle upgrades', status: 'todo', design: 'ratified', sum: 'The rear axle has drum shoes, never pads (10-21). feature/parts already calls its rear slot “Rear brake shoes”; their grades follow the pads answer below.', where: ['autoShop'], qs: [] },
  { name: 'Brake pads (per axle)', thumb: 'pads', cat: 'Vehicle upgrades', status: 'todo', design: 'proposed', sum: 'Pad grade per axle sets bias. Pads are front-only; the rear has shoes (10-21).', where: ['autoShop'],
    qs: [one('grades', 'F', 'Grades', ['Stock / performance / race', 'Stock / race']),
         one('race', 'F', 'What a race pad trades', ['More bite, faster wear', 'More bite, weak until warm', 'Both'])] },
  { name: 'Sport anti-roll bars', thumb: 'arb', cat: 'Vehicle upgrades', status: 'todo', design: 'ratified', sum: '9500 / 6500 N/m vs stock 5000 / none.', where: ['autoShop'], qs: [] },
  { name: 'Heavy-duty springs', thumb: 'springs', cat: 'Vehicle upgrades', status: 'todo', design: 'ratified', needs: 'load verdicts', sum: 'Stock: soft 570 kg, hard 820 kg. The weakest part sets the limit.', where: ['autoShop'],
    qs: [one('soft', 'L', 'Soft-limit raise', ['+150 kg', '+250 kg', '+350 kg']), one('hard', 'L', 'Hard-cap raise', ['+150 kg', '+250 kg', '+350 kg'])] },
  { name: 'Sport springs', thumb: 'springs', cat: 'Vehicle upgrades', status: 'todo', design: 'proposed', sum: 'New tier (you, 10-22): a sport suspension. Front and rear, like every spring part. The sport family wears faster than stock (durability ×0.7 on feature/parts). For scale, the heavy-duty springs are +39% front / +58% rear and rated for load.', where: ['autoShop'],
    qs: [one('rate', 'L', 'Spring rate against stock (33 kN/m front and rear)', ['+20%', '+35%', '+50%']),
         one('drop', 'L', 'Ride height', ['Stock height', '1 in lower', '2 in lower'], { hint: 'Lower drops the centre of gravity: less roll, less clearance.' }),
         one('load', 'F', 'Load ratings', ['Same as stock (570 kg soft / 820 kg hard)', 'Lower than stock — a sport spring is not for freight'])] },
  { name: 'Sport shocks', thumb: 'dampers', cat: 'Vehicle upgrades', status: 'todo', design: 'proposed', sum: 'New tier (you, 10-22): the sport suspension’s shocks, front and rear. Wears faster than stock (sport family).', where: ['autoShop'],
    qs: [one('damp', 'L', 'Damping against stock (3500 N·s/m front, 4000 rear)', ['+25%', '+40%', '+60%']),
         one('load', 'F', 'Load ratings', ['Same as stock (570 kg soft / 820 kg hard)', 'Lower than stock — a sport shock is not for freight'])] },
  { name: 'Welded differential', thumb: 'diff', cat: 'Vehicle upgrades', status: 'wip', design: 'ratified', sum: 'Replaces the locker (you, 10-22): the spider gears welded, so both rear wheels always turn together — the silly option, and cheaper than the locker was ($35). The truck never goes slow enough off-road to need a real locker. The part is already built as the locker; the parts session renames it.', where: ['autoShop'], qs: [] },
  { name: 'Heavy-duty dampers', thumb: 'dampers', cat: 'Vehicle upgrades', status: 'todo', design: 'ratified', needs: 'load verdicts', sum: 'Same limits as the springs; the weaker of the two wins.', where: ['autoShop'],
    qs: [one('soft', 'L', 'Soft-limit raise', ['+150 kg', '+250 kg', '+350 kg']), one('hard', 'L', 'Hard-cap raise', ['+150 kg', '+250 kg', '+350 kg'])] },
  { name: 'LT load-range-E tires', thumb: 'tire', cat: 'Vehicle upgrades', status: 'todo', design: 'ratified', needs: 'load verdicts', sum: 'Raises the tire-pop onset (stock 600 kg).', where: ['autoShop'],
    qs: [one('pop', 'L', 'Pop onset', ['800 kg', '900 kg', '1000 kg'])] },
  { name: 'Bedliner', cat: 'Vehicle upgrades', status: 'todo', design: 'ratified', sum: 'The mat’s friction done properly; never wears out. μ 0.60. Still needs an in-game visual (10-22).', where: ['autoShop'],
    ruled: { mu: '0.60.', sold: 'Auto shop — very rare.', rewardFrom: 'Firewood yard (haul jobs).', gate: 'A–S.', price: '$10–30.', found: 'Never.' },
    qs: [one('mu', 'L', 'Bed friction μ (today 0.15)', ['0.45', '0.60', '0.80'])] },
  { name: 'Extended bed', cat: 'Vehicle upgrades', status: 'todo', design: 'ratified', needs: 'bed parts', sum: 'Long loads fit (FEAT-115).', where: ['autoShop'],
    qs: [one('slots', 'L', 'Extra inventory slots', ['+0', '+1', '+2', '+3'])] },
  { name: 'Flatbed', cat: 'Vehicle upgrades', status: 'todo', design: 'ratified', needs: 'bed parts', sum: 'Wider deck, no sides; loose haul spills.', where: ['autoShop'],
    qs: [one('slots', 'L', 'Extra inventory slots', ['+0', '+1', '+2', '+3'])] },
  { name: 'Stake bed', cat: 'Vehicle upgrades', status: 'todo', design: 'ratified', needs: 'bed parts', sum: 'Bigger deck; stakes keep most of a loose load in.', where: ['autoShop'],
    qs: [one('slots', 'L', 'Extra inventory slots', ['+0', '+1', '+2', '+3'])] },
  { name: 'Roof rack', cat: 'Vehicle upgrades', status: 'todo', design: 'ratified', needs: 'bed parts', sum: 'A second space for long, light loads; stacks with any bed.', where: ['autoShop'],
    qs: [one('slots', 'L', 'Extra inventory slots', ['+0', '+1', '+2'])] },
  { name: 'Light bar', cat: 'Vehicle upgrades', status: 'todo', design: 'proposed', sum: 'See further at night.', where: ['autoShop'],
    qs: [one('reach', 'L', 'How much further you see', ['1.5× headlight reach', '2×', '3×']), one('cost', 'F', 'Its cost', ['None', 'Mass and drag up high', 'Both'])] },
  { name: 'Steel wheel', thumb: 'wheel', cat: 'Vehicle upgrades', status: 'wip', design: 'ratified', sum: 'Its own part (you, 10-21: wheels and tires are separate). The stock wheel: one socket per corner, 30 min to fit, 9 kg; a bent rim is its damage. Fitting the spare replaces it too. Mounted at the shop only: a flat at the roadside needs the spare (no tools to seat a bead). Reward, gate and price set 10-22.', where: ['autoShop'], reward: { pools: ['autoShop'], gates: 'B–A' },
    ruled: { sold: 'Auto shop. A mission reward too (10-21); who gives it is below.', rewardFrom: 'Auto shop, farm, residence.', gate: 'B–A.', price: '$5–10.', found: 'Rare roadside find.' },
    qs: [] },
  { name: 'Skid plates', cat: 'Vehicle upgrades', status: 'todo', design: 'idea', blocked: 'hazards', sum: 'Counters the sharp-rock line.', where: ['autoShop'],
    qs: [many('guards', 'F', 'What they protect', ['Radiator', 'Engine (oil pan)', 'Fuel tank'])] },
  { name: 'Heavy-gauge radiator', cat: 'Vehicle upgrades', status: 'todo', design: 'idea', sum: 'FEAT-51 shipped: radiator condition is the cooling capacity.', where: ['autoShop'],
    qs: [one('buys', 'F', 'What it buys', ['More cooling capacity', 'Survives front hits better', 'Both, priced high'])] },
  { name: 'Stock engine (I4)', key: 'stockengine', priceIn: 'shelf', thumb: 'engine', branch: 'feature/parts-shop', cat: 'Vehicle upgrades', status: 'wip', design: 'proposed', sum: 'The I4 is the default engine now (you, 11-08; FEAT-190): a used stock 2.3 L Duratec, crate-ready, 8 h to swap. 143 hp at 5250 rpm, 209 N·m at 3750, limiter 6250. It gets its own mass (the part was a 180 kg V6 crate). Price $60 (10-22). The V6 and V8 are mods now (Power mods). Your note (10-22): a sweet freight delivery too — now a candidate in cargo.md.', where: ['autoShop'], qs: [] },
  { name: 'Bigger fuel tank', cat: 'Vehicle upgrades', status: 'todo', design: 'post-alpha', sum: 'New (you, 11-08): a mod. The stock tank is 16.5 gal (2002 Ranger, regular cab, short bed). Range scales with the capacity. Gasoline weighs about 2.8 kg a gallon, so a full bigger tank also adds its extra fuel’s mass. FEAT-190 builds it.', where: ['autoShop'], reward: { pools: ['autoShop'] }, priceIn: true,
    qs: [one('capacity', 'L', 'Capacity (stock 16.5 gal)', ['19.5 gal: Ford’s larger factory tank. +18% range, +8 kg of fuel when full', '23 gal: +39% range, +18 kg of fuel', '30 gal: an aftermarket replacement. +82% range, +38 kg of fuel']),
         one('mass', 'L', 'The tank’s own mass over stock (the fuel is counted already)', ['The same as stock', '+5 kg', '+10 kg']),
         one('price', 'S', 'Price on the shelf', ['$15', '$25', '$40'])] },
  { name: 'Stock radiator', priceIn: 'shelf', thumb: 'radiator', branch: 'feature/parts-shop', cat: 'Vehicle upgrades', status: 'wip', design: 'proposed', sum: 'New part (10-22): the stock radiator, 7 kg, 1.5 h to swap. Price $22 is a stand-in. The heavy-gauge radiator above is the upgrade idea.', where: ['autoShop'], qs: [] },
  { name: 'Headlight', priceIn: 'shelf', thumb: 'headlight', branch: 'feature/parts-shop', cat: 'Vehicle upgrades', status: 'wip', design: 'proposed', sum: 'New part (10-22): one headlight unit, fits either side, 1.5 kg, 30 min to swap. Price $4 is a stand-in.', where: ['autoShop'], qs: [] },
  { name: 'Standard tires', thumb: 'tire', cat: 'Vehicle upgrades', status: 'shipped', design: 'ratified', sum: 'The tire the truck runs today, now a part of its own (10-21): just a tire, 12 kg, mounted at the shop only. Sold at the auto shop and a mission reward (B–A: auto shop, stranded motorist, farm; set 10-22).', where: ['autoShop'], reward: { pools: ['autoShop'], gates: 'B–A' },
    ruled: { sold: 'Auto shop.', rewardFrom: 'Auto shop, stranded motorist, farm.', gate: 'B–A.', price: '$10–30.', found: 'Rare roadside find.' },
    qs: [] },
  { name: 'Old tires', thumb: 'tire', cat: 'Vehicle upgrades', status: 'todo', design: 'ratified', sum: 'The bottom rung: −10% grip on both surfaces (10-22).', where: ['autoShop'],
    ruled: { grip: '−10%.', from: 'Found / junkyard.', sold: 'Auto shop.', rewardFrom: 'Auto shop, farm.', gate: 'C–B.', price: '$5–10.', found: 'Rare roadside find.' },
    qs: [one('grip', 'L', 'Grip vs standard, both surfaces', ['−5%', '−10%', '−15%']),
         one('from', 'S', 'Where they show up', ['Jalopy starts only', 'Found / junkyard', 'Shop, cheap'])] },
  { name: 'Sport tires', thumb: 'tire', cat: 'Vehicle upgrades', status: 'todo', design: 'proposed', sum: 'Better on pavement, worse on dirt, wears faster: +10% / −10%, wear ×1.25 (10-22).', where: ['autoShop'],
    ruled: { pave: '+10%.', dirt: '−10%.', wear: '×1.25.', sold: 'Auto shop.', rewardFrom: 'Auto shop, stranded motorist.', gate: 'A–S.', price: '$10–30.' },
    qs: [one('pave', 'L', 'Pavement grip', ['+5%', '+10%', '+15%']), one('dirt', 'L', 'Dirt grip', ['−5%', '−10%', '−15%']), one('wear', 'L', 'Wear rate', ['×1.25', '×1.5', '×2'])] },
  { name: 'Off-road tires', thumb: 'tire', cat: 'Vehicle upgrades', status: 'todo', design: 'proposed', needs: 'surfaces', sum: '31×10.5R15: same pavement grip, +15% on dirt, taller gearing; fits without the lift (10-22).', where: ['autoShop'],
    ruled: { dirt: '+15%.', lift: 'No — fits without the lift.', sold: 'Auto shop.', rewardFrom: 'Farm, auto shop, work site.', gate: 'A–S.', price: '$10–30.' },
    qs: [one('dirt', 'L', 'Dirt grip vs standard', ['+10%', '+20%', '+30%']), one('lift', 'F', 'Needs the lift to clear the arches?', ['Yes', 'No'])] },
  { name: 'Off-road suspension', thumb: 'lift', cat: 'Vehicle upgrades', status: 'todo', design: 'ratified', sum: 'The lift kit, 2 in (10-22). Cost is emergent: higher CG.', where: ['autoShop'],
    ruled: { lift: '2 in.', sold: 'Auto shop.', rewardFrom: 'Work site, auto shop, farm.', gate: 'B–A.', price: '$10–30.', found: 'Never.' },
    qs: [one('lift', 'L', 'Lift', ['1.5 in', '2 in', '3 in'])] },

  // ── Spirit gifts ──
  { name: 'Host’s charm', cat: 'Spirit gifts', status: 'todo', design: 'proposed', blocked: 'spirits', src: false, sum: 'Timed damage reduction only (10-22) — the invulnerability window is gone.',
    ruled: { forms: 'Timed damage reduction only (10-22).' },
    qs: [one('forms', 'F', 'One charm in two forms, or two charms?', ['One charm, two forms', 'Two different charms']),
         one('price', 'F', 'Its price beyond the cooldown', ['The Host’s good-nights streak', 'Spends favour', 'None'])] },
  { name: 'Highway amulet', cat: 'Spirit gifts', status: 'todo', design: 'idea', blocked: 'spirits', src: false, sum: 'Carry banked camber onto roads for a while.',
    qs: [one('reverse', 'F', 'Accept reversing §1a-H (no camber items)?', ['Yes — the token form answers it', 'No — cut'])] },
  { name: 'Confluence lure', cat: 'Spirit gifts', status: 'todo', design: 'idea', blocked: 'spirits, fishing', src: false, sum: 'A lure, or fords held down for a day.',
    qs: [one('form', 'F', 'Which?', ['A lure', 'Fords held down for a day', 'Both'])] },

  // ── Oddments ──
  { name: 'Radio tapes', cat: 'Oddments', status: 'todo', design: 'idea', src: false, sum: 'No stat (10-15). Story content only, if kept.',
    qs: [one('keep', 'F', 'Keep?', ['Keep as story content', 'Cut'])] },
]

// Thumbnails. Every PNG is in assets/items — in the game files — signed off or not (owner, 2026-10-21).
// Verdict docs: `thumb_<id>` for round 1, `thumb_<id>_r<N>` after.
const LIVE = ['coffee', 'chiliDog', 'spareTire', 'emergencyGas', 'pack', 'bedroll', 'tirePlugKit', 'compressor', 'quickJack', 'ductTape', 'energyDrink', 'stopLeak', 'zipTies', 'airMattress', 'sleepingPad', 'deluxeSleepingPad', 'blanket', 'sleepingBag']   // data/items.js rows: obtainable
const SIGNED = ['zipTies', 'blanket', 'bubbleWrap', 'deluxeSleepingPad', 'airMattress', 'sleepingPad', 'tirePlugKit', 'arb', 'dampers', 'chiliDog', 'spareTire', 'bedroll',
  'bikePump', 'coffee', 'diff', 'ductTape', 'emergencyGas', 'lift', 'pack', 'pads', 'rucksack', 'shoes', 'stopLeak',
  'springs', 'compressor', 'sleepingBag', 'tire', 'engine', 'radiator', 'airFilter', 'cooler', 'gummyWorms', 'potato', 'rubberBedMat']   // latest verdict: ship
const PART_ICONS = { tire: 'Tire — every tire part', springs: 'Springs — front and rear', dampers: 'Shocks — front and rear',
  pads: 'Brake pads — front', shoes: 'Brake shoes — rear', arb: 'Anti-roll bar — front and rear', diff: 'Rear differential', lift: 'Lift kit',
  bikePump: 'Bike pump — repair-card icon', wheel: 'Steel wheel — every wheel part',
  engine: 'Engine', radiator: 'Radiator', airFilter: 'Air filter — the part and the spare', headlight: 'Headlight — either side' }
const REVIEW = [   // [id, round, what changed, what you said (when it isn't the previous round's note)] — round 9 (10-24)
  ['burger', 2, 'The cheese is one square slice now, flat on the patty, its corners drooping over the edge.'],
  ['energyDrink', 2, 'The bolt is split into small triangles that follow the round can, so it no longer sinks into the flat facets and flickers.'],
  ['candyBar', 2, 'Rounder, crowned section; short crimped seals; a red logo plate centred on the top face with the name as one yellow bar. Tilted so the top faces you.'],
  ['bagOfPeanuts', 2, 'Planters-style blue bag: a yellow band with the name as a bar, peanuts in the shell below. Colours and layout only, no real logo. Upright, a little off square.'],
  ['spicyChips', 2, 'Takis-style purple bag: a yellow burst behind a red name plate, rolled chips below. Colours and layout only, no real logo. Upright, a little off square.'],
  ['groceries', 2, 'Everything stands inside the bag now. The baguette’s scoring faces you; the carrots are fat and tapered, with leafy tops; the greens are a round head of cupped leaves.'],
  ['packedLunch', 2, 'The walls flatten toward the top, and the roll sits at the apex: a spiral of paper, narrow in the middle and flared at the ends, the spiral showing on the end.'],
  ['ice', 2, 'A round bag standing up, cubes pressing through, a blue band, the top gathered and twisted with a red twist tie.'],
  ['iceKing', 2, 'Light grey pastel blue.'],
  ['furniturePad', 2, 'Quilting is now puffed diamonds between sunken seams, no stitch lines.'],
  ['heavyDutyPad', 2, 'Same quilting as the furniture pad, puffed a little deeper.'],
  ['shovel', 2, 'The step is the blade’s own top edge folded back toward the shaft, following its curve. No separate rod.'],
  ['longHandledShovel', 2, 'Same folded step as the shovel.'],
  ['hiLiftJack', 2, 'The off-road jack standing up: the perforated I-beam on its foot plate, the red climbing mechanism with its nose, pins and latch, the 1 m handle raised on its pivot.'],
  ['quickJack', 2, 'The saddle sits on a post on a yoke that joins the two lift arms.'],
  ['gpsUnit', 2, 'A plain small tablet: black, a blank glass screen, the camera dot and power button.'],
  ['jerryCan', 3, 'From your photo: the tall 5 gal plastic can, embossed side panel, the carry handle with a hole through it, a grip slot at the lower back, the black ridged collar and long spout.'],
  ['headlight', 3, 'The housing starts just behind the lens, so the amber marker shows all the way round the corner, as on the truck. The pod runs back about 20 cm. The lens and marker are still the truck model’s, untouched.'],
  ['wheel', 3, 'Copied from the in-game steelie: a flat disc set 30 mm in, five round holes you can see through, the hub boss and five lug nuts, the game’s rim grey.'],
]

// How often an item turns up — on an auto shop's shelf and as a mission reward (owner, 2026-10-22; FEAT-137).
// The parts branch keeps one flat table, data/stock-weights.js { itemId: weight }; an id not in it is never
// stocked. Separate from `rarity`, which is only the icon tint. Answers: doc `_stock`, one field per item id.
// Rows: [item id, name, icon stem, where it can turn up, dashed tier]. The dashed tier is the owner's shelf
// intent for its kind (10-22), one step rarer for an uncommon part and two for a rare one, floored at Hardly
// ever; filter, headlight, radiator and engine are the parts session's; plug kit, compressor and the
// reward-only rows are the tier nearest their weight today (a reward with no weight counts 1).
const TIERS = ['Often', 'Sometimes', 'Rarely', 'Hardly ever', 'Never']
const WEIGHT_SETS = [['Often 10 · sometimes 4 · rarely 1 · hardly ever 0.25 (the parts session’s proposal)', [10, 4, 1, 0.25]],
  ['Often 8 · sometimes 4 · rarely 2 · hardly ever 1 (flatter)', [8, 4, 2, 1]], ['Often 20 · sometimes 5 · rarely 1 · hardly ever 0.1 (steeper)', [20, 5, 1, 0.1]]]
const SHELF = { slots: 4, lifeH: [6, 48], days: 12 }   // data/shop-stock.js, ruled 10-22; a run is 12 days
const PFILL = [['3% an hour (about 1.8 of the 4 slots full on average)', 0.03], ['6% an hour (about 2.5 of 4 full)', 0.06], ['10% an hour (about 2.9 of 4 full)', 0.10]]
const SHELF_QS = [   // the shelf's own numbers (data/shop-stock.js); ruled ones show green from GLOBAL_RULED
  one('shelfSlots', 'S', 'Slots per auto shop, and when they roll', ['4, every game hour']),
  one('lifeH', 'S', 'How long an item stays on the shelf', ['6–48 h']),
  one('pFill', 'S', 'How often an empty slot fills: its chance each game hour', PFILL.map(x => x[0]), { pre: [PFILL[1][0]], hint: 'Most rolls come up empty — a shade-tree shop, and you came without an appointment.' }),
  one('pNew', 'S', 'When a slot fills, how likely is the part to be brand new (100%) rather than used (40–85%)?', ['1 in 20 (5%)', 'About 1 in 7 (15%)', '1 in 4 (25%)'],
    { pre: ['About 1 in 7 (15%)'], hint: 'You wrote “???” — reworded. This is your “mostly used, now and then new”: the rest of the shelf is used parts.' }),
  one('usedCond', 'L', 'A used part’s condition, rolled evenly between', ['30–70%', '40–85%', '50–90%'], { pre: ['40–85%'] }),
]
const PRICE_QS = [   // the shop session's [DEFAULT] prices (feature/parts), so every approval is in one place
  one('repairCap', 'L', 'My Vehicle repairs', ['Up to 80%, in 5% steps']),
  one('priceEngine', 'S', 'Stock engine, used (8 h to swap)', ['$60', '$90', '$120'], { pre: ['$90'], hint: 'Day-1 job pay for scale: D $5 · par $7.50 · S $10. $90 is 12 par jobs.' }),
  one('priceRebuild', 'S', 'Engine rebuild at My Vehicle, 0 → 80%', ['$32', '$48', '$64'], { pre: ['$48'] }),
  one('priceRadiator', 'S', 'Stock radiator', ['$15', '$22', '$30'], { pre: ['$22'] }),
  one('priceWeld', 'S', 'Radiator weld at My Vehicle, 0 → 80%', ['$10', '$16', '$22'], { pre: ['$16'] }),
  one('priceHeadlight', 'S', 'Headlight', ['$3', '$4', '$6'], { pre: ['$4'] }),
  one('priceCompressor', 'S', 'Compressor (nothing priced it before)', ['$10', '$15', '$25'], { pre: ['$15'] }),
  one('pricePlug', 'S', 'Tire plug kit on the shelf (you ruled $5–10)', ['$5', '$7', '$10'], { pre: ['$5'] }),
  one('priceShopPatch', 'S', 'The shop patches a flat, 30 min', ['$3', '$5', '$8'], { pre: ['$5'] }),
  one('priceTireOld', 'S', 'Old tire (you set $5–10)', ['$5', '$7', '$10'], { pre: ['$7'], hint: 'The tire prices below are the parts session’s picks inside your bands.' }),
  one('priceTireStd', 'S', 'Standard tire (you set $10–30)', ['$10', '$15', '$20'], { pre: ['$15'] }),
  one('priceTireSport', 'S', 'Sport tire (you set $10–30)', ['$15', '$20', '$25'], { pre: ['$20'] }),
  one('priceTireOffroad', 'S', 'All-terrain tire (you set $10–30)', ['$15', '$20', '$25'], { pre: ['$20'] }),
  one('priceSportSprings', 'S', 'Sport springs, one axle. Asked again (10-24): this question said heavy-duty cost $13, but they are $25 (stock $7). The parts branch charges $15.', ['$10', '$15', '$20'], { pre: ['$15'] }),
  one('priceSportShocks', 'S', 'Sport shocks, one axle. Asked again (10-24): this question said heavy-duty cost $11, but they are $25 (stock $6). The parts branch charges $15.', ['$9', '$15', '$20'], { pre: ['$15'] }),
  one('priceWelded', 'S', 'Welded differential (the locker was $35; open diff $20)', ['$5', '$10', '$15'], { pre: ['$15'] }),
  one('priceZipTies', 'S', 'Zip ties on the auto-shop shelf, a pack of 5 (you set $5–10)', ['$5', '$7', '$10'], { pre: ['$5'] }),
  one('priceStopLeak', 'S', 'Stop-leak on the auto-shop shelf, one pour (you set $5–10)', ['$5', '$8', '$10'], { pre: ['$8'] }),
]
// Mission rewards that can be bonuses: [id, rank gates, givers] — data/offers.js REWARDS on main (ece50994, parts merged).
const REWARD_POOLS = [['chiliDog', 'BA', ['foodVendor']], ['coffee', 'CB', ['foodVendor', 'gasStation']], ['spareTire', 'AS', ['autoShop', 'strandedMotorist']],
  ['emergencyGas', 'BA', ['gasStation', 'strandedMotorist']], ['tirePlugKit', 'BA', ['autoShop', 'gasStation', 'workSite']],
  ['tireOld', 'CB', ['autoShop', 'farm']], ['tireStandard', 'BA', ['autoShop', 'strandedMotorist', 'farm']], ['tireSport', 'AS', ['autoShop', 'strandedMotorist']],
  ['tireOffroad', 'AS', ['farm', 'autoShop', 'workSite']], ['liftKit', 'BA', ['workSite', 'autoShop', 'farm']], ['wheelSteel', 'BA', ['autoShop', 'farm', 'residence']],
  ['diffLSD', 'S', ['autoShop', 'strandedMotorist', 'residence']], ['compressor', 'AS', ['autoShop', 'workSite']], ['quickJack', 'AS', ['autoShop', 'strandedMotorist']],
  ['airFilterStock', 'BA', ['autoShop', 'gasStation']],
  ['ductTape', 'BA', ['autoShop', 'gasStation', 'generalStore']], ['zipTies', 'BA', ['autoShop']], ['stopLeak', 'BA', ['autoShop', 'gasStation']],
  ['energyDrink', 'CB', ['gasStation', 'generalStore']], ['dinnerMeal', 'CB', ['residence', 'farm', 'foodVendor']]]   // the owner's givers (10-20/22)
const STOCK_QS = [
  one('stockWeights', 'S', 'The weight behind each word. A slot that fills picks an item with chance = its weight ÷ the sum over every item that can go there; a reward picks the same way within the giver’s pool.', WEIGHT_SETS.map(w => w[0]),
    { hint: 'Only the ratios matter: at the proposal an Often item is 40× as likely as a Hardly ever one. The line below works out what your picks mean at one shop.' }),
  one('stockShared', 'S', 'One likelihood per item for both the shelf and the rewards, or two?', ['One per item, shared', 'Two per item: shelf and rewards set apart'],
    { pre: ['One per item, shared'], hint: 'The parts session recommends one. Rewards pick inside the giver’s own pool, so the same table plays out differently there: at the gas station, a plug kit at Often beats coffee at Rarely ten to one.' }),
]
const STOCK = [
  ['Tires and wheels', [
    ['tireStandard', 'Standard tire', 'tire', 'shelf · reward', 'Often'],
    ['tireOld', 'Old tire', 'tire', 'shelf · reward', 'Often'],
    ['tireSport', 'Sport tire', 'tire', 'shelf · reward', 'Sometimes'],
    ['tireOffroad', 'All-terrain tire', 'tire', 'shelf · reward', 'Sometimes'],
    ['tireLT', 'Load-range E tire', 'tire', 'shelf', 'Sometimes'],
    ['wheelSteel', 'Steel wheel', 'wheel', 'shelf · reward', 'Sometimes'],
    ['spareTire', 'Mounted tire (wheel + tire)', 'spareTire', 'shelf · reward', 'Sometimes'],
  ]],
  ['Brakes', [
    ['brakesFrontStd', 'Standard front pads', 'pads', 'shelf', 'Often'],
    ['brakesFrontSport', 'Sport front pads', 'pads', 'shelf', 'Sometimes'],
    ['brakesFrontRace', 'Race front pads', 'pads', 'shelf', 'Rarely'],
    ['brakesRearStd', 'Standard rear shoes', 'shoes', 'shelf', 'Often'],
    ['brakesRearSport', 'Sport rear shoes', 'shoes', 'shelf', 'Sometimes'],
    ['brakesRearRace', 'Race rear shoes', 'shoes', 'shelf', 'Rarely'],
  ]],
  ['Springs, shocks, anti-roll bars, lift', [
    ['springsFrontOEM', 'Stock front springs', 'springs', 'shelf', 'Rarely'],
    ['springsFrontHD', 'Heavy-duty front springs', 'springs', 'shelf', 'Hardly ever'],
    ['springsRearOEM', 'Stock rear springs', 'springs', 'shelf', 'Rarely'],
    ['springsRearHD', 'Heavy-duty rear springs', 'springs', 'shelf', 'Hardly ever'],
    ['dampersFrontOEM', 'Stock front shocks', 'dampers', 'shelf', 'Rarely'],
    ['dampersFrontHD', 'Heavy-duty front shocks', 'dampers', 'shelf', 'Hardly ever'],
    ['dampersRearOEM', 'Stock rear shocks', 'dampers', 'shelf', 'Rarely'],
    ['dampersRearHD', 'Heavy-duty rear shocks', 'dampers', 'shelf', 'Hardly ever'],
    ['springsFrontSport', 'Sport front springs', 'springs', 'shelf', 'Hardly ever'],   // new tier (owner, 10-22); ids proposed to the parts session
    ['springsRearSport', 'Sport rear springs', 'springs', 'shelf', 'Hardly ever'],
    ['dampersFrontSport', 'Sport front shocks', 'dampers', 'shelf', 'Hardly ever'],
    ['dampersRearSport', 'Sport rear shocks', 'dampers', 'shelf', 'Hardly ever'],
    ['arbFrontStock', 'Stock front anti-roll bar', 'arb', 'shelf', 'Rarely'],
    ['arbFrontSport', 'Sport front anti-roll bar', 'arb', 'shelf', 'Hardly ever'],
    ['arbRearSport', 'Sport rear anti-roll bar', 'arb', 'shelf', 'Hardly ever'],
    ['liftKit', 'Lift kit', 'lift', 'shelf · reward', 'Rarely'],
  ]],
  ['Engine bay and drivetrain', [
    ['airFilterStock', 'Spare air filter', 'airFilter', 'shelf · reward', 'Often'],
    ['headlightStock', 'Headlight', 'headlight', 'shelf', 'Often'],
    ['radiatorStock', 'Stock radiator', 'radiator', 'shelf', 'Rarely'],
    ['engineStock', 'Stock engine (I4)', 'engine', 'shelf', 'Hardly ever'],
    ['diffOpen', 'Open differential', 'diff', 'shelf', 'Hardly ever'],
    ['diffLSD', 'Limited-slip differential', 'diff', 'shelf · reward', 'Hardly ever'],
    ['diffWelded', 'Welded differential', 'diff', 'shelf', 'Sometimes'],   // was the locker, diffLocked (owner, 10-22); renamed on feature/parts
  ]],
  ['Tools, consumables, food', [
    ['tirePlugKit', 'Tire plug kit', 'tirePlugKit', 'shelf · reward', 'Often'],
    ['compressor', 'Compressor', 'compressor', 'shelf · reward', 'Rarely'],
    ['quickJack', 'Quick-jack', 'quickJack', 'shelf · reward', 'Rarely'],
    ['emergencyGas', 'Emergency gas', 'emergencyGas', 'reward', 'Rarely'],
    ['coffee', 'Coffee', 'coffee', 'reward', 'Rarely'],
    ['chiliDog', 'Chili dog', 'chiliDog', 'reward', 'Rarely'],
    // Set 10-23; data/stock-weights.js gets them with the next feature/parts merge (zip ties and stop-leak also need a shelf price).
    ['zipTies', 'Zip ties', 'zipTies', 'shelf · reward', 'Rarely'],
    ['stopLeak', 'Stop-leak', 'stopLeak', 'shelf · reward', 'Rarely'],
    ['ductTape', 'Duct tape', 'ductTape', 'reward · sold at the general store, which has no shop shelves yet', 'Rarely'],
    ['energyDrink', 'Energy drink', 'energyDrink', 'reward · sold at the gas station and general store, no shop shelves there yet', 'Rarely'],
    ['dinnerMeal', 'Dinner invitation', 'dinnerMeal', 'reward only (eaten there, never stowed)', 'Rarely'],
  ]],
]


// ── Derived (INFRA-16): every item's full question list, and the shelf / reward odds the picks imply ──
const STORES = [['generalStore', 'General store'], ['gasStation', 'Gas station'], ['autoShop', 'Auto shop'], ['foodVendor', 'Food vendor'], ['tackleShop', 'Tackle shop']]
const GIVERS = [['larrysHouse', "Larry's house"], ['firewoodYard', 'Firewood yard'], ['foodVendor', 'Food vendor'], ['generalStore', 'General store'], ['autoShop', 'Auto shop'], ['gasStation', 'Gas station'], ['workSite', 'Work site'], ['residence', 'Residence'], ['farm', 'Farm'], ['doctor', 'Doctor'], ['strandedMotorist', 'Stranded motorist'], ['tackleShop', 'Tackle shop']]
const GATES = ['Not a reward', 'C–B (modest)', 'B–A', 'A–S', 'S only']
const RARITIES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary']   // FEAT-192: how often, as a reward and on the shelf
const label = (pairs, ids) => (ids || []).map(id => (pairs.find(p => p[0] === id) || [])[1]).filter(Boolean)

function sourceBlock (it) {
  const g = it.reward ? GATES.find(x => x.startsWith(it.reward.gates)) : null
  return [
    many('sold', 'S', 'Sold at', [...STORES.map(s => s[1]), 'Not sold'], { pre: label(STORES, it.where) }),
    many('rewardFrom', 'S', 'Mission reward from (offer givers)', GIVERS.map(x => x[1]), { pre: label(GIVERS, it.reward?.pools) }),
    // FEAT-192: rarity (how often) and rank requirement (who) are two selects. `opt` until the owner rules the
    // shelf-word mapping: then every item's rarity comes from its word and the flag goes.
    one('rarity', 'S', 'Rarity: how often it turns up, as a reward and on the shelf', RARITIES, { opt: true, hint: 'Five tiers (FEAT-192). Not required yet: once you rule how the shelf words (Often … Hardly ever) map onto these, every item with a word gets its tier from it.' }),
    one('gate', 'S', 'Rank requirement: the job ranks that can earn it as a reward', GATES, { pre: g ? [g] : [] }),
    ...(it.priceIn ? [] : [one('price', 'S', 'Price band', ['Under $5', '$5–10 (about one par job)', '$10–30', '$30–100', '$100+'], { hint: 'Day-1 job pay for scale: D $5 · par $7.50 · S $10.' })]),   // else asked under Shop shelf and rewards
    one('found', 'S', 'Found in the world?', ['Never', 'Rare roadside find', 'Barn-find event (items.md §6)']),
  ]
}
for (const it of ITEMS) {
  it.id = it.key || it.name.toLowerCase().replace(/[^a-z0-9]/g, '')   // `key` keeps a renamed item's saved answers, thumbnail and lists
  it.all = [...it.qs, ...(it.src === false ? [] : sourceBlock(it))]
  it.buckets = new Set(it.all.map(q => q.b))
}

const STOCK_ROWS = STOCK.flatMap(g => g[1])
const fewTimes = x => x >= 0.5 ? `about ${x.toFixed(1)} times` : `in about 1 run of ${Math.round(1 / x)}`
function picks (A) {   // the weight set, each item's tier (answer, else dashed) and a tier's weight
  const g = A._global || {}, a = A._stock || {}
  const set = WEIGHT_SETS.find(w => w[0] === g.stockWeights) || WEIGHT_SETS[0]
  const tier = id => a[id] || (STOCK_ROWS.find(r => r[0] === id) || [])[4]
  return { g, a, set, tier, w: t => set[1][TIERS.indexOf(t)] || 0 }   // Never: 0
}
function oddsLine (A) {   // what the picks mean at one shop over a run: expected appearances of ONE item per tier
  const { g, a, set, tier, w } = picks(A)
  const pFill = (PFILL.find(x => x[0] === g.pFill) || PFILL[1])[1]
  const total = STOCK_ROWS.filter(r => r[3].includes('shelf')).reduce((s, r) => s + w(tier(r[0])), 0)
  const cycle = 1 / pFill + (SHELF.lifeH[0] + SHELF.lifeH[1]) / 2   // hours empty, then hours on the shelf
  const fills = SHELF.slots * SHELF.days * 24 / cycle
  return `What that means at one auto shop over a ${SHELF.days}-day run, with ${STOCK_ROWS.some(r => a[r[0]]) ? 'your picks so far' : 'the dashed picks'} at ${set === WEIGHT_SETS[0] && !g.stockWeights ? 'the proposed' : 'those'} weights: its ${SHELF.slots} slots fill about ${Math.round(fills)} times (an empty slot has a ${Math.round(pFill * 100)}% chance an hour to fill; an item stays ${SHELF.lifeH[0]}–${SHELF.lifeH[1]} h). So one item at ` +
    TIERS.slice(0, 4).map(t => `${t} shows up ${fewTimes(fills * w(t) / total)}`).join('; ') + '.'
}
function rewardOdds (A) {   // a bonus reward's odds at each giver, per rank gate, from the same picks
  const { tier, w } = picks(A)
  const name = id => STOCK_ROWS.find(r => r[0] === id)[1]
  return [...new Set(REWARD_POOLS.flatMap(r => r[2]))].map(pl => {
    const gates = [...'CBAS'].map(gt => {
      const at = REWARD_POOLS.filter(r => r[2].includes(pl) && r[1].includes(gt)).map(r => [r[0], w(tier(r[0]))]).filter(x => x[1] > 0)
      const tot = at.reduce((s, x) => s + x[1], 0)
      return at.length ? `${gt}: ` + at.sort((x, y) => y[1] - x[1]).map(([id, v]) => `${name(id)} ${Math.round(100 * v / tot)}%`).join(', ') : null
    }).filter(Boolean)
    return [label(GIVERS, [pl])[0], gates.join(' · ')]   // [giver, text]
  })
}
// FEAT-148 giver lines (INFRA-18): the things from data/offers.js THINGS, [family, [[id, phrase, 'from pools'], …]]; answers: doc `_lines`, key t_<id>.
const LINE_THINGS = [["haul", [["firewood", "firewood", "firewoodYard"]]], ["delivery", [["takeout", "two bags of takeout", "foodVendor"], ["groceries", "a week of groceries", "generalStore"], ["medication", "their prescription", "generalStore"], ["note", "a private note", "generalStore, autoShop, workSite, residence, farm, doctor"], ["memo", "a memo from the foreman", "workSite"], ["lunch", "lunch for their partner", "residence, farm"], ["glasses", "much-needed reading glasses", "residence, farm"], ["luckyBoots", "their lucky boots", "residence, farm"], ["campChair", "a camping chair", "residence, farm"], ["golfClubs", "golf clubs", "residence, farm"], ["fruitCake", "fruit cake", "residence, farm"], ["casserole", "tuna casserole", "residence, farm"], ["homebrew", "homemade beer", "residence, farm"], ["woodcraft", "Woodcraft Vol 2.", "residence, farm"], ["tractorKeys", "keys for the tractor", "generalStore, autoShop, workSite, residence, farm, doctor"], ["classNotes", "their class notes", "residence, farm"], ["deck", "a presentation deck", "residence, farm"], ["propaneFull", "a full 20 lb propane tank", "generalStore, gasStation"], ["propaneEmpty", "an empty 20 lb propane tank", "autoShop, workSite, residence, farm, doctor"], ["lightbulbs", "a box of lightbulbs", "generalStore · fetched by tackleShop"], ["screws", "a box of screws", "generalStore · fetched by tackleShop"], ["nails", "a box of nails", "generalStore · fetched by tackleShop"], ["ductTape", "a roll of duct tape", "generalStore · fetched by tackleShop"], ["paperTowels", "a pack of paper towels", "generalStore · fetched by tackleShop"], ["toiletPaper", "a pack of toilet paper", "generalStore · fetched by tackleShop"], ["rope", "a coil of rope", "generalStore · fetched by tackleShop"], ["string", "a ball of string", "generalStore · fetched by tackleShop"], ["paper", "a ream of paper", "generalStore · fetched by tackleShop"], ["dryFlies", "a box of size-12 dry flies", "tackleShop"], ["spinners", "spinners and spoons", "tackleShop"], ["sinkers", "a bag of lead sinkers", "tackleShop"], ["monoLine", "a spool of 12 lb mono", "tackleShop"], ["nightcrawlers", "a dozen nightcrawlers", "tackleShop"], ["landingNet", "a landing net", "tackleShop"], ["tackleBox", "a tackle box", "tackleShop"], ["paperClips", "a box of paper clips", "generalStore"], ["kitchenShears", "cooking scissors", "generalStore"], ["turkeyBaster", "a turkey baster", "generalStore"], ["chainsaw", "a chainsaw", "generalStore"], ["axe", "a splitting axe", "generalStore"], ["shovel", "a shovel", "generalStore"], ["jerryCan", "a full jerry can", "gasStation · fetched by strandedMotorist"], ["spareTire", "a spare tire", "— · fetched by strandedMotorist"], ["motoristRide", "a ride", "strandedMotorist"], ["muffler", "a muffler", "autoShop"], ["wheelBearings", "a set of wheel bearings", "autoShop"], ["driveShaft", "a drive shaft", "autoShop"], ["bodyPanel", "a body panel", "autoShop"], ["hubcap", "a hubcap", "autoShop"], ["tailgate", "a tailgate", "autoShop"], ["headlight", "a headlight", "autoShop"], ["taillight", "a taillight", "autoShop"]]], ["papers", [["papers", "the morning papers", "larrysHouse"]]], ["freight", [["tomatoes", "a pallet of tomatoes", "farm"], ["squash", "a pallet of squash", "farm"], ["peppers", "a pallet of peppers", "farm"], ["pottingSoil", "a pallet of potting soil", "generalStore"], ["tyres", "eight tyres", "autoShop"], ["propanePackFull", "a pallet of full propane tanks", "generalStore, gasStation"], ["propanePackEmpty", "a pallet of empty propane tanks", "autoShop, workSite, residence, farm, doctor"], ["softDrinks", "a pallet of soft drinks", "generalStore"], ["cinderBlocks", "a pallet of cinder blocks", "generalStore"], ["concrete", "a pallet of concrete bags", "generalStore"], ["jobBox", "a job box", "residence"], ["railwayTies", "five railway ties", "generalStore, gasStation, farm"], ["oilDrum", "a drum of oil", "generalStore, gasStation, farm"], ["waterBarrel", "a barrel of water", "generalStore, gasStation, farm"], ["smallCrate", "a small crate", "generalStore, gasStation, farm"], ["largeCrate", "a large crate", "generalStore, gasStation, farm"]]], ["fragile", [["milkBottles", "a crate of milk bottles", "generalStore"], ["canningJars", "a crate of canning jars", "generalStore"], ["eggs", "a crate of eggs", "farm"], ["fineChina", "a crate of fine china", "generalStore, residence"], ["vase", "grandma's vase", "residence"], ["ornateVase", "an ornate vase", "generalStore, residence"], ["mirror", "a full-length mirror", "generalStore, residence"], ["windshield", "a windshield", "autoShop"], ["glassPanes", "ten panes of glass", "generalStore"], ["diningChairs", "four dining chairs", "generalStore, residence"], ["framedArtwork", "a framed painting, crated", "generalStore, residence"], ["diningTable", "a dining table", "generalStore, residence"], ["wardrobe", "a wardrobe", "generalStore, residence"], ["gardenFountain", "a garden fountain", "generalStore"], ["sculptureBronze", "a bronze sculpture", "generalStore, residence"], ["sculptureMarble", "a marble sculpture", "generalStore, residence"], ["uprightPiano", "an upright piano", "generalStore, residence"]]]]

export { LINE_THINGS, STORES, GIVERS, GATES, RARITIES, label, oddsLine, rewardOdds, GLOBAL, GLOBAL_RULED, RARITY_QS, RARITY_MAP, ITEMS, LIVE, SIGNED, PART_ICONS, REVIEW, TIERS, WEIGHT_SETS, SHELF, PFILL, SHELF_QS, PRICE_QS, REWARD_POOLS, STOCK_QS, STOCK }
