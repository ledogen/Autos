// ── SM-3 / FEAT-137 / FEAT-378: what every vendor's shelf sells ─────────────────────────────────────
//
// Owner's intent (2026-10-22): a shade-tree mechanic, and you pulled up without an appointment. The
// selection is very limited and nothing is guaranteed; most of it is used, now and then something is
// new. You see an LSD on the map and either race over or fund it with a mission or two before it goes.
//
// The mechanism (owner picked; src/shop-stock.js runs it): each shop has its random slots (VENDOR). Every game
// hour each EMPTY slot rolls, and most rolls come up empty (P_FILL). A filled slot holds one item for
// its own LIFE_H; buying it empties the slot. WHAT fills it is the vendor's pool rows (STOCK below), at the auto
// shop by data/stock-weights.js (per item, shared with the mission rewards).
//
// Owner-approved 2026-10-22 (the setup page): the slots, P_FILL, LIFE_H, USED_COND, P_NEW.
// FEAT-168 (owner, 2026-11-05: "increase slots to 6 and on average they should carry ~3 items"): 4 → 6
// slots, and P_FILL 0.06 → 0.037 so a slot is filled half the time. FEAT-378 (DEC-665): the auto shop's random slots
// 6 → 3 (VENDOR below), with the upgrades on their own tier schedule on top.
// FEAT-259 (owner, 2026-11-17: "Increase the frequency at which new stock comes into the store"): P_FILL 0.037 → 0.074.
// DEC-408 (owner, 2026-11-17: "Set the shelf life of an item a little higher, The goal should be to have 4.5 rotating
// items"): LIFE_H 3–21 h → 6–68 h (mean 37). A slot is filled a fraction (m+0.5) / (m+0.5 + 1/P_FILL − 1) of the hours
// (m = mean life: an item holds its slot to the next whole hour; the roll that fills it is the hour it appears), so 4.5 of 6
// slots = 0.75 needs m + 0.5 = 3 × (1/0.074 − 1) = 37.5. Measured (wip/food-shop/shelf-sim.mjs, 3000 h × 50 shops): 4.50
// rotating items, ≤ 2 of them 3.7 % of hours; 2.9 new items per shop per day (was 5.8 at 3 items).
export const P_FILL = 0.074           // per empty slot per game hour
export const LIFE_H = [6, 68]         // an item's shelf life, uniform
export const P_NEW = 0.15             // otherwise used:
export const USED_COND = [0.4, 0.85]  //   condition, uniform

