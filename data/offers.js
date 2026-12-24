// Mission-board content tables (FEAT-67). Data only — no logic, no imports.
// OWNER-AUTHORED lists (THINGS, REWARDS); SOURCES carries the numbers ruled 2026-09-26.
// Names live in data/offer-names.js. The rules these tables feed are in
// .planning/todos/pending/feat-67-visible-offer-board.md.
//
// ── FAMILIES ────────────────────────────────────────────────────────────────────────────────
// Every thing belongs to one mission family. The family sets the diamond color and how the job
// is graded and paid:
//   delivery   — light, all about time; par pay                   (green)
//   fragile    — graded on shock to the load; par pay             (orange)
//   papers     — Larry's paper route; prices itself (FEAT-61)     (white)
//   haul       — a load in the BED, as rigid bodies (FEAT-88). Par pay × the share of the load
//                still aboard at delivery; the max scales per piece (HAUL_* below)
//   demolition — smash the props (FEAT-65)                        (red)
//   freight    — a heavy load STRAPPED (welded) in the bed (FEAT-96). Par pay; par, and so pay,
//                grow with mass (FREIGHT_PAR_SLACK_PER_KG below)   (blue)
//
// ── RANK GATES ──────────────────────────────────────────────────────────────────────────────
// A reward's `gates` lists which offer gates it may appear under: 'C' means "C or better", … 'S'
// means S only. Put a great reward on ['S'] only; a modest one on ['C', 'B']. D never earns a
// reward, so 'D' is never a gate.

// ── Things — what gets carried ──────────────────────────────────────────────────────────────
//
//   id       stable key (lowercase, no spaces) — never rename once used
//   phrase   how the card says it: "Deb needs {phrase} delivered to …"
//   family   one of the families above
//   massKg   [min, max] — rolled per offer, shown on the card as cargo weight
//            A modeled bed load is ONE number, as built ([m, m]) — the model is fixed, so is its
//            mass (owner, 2026-10-11); the derivation of each is in cargo.md.
//   pools    which sources may post it (keys of SOURCES below)
//   own      (optional, owner 2026-11-17) true = the poster's own thing, needed somewhere else. The
//            card then says "Earl FROM the Miller place needs their lucky boots delivered to …", so it
//            reads as "go to my house and get them". Absent = "Earl AT the Miller place".
//   fetchBy  (optional, FEAT-102) classes that post a FETCH of this thing: "go get it and bring it
//            back" — drive to a pickup, park there, return to the poster (FEAT-89's fetch shape).
//   fetchFrom (optional) the pickup classes for a fetch. Defaults to `pools` (where it comes from).
//   passenger (optional) true when the thing is the poster themselves — the card says "a ride to …"
//   load     (freight, FEAT-96) the bed load's key in data/freight.js — the model the job straps in.
//            massKg is then the load's real mass, rolled per offer.
//   shockFloorG, onePctG, breakG, sound  (fragile, FEAT-97) the felt g below which the load takes no
//            harm, the g where one hit costs 1 %, the g one hit needs to destroy it, and its hit
//            sound — spread from a tier below (fragile.js shockCost).
//   to       (optional, FEAT-100) the POI tags it may be delivered to — a class (`farm`) or a
//            fixture tag. Absent = generic: any POI or a roadside spot (cargo.md "From → to").
//            Tagged things only ever end at a matching POI, never roadside — unless the list
//            names 'roadside' too (BUG-88): then a matching POI or a roadside spot.
//   deadlineSlack (optional, FEAT-113) the deadline as par × (1 + slack), counted from accept.
//            Absent = the family default in DEADLINE_SLACK below.
//   targets  (demolition, FEAT-65) what stands on the shoulder along the job's last km: groups of
//            { kinds, n: [lo, hi], cluster: [lo, hi], side?, face? } (src/demolition.js siteTargets;
//            kinds are its TARGET_TYPES). massKg is unused — nothing is carried.
//   multi    (optional, FEAT-89) the phrase for several of it — "Deb needs {multi} delivered to
//            Nadia, the Halvorsens and the pump house." Present = the thing may roll a MULTI-DROP
//            (MULTI_DROP below). PLACEHOLDER picks and words — the owner authors which things.

// "Any normal giver" — cargo.md's blank From (option C). Not the food vendor, the haul yard or
// Larry: each has one kind of job and posts it outside the budget (pois.md § Job supply). Not the
// motorist (they post only their own ride — owner, 2026-10-07), nor the office or school, which post
// only their own two jobs each (FEAT-153, owner 2026-11-02).
const ANY_GIVER = ['generalStore', 'autoShop', 'workSite', 'residence', 'farm', 'doctor']
const YARD_TRADE = ['generalStore', 'gasStation', 'farm']   // FEAT-96: the palletized singles' circuit

// Households: a residence or a farm (a farm is a residence too — it carries the tag).
const HOME = ['residence', 'farm']
// FEAT-97: the household goods — sold by the general store, or moved house to house (owner, 2026-10-15).
const HOUSEWARES = ['generalStore', 'residence']

// FEAT-97 fragility tiers, in felt g (src/fragile.js). Measured on the freight-strap rig
// (test/fragile-cargo.mjs pins them): hard paved driving peaks ~0.6 g, ±4 cm washboard at 15 m/s
// ~1.3 g, a 1 m drop at speed ~4.7 g, a rollover 6–13 g. Free fall reads 1 g, so no floor sits
// below 1 — airtime is free, the landing is what costs. A floor AT 1 g took damage constantly
// (owner, 2026-10-15): very fragile and fragile were pulled toward sturdy.
// `tier` keys the tier's dock lines (economy.js DOCK_LINES, DEC-823); `tierName` is how the card and
// every doc say it — Very fragile / Fragile / Sturdy (owner, 2026-10-23: one set of words everywhere).
// `careMult` — GAME-FEEL REVIEW 2026-10-23 (R-05): a CARE PREMIUM on the whole pay line, by tier. Pay
// rode par alone, so a very fragile mirror over 0.8 km quoted $1.56 against a courier note over the
// same road at the same $1.56 — the restraint the job demands was free to the giver and strictly
// worse for the driver (slower, and half the base at stake). A dominated job type is dead content.
// PROVISIONAL multipliers; the Collector / Easygoing traits (FEAT-142) will multiply on top.
// Breaks raised 1.5× (owner, 2026-10-24: "100 % harder to reach"); the 1 % g stayed where the old
// breaks (4.0 / 4.75 / 5.5) put it. Rough road nibbles; a 1 m crest costs roughly half; a roll ends it.
const VERY_FRAGILE = { tier: 'veryFragile', tierName: 'Very fragile', shockFloorG: 1.15, onePctG: 1.435, breakG: 6.0,  sound: 'glass', careMult: 1.3 }
const FRAGILE      = { tier: 'fragile',     tierName: 'Fragile',      shockFloorG: 1.2,  onePctG: 1.555, breakG: 7.1,  sound: 'thud', careMult: 1.15 }
const STURDY       = { tier: 'sturdy',      tierName: 'Sturdy',       shockFloorG: 1.3,  onePctG: 1.72,  breakG: 8.25, sound: 'thud', careMult: 1.0 }

