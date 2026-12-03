// ── SM-3 / FEAT-137: how often each item turns up — the auto-shop shelf AND mission rewards ───────
//
// ONE flat table, per item (owner, 2026-10-22). Hand-edited: the owner sets these through the items
// session's setup page and they are folded in here.
//
//   • The shelf (src/shop-stock.js): a slot that fills picks its item by these weights. An id that
//     is not here is NEVER stocked, so every id here must be sellable — a part (data/parts.js) or an
//     item with an ITEM_PRICE (data/shop-stock.js); test/shop-stock.mjs checks.
//   • Mission rewards (src/offer-board.js): a bonus picks among the source's eligible REWARDS by these
//     weights. A reward with no entry here weighs 1 there [DEFAULT].
//
// Likelihood is deliberately SEPARATE from `rarity`: rarity is only the icon tint. Stock springs are
// plain gray, yet seldom on a shade-tree shelf.
//
// Relative weights; only the ratios matter. The owner's tiers (2026-10-22): Often 10 · Sometimes 4 ·
// Rarely 1 · Hardly ever 0.25.

export const STOCK_WEIGHT = {
    // Tires and wheels
    tireOld:          30,
    tireStandard:     15,    // DEC-408 (owner, 2026-11-17: "Set the standard tire shelf weight down to 15"); was 20 (FEAT-259 [DEFAULT]), 10 before
    tireSport:        4,
    tireOffroad:      1,
    tireLT:           1,
    wheelSteel:       10,
    spareTire:        4,     // the mounted wheel + tire
    tirePlugKit:      4,
    compressor:       1,
    tireIron:         1,      // Rarely (owner, 2026-11-13, FEAT-203)
    quickJack:        1,      // Rarely (owner, 2026-10-22)
    hiLiftJack:       1,      // Rarely (owner, 2026-10-31)

    // Brakes
    brakesFrontStd:   10,
    brakesFrontSport: 4,
    brakesFrontRace:  1,
    brakesRearStd:    10,
    brakesRearSport:  4,
    brakesRearRace:   1,

    // Springs, shocks, anti-roll bars, lift (owner, 2026-10-23)
    // FEAT-176: one part per family now fits either axle; each weighs what its front and rear pair did together, so
    // springs and shocks take the same share of a shelf as before, and every one of them fits.
    springsOEM:   8,
    dampersOEM:   8,
    springsSport: 2,
    dampersSport: 2,
    springsHD:    0.5,
    dampersHD:    0.5,
    arbFrontStock:     1,
    arbFrontSport:     0.25,
    arbRearSport:      0.25,
    liftKit:           1,
    springsOffroad:    1,     // FEAT-331 [DEFAULT]: Rarely, the lift kit's tier (DEC-518: a package with it)
    dampersOffroad:    1,

    // Engine bay and drivetrain
    airFilterStock:   10,
    headlightStock:   10,
    radiatorStock:    1,
    diffOpen:         4,
    diffClutchLSD:    1,      // FEAT-166 (owner took the default, 2026-11-06): the middle rung — commoner than the helical
    diffLSD:          0.25,
    diffWelded:       4,
    axle373:          4,      // FEAT-207: shorter ratio = rarer
    axle355:          2,
    axle345:          2,
    axle410:          0.5,
    // FEAT-325 (arc trial): the V6 is an ALWAYS row of every auto shop (data/shop-stock.js), never a rolled slot or a
    // reward (weight 0: pickReward never draws it); the I4 is the jalopy's and is neither.
    engineStock:      0,
    engineI4:         0,
    // FEAT-325 power mods: intake, exhaust, flywheel, cams and chip "should come up infrequently" in the shop = Rarely;
    // turbo and supercharger "only very rarely … as an S-rank only reward" = Hardly ever, and REWARD_ONLY below.
    intakeMod:        1,
    exhaustMod:       1,
    flywheelLight:    1,
    camsMod:          1,
    chipTune:         1,
    // FEAT-189 [DEFAULT]: the open headers (rare) Rarely, the race rungs (epic, 11-08) Hardly ever; all three on the shelf.
    exhaustHeaders:   1,
    exhaustRace:      0.25,
    chipRace:         0.25,
    turbo:           0.25,
    supercharger:     0.25,

    // Field repairs (owner, 2026-10-23): zip ties and stop-leak are sold at the auto shop too
    zipTies:          4,
    stopLeak:         4,
    // The bed floor (FEAT-231): the mat [DEFAULT] Sometimes (no frequency ruled); the bedliner "very rarely" (owner,
    // 2026-10-22) = Hardly ever, the lowest tier
    rubberBedMat:     4,
    bedliner:         0.25,
    // FEAT-204 bolt-ons [DEFAULT] Rarely, the lift kit's tier (the other visible off-road part; DEC-342 draft)
    roofRack:         1,
    bullBar:          1,
    lightBar:         1,

    // Camp gear (FEAT-168 camp-gear-source, owner 2026-11-06: "camp + shelf") [DEFAULT]: the four the owner
    // named are shelf stock as well as rewards; the bed layers below them are rewards only.
    shadeTarp:        1,
    tent:             1,
    awning:           1,
    cookingKit:       1,

    // Rewards only: never on the auto shop's shelf (REWARD_ONLY below)
    emergencyGas:     4,
    coffee:           10,
    chiliDog:         4,
    groceries:        4,     // FEAT-230 [DEFAULT]: a chili dog's weight; a farm / general-store reward (B–A) and sold there
    potato:           4,     // FEAT-230 [DEFAULT]: a chili dog's weight; sold at the general store, a farm reward (C–B)
    ductTape:         4,     // sold at the general store (FEAT-104, data/shop-stock.js STOREFRONT), not the auto shop
    energyDrink:      10,
    bagOfPeanuts:     4,     // FEAT-232 [DEFAULT]: a chili dog's weight, for the snacks, the burger and the packed lunch
    gummyWorms:       4,
    spicyChips:       4,
    candyBar:         4,
    burger:           4,
    packedLunch:      4,
    dinnerMeal:       4,     // eaten on the spot, never stowed
    blanket:          4,     // FEAT-168 camp rewards [DEFAULT]: the bottom rungs Sometimes, the top Hardly ever
    airMattress:      4,
    sleepingPad:      4,
    quilt:            1,
    sleepingBag:      1,
    deluxeSleepingPad: 0.25,
}

/** Weighted for mission rewards but never stocked on an AUTO SHOP's shelf (the owner's reward-only rows). Some
 *  are storefront lines: data/shop-stock.js STOREFRONT, which these weights don't touch. */
export const REWARD_ONLY = new Set(['emergencyGas', 'coffee', 'chiliDog', 'potato', 'groceries', 'ductTape', 'energyDrink', 'dinnerMeal',
    'bagOfPeanuts', 'gummyWorms', 'spicyChips', 'candyBar', 'burger', 'packedLunch', 'tireOld',
    'heavyDutyPad', 'blanket', 'airMattress', 'sleepingPad', 'quilt', 'sleepingBag', 'deluxeSleepingPad', 'turbo', 'supercharger'])