/** Shelf items that aren't parts: no condition, priced here. */
export const ITEM_PRICE = { tirePlugKit: 5, compressor: 20, quickJack: 30, tireIron: 30,   // tireIron: FEAT-203 [DEFAULT] = the quick-jack's price
      // owner, 2026-10-22
    zipTies: 10, stopLeak: 10,  // owner, 2026-10-24
    bubbleWrap: 4,              // FEAT-116 [DEFAULT]: "under $5" (owner, 2026-10-22)
    furniturePad: 10,           // owner, 2026-10-22; the heavy-duty pad is never sold (its reward value is data/offers.js REWARD_VALUE)
    hiLiftJack: 20,             // FEAT-138 [DEFAULT]: the middle of the owner's $10–30 (2026-10-24)
    // FEAT-168 camp-gear-source (owner, 2026-11-06: "camp + shelf") [DEFAULT]
    shadeTarp: 15,              // owner, 2026-10-24 (the setup page; folded 2026-11-08 — was FEAT-168's $6 [DEFAULT])
    awning: 12, tent: 15, cookingKit: 15,
    quilt: 8,                   // FEAT-378 [DEFAULT]: its reward worth (was data/offers.js REWARD_VALUE), now that it is a T1 shelf line
    // FEAT-104: the storefronts' lines (items.md). Moved here from data/offers.js REWARD_VALUE, so a reward
    // card still reads the same price. Duct tape and emergency gas are "$5–10": $8 is the reading the
    // reward card already used [DEFAULT].
    coffee: 3, energyDrink: 4, ductTape: 8, emergencyGas: 8,
    // FEAT-231 [DEFAULT]: inside the owner's ranges, the mat $5–10 (the $8 its reward card read), the bedliner $10–30
    rubberBedMat: 8, bedliner: 20,
    // FEAT-373 (DEC-656, owner 2026-12-09): every food below is x 0.8 (to the cent); the band below is x 0.8 too: $0.196-0.56 an hour, order kept.
    // FEAT-250 / DEC-377 / DEC-407 (owner, 2026-11-17: "allow +100% - 30% on the .35 cost/hr figure" and the order of the
    // places: groceries cheapest, the food vendor dear, the gas station the worst deal): $ per hour of satiety, by where it is sold.
    // Cookable groceries (potato, beans, groceries; priced by the meal they cook into) $0.25; grocery-store staples $0.27–0.33;
    // food vendor $0.50–0.60; gas-station snacks $0.67–0.70. The band is $0.245–0.70; test/inventory.mjs holds it and the order.
    // Was (DEC-377, $0.35 flat): chili dog 3.5, burger 2.8, dinner meal 2.8, groceries 3.5, potato 1.4, gummy worms 0.7,
    // spicy chips 1.05, candy bar 1.05, salad 1.2, deli sandwich 2.45 (7 h), cookies 0.8, bread 2.4 (6 h); peanuts 3 (DEC-293).
    // Arc trial (owner, 2026-11-24: beans nerfed a little, groceries buffed): heated beans 6 → 5 h, cooked groceries 10 → 12 h.
    // Beans 1.5 → 1.25 keeps them at $0.25 an hour. Groceries stay 2.5: $0.21 an hour, UNDER DEC-407's $0.245 floor on purpose
    // (owner, 2026-11-24: "i want groceries at the proposed .21 an hr").
    potato: 0.8, cannedBeans: 1, groceries: 2,
    apple: 0.32, cookies: 0.48, salad: 0.88, bread: 1.2, deliSandwich: 1.32,
    dinnerMeal: 3.2, burger: 3.52, chiliDog: 4.64, friedChicken: 5.76,
    gummyWorms: 1.12, spicyChips: 1.6, bagOfPeanuts: 1.6, candyBar: 1.68, beefJerky: 1.68, breakfastBurrito: 2.68,
    ice: 5,                     // owner, 2026-10-22
    cooler: 20, iceKing: 65,    // FEAT-230 [DEFAULT]: the middles of the owner's $10–30 and $30–100; the owner sets them
    // FEAT-121 camp gear on the general-store shelf [DEFAULT]: the reward worths (data/offers.js REWARD_VALUE) as the
    // price, the owner sets the numbers; the Rucksack is "mid-priced" (items.md), $15 (DEC-658, was DEC-487 $20)
    blanket: 4, airMattress: 5, sleepingPad: 8, sleepingBag: 10, deluxeSleepingPad: 15, rucksack: 15,
    daypack: 15, duffel: 20, framePack: 35,   // FEAT-182 (owner, DEC-503): all four packs are on the general store's shelf
    jerryCan: 30 }              // owner, 2026-10-22: "sold at the gas station, rarely, $30" — sold full


// ── FEAT-378 / DEC-665 (owner, 2026-12-09): every vendor stocks by CATEGORY and ROLE ──────────────────────────────
// One rule a player can learn, one place to tune. A row's CATEGORY says which vendor kinds carry it (VENDOR cats); its
// ROLE says how often:
//   staple        always on the shelf, new, never emptied by a purchase (FEAT-165's "always" rows)
//   pool          rolls in the vendor's random slots: the auto shop by data/stock-weights.js; a storefront's food pool
//                 evenly, so about half its lines are out at any hour (DEC-666)
//   staple+pool   both: the standard tire is always there new, and used ones roll too ("its extra rolls")
//   T1 / T2 / T3  an upgrade: some vendor of each kind that carries it has it at least once every TIER.days, for
//                 TIER.stay of that window (src/shop-stock.js schedule; the camp: its own period and stay)
// A vendor carries its categories' rows at the row's role; the camp (`tiersOnly`, "endgame focused") only their upgrades.
// `at` names vendors and the role there, over the category rule: food and supplies sell only where `at` says (each where
// it was sold before FEAT-378), and the camp's own staples (DEC-511/530) are `at` rows too. A row no vendor sells is not
// here (the old tire, the I4, the turbo and supercharger (DEC-653), the reward-only food and bedding: mission rewards only).
export const TIER = { days: { T1: 2, T2: 3, T3: 5 }, stay: 0.25 }   // owner: "2 / 3 / 5 days", "a quarter of its window"

export const VENDOR = {
    autoShop:       { cats: ['parts', 'mods'], slots: 3, weighted: true },   // owner: random slots 6 → 3
    generalStore:   { cats: ['gear'], slots: 3 },   // DEC-666: its food pool
    gasStation:     { slots: 3 },                   // DEC-666: its food pool
    foodVendor:     {},
    farm:           {},                             // FEAT-230 slice 3
    tackleShop:     {},                             // FEAT-230 (items.md §2): the coolers
    // "Same tiers, camp faster": a third of the period. Its stay fraction is tuned to the census target (~9 upgrades out,
    // ~15 items): it carries 45 upgrades to the auto shop's 36 (wip/feat-378/census.mjs).
    expeditionCamp: { cats: ['parts', 'mods', 'gear'], tiersOnly: true, period: 1 / 3, stay: 0.2 },
}