export const THINGS = [
    // FEAT-88 haul. massKg is ignored for a haul thing — the card's weight is pieces × HAUL_BUNDLE_KG,
    // because the load is real bodies and its weight is whatever they weigh. Kept so the spec
    // stream draws the same numbers for every thing.
    { id: 'firewood',   phrase: 'firewood',               family: 'haul',     massKg: [0, 0],
      pools: ['firewoodYard'] },
    { id: 'takeout',    phrase: 'two bags of takeout',    family: 'delivery', massKg: [2, 5],
      pools: ['foodVendor'], deadlineSlack: 0.5, multi: 'takeout orders' },
    { id: 'groceries',  phrase: 'a week of groceries',    family: 'delivery', massKg: [10, 25],
      pools: ['generalStore'], multi: 'grocery orders' },
    { id: 'medication', phrase: 'a prescription',            family: 'delivery', massKg: [0.2, 0.5],
      pools: ['generalStore'] },
    // Courier, R1 (cargo.md), one thing per row there.
    { id: 'note',       phrase: 'a private note',          family: 'delivery', massKg: [0.1, 0.1],
      pools: ANY_GIVER },
    { id: 'memo',       phrase: 'a memo from the foreman', family: 'delivery', massKg: [0.1, 0.1],
      pools: ['workSite'] },
    { id: 'lunch',      phrase: 'lunch for their partner', family: 'delivery', massKg: [1, 2],
      pools: HOME },
    { id: 'glasses',    phrase: 'much-needed reading glasses', family: 'delivery', massKg: [0.1, 0.1],
      pools: HOME, own: true },
    { id: 'luckyBoots', phrase: 'their lucky boots',       family: 'delivery', massKg: [1.5, 3],
      pools: HOME, own: true },
    { id: 'campChair',  phrase: 'a camping chair',         family: 'delivery', massKg: [3, 5],
      pools: HOME, own: true },
    // Neighbor to neighbor (owner, 2026-10-08): household → household.
    { id: 'golfClubs',  phrase: 'golf clubs',              family: 'delivery', massKg: [9, 14],
      pools: HOME, to: HOME },
    { id: 'fruitCake',  phrase: 'fruit cake',              family: 'delivery', massKg: [1, 2],
      pools: HOME, to: HOME, multi: 'fruit cakes' },
    { id: 'casserole',  phrase: 'tuna casserole',          family: 'delivery', massKg: [2, 3],
      pools: HOME, to: HOME, multi: 'tuna casseroles' },
    { id: 'homebrew',   phrase: 'homemade beer',           family: 'delivery', massKg: [5, 10],
      pools: HOME, to: HOME, multi: 'cases of homemade beer' },
    { id: 'woodcraft',  phrase: 'Woodcraft Vol 2.',        family: 'delivery', massKg: [0.5, 1],
      pools: HOME, to: HOME },
    { id: 'tractorKeys', phrase: 'keys for the tractor',   family: 'delivery', massKg: [0.1, 0.1],
      pools: ANY_GIVER, to: ['farm'] },
    { id: 'classNotes', phrase: 'their class notes',       family: 'delivery', massKg: [0.3, 1],
      pools: HOME, to: ['school'], own: true },
    { id: 'deck',       phrase: 'a presentation deck',     family: 'delivery', massKg: [0.5, 1.5],
      pools: ANY_GIVER, to: ['office'] },   // FEAT-153: from any giver; class notes stay household-only (owner, 2026-11-02)
    // FEAT-153 (owner, 2026-11-02): the office and the school give their own jobs. PLACEHOLDER words
    // until the owner writes them; the school's fragile one is in the fragile block.
    { id: 'permissionSlips', phrase: 'the field-trip permission slips', family: 'delivery', massKg: [0.1, 0.3],
      pools: ['school'], to: HOME },
    { id: 'contracts',  phrase: 'the signed contracts',    family: 'delivery', massKg: [0.2, 0.5],
      pools: ['office'], to: ['workSite', 'autoShop', 'farm'] },
    { id: 'payroll',    phrase: 'the payroll envelope',    family: 'delivery', massKg: [0.1, 0.3],
      pools: ['office'], to: ['generalStore', 'gasStation'] },
    // FEAT-153: one thing that ends AT the tackle shop, so it is a destination too. PLACEHOLDER.
    { id: 'reel',       phrase: 'a reel to re-spool',      family: 'delivery', massKg: [0.3, 0.6],
      pools: HOME, to: ['tackleShop'], own: true },
    // A 20 lb cylinder: ~7.7 kg of steel, plus 9.1 kg of propane when full. Full ones leave the
    // store or a gas station; empties go back to either from anywhere (owner, 2026-10-07).
    { id: 'propaneFull',  phrase: 'a full 20 lb propane tank',  family: 'delivery', massKg: [16, 18],
      pools: ['generalStore', 'gasStation'], multi: 'full propane tanks' },
    { id: 'propaneEmpty', phrase: 'an empty 20 lb propane tank', family: 'delivery', massKg: [7, 9],
      pools: ANY_GIVER.filter(k => k !== 'generalStore'), to: ['generalStore', 'gasStation'] },
    // General-store sundries (owner, 2026-10-07): store → anyone. They are also the tackle shop's
    // jobs — as FETCH (FEAT-102): go get them from the store and bring them back.
    { id: 'lightbulbs',   phrase: 'a box of lightbulbs',     family: 'delivery', massKg: [0.4, 0.8],
      pools: ['generalStore'], fetchBy: ['tackleShop'] },
    { id: 'screws',       phrase: 'a box of screws',         family: 'delivery', massKg: [0.5, 1.5],
      pools: ['generalStore'], fetchBy: ['tackleShop'] },
    { id: 'nails',        phrase: 'a box of nails',          family: 'delivery', massKg: [1, 3],
      pools: ['generalStore'], fetchBy: ['tackleShop'] },
    { id: 'ductTape',     phrase: 'a roll of duct tape',     family: 'delivery', massKg: [0.3, 0.5],
      pools: ['generalStore'], fetchBy: ['tackleShop'] },
    { id: 'paperTowels',  phrase: 'a pack of paper towels',  family: 'delivery', massKg: [1, 2],
      pools: ['generalStore'], fetchBy: ['tackleShop'] },
    { id: 'toiletPaper',  phrase: 'a pack of toilet paper',  family: 'delivery', massKg: [2, 4],
      pools: ['generalStore'], fetchBy: ['tackleShop'] },
    { id: 'rope',         phrase: 'a coil of rope',          family: 'delivery', massKg: [2, 5],
      pools: ['generalStore'], fetchBy: ['tackleShop'] },
    { id: 'string',       phrase: 'a ball of string',        family: 'delivery', massKg: [0.1, 0.3],
      pools: ['generalStore'], fetchBy: ['tackleShop'] },
    { id: 'paper',        phrase: 'a ream of paper',         family: 'delivery', massKg: [2.3, 2.6],
      pools: ['generalStore'], fetchBy: ['tackleShop'] },
    // The tackle shop's own goods (owner, 2026-10-16, BUG-88): shop → a roadside spot, a farm or a
    // residence (a farm carries the residence tag).
    { id: 'dryFlies',     phrase: 'a box of size-12 dry flies', family: 'delivery', massKg: [0.1, 0.1],
      pools: ['tackleShop'], to: ['residence', 'roadside'] },
    { id: 'spinners',     phrase: 'spinners and spoons',     family: 'delivery', massKg: [0.3, 0.6],
      pools: ['tackleShop'], to: ['residence', 'roadside'] },
    { id: 'sinkers',      phrase: 'a bag of lead sinkers',   family: 'delivery', massKg: [0.3, 0.6],
      pools: ['tackleShop'], to: ['residence', 'roadside'] },
    { id: 'monoLine',     phrase: 'a spool of 12 lb mono',   family: 'delivery', massKg: [0.1, 0.2],
      pools: ['tackleShop'], to: ['residence', 'roadside'] },
    { id: 'nightcrawlers', phrase: 'a dozen nightcrawlers',  family: 'delivery', massKg: [0.2, 0.3],
      pools: ['tackleShop'], to: ['residence', 'roadside'] },
    { id: 'landingNet',   phrase: 'a landing net',           family: 'delivery', massKg: [0.8, 1.2],
      pools: ['tackleShop'], to: ['residence', 'roadside'] },
    { id: 'tackleBox',    phrase: 'a tackle box',            family: 'delivery', massKg: [2, 4],
      pools: ['tackleShop'], to: ['residence', 'roadside'] },
    { id: 'paperClips',   phrase: 'a box of paper clips',    family: 'delivery', massKg: [0.1, 0.2],
      pools: ['generalStore'] },
    { id: 'kitchenShears', phrase: 'cooking scissors',       family: 'delivery', massKg: [0.1, 0.3],
      pools: ['generalStore'] },
    { id: 'turkeyBaster', phrase: 'a turkey baster',         family: 'delivery', massKg: [0.1, 0.2],
      pools: ['generalStore'] },
    // Cargo for the yard crews, not a player tool (items.md §7). sawmill/quarry are R2/R3 classes.
    { id: 'chainsaw',   phrase: 'a chainsaw',              family: 'delivery', massKg: [5, 7],
      pools: ['generalStore'], to: ['firewoodYard', 'sawmill', 'quarry', 'farm'] },
    { id: 'axe',        phrase: 'a splitting axe',         family: 'delivery', massKg: [2.5, 3.5],
      pools: ['generalStore'], to: ['firewoodYard', 'sawmill', 'quarry', 'farm'] },
    { id: 'shovel',     phrase: 'a shovel',                family: 'delivery', massKg: [1.5, 2.5],
      pools: ['generalStore'], to: ['firewoodYard', 'sawmill', 'quarry', 'farm'] },
    // The stranded motorist's other two jobs are FETCH (owner, 2026-10-08): a jerry can from a gas
    // station, or a spare tire from an auto shop. The jerry can is also a courier item (gas station →
    // anyone); the spare tire is fetch-only — the auto shop never posts it (it stays a bonus reward).
    // A 5 gal can: ~14 kg of fuel plus the can.
    { id: 'jerryCan',   phrase: 'a full jerry can',        family: 'delivery', massKg: [17, 19],
      pools: ['gasStation'], fetchBy: ['strandedMotorist'] },
    // The canon (owner, 2026-10-22): you take the motorist's OWN wheel and flat tire to the shop, they
    // change the tire, you drive it back. `loose`: it rides in the bed as one loose debris body (src/
    // debris.js DEBRIS_TYPES key) for the whole job, and losing it out of the bed FAILS the job.
    // `atPickup`: parking at the shop skips the world clock `min` minutes while they change it. The
    // job's timer counts the wait and par grows by it (main.js _planOffer), and pay with par.
    { id: 'spareTire',  phrase: 'a spare tire',            family: 'delivery', massKg: [21, 21],   // = data/items.js spareTire: tire + steel wheel, the realistic figure (owner, 2026-10-23)
      pools: [], fetchFrom: ['autoShop'], fetchBy: ['strandedMotorist'], loose: 'spareTire',
      atPickup: { min: 15, park: 'park to have the tire changed', done: 'tire changed' } },
    // A PASSENGER (cargo.md People): the motorist themselves, to an auto shop. `passenger` makes the
    // card read "needs a ride to …"; the mass is the person, riding in the cab.
    { id: 'motoristRide', phrase: 'a ride',                family: 'delivery', massKg: [55, 100],
      pools: ['strandedMotorist'], to: ['autoShop'], passenger: true },

    // Larry posts papers and nothing else (owner, 2026-09-26).
    { id: 'papers',     phrase: 'the morning papers',      family: 'papers',   massKg: [5, 8],
      pools: ['larrysHouse'] },

    // Auto shop parts (owner, 2026-09-26). The windshield is in the fragile block below.
    { id: 'muffler',       phrase: 'a muffler',              family: 'delivery', massKg: [8, 15],
      pools: ['autoShop'] },
    { id: 'wheelBearings', phrase: 'a set of wheel bearings', family: 'delivery', massKg: [2, 4],
      pools: ['autoShop'] },
    { id: 'driveShaft',    phrase: 'a drive shaft',          family: 'delivery', massKg: [12, 20],
      pools: ['autoShop'] },
    { id: 'bodyPanel',     phrase: 'a body panel',           family: 'delivery', massKg: [10, 25],
      pools: ['autoShop'] },
    { id: 'hubcap',        phrase: 'a hubcap',               family: 'delivery', massKg: [1, 2],
      pools: ['autoShop'] },
    { id: 'tailgate',      phrase: 'a tailgate',             family: 'delivery', massKg: [20, 30],
      pools: ['autoShop'] },
    { id: 'headlight',     phrase: 'a headlight',            family: 'delivery', massKg: [1.5, 3],
      pools: ['autoShop'] },
    { id: 'taillight',     phrase: 'a taillight',            family: 'delivery', massKg: [0.5, 1.5],
      pools: ['autoShop'] },

    // ── Freight (FEAT-96): strapped bed loads. One row per cargo.md Freight row that has a model and
    // a source (owner, 2026-10-10: cargo.md decides who posts; a BLANK "from" posts nowhere until the
    // owner rules a shipper). All R1 for now: there is one region. "any" is ANY_GIVER, minus a class
    // that is the thing's only destination.
    { id: 'tomatoes',     phrase: 'a pallet of tomatoes',     family: 'freight', massKg: [365, 365],
      pools: ['farm'], to: ['generalStore', 'residence'], load: 'producePalletTomatoes' },
    { id: 'squash',       phrase: 'a pallet of squash',       family: 'freight', massKg: [315, 315],
      pools: ['farm'], to: ['generalStore', 'residence'], load: 'producePalletSquash' },
    { id: 'peppers',      phrase: 'a pallet of peppers',      family: 'freight', massKg: [235, 235],
      pools: ['farm'], to: ['generalStore', 'residence'], load: 'producePalletPeppers' },
    { id: 'pottingSoil',  phrase: 'a pallet of potting soil', family: 'freight', massKg: [344, 344],
      pools: ['generalStore'], load: 'pottingSoilPallet' },
    { id: 'tyres',        phrase: 'eight tires',              family: 'freight', massKg: [105, 105],
      pools: ['autoShop'], load: 'tireStack' },
    { id: 'propanePackFull',  phrase: 'a pallet of full propane tanks',  family: 'freight', massKg: [80, 80],
      pools: ['generalStore', 'gasStation'], load: 'propanePallet' },
    { id: 'propanePackEmpty', phrase: 'a pallet of empty propane tanks', family: 'freight', massKg: [43, 43],
      pools: ['residence', 'generalStore', 'gasStation'], to: ['residence', 'gasStation'], load: 'propanePallet' },   // DEC-406 (owner, 2026-11-17): thinned from every giver
    // DEC-406: twelve sheets of 3/4 in at 27.5 kg (the built plywood-sheets.glb, ASSET-54), cargo.md's row.
    { id: 'plywood',      phrase: 'twelve sheets of plywood', family: 'freight', massKg: [330, 330],
      pools: ['generalStore'], to: ['workSite', 'residence'], load: 'plywoodSheets' },
    { id: 'softDrinks',   phrase: 'a pallet of soft drinks',  family: 'freight', massKg: [240, 240],
      pools: ['generalStore'], to: ['foodVendor', 'gasStation'], load: 'softDrinkPallet' },   // owner, 2026-10-11
    // The deliberate overloads (owner, 2026-10-10: let them roll) — past the Ranger's ~500–570 kg payload.
    // The four full drums (804 kg) are a later-region load and have no row until regions carry their
    // own freight (owner, 2026-10-12); the debug menu still straps them.
    { id: 'cinderBlocks', phrase: 'a pallet of cinder blocks', family: 'freight', massKg: [785, 785],
      pools: ['generalStore'], to: ['workSite'], load: 'cinderBlockPallet' },
    { id: 'concrete',     phrase: 'a pallet of concrete bags', family: 'freight', massKg: [670, 670],   // as built
      pools: ['generalStore'], to: ['workSite'], load: 'concretePallet' },
    { id: 'jobBox',       phrase: 'a job box',                family: 'freight', massKg: [175, 175],
      pools: ['residence'], to: ['workSite'], load: 'jobBox' },   // owner, 2026-10-11: from home to the site
    // The palletized singles and the ties: to and from the store, the gas station and the farms
    // (owner, 2026-10-12).
    { id: 'railwayTies',  phrase: 'five railway ties',        family: 'freight', massKg: [455, 455],
      pools: YARD_TRADE, to: YARD_TRADE, load: 'railwayTies' },
    { id: 'oilDrum',      phrase: 'a drum of oil',            family: 'freight', massKg: [213, 213],
      pools: YARD_TRADE, to: YARD_TRADE, load: 'drum' },
    { id: 'waterBarrel',  phrase: 'a barrel of water',        family: 'freight', massKg: [230, 230],
      pools: YARD_TRADE, to: YARD_TRADE, load: 'barrelPlastic' },
    { id: 'smallCrate',   phrase: 'a small crate',            family: 'freight', massKg: [30, 30],
      pools: YARD_TRADE, to: YARD_TRADE, load: 'smallCrate' },
    { id: 'largeCrate',   phrase: 'a large crate',            family: 'freight', massKg: [65, 65],
      pools: YARD_TRADE, to: YARD_TRADE, load: 'largeCrate' },

    // ── Fragile (FEAT-97): strapped like freight, and health-scored on the shocks the load feels.
    // Routes are the owner's 2026-10-15 ruling (cargo.md). The crated rows ride the large crate
    // with their contents as text. Pelican case and x-ray machine have no shipper yet, so no row.
    { id: 'milkBottles', phrase: 'a crate of milk bottles', family: 'fragile', massKg: [40, 40],
      pools: ['generalStore'], to: ['residence'], load: 'largeCrate', ...VERY_FRAGILE },
    { id: 'canningJars', phrase: 'a crate of canning jars', family: 'fragile', massKg: [20, 20],
      pools: ['generalStore'], to: ['residence'], load: 'largeCrate', ...VERY_FRAGILE },
    { id: 'eggs',        phrase: 'a crate of eggs',         family: 'fragile', massKg: [31, 31],
      pools: ['farm'], to: ['residence'], load: 'largeCrate', ...FRAGILE },
    { id: 'fineChina',   phrase: 'a crate of fine china',   family: 'fragile', massKg: [30, 30],
      pools: HOUSEWARES, to: ['residence'], load: 'largeCrate', ...VERY_FRAGILE },
    { id: 'vase',        phrase: "grandma's vase",          family: 'fragile', massKg: [9, 9],
      pools: ['residence'], load: 'ornateVase', ...VERY_FRAGILE },
    { id: 'ornateVase',  phrase: 'an ornate vase',          family: 'fragile', massKg: [9, 9],
      pools: HOUSEWARES, to: ['residence'], load: 'ornateVase', ...VERY_FRAGILE },
    { id: 'mirror',      phrase: 'a full-length mirror',    family: 'fragile', massKg: [16, 16],
      pools: HOUSEWARES, to: ['residence'], load: 'fullLengthMirror', ...VERY_FRAGILE },
    { id: 'scienceFair', phrase: 'the science-fair project', family: 'fragile', massKg: [6, 6],
      pools: ['school'], to: ['residence'], load: 'largeCrate', ...FRAGILE },   // FEAT-153, PLACEHOLDER; crated until it has a model
    { id: 'windshield',  phrase: 'a windshield',            family: 'fragile', massKg: [14, 14],
      pools: ['autoShop'], load: 'largeCrate', ...FRAGILE, sound: 'glass' },   // laminated, so tougher than plate (owner, 2026-10-15); crated until it has a model
    { id: 'glassPanes',  phrase: 'ten panes of glass',      family: 'fragile', massKg: [240, 240],
      pools: ['generalStore'], load: 'glassPanes', ...VERY_FRAGILE },
    { id: 'diningChairs', phrase: 'four dining chairs',     family: 'fragile', massKg: [24, 24],
      pools: HOUSEWARES, to: ['residence'], load: 'diningChairs', ...FRAGILE },
    { id: 'framedArtwork', phrase: 'a framed painting, crated', family: 'fragile', massKg: [16, 16],
      pools: HOUSEWARES, to: ['residence'], load: 'framedArtwork', ...FRAGILE },
    { id: 'diningTable', phrase: 'a dining table',          family: 'fragile', massKg: [45, 45],
      pools: HOUSEWARES, to: ['residence'], load: 'diningTable', ...STURDY },
    { id: 'wardrobe',    phrase: 'a wardrobe',              family: 'fragile', massKg: [120, 120],
      pools: HOUSEWARES, to: ['residence'], load: 'wardrobe', ...STURDY },
    { id: 'gardenFountain', phrase: 'a garden fountain',    family: 'fragile', massKg: [200, 200],
      pools: ['generalStore'], load: 'gardenFountain', ...STURDY },
    { id: 'sculptureBronze', phrase: 'a bronze sculpture',  family: 'fragile', massKg: [120, 120],
      pools: HOUSEWARES, to: ['residence'], load: 'sculptureA', ...STURDY },
    { id: 'sculptureMarble', phrase: 'a marble sculpture',  family: 'fragile', massKg: [220, 220],
      pools: HOUSEWARES, to: ['residence'], load: 'sculptureB', ...STURDY },
    { id: 'uprightPiano', phrase: 'an upright piano',       family: 'fragile', massKg: [230, 230],
      pools: HOUSEWARES, to: ['residence'], load: 'uprightPiano', ...STURDY, sound: 'piano' },

    // ── Demolition (FEAT-65, owner 2026-11-01): smash what stands on the shoulder along the job's last km
    // of road; a hurried job on the clock, settled when the last one falls (DEC-399). Always a roadside job. The deed is the removal — each
    // giver has an ordinary reason. PLACEHOLDER words and counts.
    // The farmer's old empty drums, set out along his frontage: crushed, they go to the scrapyard in one trip.
    { id: 'scrapDrums',  phrase: '{n} old drums crushed',   family: 'demolition', massKg: [0, 0], pools: ['farm'],
      targets: [{ kinds: ['barrel', 'drumOpen'], n: [8, 12], cluster: [1, 3] }] },
    // The county is repaving: the old sign line comes down before the new one goes up, and the last job's
    // barricades are still out. The crew is behind. DEC-430: the line is orange WORK signs (their own pool), never road signs.
    { id: 'oldSignLine', phrase: '{n} old signs and barricades knocked down', family: 'demolition', massKg: [0, 0], pools: ['workSite'],
      targets: [{ kinds: ['workSignWorker', 'workSignArrow', 'workSignBlank', 'workBoardStripes'],
                  n: [4, 6], cluster: [1, 1], side: 'right', face: 'traffic' },
                { kinds: ['roadBarrier'], n: [2, 3], cluster: [2, 3], face: 'road' }] },
]

// ── Rewards — the named bonus items ─────────────────────────────────────────────────────────
//
//   id       stable key — never rename once used
//   name     how the card says it
//   kind     'food' | 'consumable' | 'tool' | 'camp' | 'part'  (items.md §1 / §2 / §2b / §3)
//   cat      its REWARD CATEGORY (REWARD_CATS below): a giver offers it when the category is on its list
//   gates    which offer gates it may appear under (see RANK GATES above)
//   dineIn   (optional) true for a meal eaten on the spot at delivery — nothing is stowed.
//   minDay   (optional) the first run day an offer born then may carry it (FEAT-168).
//
// An earned reward is granted into the inventory by its id (FEAT-122) — every id here must be in
// data/items.js ITEMS (the inventory gate checks), except a dineIn one. Its effect applies only if built.
//
// FEAT-168 (owner, 2026-11-05, reward-cats: "take it, with my edits"): rows carry a CATEGORY, not a
// giver list. Every vehicle part NOT listed here is a reward too, with no row: src/offer-board.js
// REWARD_LIST adds it under its slot's category (PART_REWARD_CAT) at its rarity's gates (RARITY_GATES).
// A row here is an owner-ruled override of those gates. So a new part is a reward wherever its
// category goes, with no edit to this table.
export const REWARDS = [
    { id: 'chiliDog',   name: 'Chili dog',   kind: 'food',       gates: ['B', 'A'], cat: 'food' },
    { id: 'coffee',     name: 'Coffee',      kind: 'consumable', gates: ['C', 'B'], cat: 'drink' },
    // FEAT-232 (items.md §1d, owner 2026-10-21): the gas-station snacks and the food vendor's meals, each its own category so
    // only the ruled givers hand them out (a snack: gas station + general store; chips and candy: the station alone).
    { id: 'bagOfPeanuts', name: 'Bag of peanuts', kind: 'food',    gates: ['C', 'B'], cat: 'snack' },
    { id: 'gummyWorms', name: 'Gummy worms', kind: 'food',       gates: ['C', 'B'], cat: 'snack' },
    { id: 'spicyChips', name: 'Spicy chips', kind: 'food',       gates: ['C', 'B'], cat: 'gasSnack' },
    { id: 'candyBar',   name: 'Candy bar',   kind: 'food',       gates: ['C', 'B'], cat: 'gasSnack' },
    { id: 'burger',     name: 'Burger',      kind: 'food',       gates: ['C', 'B'], cat: 'grill' },
    { id: 'packedLunch', name: 'Packed lunch', kind: 'food',     gates: ['B', 'A'], cat: 'homemade' },   // residences, farms, the food vendor
    { id: 'groceries', name: 'Groceries',   kind: 'food',       gates: ['B', 'A'], cat: 'groceries' },   // FEAT-230 slice 3: farm + general store (items.md)
    { id: 'potato',     name: 'Potato',      kind: 'food',       gates: ['C', 'B'], cat: 'produce' },   // FEAT-230: a farm reward only (items.md §1); raw, cooked at camp
    { id: 'spareTire',  name: 'Mounted tire', kind: 'part',       gates: ['A', 'S'], cat: 'tires' },
    // A 2 gal RotoPax: the jerry can (items.md §1), single-use. ~5.7 kg of gas + ~1.5 kg of can.
    { id: 'emergencyGas', name: 'Emergency gas', kind: 'consumable', gates: ['B', 'A'], cat: 'fuel' },   // mid tier (owner, 2026-10-21)
    // The refillable 5 gal jerry can (items.md §1): the top-tier answer to running dry, so A–S only.
    { id: 'jerryCan',   name: 'Jerry can',   kind: 'tool',       gates: ['A', 'S'], cat: 'fuel' },
    { id: 'tirePlugKit', name: 'Tire plug kit', kind: 'consumable', gates: ['B', 'A'], cat: 'tires' },
    // The haul yard's rewards (owner, 2026-10-22; items.md §7): the mat is the lesser grip, the bedliner the
    // better (FEAT-231, data/items.js bedMu).
    { id: 'rubberBedMat', name: 'Rubber bed mat', kind: 'tool', gates: ['B', 'A'], cat: 'bed' },
    { id: 'bedliner',   name: 'Bedliner',    kind: 'tool',       gates: ['A', 'S'], cat: 'bed' },
    // Tires, wheels, the lift, the LSD and the tools (owner, 2026-10-22, the setup page). The LSD's
    // barn find is a roadside-find event (items.md §6), not a giver.
    { id: 'tireOld',    name: 'Old tire',    kind: 'part',       gates: ['C', 'B'], cat: 'tires' },
    // FEAT-259 (owner, 2026-11-17: standard tires should "come up as mission reward more often") [DEFAULT]: C added, so it
    // competes with the old tire on the easiest gate too (was B / A only: 1.2 % of item rewards against the old tire's 6.6 %).
    { id: 'tireStandard', name: 'Tire',      kind: 'part',       gates: ['C', 'B', 'A'], cat: 'tires' },
    { id: 'tireSport',  name: 'Sport tire',  kind: 'part',       gates: ['A', 'S'], cat: 'tires' },
    { id: 'tireOffroad', name: 'All-terrain tire', kind: 'part', gates: ['A', 'S'], cat: 'tires' },
    { id: 'tireLT',      name: 'Load-range E tire', kind: 'part', gates: ['A', 'S'], cat: 'tires' },   // FEAT-401 / DEC-725: a reward at A and S like the all-terrain
    { id: 'wheelSteel', name: 'Steel wheel', kind: 'part',       gates: ['B', 'A'], cat: 'tires' },
    { id: 'liftKit',    name: 'Lift kit',    kind: 'part',       gates: ['B', 'A'], cat: 'suspension' },
    // FEAT-331 [DEFAULT]: the lift kit's gates (DEC-518: a package with it), in the springs-and-shocks pool (DEC-476).
    { id: 'springsOffroad', name: 'Off-road springs', kind: 'part', gates: ['B', 'A'], cat: 'springs' },
    { id: 'dampersOffroad', name: 'Off-road shocks',  kind: 'part', gates: ['B', 'A'], cat: 'springs' },
    { id: 'diffClutchLSD', name: 'Clutch-type limited-slip differential', kind: 'part', gates: ['A', 'S'], cat: 'drivetrain' },   // FEAT-166 (owner took the default, 2026-11-06)
    // FEAT-168: a reward only from day 3 (owner, 2026-11-05: "helical lsd reward day 3 onward"); the shelf
    // stocks it every day, at its price × the day tier.
    { id: 'diffLSD',    name: 'Helical limited-slip differential', kind: 'part', gates: ['S'], minDay: 3, cat: 'drivetrain' },
    { id: 'compressor', name: 'Compressor',  kind: 'tool',       gates: ['A', 'S'], cat: 'tires' },
    // Takes 30 min off a spare change (the quick-jack takes 1 h) (src/recovery.js spareFitHours), never off a plug.
    { id: 'tireIron',   name: 'Tire iron',   kind: 'tool',       gates: ['A', 'S'], cat: 'recovery' },
    // (quick-jack:) takes 1 h off a spare change (src/recovery.js spareFitHours), never off a plug.
    { id: 'quickJack',  name: 'Quick-jack',  kind: 'tool',       gates: ['A', 'S'], cat: 'recovery' },
    // FEAT-138: rights a rolled truck. A–S, never a roadside find (owner, 2026-10-24).
    { id: 'hiLiftJack', name: 'Hi-lift jack', kind: 'tool',     gates: ['A', 'S'], cat: 'recovery' },
    // The spare air filter (items.md, ratified).
    { id: 'airFilterStock', name: 'Air filter', kind: 'part',   gates: ['B', 'A'], cat: 'engine' },
    // FEAT-189 (owner, 2026-11-08): the power mods' own rank gates, which their rarity's (RARITY_GATES) would not give.
    { id: 'exhaustHeaders', name: 'Open headers', kind: 'part', gates: ['C', 'B'], cat: 'powerMod' },
    { id: 'exhaustRace',    name: 'Race exhaust', kind: 'part', gates: ['A', 'S'], cat: 'powerMod' },
    { id: 'chipRace',       name: 'Race ECU',     kind: 'part', gates: ['A', 'S'], cat: 'powerMod' },
    // Items setup page rulings (owner, 2026-10-20/21).
    { id: 'energyDrink', name: 'Energy drink', kind: 'consumable', gates: ['C', 'B'], cat: 'drink' },
    { id: 'stopLeak',   name: 'Stop-leak',   kind: 'consumable', gates: ['B', 'A'], cat: 'engine' },
    { id: 'zipTies',    name: 'Zip ties',    kind: 'consumable', gates: ['B', 'A'], cat: 'recovery' },
    { id: 'ductTape',   name: 'Duct tape',   kind: 'consumable', gates: ['B', 'A'], cat: 'recovery' },
    // The dinner meal as an invitation (items.md §1d, owner 2026-10-22): the customer feeds you when
    // the job is in: fed like a standard meal (src/day.js mealHoldH, FEAT-169).
    { id: 'dinnerMeal', name: 'Dinner invitation', kind: 'food', gates: ['C', 'B'], dineIn: true, cat: 'food' },
    // FEAT-168 (owner, 2026-11-05: "school lunch?"): the school's rare pull, its own category so no
    // other giver hands one out. NEW — the owner writes its words; gates [DEFAULT].
    { id: 'schoolLunch', name: 'School lunch', kind: 'food', gates: ['B', 'A'], cat: 'lunch' },
    // Camp gear (items.md §2b; camp-gear-source, owner 2026-11-06: "camp + shelf"). The bedroll is
    // left out: every run starts with one and the sleeping bag replaces it. Gates [DEFAULT]: the
    // bottom rung of a layer B–A, the middle A–S, the top S.
    { id: 'blanket',     name: 'Blanket',      kind: 'camp', gates: ['B', 'A'], cat: 'camp' },
    { id: 'airMattress', name: 'Air mattress', kind: 'camp', gates: ['B', 'A'], cat: 'camp' },
    { id: 'shadeTarp',   name: 'Shade tarp',   kind: 'camp', gates: ['B', 'A'], cat: 'camp' },
    { id: 'sleepingPad', name: 'Sleeping pad', kind: 'camp', gates: ['A', 'S'], cat: 'camp' },
    { id: 'quilt',       name: 'Quilt',        kind: 'camp', gates: ['A', 'S'], cat: 'camp' },
    { id: 'sleepingBag', name: 'Sleeping bag', kind: 'camp', gates: ['A', 'S'], cat: 'camp' },
    { id: 'tent',        name: 'Tent',         kind: 'camp', gates: ['A', 'S'], cat: 'camp' },
    { id: 'awning',      name: 'Awning',       kind: 'camp', gates: ['A', 'S'], cat: 'camp' },
    { id: 'cookingKit',  name: 'Cooking kit',  kind: 'camp', gates: ['A', 'S'], cat: 'camp' },
    { id: 'deluxeSleepingPad', name: 'Deluxe sleeping pad', kind: 'camp', gates: ['S'], cat: 'camp' },
    // FEAT-230 (items.md §2): the cooler from the tackle shop (A–S); the Ice King from it and residences (S). Ice is never one.
    { id: 'cooler',      name: 'Cooler',       kind: 'tool', gates: ['A', 'S'], cat: 'cooler' },
    { id: 'iceKing',     name: 'Ice King',     kind: 'tool', gates: ['S'], cat: 'iceKing' },
    // FEAT-116 (owner, item setup page 2026-10-22): cargo protection; DEC-514: all pads one pool (`protPad`), rewarded by the work site, the general store and residences.
    { id: 'bubbleWrap',   name: 'Bubble wrap',    kind: 'consumable', gates: ['A', 'S'], cat: 'protPad' },
    { id: 'furniturePad', name: 'Furniture pad',  kind: 'consumable', gates: ['B', 'A'], cat: 'protPad' },
    { id: 'heavyDutyPad', name: 'Heavy-duty pad', kind: 'consumable', gates: ['A', 'S'], cat: 'protPad' },
    // FEAT-182 (owner, item setup page 2026-11-24, DEC-500): one category per pack, so each is offered by exactly its givers.
    { id: 'daypack',     name: 'Daypack',      kind: 'pack', gates: ['B', 'A'], cat: 'packDaypack' },
    { id: 'duffel',      name: 'Duffel',       kind: 'pack', gates: ['A', 'S'], cat: 'packDuffel' },
    { id: 'rucksack',    name: 'Rucksack',     kind: 'pack', gates: ['A', 'S'], cat: 'packRucksack' },
    { id: 'framePack',   name: 'Frame pack',   kind: 'pack', gates: ['S'], cat: 'packFramePack' },
]