const CAMP_STAPLE = { expeditionCamp: 'staple' }   // DEC-511: "off road tires and a lift always present"
export const STOCK = {
    // ── Truck parts (auto shop, camp)
    tireStandard:     { cat: 'parts', role: 'staple+pool' },   // arc trial (owner, 2026-11-24): "always stock standard"
    tireSport:        { cat: 'parts', role: 'T1' },
    tireLT:           { cat: 'parts', role: 'T1' },
    tireOffroad:      { cat: 'parts', role: 'T2', at: CAMP_STAPLE },
    wheelSteel:       { cat: 'parts', role: 'staple' },   // FEAT-162: a collapsed wheel is replaced, never straightened
    spareTire:        { cat: 'parts', role: 'pool' },
    tirePlugKit:      { cat: 'parts', role: 'staple' },
    brakesFrontStd:   { cat: 'parts', role: 'staple' },   // owner, 2026-11-24: "stock pads and shoes"
    brakesRearStd:    { cat: 'parts', role: 'staple' },
    brakesFrontSport: { cat: 'parts', role: 'T1' },
    brakesRearSport:  { cat: 'parts', role: 'T1' },
    brakesFrontRace:  { cat: 'parts', role: 'T3' },
    brakesRearRace:   { cat: 'parts', role: 'T3' },
    springsOEM:       { cat: 'parts', role: 'pool' },     // owner: "suspension can be repaired so it is exempt, though it should still be in the loot pool"
    dampersOEM:       { cat: 'parts', role: 'pool' },
    springsSport:     { cat: 'parts', role: 'T1' },
    dampersSport:     { cat: 'parts', role: 'T1' },
    springsHD:        { cat: 'parts', role: 'T1' },
    dampersHD:        { cat: 'parts', role: 'T1' },
    springsOffroad:   { cat: 'parts', role: 'T2' },
    dampersOffroad:   { cat: 'parts', role: 'T2' },
    liftKit:          { cat: 'parts', role: 'T2', at: CAMP_STAPLE },
    arbFrontStock:    { cat: 'parts', role: 'pool' },
    arbFrontSport:    { cat: 'parts', role: 'T3' },
    arbRearSport:     { cat: 'parts', role: 'T3' },
    airFilterStock:   { cat: 'parts', role: 'staple' },   // FEAT-168: "you basically will need the air filter by day 3"
    headlightStock:   { cat: 'parts', role: 'pool' },
    radiatorStock:    { cat: 'parts', role: 'pool' },
    diffOpen:         { cat: 'parts', role: 'pool' },
    diffClutchLSD:    { cat: 'parts', role: 'T2' },
    diffWelded:       { cat: 'parts', role: 'T2' },
    diffLSD:          { cat: 'parts', role: 'T3' },
    axle345:          { cat: 'parts', role: 'pool' },
    axle355:          { cat: 'parts', role: 'pool' },
    axle373:          { cat: 'parts', role: 'pool' },
    axle410:          { cat: 'parts', role: 'pool' },     // owner: "4.10 pool"
    engineStock:      { cat: 'parts', role: 'staple' },   // the V6 (FEAT-325, DEC-663)
    // ── Mods & kit (auto shop, camp)
    intakeMod:        { cat: 'mods', role: 'T2' },
    exhaustMod:       { cat: 'mods', role: 'T2' },
    exhaustHeaders:   { cat: 'mods', role: 'T2' },
    flywheelLight:    { cat: 'mods', role: 'T2' },
    camsMod:          { cat: 'mods', role: 'T2' },
    chipTune:         { cat: 'mods', role: 'T2' },
    exhaustRace:      { cat: 'mods', role: 'T3' },
    chipRace:         { cat: 'mods', role: 'T3' },
    tireIron:         { cat: 'mods', role: 'T1' },
    quickJack:        { cat: 'mods', role: 'T1' },
    compressor:       { cat: 'mods', role: 'T1' },
    hiLiftJack:       { cat: 'mods', role: 'T2' },
    rubberBedMat:     { cat: 'mods', role: 'T1' },
    bedliner:         { cat: 'mods', role: 'T1' },
    roofRack:         { cat: 'mods', role: 'T2' },
    bullBar:          { cat: 'mods', role: 'T2' },
    lightBar:         { cat: 'mods', role: 'T2' },
    // ── Camp gear (general store, camp)
    blanket:          { cat: 'gear', role: 'staple' },   // FEAT-121: the bedding ladder below the top
    airMattress:      { cat: 'gear', role: 'staple' },
    sleepingPad:      { cat: 'gear', role: 'staple' },
    sleepingBag:      { cat: 'gear', role: 'staple' },
    cooler:           { cat: 'gear', role: 'staple', at: { tackleShop: 'staple' } },   // FEAT-230
    rucksack:         { cat: 'gear', role: 'staple', at: { expeditionCamp: 'T1' } },   // DEC-503 "always on the shelf"; DEC-530 the camp rolls all four packs
    deluxeSleepingPad: { cat: 'gear', role: 'T1' },
    tent:             { cat: 'gear', role: 'T1' },       // owner: "tent, T1" (was always at the general store, DEC-594)
    shadeTarp:        { cat: 'gear', role: 'T1' },
    awning:           { cat: 'gear', role: 'T1' },
    quilt:            { cat: 'gear', role: 'T1' },
    cookingKit:       { cat: 'gear', role: 'T1' },
    daypack:          { cat: 'gear', role: 'T1' },
    duffel:           { cat: 'gear', role: 'T1' },
    framePack:        { cat: 'gear', role: 'T2' },
    iceKing:          { cat: 'gear', role: 'T3', at: { tackleShop: 'T3' } },
    // ── Supplies (each where it was sold before)
    coffee:           { cat: 'supply', at: { generalStore: 'staple', gasStation: 'staple', foodVendor: 'staple', expeditionCamp: 'staple' } },
    energyDrink:      { cat: 'supply', at: { generalStore: 'staple', gasStation: 'staple' } },
    zipTies:          { cat: 'supply', at: { generalStore: 'staple', autoShop: 'pool' } },
    stopLeak:         { cat: 'supply', at: { gasStation: 'staple', autoShop: 'pool' } },
    ductTape:         { cat: 'supply', at: { generalStore: 'staple' } },
    bubbleWrap:       { cat: 'supply', at: { generalStore: 'staple' } },   // FEAT-116
    furniturePad:     { cat: 'supply', at: { generalStore: 'staple' } },
    ice:              { cat: 'supply', at: { generalStore: 'staple', gasStation: 'staple' } },
    emergencyGas:     { cat: 'supply', at: { gasStation: 'staple', expeditionCamp: 'staple' } },   // DEC-530: "always sell emergency gas"
    jerryCan:         { cat: 'supply', at: { gasStation: 'T3' } },   // owner, 2026-10-22: "sold at the gas station, rarely"
    // ── Food (each where it was sold before; DEC-666 the storefronts' staples and pools)
    potato:           { cat: 'food', at: { generalStore: 'staple', expeditionCamp: 'staple' } },
    cannedBeans:      { cat: 'food', at: { generalStore: 'staple', expeditionCamp: 'staple' } },
    groceries:        { cat: 'food', at: { generalStore: 'staple', farm: 'staple' } },
    apple:            { cat: 'food', at: { generalStore: 'staple', farm: 'staple' } },
    bread:            { cat: 'food', at: { generalStore: 'staple' } },
    salad:            { cat: 'food', at: { generalStore: 'pool' } },
    deliSandwich:     { cat: 'food', at: { generalStore: 'pool' } },
    cookies:          { cat: 'food', at: { generalStore: 'pool' } },
    beefJerky:        { cat: 'food', at: { generalStore: 'pool', gasStation: 'pool' } },
    bagOfPeanuts:     { cat: 'food', at: { gasStation: 'staple' } },
    candyBar:         { cat: 'food', at: { gasStation: 'staple' } },
    gummyWorms:       { cat: 'food', at: { gasStation: 'pool' } },
    spicyChips:       { cat: 'food', at: { gasStation: 'pool' } },
    breakfastBurrito: { cat: 'food', at: { gasStation: 'pool' } },
    burger:           { cat: 'food', at: { foodVendor: 'staple' } },     // owner: "burger and dinner always"
    dinnerMeal:       { cat: 'food', at: { foodVendor: 'staple' } },
    chiliDog:         { cat: 'food', at: { foodVendor: 'T1' } },         // "and others every other day"
    friedChicken:     { cat: 'food', at: { foodVendor: 'T1' } },
}

/** Derived, the one rule: vendor → { id: role } for everything it sells. */
export const SOLD = Object.fromEntries(Object.entries(VENDOR).map(([v, { cats = [], tiersOnly = false }]) => [v, Object.fromEntries(
    Object.entries(STOCK).flatMap(([id, r]) => {
        const role = r.at?.[v] ?? (cats.includes(r.cat) && (!tiersOnly || r.role in TIER.days) ? r.role : null)
        return role ? [[id, role]] : []
    }))]))