/** FEAT-168: the reward category of a vehicle part with no REWARDS row, by its slot (data/parts.js). */
export const PART_REWARD_CAT = {
    tire: 'tires', wheel: 'tires', brakesFront: 'brakes', brakesRear: 'brakes',
    springs: 'springs', dampers: 'springs',   // FEAT-321: their own category, so the gas station hands out these two alone
    arbFront: 'suspension', arbRear: 'suspension', lift: 'suspension',
    engine: 'engine', radiator: 'engine', airFilter: 'engine', headlight: 'engine', diff: 'drivetrain', axle: 'drivetrain',
    // FEAT-204 bolt-ons [DEFAULT] (DEC-342 draft): with the bed upgrades (FEAT-115 files the rack and light bar there; DEC-028
    // the bull bar beside them), so the haul givers — the work site and the firewood yard — hand them out
    roofRack: 'bed', bullBar: 'bed', lightBar: 'bed',
    // FEAT-325 power mods, their own category since DEC-595 (owner 2026-12-02: "office should not provide power mods. gas station
    // auto shop residence motorist and larry yes"): the engine category's givers less the office
    intake: 'powerMod', exhaust: 'powerMod', flywheel: 'powerMod', cams: 'powerMod', chip: 'powerMod', induction: 'powerMod',
}
/** FEAT-325 (arc trial, owner 2026-11-23: tires stay as mission rewards, "slightly reduce the frequency"): a tire's
 *  reward weight × this (src/offer-board.js pickReward); the shelf's weights are untouched. [DEFAULT] */
export const TIRE_REWARD_X = 0.75
/** FEAT-168: a part's gates from its rarity, unless a REWARDS row overrides them. */
export const RARITY_GATES = { common: ['B', 'A'], uncommon: ['A', 'S'], rare: ['S'], legendary: ['S'] }

/**
 * FEAT-168: what each giver type hands out, by category (owner, 2026-11-05: "good base. leave room for
 * some unlikely pulls"). Keyed by POI type, or a tag (the produce stall is a farm tagged residence).
 *   cats   the categories an ordinary bonus draws from
 *   rare   (optional) off-list categories: RARE_PULL of this giver's bonuses draw from them instead.
 *          The residence's is the owner's ("i happened to find this in my garage"); the tackle shop's
 *          and the office's are [DEFAULT]; the school's is its lunch.
 * Larry's paper route rolls from every category (owner, 2026-10-31: "give him every item").
 */
const ALL_CATS = ['protPad', 'tires', 'brakes', 'suspension', 'springs', 'engine', 'powerMod', 'drivetrain', 'recovery', 'fuel', 'camp', 'food', 'drink', 'bed', 'lunch', 'produce', 'groceries', 'snack', 'gasSnack', 'grill', 'homemade', 'cooler', 'iceKing', 'packDaypack', 'packDuffel', 'packRucksack', 'packFramePack']
export const REWARD_CATS = {
    autoShop:         { cats: ['tires', 'brakes', 'suspension', 'springs', 'engine', 'powerMod', 'drivetrain', 'recovery'] },
    gasStation:       { cats: ['fuel', 'drink', 'food', 'engine', 'powerMod', 'tires', 'snack', 'gasSnack', 'springs'] },   // springs: FEAT-321 (DEC-476)
    strandedMotorist: { cats: ['tires', 'recovery', 'fuel', 'engine', 'powerMod', 'packDaypack', 'packDuffel', 'packRucksack', 'packFramePack'] },
    farm:             { cats: ['tires', 'suspension', 'springs', 'drivetrain', 'recovery', 'food', 'camp', 'produce', 'groceries', 'homemade', 'packDaypack', 'packDuffel', 'packRucksack', 'packFramePack'] },
    workSite:         { cats: ['protPad', 'tires', 'suspension', 'springs', 'recovery', 'bed', 'packDuffel', 'packRucksack'] },
    firewoodYard:     { cats: ['bed', 'recovery', 'camp', 'packDuffel'] },
    residence:        { cats: ['protPad', 'food', 'homemade', 'camp', 'brakes', 'drivetrain', 'iceKing', 'packDaypack', 'packDuffel', 'packRucksack', 'packFramePack'], rare: ['tires', 'suspension', 'springs', 'engine', 'powerMod'] },
    foodVendor:       { cats: ['food', 'drink', 'grill', 'homemade'] },
    generalStore:     { cats: ['protPad', 'food', 'drink', 'snack', 'groceries', 'camp', 'recovery', 'fuel', 'packDaypack', 'packDuffel', 'packRucksack', 'packFramePack'] },
    doctor:           { cats: ['drink', 'food'] },
    tackleShop:       { cats: ['camp', 'food', 'cooler', 'iceKing'], rare: ['recovery', 'fuel'] },
    office:           { cats: ['drink', 'food', 'engine'], rare: ['camp'] },   // 'engine' without the power mods (DEC-595)
    school:           { cats: ['food', 'drink'], rare: ['lunch'] },
    larrysHouse:      { cats: ALL_CATS },
}
/** 0..1 — FEAT-168 [DEFAULT]: the share of a `rare` giver's bonuses that are an off-list pull. */
export const RARE_PULL = 0.1

// ── Sources — which POIs post offers (ruled 2026-09-26) ─────────────────────────────────────
//
// Keyed by POI roster type (src/poi.js POI_ROSTER). A type that is NOT listed here posts nothing:
// mom's house, which only receives.
//
// TWO KINDS OF SOURCE (FEAT-101, pois.md § Job supply):
//   ALWAYS-ON — a `slots` row. The place keeps its own slots, outside the budget: Larry, the haul
//              yard, the food vendor. Every slot is always full except while locked.
//   BUDGET    — a `cap` row. The region shares BUDGET_JOBS live jobs among every budget giver; when
//              one ends, its replacement lands on a uniformly random eligible giver.
//
//   slots      ALWAYS-ON: live offers at once. A [lo, hi] pair is rolled once per POI.
//   cap        BUDGET: the most budget jobs this place holds at once (live, taken or locked).
//   expiryH    offer lifetime in game-hours, as the center value; EXPIRY_NOISE applies on top.
//              A [lo, hi] pair means the center is rolled once per POI in that range. null = the
//              offer never expires and shows no timer (Larry, owner 2026-10-07).
//   lockH      (optional) lock length after a completion or cancel, replacing the fresh full expiry.
//   families   which families this source may post

// FEAT-50: places no job ever ends at. A lone gas pump has no one to hand anything to — it sells fuel
// and nothing else (owner, 2026-10-16) — so a generic delivery must never roll one as its drop-off.
// src/offer-board.js destWish filters on it.
// FEAT-103: nor does an ordinary job end at the expedition camp — the requisition is its only business.
export const NOT_A_DESTINATION = new Set(['gasPump', 'expeditionCamp'])

/**
 * FEAT-103: THE REQUISITION — the expedition camp's five lines, one trip each, one per mission type
 * (owner, 2026-10-19). Each line is posted at the camp AND at its source, the nearest POI of `from`
 * to the camp, and the two are one offer (src/offer-board.js `r` slots). Closed until the run holds
 * ECONOMY_PARAMS.campDeeds good deeds, then always on, outside the budget: no expiry, no deadline, no
 * lock, no pay. A line is delivered at C or better; a D (late, or too much of the load lost) puts it
 * back on the list unchanged.
 * PLACEHOLDERS: the phrases (the owner writes the words) and the crew's POI. The firewood count is 20
 * (owner, 2026-10-30; 220 kg — a smart player waits until the yard's stock covers it in one trip; the
 * line's card shows that stock). The crew's POI — the design names "the POI where the crew waits"; the construction site
 * is the stand-in.
 * FEAT-157 (owner, 2026-11-01): one line per mission type — haul (firewood), courier (the crew), freight
 * (fuel), fragile (camp gear), demolition (the turn-back signs, FEAT-65).
 * FEAT-65 (owner, 2026-11-01): the demolition line is given by the CAMP ITSELF (`from: 'expeditionCamp'`)
 * and, unlike the others, goes OUT to a roadside site, never to the camp. Hand-painted boards keep
 * appearing overnight on the roads near the wall — KEEP OUT, TURN BACK, BEWARE, NO ENTRY (the owner's
 * words, 2026-11-06) — nobody admits putting them up, and the crew won't drive past them. The site is
 * the boards (ASSET-77), one at a time on the right shoulder facing the oncoming truck, plus the crates
 * of flyers and the drums left beside them.
 */
export const REQUISITION = [
    // 20 bundles (owner, 2026-10-31, confirmed): the yard's stock cycles, so a smart player waits a couple of
    // recycles until it holds 20+ and clears the line in one trip. The card shows the stock on hand.
    { id: 'reqFirewood', phrase: 'firewood',       family: 'haul',     from: 'firewoodYard', stock: 20 },
    { id: 'reqCrew',     phrase: 'the crew',       family: 'delivery', from: 'workSite',     massKg: 0, passenger: true },
    { id: 'reqSigns',    phrase: '{n} turn-back signs, crates and barrels knocked down', family: 'demolition', from: 'expeditionCamp', massKg: 0,
      targets: [{ kinds: ['turnBackSign', 'turnBackSignKeepOut', 'turnBackSignBeware', 'turnBackSignNoEntry'],
                  n: [4, 6], cluster: [1, 1], side: 'right', face: 'traffic' },
                { kinds: ['smallCrate'], n: [3, 5], cluster: [1, 3] }, { kinds: ['barrel'], n: [3, 5], cluster: [1, 2] }] },
    // FEAT-157: fuel is a strapped 55-gal drum of gasoline (154 kg + an 18 kg drum); camp gear is a crate
    // of lanterns and a stove, Fragile tier.
    { id: 'reqFuel',     phrase: 'fuel',           family: 'freight',  from: 'gasStation',   massKg: 172, load: 'drum' },
    { id: 'reqGear',     phrase: 'camp gear',      family: 'fragile',  from: 'generalStore', massKg: 30, load: 'largeCrate', ...FRAGILE },
]

/**
 * expedition-rewards (owner, 2026-11-07: "2, 3 and 4. great ideas"), option 2: a requisition line delivered at A or
 * better hands supplies back for the lines still to go. `item` is granted (data/items.js); `freeRepair` is one repair at
 * an auto shop's bench for nothing; `rest` puts the driver's energy at full, a night's worth, with no time passing.
 * The owner's list named a food line, which the requisition does not have; the meal goes to the signs line, which had
 * no supply of its own [DEFAULT]. PLACEHOLDER words on the result card.
 */
export const LINE_SUPPLY = {
    reqFuel:     { item: 'jerryCan',    text: 'a full jerry can' },
    reqGear:     { item: 'tirePlugKit', text: 'a tire plug kit' },
    reqSigns:    { item: 'packedLunch', text: 'a meal' },
    reqCrew:     { freeRepair: 1,       text: 'one free repair at any auto shop' },
    reqFirewood: { rest: true,          text: "a full night's rest" },
}

/**
 * FEAT-148 (owner, 2026-10-31): the giver's line on the parked offer panel, in two parts — a FIRST line
 * that fits any job ("looking for work?") and a SECOND keyed on the thing (`byThing[thingId]`). Each comes
 * GIVER_LINE_P of the time, and the first always comes when the second does not (offer-board.js
 * giverLine). The owner's lines come from the tracker's Items tab (doc `_lines`: `first`, `t_<thingId>`) and are
 * never reworded. `[name]` is the receiver's first name; with nobody there (a roadside drop) that line is not said.
 * No `papers` row: Larry's line is main.js's own (the spare papers).
 */
export const GIVER_LINES = {
    first: ['looking for work?', 'lend a hand?', 'you got a second to help me out?', 'hey i got a job if you want it.',
        'say, if you got a sec, would ya mind taking care of this for me?', 'would ya mind taking care of this for me?', 'Hey mister!',
        // [DEFAULT] an agent's (2026-12-22, owner: "you write more openers based on the dialogue style already in game"): with
        // seven openers two givers in one hour said the same one (FEAT-400, run mac-1222). The seven above are the owner's.
        'hey, you busy?', 'got room in the back?', 'that your truck? i could use it.', 'want to make a few bucks?', 'do me a favor?',
        'howdy. got a minute?', 'i could use a hand, if you got one.', 'you headed anywhere in particular?', 'you look like you know these roads.',
        'boy am i glad to see a truck.', 'excuse me! over here!', 'you driving through or sticking around?', "hey kid, c'mere a sec."],
    byThing: {
        // The owner's, word for word.
        firewood: ['Best prices in town.'],
        takeout: ['I had a wild night out and I am simply ravenous'],
        groceries: ['[name] ordered these groceries.'],
        medication: ['Its important [name] gets their meds on time.'],
        note: ['Keep it secret, would ya?'],
        memo: ["Can you believe it? We're a week late on deliveries"],
        lunch: ['I made this with love.'],
        glasses: ['Scotty, is that you? Wait...'],
        luckyBoots: ['I just dont feel like myself without them.'],
        campChair: ['My feet are killing me!'],
        golfClubs: ['Do you golf?'],
        fruitCake: ['This fruit cake is to die for. You HAVE to have some.'],
        homebrew: ['my buddy ordered a case of the good stuff *hic*'],
        deck: ['Its a disaster! These are needed at the office!'],
        spareTire: ["My tire blew out and I just checked the spare. It's flat!"],
        milkBottles: ['these milk bottles are delicate but i need them delivered to [name] and havent got the time'],
        propaneFull: ['got an order. [name] needs a bottle of propane right away. Think ya can help?'],
        propaneEmpty: ['fresh outta gas. do ya think you could drop this off for me?'],
        // [DEFAULT] an agent's (2026-12-22, DEC-810), in the voice of the ones above. A thing a tackle shop FETCHES
        // (`fetchBy`) is asked for by the shop that wants it too, so its line fits either end.
        casserole: ["Don't lift the lid. It's better as a surprise."],
        woodcraft: ['Volume one changed my life. They have to read this.'],
        tractorKeys: ["That tractor isn't going anywhere without them."],
        classNotes: ["The test is today and these are all I've got."],
        permissionSlips: ["No signature, no field trip. I don't make the rules."],
        contracts: ["Everybody finally signed. Please don't spill anything on them."],
        payroll: ['There are people waiting on this one.'],
        reel: ['It snapped on the biggest fish I ever saw. I swear.'],
        lightbulbs: ['Half the lights are out and people are bumping into things.'],
        screws: ['You never have the right size when you need it.'],
        nails: ['The last box was mostly bent ones.'],
        ductTape: ["If this doesn't fix it, nothing will."],
        paperTowels: ["There was a spill. That's all I'm going to say."],
        toiletPaper: ["This one's an emergency. Please don't ask."],
        rope: ["The old one snapped. Nobody got hurt, don't worry."],
        string: ["It's just string, but it has to be good string."],
        paper: ['The printer ran dry halfway down the page.'],
        dryFlies: ["I tied them myself. The trout can't tell the difference."],
        spinners: ["If these don't work, the fish just aren't home."],
        sinkers: ["It's a small bag, but it's heavier than it looks."],
        monoLine: ['The big one got away last time. This is stronger line.'],
        nightcrawlers: ['Keep them out of the sun. They get upset.'],
        landingNet: ['They hooked a big one and had nothing to land it with.'],
        tackleBox: ["Don't open it in the truck. The hooks get everywhere."],
        paperClips: ["I don't know what they do with all these paper clips."],
        kitchenShears: ["They're sharp. Don't run with them."],
        turkeyBaster: ['It must be a big dinner. Nobody buys these for fun.'],
        chainsaw: ["The chain's on and it's sharp, so watch your fingers."],
        axe: ["There's a whole lot of wood waiting on this axe."],
        shovel: ["There's a ditch out there that won't dig itself."],
        jerryCan: ["Careful with it, it's full right up to the cap."],
        motoristRide: ['She just quit on me. I can tell you all about it on the way.'],
        muffler: ['You can hear that truck coming from two miles off.'],
        wheelBearings: ["If it sounds like an airplane, it's the bearings."],
        driveShaft: ["It's been sitting up on blocks for a week waiting on this."],
        bodyPanel: ["It won't match the paint, but it'll keep the rain out."],
        hubcap: ['They want it to match the other three.'],
        tailgate: ['Somebody backed into a tree. It was not me this time.'],
        headlight: ["They've been driving around with one eye."],
        taillight: ['They got pulled over for it. Twice.'],
        tomatoes: ["It's my best crop in years. Try not to make sauce back there."],
        squash: ['I planted too much squash again. Take it, please.'],
        peppers: ["Some are sweet and some aren't. I lost track."],
        pottingSoil: ["It's dirt. I can't believe people pay for dirt either."],
        tyres: ["That's two trucks' worth. Somebody's doing well."],
        propanePackFull: ["They're all full, so go easy on the bumps."],
        propanePackEmpty: ["They're all empty. They rattle, but they won't bite."],
        plywood: ["Don't let the wind get under it."],
        softDrinks: ["Try not to shake them up. I've seen what happens."],
        cinderBlocks: ['I hope that truck of yours is stronger than it looks.'],
        concrete: ['Leave yourself plenty of room to stop with this back there.'],
        jobBox: ['My whole living is in that box. Keep an eye on it.'],
        railwayTies: ['They smell like tar and they weigh a ton.'],
        oilDrum: ["The lid's on tight. I checked it twice."],
        waterBarrel: ["It's only water, but you'll feel it on the hills."],
        smallCrate: ["It's not much. I'd take it myself if I had the time."],
        largeCrate: ["It looks worse than it is. It's mostly packing."],
        canningJars: ['A cracked jar is no good to anybody, so take it slow.'],
        eggs: ["They're fresh this morning. I'd like them to stay eggs."],
        fineChina: ['This is the good china. You know, the kind nobody uses.'],
        vase: ['It survived three moves and two dogs. Please be careful.'],
        ornateVase: ["I don't care for it, but it cost a lot of money."],
        mirror: ["I'm not superstitious, but let's not find out."],
        scienceFair: ["It's a volcano. It works better than we expected."],
        windshield: ["They've been driving with goggles on."],
        glassPanes: ["There are ten in there. I'd like there to be ten after."],
        diningChairs: ["They wobble a little already. That wasn't you."],
        framedArtwork: ["I think it's a horse. Handle it with care anyway."],
        diningTable: ["It's solid wood, but it scratches if you look at it wrong."],
        wardrobe: ["I checked that it's empty this time. Long story."],
        gardenFountain: ['It took three of us to get it this far.'],
        sculptureBronze: ["People keep asking me what it is. It's art."],
        sculptureMarble: ["It's marble. If it starts to tip, get out of the way."],
        uprightPiano: ["It's a little out of tune. Let's not make it worse."],
        scrapDrums: ["They're all empty. Have fun with it."],
        oldSignLine: ['The new signs go up soon, so these old ones have to go.'],
    },
    // QUAL-36 (DEC-179, owner 2026-11-14): an Impatient giver SAYS the job is on the clock; the line
    // replaces the ordinary quote, always. Owner's words (typo "ill" read as "I'll").
    impatient: ["Make it quick and I'll throw in a little extra.", 'Make sure you head there right away.'],
}
export const GIVER_LINE_P = 0.7

export const SOURCES = {
    // ── always-on ──
    // Larry's paper route never expires and has no timer; after a round (or a cancel) he is
    // unavailable for 12 h, then a fresh offer appears (owner, 2026-10-07).
    larrysHouse:  { slots: 1,      expiryH: null, lockH: 12, families: ['papers'] },
    // FEAT-88/91: the region-1 haul yard. Haul only for now — FEAT-91 also has it give and take
    // courier jobs, which lands with FEAT-89.
    // ONE offer at a time (owner, 2026-10-22): one stock, at most one reward, one count to pick —
    // no comparing several rewards' thresholds against the picker.
    firewoodYard: { slots: 1,      expiryH: 24, families: ['haul'] },
    foodVendor:   { slots: [2, 3], expiryH: 2,  families: ['delivery'] },
    // ── the budget (FEAT-101) ──
    generalStore:     { cap: 2, expiryH: 24, lockH: 12,      families: ['delivery', 'fragile', 'freight'] },
    autoShop:         { cap: 2, expiryH: 24, lockH: 12,      families: ['delivery', 'freight', 'fragile'] },   // the windshield
    // The gas station posts work too, reversing "some stores are just stores" (2026-09-26).
    gasStation:       { cap: 2, expiryH: 24, lockH: 12,      families: ['delivery', 'freight'] },
    workSite:         { cap: 2, expiryH: [24, 72], families: ['delivery', 'freight', 'demolition'] },
    residence:        { cap: 2, expiryH: [24, 72], families: ['delivery', 'fragile', 'demolition', 'freight'] },
    farm:             { cap: 2, expiryH: [24, 72], families: ['delivery', 'freight', 'fragile', 'demolition'] },
    doctor:           { cap: 2, expiryH: [24, 72], families: ['delivery', 'freight'] },
    strandedMotorist: { cap: 1, expiryH: [24, 72], families: ['delivery'] },
    // FEAT-102: fetches of the general-store sundries, plus its own goods out (BUG-88).
    tackleShop:       { cap: 2, expiryH: 24,       families: ['delivery'] },
    // FEAT-153 (owner, 2026-11-02, reverses 2026-10-07's receive-only): one job at a time each.
    office:           { cap: 1, expiryH: 24,       families: ['delivery'] },
    school:           { cap: 1, expiryH: 24,       families: ['delivery', 'fragile'] },
}

/** Live budget jobs shared by every `cap` source in the region (owner, 2026-10-07: "about 12"). */
export const BUDGET_JOBS = 12

// ── Haul loads (FEAT-88, owner 2026-10-04) ──────────────────────────────────────────────────
//
// A haul giver has a STOCK, and the player picks how many pieces to load from it (FEAT-114, owner
// 2026-10-21) and BUYS them (§5b, 2026-10-22). Pay = the ordinary par line × HAUL_PAY_PER_BUNDLE per
// piece aboard at delivery. A bigger load pays more, weighs more and has more pieces to lose; the
// rank is the count delivered (FEAT-138), so loading past S is insurance the player pays for.

/**
 * [min, max] firewood bundles in a yard's stock, inclusive (owner, 2026-10-22). The pick is 1…stock.
 * GAME-FEEL REVIEW 2026-10-23 (R-06): the floor is the C count (economy.js RANK_TABLE.haul firewood C
 * 14, was 12) so every haul can earn at least half a good deed. A stock of 12 or 13 posted a job that
 * could never count toward the camp, and nothing on the card said so. "Most jobs can't reach S" (owner)
 * still holds: S is 25.
 */
export const HAUL_STOCK = [18, 30]   // QUAL-36 (DEC-181, owner 2026-11-14): floor = the 1-deed line (B 18), so every yard can post a full deed

/**
 * What a piece costs to load, as a share of the job's base pay per piece (owner, 2026-10-22: "half of
 * base is pretty appropriate"). Cheap on purpose: a failed haul already costs money in wear, and the
 * purchase must never be a crippling gamble. Charged at accept; an expired or abandoned haul keeps
 * it. A FEAT-69 knob.
 */
export const HAUL_STOCK_PRICE = 0.5

/** kg per bundle. A real shrink-wrapped bundle is ~0.75 ft³, 10–12 kg (src/debris.js bundleA..C). */
export const HAUL_BUNDLE_KG = 11

/**
 * Pay per bundle as a fraction of an ordinary delivery over the same route. 1/10: a 10-bundle load
 * pays what a delivery would (owner 2026-10-05). PLACEHOLDER — tune on a drive.
 */
export const HAUL_PAY_PER_BUNDLE = 1 / 10

/**
 * Par on a haul is the route's par × this (owner, 2026-10-05: "the added weight slows the truck
 * slightly, so par should be ~10% longer"). Pay rides par, so the per-bundle rate is divided by the
 * same factor in the offer's per-piece payMult (src/offer-board.js) — 10 bundles delivered pay exactly what
 * a courier job over that route pays; only the clock it is graded against is longer.
 */
export const HAUL_PAR_SLACK = 1.1

// ── Freight (FEAT-96) ───────────────────────────────────────────────────────────────────────
/**
 * A freight job's par is the route's par × (1 + this × kg). Pay rides par and is NOT divided back
 * out (unlike haul), so a heavier load pays more by the same factor — the ticket's one knob for
 * "mass scales both". Haul's precedent: HAUL_PAR_SLACK 1.1 at ~140 kg ≈ +0.07 per 100 kg, so a
 * 400 kg pallet gets 1.28. PLACEHOLDER — check against a headless empty-vs-loaded drive.
 */
export const FREIGHT_PAR_SLACK_PER_KG = 0.0007

/**
 * Freight's weight bonus on PAY alone (owner, 2026-10-11): payMult × (1 + this × kg), on top of the
 * par stretch. Par grows 7 % per 100 kg and is the extra TIME the load costs; this adds 3 % per
 * 100 kg of money that time does not eat, so pay outgrows time and narrows the per-minute gap to
 * haul. Haul still wins at the top (a fast run with live bodies in the bed), freight is the reliable
 * earner. In the card's Base pay too.
 */
export const FREIGHT_PAY_PER_KG = 0.0003
/**
 * FREIGHT_TIP_MULT — a flat multiplier on freight's tip only, frozen onto the mission at accept.
 * Base pay is untouched, so a heavy load keeps its base-pay lead through par ×
 * FREIGHT_PAR_SLACK_PER_KG. At 0.5 a freight drive at the S pace pays 1.5 × base, against 2 × base
 * on haul and courier. A FEAT-69 balancing knob, not a design rule (owner, 2026-10-21, tentatively).
 * Freight's letter is the kg delivered (FEAT-138); its old time slack (× 1.15) retired with that.
 */
export const FREIGHT_TIP_MULT = 0.5

// FEAT-113 DELIVERY DEADLINES (owner, 2026-10-15 — replaces the 10-14 fixed bands). A job must be
// delivered within par × (1 + slack) of game time, counted from accept: the deadline scales with
// the job, so a long run is never short-changed and a short one never sits in hand for days. A
// thing's own `deadlineSlack` overrides its family's. Owner-set: takeout +50 % (still generous for a
// new player), other courier +100 %, freight +300 % (2026-10-15, second pass); haul and fragile
// +200 % (third pass). papers is this side's pick, not a ruling yet. demolition's is
// FEAT-267's (DEC-399), at its row.
// A different clock from board expiry (EXPIRY_NOISE, SOURCES.expiryH): when an offer LEAVES the board.
// FEAT-142 (owner, 2026-10-21): GIVER TRAITS — 0–2 per offer, each a data row that nudges terms the
// job already has; no new systems. Every trait is a trade except Generous and Stingy. Rolled on their
// OWN seeded stream (offer-board.js _rollSpec), shown bottom-left of the card. Starting values — FEAT-69
// tunes them. Fields: `families` it applies to (all but papers when absent), `not` the opposed traits,
// `pay` × the line, `deadline` × the deadline slack, `thresholds` × the courier TIME thresholds (a
// smaller ratio is tighter), `floors` × a fragile load's shock thresholds (< 1: more delicate), `tip` ×
// the tip pool, `stockFull` (haul: the whole yard), `perPiece` × a haul's rate per piece, `deeds`
// 'none' (no good-deed point) or 'extraHalf' (+½ at C or better).
// Rejected: After hours (doesn't fit the deadline system). OPEN: Wholesale on freight — built haul-only.
const NOT_PAPERS = ['delivery', 'freight', 'fragile', 'haul']
// FEAT-267 (DEC-399): demolition is a hurried job, so it takes courier's clock traits (and their tighter / looser rank times).
const CLOCKED = [...NOT_PAPERS, 'demolition']
export const TRAITS = [
    { id: 'impatient',  name: 'impatient',  families: CLOCKED, not: ['patient'],    pay: 1.20, deadline: 0.6, thresholds: 0.9 },
    { id: 'patient',    name: 'patient',    families: CLOCKED, not: ['impatient'],  pay: 0.80, deadline: 1.5, thresholds: 1.1 },
    { id: 'collector',  name: 'collector',  families: ['fragile'], not: ['easygoing'], pay: 1.25, floors: 0.8 },
    { id: 'easygoing',  name: 'easygoing',  families: ['fragile'], not: ['collector'], pay: 0.85, floors: 1.25 },
    { id: 'generous',   name: 'generous',   families: NOT_PAPERS, not: ['stingy'],     pay: 1.20 },
    { id: 'stingy',     name: 'stingy',     families: NOT_PAPERS, not: ['generous'],   pay: 0.80 },
    { id: 'bigTipper',  name: 'big tipper', families: NOT_PAPERS, not: [],             pay: 0.80, tip: 1.6 },
    { id: 'wholesale',  name: 'wholesale',  families: ['haul'],   not: [],             stockFull: true, perPiece: 0.8 },
    { id: 'offBooks',   name: 'off the books', families: NOT_PAPERS, not: ['rightThing'], pay: 1.40, deeds: 'none' },   // bonus doubled +20 → +40 % (owner 11-03: not worth the lost deed)
    { id: 'rightThing', name: 'the right thing to do', families: NOT_PAPERS, not: ['offBooks'], pay: 0.85, deeds: 'extraHalf' },
]
/** FEAT-142: how many traits an offer carries — relative weights (starting values, FEAT-69 tunes).
 *  ONE at most (owner, 2026-11-01: "i dont want them to stack. one at a time max"); the old two-trait
 *  share folded into one, so the share of plain offers is unchanged. */
export const TRAIT_COUNT_WEIGHTS = { 0: 0.5, 1: 0.5 }

export const DEADLINE_SLACK = {
    delivery:   1.0,
    fragile:    2.0,
    freight:    3.0,
    haul:       2.0,
    papers:     0.5,   // FEAT-141 (owner, 2026-10-21): the deadline is the plotted route's par × 1.5
    // FEAT-267 (DEC-399, owner: "slightly easier than Courier because you have to slow down and drive off the road to hit
    // barrels"): courier's deadline is par × 2.0; this is par × 2.25, a quarter of par more for the clusters' slow-downs [DEFAULT].
    demolition: 1.25,
}

/** ±fraction applied to every rolled expiry (ruled 2026-09-26: ±30 %). */
export const EXPIRY_NOISE = 0.3

// THE LOCK RULE (owner, 2026-10-07 — reverses the 2026-09-27 completion rule). A COMPLETION and a
// CANCEL both lock the slot for a FRESH full expiry, counted from that moment (`lockH` overrides
// the length). Keeping the original timer let a player finish a job ten minutes before it expired
// and get a new one straight away. A locked budget slot stays parked on its place — which takes no
// new budget job until the lock clears — and then refills at a random eligible place. Canceling
// is a button (the player phones the customer); nothing else cancels a job.

// ── Roll shares (owner, 2026-09-26) ─────────────────────────────────────────────────────────

/** 0..1 — share of offers, at a source that has rewards, that carry a bonus item. FEAT-168 [DEFAULT]: 0.25 → 0.40
 *  (owner, 2026-11-05: "not enough item rewards"). FEAT-321 (DEC-476, owner 2026-11-21: "half of all missions offer
 *  item rewards"): 0.40 gave 36.3 of 100 offers an item over all sources (some post none: a light freight load, …),
 *  so the roll is set to what lands the whole board at 50 (wip/feat-321/census.mjs). */
export const BONUS_CHANCE = 0.55
// An offer carrying an item plans no leg shorter than this (road meters): a 0.3 km courier handed
// out a mounted tire on S (owner, 2026-10-25: "increase the item reward floor to 1.5 or 2 km").
// Enforced by the planner (src/mission.js minM) so the card never has to strip a promised tip —
// a bonus offer whose every destination is nearer simply does not plan, and is not posted as takeable.
export const BONUS_LEG_MIN_M = 1500

// BONUS_PAY_MULT (0.5× cash on a bonus offer) RETIRED — GAME-FEEL REVIEW 2026-10-23 (R-04). R-04's own rule
// (the item IS the tip: no cash tip on a bonus offer) is RETIRED too — FEAT-199 (owner, 2026-11-11: "make the
// item reward Something the player can choose to take or leave … they can choose to go with the cash"). A
// bonus offer pays the full cash line like any job, and its item is OPTIONAL: earned at its gate, the result
// card offers the full cash, or the cash less ITEM_COST with the item.

/**
 * FEAT-199: what taking an optional item costs off the job's cash, as a fraction of its value (rewardValue
 * in src/offer-board.js: its part price, its shelf price, or REWARD_VALUE below — day-1 dollars). The ONE
 * knob: offer-board.js itemCost reads it, and the card and the result card both print that.
 * 0.5: half the shop price (owner, 2026-11-14: "this way you cant sell it for more money you have to want the
 * item to take it").
 */
export const ITEM_COST_FRAC = 0.5

/**
 * DEC-204 (owner, 2026-11-14: "top figure, 0.7x to 1.3x"): a job's optional item is priced (itemCost, after
 * ITEM_COST_FRAC) from LO to HI times the card's TOP figure (base pay plus the full tip). None fit: a cheaper item.
 */
export const REWARD_WINDOW_LO = 0.7
export const REWARD_WINDOW_HI = 1.3

/**
 * GAME-FEEL REVIEW 2026-10-23 (R-07): what a reward is WORTH, in day-1 dollars, for the card's "Tip:
 * Compressor ($20)". A carrot with no number on it can't be weighed against the cash tip it replaces.
 * Parts and shelf items read their own price (data/parts.js, data/shop-stock.js ITEM_PRICE — the storefronts'
 * coffee, meals and field repairs too, FEAT-104); these are the rest. A price, never a stat (SM-INV-10).
 */
export const REWARD_VALUE = {
    packedLunch: 2.8,   // never sold. DEC-377: 8 h × $0.35 (was items.md §1d's "worth $6"). The dinner meal reads its shelf price
    zipTies: 8, stopLeak: 8,
    heavyDutyPad: 20,   // FEAT-116 [DEFAULT]: the middle of the owner's $10–30 (2026-10-22); never sold
    // FEAT-168 [DEFAULT]: the school lunch and the camp gear the shelf doesn't price
    schoolLunch: 2.8, blanket: 4, airMattress: 5, sleepingPad: 8, sleepingBag: 10, deluxeSleepingPad: 15,   // the quilt: ITEM_PRICE (FEAT-378)
    framePack: 35,   // FEAT-182 (owner, DEC-500): its price on the setup page; sold nowhere, so no shelf price
}

/**
 * Gate weights — equal (owner, 2026-09-26). Reward value tracks gate difficulty through item
 * rarity (common → legendary), which arrives when items are fleshed out.
 */
export const GATE_WEIGHTS = { C: 1, B: 1, A: 1, S: 1 }

/**
 * 0..1 — share of destinations that are another POI; the rest are roadside (LANDMARKS / place).
 * 0.65 (owner, 2026-10-31, FEAT-153): measured over 300 boards, roadside drops fall from 24.0 % to
 * 16.5 % of non-paper offers (tagged things and fetches never roll it). FEAT-153's census, which
 * counts where jobs END, read ~29 % → ~20 %.
 */
export const DEST_POI_CHANCE = 0.65

/**
 * FEAT-89 multi-drop: the share of offers of a thing with a `multi` phrase that roll several stops
 * instead of one, and the stop-count weights (owner's suggestion in the ticket: 2–4, weighted toward
 * 2). PLACEHOLDER — "ship a guess and tune live". Drawn on the offer's own `stops` stream, so no
 * other offer's roll moves.
 */
export const MULTI_DROP = { chance: 0.35, stops: { 2: 3, 3: 2, 4: 1 } }

/** People per source POI: usually one, sometimes two, rarely three. Relative weights. */
export const PEOPLE_PER_POI = { 1: 0.75, 2: 0.2, 3: 0.05 }
