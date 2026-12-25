// data/prop-models.js — hand-modeled asset registry (FEAT-59).
//
// Distinct from data/vehicle-models.js (vehicle visuals): this registry lists every non-vehicle
// .glb asset the game can load — mission items, static POI dressing, future physics props. The
// generic service in src/model-service.js consumes any spec of this shape, so adding an asset is
// data-only:
//   1. drop its .glb in assets/models/ (export convention: .planning/research/ASSETS.md —
//      base-seated origin, forward = -Z, embedded textures, no Draco/KTX2)
//   2. add an entry below
//   3. spawn it — spawnModel('<key>') from src/model-service.js
// No loader changes required.
//
// Field reference (only `url` is required):
//   url        string — path to the .glb (served static; vite.config.js copies assets/models/*.glb
//                       into dist/ at the same path — NOT an ES import)
//   collision  object — authored collision metadata, carried verbatim on the loaded record.
//                       Read by src/poi.js (oriented marker box) and stamped onto POI records at
//                       build time; src/debris.js ignores it and hulls the mesh instead.
//                       Shape convention: { shape: 'box'|'hull-from-mesh'|'sphere'|'none', size: [x, y, z] m }
//                       in model-local axes (base-seated, forward = -Z).
//                       `boxes` (optional): [{ c: [x, y, z], s: [x, y, z] }, ...] — box CENTERS and
//                       sizes, model-local. When present these are what is solid (poi.js
//                       queryContact) and `size` is only the overall FOOTPRINT, which the pad-fit
//                       gate reads. For a POI that is several separate things on an open yard,
//                       where one box would be an invisible wall across the middle.
//                       NOTE the field is `size`. The ASSET-NN tickets write `dims`; a `dims` here
//                       reads as no box at all and the marker silently falls back to the 1.6 m cube.
//   tags       string[] — which POOLS this asset belongs to. A POI roster slot names a tag rather
//                       than a key (src/poi.js, `modelPool`), so widening a pool is an edit to THIS
//                       file and nothing else. 'residence' = the homes a residence POI draws from.
//                       Owner ruling 2026-08-15: the per-POI choice is deterministic in the seed,
//                       and adding to a pool is ALLOWED to reshuffle which marker wears what.
//                       FEAT-71 satellite pools: 'lawnFurniture' (habitation — dresses a
//                       residence's yard) and 'yardClutter' (industry — dresses a farm's). Which
//                       pool a POI draws from is its CLASS (src/poi.js YARD_POOLS), never a slot.
//   yawOffset  number — extra yaw, in radians, applied on top of the pad yaw (which points model
//                       -Z at the road). The pad is 14 m along the road x 8 m across, so an asset
//                       whose length runs down its own -Z has only 8 m to live in unless it is
//                       turned. Default 0.
//   seat       number — FEAT-71, POI models only: meters the model slides from the pad center AWAY
//                       from the road, so it stands at the back of the pad and leaves the road side
//                       for its yard. Default 0. The pad's corners are rounded only 1.5 m
//                       (poiPadCornerR), which is what lets a long body get back there.
//   seatAlong  number — FEAT-105, POI models only: meters the model slides along its OWN +X, for a
//                       model that stands at one end of its pad (the barn, yard beside it). Default 0.
//   pad        string — FEAT-105, POI models only: this model needs a BIGGER pad than the 14 x 8
//                       lay-by, NAMED from src/poi.js PAD_KINDS ('farm' = 22 x 11.2 m). Every model
//                       naming the same kind shares one pool of those pads, sited on their own tries;
//                       only they can hold it. Depth costs far more pads than length.
//   park       { x, z, halfX, halfZ } — ASSET-74, POI models only: the PARK box. Park with the truck
//                       inside it to be offered work — it replaces the round orange ring, and is drawn
//                       as an orange box curtain. Model frame, same convention as a slot's `drop`.
//                       Whatever else asks "is the truck parked at this POI" (FEAT-104's shop browse)
//                       reads the same box.
//   yardCount  [min, max] — FEAT-105, POI models only: how many satellites its yard takes. Default
//                       [3, 6]; a bigger yard says so.
//   yard       [{ x, z, halfX, halfZ }, ...] — FEAT-71, POI models only: the YARD, where satellites
//                       may stand. Rectangles in the MODEL's own frame (same convention as a roster
//                       slot's `drop`), on the ROAD side (owner, 2026-10-07: a yard behind the
//                       building is never seen). Generous is fine — the solver also clips every
//                       prop to the pad stadium and keeps it off the model's collision boxes.
//   yardYaw    number — FEAT-71, satellites only: yaw jitter, radians either side of "-Z faces the
//                       road". Default PI (any heading — a drum or a gnome). Small for things with
//                       a front or a grain: a chair looks at the road, a pallet squares to the house.
//   yardGroup  [min, max] — FEAT-71, satellites only: how many of this asset stand together. Real
//                       yards keep drums in twos and threes against each other, not evenly spaced.
//                       Default [1, 1].
//   yardMax    number — FEAT-290, satellites only: the most of this asset ONE yard may hold, across
//                       all its groups (a house has one fire pit). Default: no cap.
//   palette   object — CURATED RECOLOR POOL, { <material name substring>: [[r,g,b], ...] }.
//                       Owner ruling 2026-08-21: recoloring is not a free-for-all tint. Each
//                       model that wants variety declares a short, hand-picked list of colors it
//                       is ALLOWED to be, and spawners pick an index. The look stays art-directed;
//                       the world stops looking cloned.
//                         * Colors are LINEAR RGB — the same numbers as the .glb's
//                           baseColorFactor, NOT sRGB. See ART-STYLE.md rule 5.
//                         * Index 0 MUST equal the color authored in the .glb. It is the default,
//                           and test/model-palette.mjs asserts the two have not drifted.
//                         * Every array must be the SAME LENGTH — the index is one variant number
//                           for the whole model, so two materials listed here recolor in lockstep
//                           and you can define a coordinated outfit rather than independent dice.
//                         * The key is matched by SUBSTRING against material names, the same
//                           convention the vehicle loader's spec.paint uses. Renaming a material on
//                           re-export silently drops the hookup, which is what the gate is for.
//                       spawnModel(key, { variant: n }) selects one; n is taken modulo the palette
//                       length, so callers pass a raw hash and never think about the count.
//                       DETERMINISM: the caller owns it. Derive n from the seed the way poi.js
//                       does for modelKey (hash32(`...:${seed}:${id}`)), never Math.random().
//   knockable  object — a sleeping rigid body near the truck instead of a fixed collider (FEAT-251/268), hulled from the
//                       mesh: { massKg } for a fixed mass, or { emptyKg, fullKg, shell: 'cylinder'|'box' } for a load drawn
//                       per placement (poi.js knockMass). Optional: restitution (0.3), friction (0.6), crushN (the most a
//                       tire can push on it before the thing gives, N), flattenN (the squeeze between truck and ground that
//                       folds the hull and mesh, debris.js FEAT-400: without it a stiff hollow thing wedges under the frame).
//   stack      [{ key, y }, ...] — DEC-837: loose bodies that stand ON this one, each a registry key and the height of its
//                       base above this model's base [m] (a trash can's lid, a bird bath's bowl, more tires).
//   credit     string — attribution if third-party; also recorded in assets/models/CREDITS.md

// FEAT-313 (DEC-454) — the route houses' recolor banks. Each is a coordinated outfit per index: siding / trim / roof / the door-and-shutter accent
// move together, in the desaturated-leaning end of ART-STYLE rule 5's man-made range (no coral, no teal). A house draws its index from
// (seed, stop), so two of one model on a street wear different shades. LINEAR RGB; index 0 = the .glb's authored colours (test/model-palette.mjs).
const COTTAGE_PAINT = {
  CottageSiding: [[0.140, 0.260, 0.520], [0.500, 0.430, 0.260], [0.170, 0.240, 0.150], [0.520, 0.515, 0.490], [0.400, 0.340, 0.250]],   // 0 cornflower — AUTHORED · butter · sage · gray-white · putty
  CottageTrim:   [[0.780, 0.770, 0.730], [0.780, 0.770, 0.730], [0.740, 0.720, 0.640], [0.270, 0.280, 0.300], [0.780, 0.770, 0.730]],
  CottageRoof:   [[0.060, 0.060, 0.065], [0.110, 0.090, 0.075], [0.060, 0.060, 0.065], [0.070, 0.070, 0.075], [0.030, 0.100, 0.055]],
  CottageRed:    [[0.420, 0.035, 0.025], [0.050, 0.150, 0.080], [0.330, 0.040, 0.030], [0.030, 0.100, 0.180], [0.300, 0.200, 0.110]],
}
const RANCH_PAINT = {
  RanchSiding: [[0.420, 0.360, 0.260], [0.150, 0.200, 0.270], [0.170, 0.240, 0.150], [0.560, 0.520, 0.410], [0.500, 0.500, 0.480]],   // 0 putty tan — AUTHORED · slate · sage · cream · gray
  RanchTrim:   [[0.780, 0.770, 0.730], [0.780, 0.770, 0.730], [0.740, 0.720, 0.640], [0.350, 0.300, 0.220], [0.270, 0.270, 0.280]],
  RanchRoof:   [[0.110, 0.090, 0.075], [0.070, 0.070, 0.075], [0.110, 0.090, 0.075], [0.120, 0.060, 0.040], [0.080, 0.080, 0.090]],
  RanchDoor:   [[0.200, 0.070, 0.040], [0.330, 0.040, 0.030], [0.300, 0.200, 0.110], [0.100, 0.140, 0.180], [0.120, 0.200, 0.140]],
}
const CABIN_PAINT = {
  CabinSiding: [[0.330, 0.045, 0.030], [0.160, 0.150, 0.140], [0.045, 0.110, 0.060], [0.380, 0.300, 0.200], [0.140, 0.180, 0.220]],   // 0 barn red — AUTHORED · weathered gray · forest · tan · slate
  CabinRoof:   [[0.030, 0.120, 0.060], [0.070, 0.070, 0.075], [0.070, 0.070, 0.075], [0.030, 0.120, 0.060], [0.180, 0.040, 0.030]],
}

// ASSET-31 road signs: every one is the same 4x4 timber post carrying a different blank, so they share one
// collision box. 89 mm square; DEC-512's 48 in blank puts the post top at 2.39 m, the advisory double sign's
// (diamond over its MPH plaque) at 3.20 m.
const SIGN_POST_BOX = { shape: 'box', size: [0.089, 2.389, 0.089] }
const SIGN_DOUBLE_BOX = { shape: 'box', size: [0.089, 3.196, 0.089] }
const SIGN_KNOCK = { massKg: 13, restitution: 0.1 }
const SIGN_DOUBLE_KNOCK = { massKg: 18, restitution: 0.1 }   // a taller post + the plaque
// ASSET-77 turn-back signs: the four wordings share one board and stakes. Mesh bbox
// 0.93 wide x 1.30 tall x 0.13 deep (the lean included).
const TURN_BACK_BOX = { shape: 'box', size: [0.93, 1.30, 0.13] }

// ASSET-22 mailboxes: the standard-box flavors share one curated pool on their MailBox
// material (the pillar, chicken, cast one and barn are the exceptions below). LINEAR RGB, and
// index 0 MUST stay equal to the .glb's authored baseColorFactor (test/model-palette.mjs).
// Judged rendered, not from the tuple — ART-STYLE rule 5.
const MAILBOX_PAINT = [
  [0.185, 0.192, 0.198],   // 0 galvanized steel — AUTHORED
  [0.520, 0.495, 0.430],   // 1 cream
  [0.022, 0.072, 0.038],   // 2 bottle green
  [0.195, 0.042, 0.028],   // 3 oxide red
  [0.026, 0.026, 0.028],   // 4 matte black
]

// Per-flavor pools (owner ruling 2026-10-01): some flavors only look right in
// SOME paints, so they get a shorter pool rather than the kit-wide five. Pools
// may differ in length between models — model-service takes the variant index
// modulo each model's own pool — so the one cost is that a single seed hash no
// longer means "the same paint" across every flavor, which nothing relies on.
// Index 0 still has to equal each .glb's authored colour (test/model-palette.mjs),
// which is why the pillar and the chicken carry their OWN box material
// (PillarBox, ChickenBody) authored in an allowed color instead of MailBox gray.
// The barn has NO pool at all: barn red is the only barn.
//
// The cast one: white, black or gray only.
const FANCY_PAINT = [
  [0.640, 0.628, 0.608],   // 0 white — AUTHORED
  [0.030, 0.030, 0.032],   // 1 gloss black
  [0.215, 0.205, 0.182],   // 2 pewter
]
// The chicken: a white bird or a black one. 0 is MAILBOX_PAINT's cream.
const CHICKEN_PAINT = [
  [0.520, 0.495, 0.430],   // 0 cream — AUTHORED (the white bird of the reference)
  [0.026, 0.026, 0.028],   // 1 matte black
]
// The pillar: MAILBOX_PAINT minus the galvanized gray, which read as one
// monotone lump against gray stone. Reordered so 0 is the authored oxide red.
const PILLAR_PAINT = [
  [0.195, 0.042, 0.028],   // 0 oxide red — AUTHORED
  [0.520, 0.495, 0.430],   // 1 cream
  [0.022, 0.072, 0.038],   // 2 bottle green
  [0.026, 0.026, 0.028],   // 3 matte black
]

export const PROP_MODELS = {
  newsRoll: {
    url: 'assets/models/news-roll.glb',
    // Rolled newspaper, ~90 x 74 mm cross-section, 420 mm long along -Z. You drive over it, so
    // 'box' here is future-physics metadata, not a driving obstacle.
    collision: { shape: 'box', size: [0.090, 0.074, 0.420] },
  },

  // ASSET-30 — the 55-gallon steel drum, closed head. THE thrown physics prop (src/debris.js),
  // replacing the retired 12-sided test cylinder. 328 tris, 0.58 m dia x 0.85 m tall, base-seated;
  // two materials (DrumPaint red-oxide + DrumSteel bungs), no textures.
  // src/debris.js hulls the GLB's own vertices, so `collision` here is documentation, not the
  // collider — but it records what the ticket authored: cylinder r 0.29, h 0.85, 18 kg empty.
  // ALSO farm yard clutter (FEAT-71): since FEAT-268 (DEC-405) a knockable body near the truck, like the lawn
  // furniture (main.js _updateOrnaments) — still a separate path from the thrown prop above.
  drumClosed: {
    url: 'assets/models/drum-closed.glb',
    collision: { shape: 'hull-from-mesh', size: [0.58, 0.85, 0.58] },
    tags: ['yardClutter'],
    yardGroup: [2, 3],
    // FEAT-268 (owner, 2026-11-17: "Barrels and crates at the farm should get this treatment as well … realistic but
    // randomized weights"): knockable like the lawn furniture, each one's load drawn per placement (poi.js knockMass).
    // 18 kg is the empty drum (ASSET-30); full is 95 % of 208 L of water, 198 kg (diesel would be 166 kg).
    knockable: { emptyKg: 18, fullKg: 216, shell: 'cylinder' },
  },
  // ASSET-30's other two variants, static yard clutter only (FEAT-71). Same DrumPaint / DrumSteel
  // materials. Open: 316 tris, lid off, rolled rim — ticket collision cylinder r 0.29 h 0.85.
  // Crushed: 348 tris, 0.62 x 0.61 x 0.62 measured, 7° cant reseated on its contact points — the
  // ticket's box [0.58, 0.6, 0.58] under-covers the staved bulge, so this is the measured one.
  drumOpen: {
    url: 'assets/models/drum-open.glb',
    collision: { shape: 'hull-from-mesh', size: [0.58, 0.85, 0.58] },
    tags: ['yardClutter'],
    yardGroup: [1, 3],
    knockable: { emptyKg: 18, fullKg: 216, shell: 'cylinder' },   // FEAT-268: open, so rainwater or anything
  },
  drumCrushed: {
    url: 'assets/models/drum-crushed.glb',
    collision: { shape: 'box', size: [0.62, 0.61, 0.62] },
    tags: ['yardClutter'],
    knockable: { emptyKg: 18, fullKg: 28, shell: 'cylinder' },   // FEAT-268: scrap — holds only sludge, ≤ 10 kg
  },
  // ASSET-29 — 55-gallon HDPE barrel, 348 tris, 0.585 x 0.892 m, base-seated. BarrelBlue (the
  // recolor hook, unused — blue is the only plastic barrel) + BarrelBung. Ticket collision is a
  // cylinder r 0.29 h 0.89, 9 kg empty, recorded as its box; inert until dynamic props (FEAT-36).
  barrelPlastic: {
    url: 'assets/models/barrel-plastic.glb',
    collision: { shape: 'box', size: [0.585, 0.892, 0.585] },
    tags: ['yardClutter'],
    yardGroup: [1, 3],
    knockable: { emptyKg: 9, fullKg: 207, shell: 'cylinder' },   // FEAT-268: 9 kg HDPE + 198 kg water, as the drum
  },
  // ASSET-95 — coopered oak barrel (a 225 L barrique), 1400 tris, 0.70 x 0.95 x 0.71 m measured (the bung faces -Z),
  // base-seated. 16 staves with seams and per-stave COLOR_0 tints, six steel hoops, recessed boarded heads, a bung.
  // BarrelWood (tinted, slot 0) + BarrelHoop; no recolour hook. Owner, 2026-12-03: "Same idea as the metal barrel or
  // plastic drum i.e. rigid body upon hit" — so the drums' yard-clutter row, verbatim in shape.
  barrelWood: {
    url: 'assets/models/barrel-wood.glb',
    collision: { shape: 'hull-from-mesh', size: [0.70, 0.95, 0.71] },
    tags: ['yardClutter'],
    yardGroup: [1, 2],
    // ~50 kg empty oak; full is 95 % of 225 L of water, 214 kg, as the drums' convention.
    knockable: { emptyKg: 50, fullKg: 264, shell: 'cylinder' },
  },

  // ASSET-27 — timber stringer pallet, empty. 268 tris, 1.00 x 0.145 x 1.20 m (stringers along -Z,
  // forks enter across X), base-seated; stacks flush at y = 0.145. One material (PalletWood) with
  // per-board vertex-color tints, no textures. 20 kg (the pallet convention in cargo.md; the small one is 12).
  pallet: {
    url: 'assets/models/pallet.glb',
    collision: { shape: 'box', size: [1.00, 0.145, 1.20] },
    tags: ['yardClutter'],
    yardYaw: 0.15,   // squared to the yard, not strewn
    yardGroup: [1, 2],
  },
  // Small variant (owner, 2026-10-07) — 0.80 x 0.145 x 0.80 m, 244 tris, five top boards, same
  // construction, same pallet.py kit. The base for small freight (first user: ASSET-72's propane
  // 4-pack, which looked lost on the full pallet). Same height, so it stacks flush on itself.
  palletSmall: {
    url: 'assets/models/pallet-small.glb',
    collision: { shape: 'box', size: [0.80, 0.145, 0.80] },
  },

  // ASSET-28 / ASSET-68 — slatted wooden crates, one generator (assets/models/src/crate.py), four
  // .glb. Base-seated, stack flush. One material (CrateWood) with per-board vertex-color tints;
  // the -fragile variants add one 512x512 image carrying only the FRAGILE / HANDLE WITH CARE
  // stencil (on the -Z and +Z faces). Small: 240 tris, 4 per pallet (2x2). Large: 300 tris, a
  // 0.81 m cube, 1 per pallet. mass_kg 18 / 45, inert until dynamic props (FEAT-36).
  // The plain two are farm yard clutter (FEAT-71); the FRAGILE stencil reads as freight in transit,
  // so those stay cargo only.
  // FEAT-268 knockable crates. Empty: ~50 % slat cover of 19 mm pine (500 kg/m³) over the six faces plus the frame —
  // 9 kg small, 25 kg large. Full: produce at ~0.7 t/m³ fills the small one to 80 kg; the large one would hold
  // 330 kg, and the owner's cap is 200 kg ("Max crate weight should be 200 kilograms"). The demolition crate
  // (src/demolition.js TARGET_TYPES) is its own 18 kg kind and does not read these rows.
  smallCrate: { url: 'assets/models/small-crate.glb', collision: { shape: 'box', size: [0.58, 0.45, 0.45] },
    tags: ['yardClutter'], yardYaw: 0.3, yardGroup: [1, 3],
    knockable: { emptyKg: 9, fullKg: 80, shell: 'box', restitution: 0.1 } },
  smallCrateFragile: { url: 'assets/models/small-crate-fragile.glb', collision: { shape: 'box', size: [0.58, 0.45, 0.45] } },
  largeCrate: { url: 'assets/models/large-crate.glb', collision: { shape: 'box', size: [0.81, 0.81, 0.81] },
    tags: ['yardClutter'], yardYaw: 0.3, yardGroup: [1, 2],
    knockable: { emptyKg: 25, fullKg: 200, shell: 'box', restitution: 0.1 } },
  largeCrateFragile: { url: 'assets/models/large-crate-fragile.glb', collision: { shape: 'box', size: [0.81, 0.81, 0.81] } },
  testRock: {
    url: 'assets/models/test-rock.glb',
    collision: { shape: 'hull-from-mesh', size: [0.44, 0.4, 0.36] },
  },

  // ASSET-01 — pink lawn flamingo, two poses, 358 / 344 tris.  Lawn furniture:
  // scatter these WITH a POI, never on bare ground (ticket rule — without an
  // anchor a flamingo reads as litter, not habitation).
  //
  // 'lawnFurniture' — the FEAT-71 yard scatter, which only ever places them
  // inside a residence's yard.  Do NOT tag them residence: a flamingo is not a home.
  flamingoUp: {
    url: 'assets/models/flamingo-a.glb',
    // Head up, the tall alert pose.  0.16 wide x 0.87 tall x 0.49 long, the
    // length running down -Z (beak at z -0.278, tail at +0.216).  Knockable set
    // dressing, not a wall.
    collision: { shape: 'box', size: [0.16, 0.87, 0.50] },
    tags: ['lawnFurniture'],
    yardGroup: [1, 2],   // flamingos come in pairs
    // FEAT-149: knocked over and sent rolling by the truck (src/main.js _updateOrnaments). FEAT-251 mass: the
    // blow-moulded HDPE body is 0.24 m² of ~0.6 mm wall (0.14 kg) and the two steel wire legs ~0.06 kg each.
    // FEAT-268 crushN: the shell's strength. Stepping on one flattens it, so ~500 N; the tire can push no harder on
    // it (suspension.js). Without it a flamingo pinched rigid under a tire took 197 kN and left at 54× the truck.
    knockable: { massKg: 0.3, crushN: 500 },
  },

  // ASSET-01 — the grazing pose.  SHORTER but LONGER: the neck swings forward
  // and down, so it is only 0.59 tall but reaches 0.73 along -Z — the longest
  // thing in this registry relative to its height.  Sized from the GLB, not
  // copied from its sibling.
  flamingoDown: {
    url: 'assets/models/flamingo-b.glb',
    collision: { shape: 'box', size: [0.16, 0.59, 0.73] },
    tags: ['lawnFurniture'],
    yardGroup: [1, 2],
    knockable: { massKg: 0.3, crushN: 500 },   // FEAT-149; crushN FEAT-268, as flamingoUp
  },

  // ASSET-24 — the player's campfire.  472 tris, 0.708 x 0.378 x 0.675 m, four
  // flat materials, no textures.  CAMP GEAR, not lawn furniture: it renders at
  // the player's own campsite under items.md's visible-kit rule, and per that
  // doc the bedroll-and-campfire is the DEFAULT camp with no modifier — so this
  // is on screen every night of a 12-day run.
  //
  // OVER THE TICKET'S 300-TRI BUDGET, deliberately.  The 11-stone fire ring is
  // 220 of the 472; everything the ticket actually specified is 252.  ASSET-08
  // (the permanent fire pit, the other asset with a stone ring) budgets 450 with
  // ~300 earmarked for stones, which is the right order for a ring-fire.
  //
  // FLAG: the ring means this and ASSET-08 now share their strongest silhouette
  // cue.  The tickets are explicit that a stone-ringed pit must read as "someone
  // lives here" against this one's "I slept here", so ASSET-08 needs a different
  // distinguishing feature — a built curb, a dug pit — before both ship.
  //
  // SHIPS COLD.  glTF carries no lights and no particle systems, so the flames,
  // the point light and the flicker are a VFX ticket.  What the .glb provides is
  // the empty node FireFlameAnchor at (0, 0.085, 0) in model space — parent the
  // flame quads and the light to that.  Find it by name off the loaded scene;
  // it is a plain Object3D with no geometry.
  //
  // NO COLLISION, by the ticket.  A 0.38 m fire sits on the 6 m camp pad the
  // player parks the truck on, and colliding it would make the campsite a
  // hazard course.  Material names are the API for the VFX rig: FireAsh,
  // FireCoal, FireLog, FireStone.  No palette — a fire is not recolorable.
  campfire: {
    url: 'assets/models/campfire.glb',
    collision: { shape: 'none', size: [0.708, 0.378, 0.675] },
  },

  // ASSET-90 — the same fire burnt out (FEAT-264, DEC-393: shown after a sleep over two hours).
  // 434 tris, built by campfire.py's build_dead(): the live model's stone ring stone for stone,
  // same seat and FireFlameAnchor, the logs and coal bed gone — a FireAsh heap, FireCinder
  // fragments, two FireChar stubs. No FireCoal, so src/campfire.js has nothing to glow.
  campfireDead: {
    url: 'assets/models/campfire-dead.glb',
    collision: { shape: 'none', size: [0.708, 0.158, 0.675] },
  },

  // ASSET-04 — the kettle barbecue.  566 tris, 0.629 x 1.066 x 0.629 m, four flat
  // materials, no textures.  LAWN FURNITURE: scatter it WITH a POI, never on bare
  // ground — the ticket's rule is that without an anchor it reads as litter, not
  // habitation.  It is the anchor object of the camp-dressing cluster (ASSET-05
  // propane tank, ASSET-06 awning, ASSET-08 fire pit).
  //
  // WEBER-STYLE, owner call 2026-08-23 (the request opened as a Coleman box grill
  // and was corrected before modeling).  RESHAPED the same day against a photo
  // reference: the ball is 0.827 as tall as it is wide (was 0.70 and read as a
  // flying saucer), the bowl's widest point sits BELOW the lid joint, the bar
  // handle owns the apex with the damper offset onto the shoulder beside it, and
  // the ash pan hangs at leg height on three struts instead of floating under the
  // bowl.  1.07 m overall, which is the real 22" kettle and over the ticket's 0.95
  // estimate.
  //
  // 'lawnFurniture' — consumed by the FEAT-71 yard scatter (src/poi.js dressYard).
  // Do NOT add 'residence': a grill is not a home.
  bbqGrill: {
    url: 'assets/models/bbq-grill.glb',
    tags: ['lawnFurniture'],
    // Measured off the GLB.  Wider than the 0.57 m bowl because the LEGS splay to
    // a 0.68 m stance; the ticket's authored cylinder (r 0.28) is the bowl only and
    // would let a wheel poke through, so this box covers the stance instead.
    collision: { shape: 'box', size: [0.629, 1.066, 0.629] },
    // FEAT-251: knocked flying, not a wall (owner, 2026-11-17: only the fire pit is solid). 15 kg: the real
    // 22" kettle's shipping weight is ~14.5 kg, and the model agrees — 1.41 m² of enameled ~1 mm steel
    // shell (11 kg) plus legs, grate, ash pan and wheels.
    knockable: { massKg: 15 },
    // Black, Weber red, bottle green.  ONE key: bowl and lid share GrillEnamel
    // because on a real kettle they are the same porcelain coat, so they must
    // recolor together.  Handles, wheels, legs, grate and damper are all FIXED —
    // a red kettle still has black trim and bright steel legs, and recoloring
    // those would take the model's only value contrast with it.
    //
    // ALL THREE WERE PICKED RENDERED, NOT FROM THE NUMBERS, and both non-black
    // entries needed a second try for the same underlying reason — ART-STYLE
    // rule 5's linear trap, where a tuple renders roughly 1.5x lighter than it
    // reads.  Worth keeping, because the two failures were NOT the same failure:
    //
    //   * The red opened at 0.30 linear and came out fire-engine orange — too
    //     bright in absolute terms.  0.115 linear is about 0.37 sRGB and is the
    //     deep enamel red the reference shows.
    //   * The green opened at 0.048 and came out a grassy mid-tone that was
    //     visibly LIGHTER than the red beside it, despite the smaller number.
    //     That is the luminance weighting, not the gamma: green carries 0.715 of
    //     perceived luminance against red's 0.213, so equal-looking tuples are
    //     nowhere near equal-looking colors.  Matching the red's weight needs
    //     G ≈ 0.034, and a little blue pulls it from grass toward bottle.
    //
    // Landing the green on grass ALSO risked it reading as vegetation — the
    // nature palette is grey-green (ART-STYLE rule 5), and a man-made object that
    // shares a hue with the scenery stops being the thing your eye lands on.
    // Deep bottle green keeps the saturated-thing / desaturated-world contrast.
    //
    // All three sit at roughly the same rendered value, so the variant changes
    // the hue of the ball and nothing about the model's value structure.
    palette: {
      GrillEnamel: [
        [0.014, 0.014, 0.015],   // 0 — black enamel, the authored colour (must match the .glb)
        [0.115, 0.0055, 0.007],  // 1 — Weber red
        [0.006, 0.034, 0.016],   // 2 — bottle green
      ],
    },
  },

  // ASSET-05 — 20 lb exchange propane cylinder. 330 tris, 0.31 m dia x 0.46 m OVERALL (collar
  // included — owner 2026-10-07; the ticket's "excl. collar" stood it 1.8x its diameter).
  // Base-seated, valve outlet faces -Z through a collar window. Three materials, no textures:
  // TankPaint (off-white, deliberately NO palette — owner 2026-10-07), ValveBrass, TankDark (foot
  // ring + handwheel). ASSET-72's freight 4-pack reuses this mesh, so keep material names stable.
  // The ticket authored a cylinder (r 0.16, h 0.46, 17 kg full) — recorded as its bounding box
  // here because the registry convention is box/capsule; mass inert until dynamic props (FEAT-36).
  propaneTank: {
    url: 'assets/models/propane-tank.glb',
    // Both pools: a spare cylinder by the grill at a house, a row of them at a farm.
    tags: ['lawnFurniture', 'yardClutter'],
    collision: { shape: 'box', size: [0.31, 0.46, 0.31] },
    yardGroup: [1, 2],
    // FEAT-251: a FULL cylinder (a spare stands full until it is swapped in): 7.7 kg tare + 9.1 kg (20 lb)
    // of propane. Knockable in both pools — it is the same tank at a farm. The liquid is rigid here.
    knockable: { massKg: 16.8 },
  },

  // ASSET-06 kit — the folding camp chair, 160 tris, ChairFrame + ChairFabric, built by
  // lawn-furniture.py beside the awning. 0.67 x 1.01 x 0.67 m measured (z -0.28..0.40 — the back
  // leans to +Z, so the sitter faces -Z) — RESCALED x1.1 by the owner 2026-10-07 (CH_SCALE), and
  // splitting-yard.glb re-exported the same day so its two composited chairs match. No collider
  // there either.
  // Lawn furniture (FEAT-71): it faces the road, as someone sat out front watching it would.
  campChair: {
    url: 'assets/models/camp-chair.glb',
    collision: { shape: 'none', size: [0.672, 1.014, 0.672] },
    tags: ['lawnFurniture'],
    yardYaw: 0.5,
    yardGroup: [1, 2],
    // FEAT-251: 3.5 kg, a steel quad chair: ~8 m of 16 mm x 0.8 mm tube (2.4 kg), 600D polyester seat and
    // back (~0.8 kg), plastic hubs. Its body is the convex hull of the model, so the open frame meets the
    // truck as a solid block of the chair's own outline.
    knockable: { massKg: 3.5 },
  },

  // ASSET-72 — propane 4-pack on the SMALL pallet, freight cargo (FEAT-96, strapped to the bed).
  // 1692 tris; 0.80 x 0.61 x 0.81 m — the two straps wrap 5 mm past the deck ends (Z) and over
  // the collars. Composited by propane-pallet.py from propane-tank.py + pallet.py (re-export it
  // after changing either): 2 x 2 tanks, outlets -Z, two straps over the collars and back through
  // the fork tunnels. One mesh, four materials (PalletWood + the tank's three), no textures.
  // Same model full or empty: 80 kg full / 43 empty (4 x 16.8 or 4 x 7.7, + the 12 kg small pallet;
  // cargo.md, as built), inert until
  // dynamic props (FEAT-36).
  propanePallet: {
    url: 'assets/models/propane-pallet.glb',
    collision: { shape: 'box', size: [0.80, 0.61, 0.81] },
  },

  // ASSET-02 — ceramic garden gnome, 500 tris, the classic STANDING lawn
  // ornament: boots, belted coat, beard over the chest, tall red hat.  Lawn
  // furniture, same rule as the flamingos: scatter WITH a POI, never on bare
  // ground.  'lawnFurniture' (FEAT-71), never 'residence'.
  //
  // NO TEXTURE.  The ticket budgeted a 256x256 baked face; the owner's 2026-08-19
  // reference call is the low-poly read — brim, beard, and a nose between them,
  // no eyes — so there is nothing left for a texture to carry.
  //
  // SIX MATERIALS, one over the ART-STYLE soft limit.  GnomeLeather carries the
  // belt, trousers and boots as one dark-leather role; GnomeBuckle is the brass
  // buckle and is the only thing that could not be merged into it.
  gnome: {
    url: 'assets/models/gnome.glb',
    // 0.412 wide x 0.800 tall x 0.330 deep, measured off the GLB — RESCALED x2
    // by the owner 2026-10-07 (gnome.py SCALE; it was the ticket's 0.40 m
    // figure).  THE MODEL IS NOT SYMMETRIC: the pose puts weight
    // on one leg, bends one arm to the belt and hangs the other at the hip.
    // X happens to come out even at -0.206 .. +0.206; Z is where the pose
    // shows, running -0.190 .. +0.140 (the nose and boot toes reach forward,
    // i.e. -Z).  This box is a size, not a centered extent, so it over-covers on
    // one side — the right way round for knockable set dressing.
    collision: { shape: 'box', size: [0.412, 0.800, 0.330] },
    tags: ['lawnFurniture'],
    // FEAT-149: a ceramic gnome. FEAT-251 mass: 1.2 m² of skin at ~4.5 mm earthenware (2000 kg/m³) is 10 kg
    // (the x2 rescale made it 0.8 m tall; the old 4 kg was a 0.4 m gnome's). Resin would be ~6 kg.
    knockable: { massKg: 10 },
    yardYaw: 0.5,   // faces the road, like the chair (owner 2026-10-07)
    // Blue / green / burgundy. The hat, beard, skin, leather and buckle are FIXED — a gnome is a
    // red hat and a white beard, and recoloring those stops it being a gnome.
    //
    // The burgundy is deliberately much darker than the hat it sits under (luminance 0.042 against
    // the hat's 0.113, a 2.7x ratio). A coat matched to the hat's pillar-box red would collapse the
    // figure into one red mass at distance, which is the whole value structure gone — ART-STYLE
    // rule 5 wants something dark low and something bright to catch the eye, and here the hat is
    // the bright thing.
    palette: {
      GnomeCoat: [
        [0.030, 0.085, 0.340],   // 0 — cobalt, the authored colour (must match the .glb)
        [0.022, 0.147, 0.040],   // 1 — bottle green
        [0.163, 0.009, 0.013],   // 2 — burgundy
      ],
    },
  },

  // ASSET-03 — segmented beach ball, 252 tris, 0.80 m across (RESCALED x2 by the
  // owner 2026-10-07 — beach-ball.py RADIUS 0.40; the ticket's ball was 0.40).  Six vertical
  // gores as five flat material slots, no texture (the ticket offers per-panel
  // slots as its own alternative and ART-STYLE rule 1 prefers it).
  //
  // *** ORIGIN IS THE SPHERE CENTER, NOT BASE-SEATED. ***  Every other model in
  // this registry sits on y = 0; this one straddles it, because it is meant to
  // be simulated (FEAT-36) and a rigid body spins about its origin.  Anything
  // placing it statically MUST lift it by 0.40 or it sinks to its equator.
  //
  // EVERY vertex sits exactly on the r=0.40 sphere, so the visual is perfectly inscribed in its
  // collider and can never interpenetrate whatever it rests on.
  beachBall: {
    url: 'assets/models/beach-ball.glb',
    collision: {
      shape: 'sphere', radius: 0.40, size: [0.80, 0.80, 0.80],
    },
    // FEAT-71 lifts a sphere-shaped satellite by its radius (dressYard), per the note above.
    tags: ['lawnFurniture'],
    // FEAT-149: the collision row's own mass and bounce. FEAT-251 mass: 1.94 m² of PVC film at the 0.19 kg/m²
    // a 16" ball weighs (0.1 kg on 0.53 m²) — 0.35 kg of skin. NOT modelled: the 0.32 kg of air inside (its
    // weight is canceled by buoyancy, its inertia is not) and air drag, so it flies farther than a real one.
    knockable: { massKg: 0.35, restitution: 0.75 },
  },

  // ── POI markers ───────────────────────────────────────────────────────────────────────────
  // The homes carry the 'residence' tag, so the roster's five residence slots draw from both.

  // ASSET-21 — single-wide mobile home, the first modeled POI marker (FEAT-60). Stands on a
  // lay-by pad as mom's house and Larry's house.
  trailerHomeA: {
    url: 'assets/models/trailer-home-a.glb',
    // BODY ONLY — excludes the stoop, which you should be able to clip a mirror on without the
    // truck stopping dead. Model-local axes: the 12 m length runs along +X (measured off the GLB:
    // 12.36 x 3.71 x 4.58 overall), so a marker yawed to face the road lays its length ALONG the
    // road — the only orientation it fits a 14 x 8 m pad in. Hence no yawOffset.
    collision: { shape: 'box', size: [12.0, 3.15, 3.5] },
    // ASSET-21's cyan → yellow → white range, body and stripe in lockstep (BUG-43). Values are the
    // ones verified rendered in the asset ticket; the stoop, roof, skirt, trim, door, curtains and
    // metal are fixed and stay shared.
    palette: {
      TrailerBody:   [[0.28, 0.72, 0.76], [0.88, 0.76, 0.28], [0.90, 0.90, 0.88]],   // cyan AUTHORED
      TrailerAccent: [[0.10, 0.34, 0.40], [0.46, 0.34, 0.12], [0.55, 0.56, 0.58]],
    },
    tags: ['residence'],
    // FEAT-71. Seated 1.7 m back: the rear wall (z +1.93) then stands 0.37 m off the pad's back
    // edge and the rear corners clear the 1.5 m pad corner by 0.18 m. The yard is the road side,
    // in two strips either side of the stoop (x 0.47..1.63, z -2.65..-2.0, measured off the GLB),
    // so the path from the door to the road stays clear. Front wall at z -1.93 incl. the eaves;
    // the pad's road-side edge is at model z -5.7.
    seat: 1.7,
    yard: [
      { x: -3.325, z: -3.875, halfX: 3.575, halfZ: 1.825 },
      { x:  4.375, z: -3.875, halfX: 2.525, halfZ: 1.825 },
    ],
  },

  // ASSET-36 — the firewood yard (FEAT-88/91, region-1 haul giver), re-scoped by the owner on
  // 2026-10-04 from a processor + conveyor to a roadside firewood VENDOR: a red towable splitter,
  // a heap of splits, a row of shrink-wrapped bundles, an awning with two camp chairs. 12 materials,
  // no images. The load drops on
  // the roster slot's `drop` zone (src/poi.js), in the lane between the row and the pile, which
  // the model keeps clear from the zone to x 4.9; the player backs in from the +X mouth, where the
  // vendor's own pickup (SpotPickup, reserved) holds the far end. Footprint x -6.54..6.9 by
  // z -3.15..3.5: it fits the standard 14 x 8 pad (owner, 2026-10-04).
  // Three boxes, not one: one box round all of it would wall off the open yard between them. The
  // three small rounds are left soft on purpose.
  splittingYard: {
    url: 'assets/models/splitting-yard.glb',
    collision: {
      shape: 'box', size: [13.44, 2.5, 6.65],
      boxes: [
        { c: [-0.36, 0.53, 1.81], s: [2.58, 1.06, 1.16] },   // splitter (yawed 12°, so a little loose)
        { c: [-4.00, 0.58, 1.77], s: [4.07, 1.28, 3.02] },   // the pile of splits (a dome — corners generous)
        { c: [-4.10, 0.44, -2.90], s: [3.64, 0.87, 0.49] },  // the bundle row
        // The awning (ASSET-06 kit, composited into the yard): its four 0.06 m posts are solid,
        // the canopy and the two camp chairs are soft.
        { c: [1.55, 1.1, 3.10], s: [0.06, 2.2, 0.06] },
        { c: [1.55, 1.1, 0.60], s: [0.06, 2.2, 0.06] },
        { c: [4.55, 1.1, 3.10], s: [0.06, 2.2, 0.06] },
        { c: [4.55, 1.1, 0.60], s: [0.06, 2.2, 0.06] },
      ],
    },
  },

  // ASSET-71 — the expedition camp, R1's boss (FEAT-103): a crew at the wall looking for the old
  // trail out, and visibly short of the requisition (firewood, crew, food, fuel, gear). Canvas wall
  // tent with its door to the road (-Z), a mess fly over a map table, survey tripod, a guyed 6.5 m
  // radio mast; composites the shipped tent / campfire / cooking-kit / camp-chair / drum. 4931 tris,
  // 19 materials (once per run, so past ART-STYLE's ~6), no images. Footprint x -6.79..6.81 by
  // z -3.56..3.90: the standard 14 x 8 pad. Source: assets/models/src/expedition-camp.py.
  // Solid: the tent body, table, crates, rack, drums, cans, mast pole, radio crate. Soft: fabric,
  // guys, chairs, the small tents, the fire and the tripod.
  expeditionCamp: {
    url: 'assets/models/expedition-camp.glb',
    collision: {
      shape: 'box', size: [13.6, 7.5, 7.46],
      boxes: [
        { c: [-3.80, 1.39, 0.53], s: [3.92, 2.78, 4.54] },   // wall tent (a box round the gable)
        { c: [2.30, 0.37, -0.50], s: [1.65, 0.76, 0.83] },   // map table (yawed 4°)
        { c: [-1.12, 0.44, 0.61], s: [1.72, 0.88, 0.60] },   // gear crates
        { c: [-1.05, 0.52, 3.28], s: [1.97, 1.05, 0.76] },   // firewood rack
        { c: [-5.90, 0.43, -2.90], s: [0.56, 0.85, 0.58] },  // standing drum
        { c: [-5.23, 0.29, -2.01], s: [0.94, 0.58, 0.71] },  // the drum knocked over
        { c: [-6.55, 0.25, -2.85], s: [0.48, 0.49, 0.87] },  // jerry cans
        { c: [5.90, 3.25, -0.60], s: [0.11, 6.50, 0.11] },   // radio mast
        { c: [5.89, 0.20, -1.25], s: [0.47, 0.40, 0.61] },   // radio crate
      ],
    },
  },

  // ASSET-93 — the cut-off party (FEAT-326's end): two beat-up GMT400 2WD work trucks, a canvas wall tent, two small
  // tents, a fire. 8530 tris, 26 materials, no images. Origin at the center of a 20 x 12 m pad on the ground, forward -Z
  // (the road side). Solid: the pickup, the utility truck, the wall tent (measured from the .glb's vertices; the trucks
  // yaw 12 and -6 degrees, so their boxes are the axis-aligned bound). Soft: the small tents, fire, chairs, table, cans.
  cutOffParty: {
    url: 'assets/models/cut-off-party.glb',
    collision: {
      shape: 'box', size: [20, 3.3, 12],
      boxes: [
        { c: [-7.35, 0.92, 0.27], s: [3.02, 1.83, 5.74] },   // pickup
        { c: [-3.50, 1.18, 0.83], s: [3.17, 2.36, 5.85] },   // utility truck
        { c: [3.40, 1.65, 2.55], s: [3.92, 3.30, 2.93] },    // wall tent
      ],
    },
  },

  // ASSET-71 kit — a 3.0 m Type III barricade: three orange/white rails on white uprights, steel
  // feet, sandbags, an amber lamp. 532 tris, 5 materials, striped face -Z. FEAT-103 sets it across
  // the deck past the expedition camp (the road is blocked, not hidden), as many as the 10 m deck
  // needs. Same generator as the camp.
  roadBarrier: {
    url: 'assets/models/road-barrier.glb',
    collision: { shape: 'box', size: [3.0, 1.67, 1.15] },
  },

  // ASSET-36 kit — the firewood BUNDLE, the haul cargo (src/debris.js bundleA..C). Shrink-wrapped
  // splits, ~0.29 x 0.30 x 0.43 m, origin at the bbox center, long axis -Z, ~11 kg. Three
  // packings so a bed of them is not copy-paste. debris.js hulls the mesh (the film is convex by
  // construction) and sets the mass, so `collision` here is documentation.
  firewoodBundleA: { url: 'assets/models/firewood-bundle-a.glb', collision: { shape: 'hull-from-mesh', size: [0.32, 0.31, 0.42] } },
  firewoodBundleB: { url: 'assets/models/firewood-bundle-b.glb', collision: { shape: 'hull-from-mesh', size: [0.29, 0.33, 0.43] } },
  firewoodBundleC: { url: 'assets/models/firewood-bundle-c.glb', collision: { shape: 'hull-from-mesh', size: [0.27, 0.30, 0.39] } },

  // ASSET-09 — Winnebago RV, 1818 tris. Somebody living out of it: a residence.
  winnebago: {
    url: 'assets/models/winnebago.glb',
    // 8.0 m long x 2.4 m body width x 3.14 m tall; length runs down -Z (the cab faces -Z).
    collision: { shape: 'box', size: [2.4, 3.2, 8.0] },
    // PARKED BROADSIDE, not nose-to-the-road. Unturned, its 8 m length would run ACROSS the pad's
    // 8 m width — nose exactly on the shoulder edge, zero margin, and every RV in the region
    // pointed at the tarmac like a row of cannons. Turned a quarter, the 8 m lies along the pad's
    // 14 m and only 2.4 m crosses it, which is also how a real one parks in a lay-by.
    yawOffset: Math.PI * 0.5,
    tags: ['residence'],
    rv: true,   // DEC-429: "Every residence that is not an RV should also get mailboxes" — src/poi.js gives this one none
    // FEAT-71. Turned broadside, the model's +X is its RIGHT flank — the entry-door side on a US RV
    // — and it faces the road; the pad's back edge is model -X. Seated 2.2 m back, the far side
    // (mirrors at x -1.46) stands 0.34 m off the back edge and the yard is the strip between the
    // road-side flank and the pad's road edge (model x 6.2), clear of the mirrors.
    seat: 2.2,
    yard: [{ x: 3.9, z: 0, halfX: 2.3, halfZ: 6.9 }],
  },

  // ASSET-18 — broken-down car, 2464 tris (BrokenCar + BrokenCarGlass). The stranded motorist's
  // model (src/poi.js names it directly): it already tells you what the job is.
  brokenCar: {
    url: 'assets/models/broken-car.glb',
    // CAR BODY ONLY — deliberately excludes the spare, jack and tire iron lying beside it, so you
    // can drive over the clutter without stopping dead. 5.01 m length runs down -Z (verified off
    // the GLB: headlamps at z -2.49, tail lamps at z +2.48).
    collision: { shape: 'box', size: [1.85, 1.46, 5.02] },
    // Same quarter-turn as the Winnebago, and for the stronger reason: a car that has died on a
    // lay-by was pulled OFF the road, parallel to it. Nose-on would read as parked to greet you.
    //
    // THE SIGN IS LOAD-BEARING, do not flip it to -PI/2. ASSET-18's open item is that the wreck
    // only tells its story from the RIGHT (+X) flank — that is where the missing wheel, the brake
    // drum, the jack, the spare and the tire iron all are; the left side is an intact car. +PI/2
    // turns +X toward the road on every pad orientation (verified against the pad normal, all
    // quadrants), so the damage faces the driver. -PI/2 would park the wreck's good side out.
    yawOffset: Math.PI * 0.5,
  },

  // ASSET-32 — Uncle Larry's van: a 1984 Chevrolet G20 panel van (125" wheelbase), modeled off an
  // 8-photo reference board by solved-camera overlay. 2200 tris, 11 materials, one 1024 x 128
  // image. The lettering (LARRY'S DELIVERY, both flanks) is the UncleVanSign image on the VanSign
  // material, so renaming the service is a re-bake, never a re-model. Rear doors open 100° with
  // paper bundles in the bay. Source: assets/models/src/uncle-van.py (+ uncle-van-ref/, the board
  // tools; the photos themselves are third-party and never committed).
  uncleVan: {
    url: 'assets/models/uncle-van.glb',
    // 5.02 m bumper to bumper down -Z, centered there; the open doors reach 0.68 m behind the rear
    // bumper (z +3.19), so the footprint is NOT centred: z -2.51..+3.19. 2.34 m is over the mirrors.
    collision: {
      shape: 'box', size: [2.34, 2.0, 5.70],
      boxes: [
        { c: [0, 1.0, 0], s: [1.95, 2.0, 5.02] },           // body, bumper to bumper
        { c: [-0.625, 1.25, 2.82], s: [0.39, 1.26, 0.74] }, // left rear door, open
        { c: [0.625, 1.25, 2.82], s: [0.39, 1.26, 0.74] },  // right rear door, open
      ],
    },
    // Parallel to the road (owner, 2026-10-29), so a lettered flank and the open back both show.
    // Both flanks are lettered, so the sign is free; +PI/2 matches brokenCar (+X flank roadward).
    // Only for the van standing as a POI on its own pad. Parked outside Larry's (src/poi.js
    // larrysHouse `parked`) it takes the slot's own quarter turn in his trailer's frame instead.
    yawOffset: Math.PI * 0.5,
  },

  // ASSET-14 — the lone gas pump, 592 tris, 2.50 x 4.55 x 1.40 m. RESHAPED BY THE OWNER
  // twice on 2026-08-22: first from "one pump on a small pad" into the roadside island in
  // the reference photo — a 4.55 m pole carrying a lit GAS sign, and at its foot TWO box
  // pumps back to back so a car can pull up on either side — then the pump itself, from
  // narrow-and-upright into the wide, squat cabinet with an overhanging chrome head whose
  // raised bezel recesses the dial under a rain hood, and finally the nozzle, from four
  // dark boxes into a real cast handheld one — body, tapered spout, open D-guard, trigger —
  // and the pole's single aimed floodlight into TWO flat luminaires on a crossbar through the
  // pole's top, one per sign face, each tilted to throw down the sign's length onto the letters.
  // The sign box itself is BLACK with a white face — cream-on-cream gave the board no boundary.
  // Six materials, one 512x512 atlas carrying the word GAS and the gauge face. Head casing,
  // bezel and nozzle all share PumpMetal (owner ruling: the frame is the handle's metal).
  gasPump: {
    url: 'assets/models/gas-pump.glb',
    // ISLAND AND PUMPS ONLY, up to the head's hood at 1.42 m. The pole above that is 0.13 m of
    // galvanized tube and is deliberately NOT in the box: a 4.55 m collider would be an
    // invisible wall to anything tall, and clipping a mirror on a sign post is not a crash.
    // The 2.50 m length runs along +X (pole at x -1.05, pumps at x +0.28); the first pump's
    // gauge face, holster and hose face -Z.
    collision: { shape: 'box', size: [2.50, 1.45, 1.40] },
    // yawOffset 0 ON PURPOSE. The pad is 14 m along the road x 8 m across, and the marker yaw
    // already points model -Z at the road — which lays the island's 2.50 m length ALONG the
    // road and turns the -Z pump to face it, exactly how a car pulls in alongside. A quarter
    // turn (the Winnebago's fix, for an 8 m body) would point both pumps up and down the road
    // instead, which is the one orientation you cannot fuel from.
    //
    // PumpSkirt is the recolorable material if this ever wants a curated pool; none is
    // declared, because nothing passes a `variant` yet and an unused palette is only gate
    // surface. CAVEAT: the gauge face's red GASOLINE band is baked into the atlas at the same
    // red, and a palette swap would not move it — keep any pool to reds or re-bake per variant.
    //
    // 'gasPump' IS A POOL OF ITS OWN, NOT 'residence' (owner ruling 2026-08-22): this POI is not a
    // home, it sells you fuel. FEAT-50 (owner, 2026-10-16) made it the src/poi.js gasPump slot — the
    // lone pump, four to a region — and NOT the gas station, which is a store with pumps (ASSET-13,
    // tag 'gasStation'). Do not re-tag it residence, or gasStation, to make it appear elsewhere.
    tags: ['gasPump'],
    // FEAT-50 PUMP ZONES — pull alongside and pull the handbrake to use the pump. One per side of
    // the island, model-local (+X along the island and the road, -Z toward the road — the same
    // frame as the general store's `park` box). Each takes the 4.6 x 1.85 m truck with slack: the
    // inner edge (|z| 0.95) stands 0.25 m off the island's collision face (|z| 0.70) so a mirror
    // clears it, the outer edge (|z| 2.95) stays inside the pad's 4 m half-width, and the length is
    // centered on the pumps (x +0.28), not on the pole. ASSET-13 authors its own for its islands.
    pumpZones: [
      { x: 0.28, z: -1.95, halfX: 2.6, halfZ: 1.0 },   // road side — the first pump's face (-Z)
      { x: 0.28, z:  1.95, halfX: 2.6, halfZ: 1.0 },   // far side — the back-to-back pump
    ],
    // FEAT-233 THE LIVE FACE (src/pump-face.js; the shape of the record is in its header). Measured off the .glb:
    // each gauge plate is the PumpGraphic quad whose UVs span the atlas's gauge region; the windows are the
    // three outlined boxes of the bake, inside their 2 px rule. Rest = what the bake prints.
    pumpFace: {
      material: 'PumpGraphic', region: [0, 224, 512, 288], scale: 1,
      plates: [{ x: 0.28, y: 1.1949, z: -0.523, n: -1 }, { x: 0.28, y: 1.1949, z: 0.523, n: 1 }], w: 0.668, h: 0.3758,
      bg: '#434140', wheel: '#e4e3df', ink: '#1d1d1e', dot: '#e4e3df',
      windows: [
        { r: [198, 26, 116, 37], show: 'sale', n: 5, dp: 2 },    // TOTAL SALE
        { r: [208, 89, 96, 37], show: 'gal', n: 4, dp: 2 },      // GALLONS
        { r: [227, 151, 59, 30], show: 'price', n: 3, dp: 2 },   // PRICE PER GALLON
      ],
      rest: { sale: 0, gal: 0, price: 1.49 },
    },
  },

  // ASSET-66 — the farm BARN, 708 tris, 4 materials, 0 images. Gambrel roof, closed sliding
  // double doors + hayloft door on the gable, which faces -Z (the road). Walls 9.0 wide (X) x
  // 12.0 deep (Z), ridge 8.0; the roof overhang makes it 10.0 x 12.7 overall.
  // BODY ONLY: walls + plinth, up to the ridge. The roof overhang is left out (nothing drives
  // under a 3.7 m eave), and the box is loose over the upper roof corners, which only a flying
  // truck reaches.
  // THE FARM POI's model (src/poi.js farm slot), until FEAT-96 composites the farm (with ASSET-65/67 +
  // the produce stall). No pool tag — the slot names it — and do not tag it 'residence' to make it
  // appear anywhere else. Two entries, one .glb: how it stands depends on the pad it got.
  //
  // `barn` — ON ITS OWN FARM PAD (FEAT-105, owner 2026-10-08): 22 m along the road x 11.2 m deep,
  // the 'farm' pad kind (src/poi.js PAD_KINDS), shared with the general store. Gable — the doors — to the road, standing at one
  // end of the pad with the YARD BESIDE IT; length along the road is the cheap axis (roads follow
  // contours, so the ground slopes ACROSS them), which is why the pad grows long, not deep.
  //   seat 0.75: front wall 0.3 m inside the pad's road edge; back wall 1.2 m past its far edge,
  //   inside the 1.6 m band the carve grades flat beyond every pad (road-carve.js PAD_RIM_HOLD).
  //   seatAlong -5.5: the barn spans pad u -10.05..-0.95 of ±11, its front corners inside the
  //   1.5 m pad corner rounding, its back corners 1.26 m into the rim band.
  //   yard: road-side ground beside the barn, ~11.5 x 6.3 m (the pad center is at model x +5.5,
  //   z -0.75), dressed with 5–9 clutter props.
  barn: {
    url: 'assets/models/barn.glb',
    collision: { shape: 'box', size: [9.1, 8.0, 12.1] },
    pad: 'farm',
    seat: 0.75,
    seatAlong: -5.5,
    yard: [{ x: 10.725, z: -3.225, halfX: 5.775, halfZ: 3.125 }],
    yardCount: [5, 9],
  },
  // `barnBroadside` — THE FALLBACK, on a 14 x 8 lay-by when a region has no spot for a farm pad
  // (owner 2026-10-08). Quarter-turned, its 12.1 m length lies along the pad's 14 m and only 9.1 m
  // crosses it; seated 0.6 m back, the front wall sits 0.05 m inside the pad's road edge and the
  // back wall 1.15 m into the rim band. The doors face up or down the road, and it fills the pad,
  // so it has NO YARD and no clutter.
  barnBroadside: {
    url: 'assets/models/barn.glb',
    collision: { shape: 'box', size: [9.1, 8.0, 12.1] },
    yawOffset: Math.PI * 0.5,
    seat: 0.6,
  },

  // ASSET-15 — the PRODUCE STALL, 1752 tris, 12 materials, one baked 512x384 sign. A towable trailer:
  // deck x -1.50..1.50, frame and tires z ±1.13, the drawbar runs on to x +2.54 and the sign stands at
  // x +1.54..2.70 (measured off the GLB). Serving face and sign to -Z (the road), length along +X, so
  // it lies along a lay-by with no yawOffset.
  // ITS OWN FARM POI (FEAT-74, owner 2026-10-16): one of the three farm slots (src/poi.js), on an
  // ordinary lay-by — the player imagines the farmhouse just off the road. No pool tag: the slot
  // names it, the barn's precedent.
  // DECK MASS ONLY: frame, deck and crates up to 1.0 m. The drawbar, the sign and the roof are left
  // soft, so a mirror clip on them doesn't stop the truck dead.
  //   seat 2.0: the back of the frame (z +1.13) stands 0.87 m inside the pad's back edge.
  produceStall: {
    url: 'assets/models/produce-stall.glb',
    collision: { shape: 'box', size: [3.0, 1.0, 2.26] },
    seat: 2.0,
  },

  // ASSET-74 — the GENERAL STORE, 1062 tris, 5 materials, one 512x512 atlas (the hand-lettered
  // "Country Store" board, the ICE placard and the ice chest's two flat colors). Stucco walls under a
  // red board-and-batten gable, door and sign to -Z (the road), an ice chest on the +X concrete stoop.
  // The sign is generic on purpose: any named store stands on it.
  // Built by assets/models/src/general-store.py, which prints `seat` and `park` — copy them across.
  //
  // ON THE FARM PAD (owner, 2026-10-08), shared with the barn. You park on the BARE GRADED PAD in
  // front — no asphalt, no lines, no curb (owner, 2026-10-09: a paved lot did not fit the place).
  // seat 3.85 puts the park box's front edge ON the pad's road edge: you pull straight off the road
  // and reverse back out onto it. The back wall then stands 1.0 m (the rake 1.3 m) past the pad's far
  // edge, inside the 1.6 m band the carve grades flat (PAD_RIM_HOLD) — the barn's precedent. The
  // 0.15 m stoop is not a collider, like the barn's plinth.
  //
  // Two boxes: the walls to the ridge (rake and eaves left out), and the ice chest with its placard.
  // The chest needs its own: a pickup nosed up to the stoop overhangs it to within ~0.2 m of the
  // chest, and one box round both would wall off the stoop.
  generalStore: {
    url: 'assets/models/general-store.glb',
    collision: {
      shape: 'box', size: [7.1, 5.0, 5.6],
      boxes: [
        { c: [0, 2.5, 0], s: [7.1, 5.0, 5.6] },              // walls to the ridge
        { c: [3.55, 1.225, -3.305], s: [1.9, 2.15, 0.87] },  // ice chest + placard, on the apron
      ],
    },
    pad: 'farm',
    seat: 3.85,
    // 13.5 x 4.95 m: five pickups, road edge to 5 cm short of the stoop — flush with it, the
    // translucent curtain z-fights the concrete.
    park: { x: 0, z: -6.975, halfX: 6.75, halfZ: 2.475 },
    // FEAT-302 (DEC-498): the parking LOT a driveway meets — the stalls themselves, bare pad, so the driveway covers it.
    lot: { x: 0, z: -6.975, halfX: 6.75, halfZ: 2.475 },
  },

  // ASSET-80 — the BURGER JOINT, 1190 tris, 8 materials, no images. The foodVendor POI, where the
  // player is fired (FEAT-147, opening.md § The firing): a walk-up stand, not a chain. A cream box under
  // a red fascia, an open service window beneath a striped awning, a backlit menu, and a round rooftop
  // sign carrying the burger as geometry — NO name on it (the name rolls per seed). Window, menu and
  // sign face -Z (the road); the 7.0 x 3.4 m walls lie along the lay-by, no yawOffset.
  // Built by assets/models/src/burger-joint.py, which prints the box and the pad-frame check below.
  //
  // BurgerLight (menu face, awning tube, hood light) is the first shipped EMISSIVE material: the glow
  // is baked in (emissiveFactor), unlike the gas station's unlit night hooks.
  //
  // On a 14 x 8 LAY-BY. seat 1.95: the back fascia stands 0.30 m inside the pad's back edge (the
  // downspout shoes 0.23 m), and the awning, the part nearest the road, ends at pad z -0.70 — 1.20 m
  // clear of the strip the opening parks the truck in (main.js JOINT_SEAT_M: z -3.7..-1.9, x ±2.6).
  //
  // ONE box, the walls to the parapet. The awning is drive-under (valance 2.0 m up); the counter
  // ledge (0.38 m out at 1.0 m), the sign and the roof gear are left soft.
  burgerJoint: {
    url: 'assets/models/burger-joint.glb',
    collision: { shape: 'box', size: [7.1, 3.2, 3.5] },
    seat: 1.95,
  },

  // ASSET-82 — the SERVICE STATION, 1558 tris, 9 materials, one 1024x256 sign atlas (AUTO SERVICE /
  // TIRES · BRAKES · OIL — generic, the name rolls per seed). The autoShop POI, the service center: a
  // painted-block two-car bay (x -6.3..2.7) with a small office on its +X end (x 2.7..6.3), both roll-up
  // doors open to -Z (the road). Built by assets/models/src/service-station.py, which prints every
  // number below — copy them across. Roster wiring (autoShop `model`) is FEAT-178's.
  //
  // THE LIFTS. Bay A, the player's, has a FLUSH scissor lift, lowered: its runways are tiled into the
  // slab 5 mm above the pad, so the wheels ride the analytic pad surface as everywhere else (no ramp,
  // no collider, MESH == PHYSICS). Bay B's lift is RAISED 0.9 m, empty, scissor arms showing: it is
  // what says the flat yellow plates in bay A are a lift. ShopLight (four ceiling strips) is emissive.
  //   park: the deck of bay A's lift (both runways); the truck's center parks in it, nose away from the
  //   road. FEAT-178 triggers the service screen on it through the same _inPoiSpot test, so there is no
  //   separate lift box. Without it the "park here" ring would stand at the pad center, which is on
  //   bay B's raised lift, inside its collider. camera (FEAT-178): bay B's back corner on the partition side,
  //   eye and look point in the model frame, vertical fov in degrees (main.js's 60; the render's only).
  //   It frames the truck's driver-side front three-quarter across bay B's lift, the open doors behind
  //   (owner, 2026-11-07: "move it to the other front corner ... in the bay next to the one you park in").
  //   The lift sits at 0.9 m so it clears that view of the truck.
  //
  // On a 14 x 8 LAY-BY (coverage-sited, two per region, so never the farm pad). The 8 m depth is squeezed
  // between two limits:
  //   seat 1.3: the back wall stands 1.3 m past the pad's far edge, inside poi-yard's PAD_RIM_HOLD - 0.25.
  //   The front wall stands at pad z -2.7, 0.1 m short of where the lay-by is fully flat (road.js
  //   POI_ROAD_FEATHER reaches 1.4 m into the pad). There the feather's smoothstep already gives the
  //   pad 99.3 % authority.
  //   seatAlong 0.5: slides the building toward its office end, so the -X back corner clears the pad's
  //   1.5 m corner rounding (1.32 m from the pad; poi-yard allows 1.35).
  // seat 1.4 kept the front exactly on the flat line, but broke poi-yard at the back (Lane B, 2026-11-07).
  //
  // COLLISION per part, so both bays are drivable. The door headers (3.3 m up), the slab, lift A, the
  // ceiling strips and the drain caddy are not colliders.
  serviceStation: {
    url: 'assets/models/service-station.glb',
    collision: {
      shape: 'box', size: [12.6, 4.6, 8.0],
      boxes: [
        { c: [-1.8, 2.3, 3.9], s: [9, 4.6, 0.2] },                 // back wall
        { c: [-6.2, 2.3, -0.1], s: [0.2, 4.6, 7.8] },              // -X end wall
        { c: [2.6, 2.3, -0.1], s: [0.2, 4.6, 7.8] },               // partition (bay | office)
        { c: [-5.825, 2.3, -3.9], s: [0.55, 4.6, 0.2] },           // pier, -X
        { c: [-1.8, 2.3, -3.9], s: [1.1, 4.6, 0.2] },              // pier, center
        { c: [2.225, 2.3, -3.9], s: [0.55, 4.6, 0.2] },            // pier, +X
        { c: [4.5, 1.7, -1.5], s: [3.6, 3.4, 5] },                 // office
        { c: [0.35, 0.55, -0.2], s: [2.09, 1.1, 4.6] },            // lift B, raised
        { c: [-4.3, 0.46, 3.5], s: [2.6, 0.92, 0.6] },             // bench
        { c: [1.975, 0.725, 3.45], s: [0.85, 1.45, 0.6] },         // tool chest
        { c: [-1.2, 0.775, 3.48], s: [0.48, 1.55, 0.48] },         // compressor
        { c: [-5.875, 0.85, -0.3], s: [0.45, 1.7, 1.8] },          // tire rack
        { c: [-1.92, 0.69, -3.35], s: [0.32, 1.38, 0.3] },         // lift console
        { c: [6.7, 0.33, -1.6], s: [0.66, 0.66, 0.66] },           // tire stack
      ],
    },
    seat: 1.3,
    seatAlong: 0.5,
    park: { x: -3.95, z: -0.2, halfX: 1.045, halfZ: 2.3 },
    camera: { eye: [2.3, 3, 3.6], look: [-3.95, 0.9, -0.499], fov: 60 },
    // FEAT-220 (owner, 2026-11-14): the other fixed viewpoints, snapped through with C / the pad's right-stick click
    // while the screen is open (the camera is locked there). The truck's center is (-3.95, -0.2), nose to +Z.
    cameraViews: [
      { eye: [-1, 1.7, -0.2], look: [-3.95, 1.0, -0.2] },       // a closer, head-height view of the passenger side
      { eye: [-3.95, 1.7, -7.2], look: [-3.95, 1.0, -0.2] },     // outside the door, looking in at the rear
    ],
  },

  // ASSET-83 — the CONSTRUCTION SITE, 1908 tris, 9 materials, no images. The workSite POI ("the {last}
  // job site"). A small concrete-block building half built on a fresh 8 x 5 m slab: the back corner at
  // full height (with a window) and racked leads stepping down both walls, the front and +X walls a few
  // courses up with rebar standing out. The site is built from its own freight (cinder-block and
  // bagged-concrete pallets wait at the -X end by a red mixer), with frame scaffold inside, and
  // lumber, a portable toilet and a wheelbarrow at the +X end. Nothing on it is orange: the cube it
  // replaces is. Built by assets/models/src/construction-site.py, which prints every number below.
  //
  // On a 14 x 8 LAY-BY. seat 2.7: the slab's back edge stands 1.2 m past the pad's far edge, inside the
  // 1.6 m band the carve grades flat (PAD_RIM_HOLD). Nothing touching the ground is nearer the road than
  // pad z -1.64 (the lay-by is flat from -2.6).
  //   park: one truck alongside the road on the open ground in front of the slab (pad z -3.4..-0.4),
  //   0.9 m clear of the front wall and every piece of kit.
  //
  // COLLISION per part, so the yard is drivable. The racked leads are a few steps of boxes, each to
  // the tallest course over it. The slab edge (0.15 m), the scaffold (inside the walls) and the
  // wheelbarrow are not colliders.
  constructionSite: {
    url: 'assets/models/construction-site.glb',
    collision: {
      shape: 'box', size: [8, 2.95, 5],
      boxes: [
        { c: [-1.4, 1.475, 2.1], s: [4.6, 2.95, 0.2] },     // back wall
        { c: [1.2, 1.175, 2.1], s: [0.6, 2.35, 0.2] },      // back wall
        { c: [1.8, 0.875, 2.1], s: [0.6, 1.75, 0.2] },      // back wall
        { c: [2.5, 0.575, 2.1], s: [0.8, 1.15, 0.2] },      // back wall
        { c: [3, 0.175, 2.1], s: [0.2, 0.35, 0.2] },        // back wall
        { c: [-3.6, 1.475, 1], s: [0.2, 2.95, 2] },         // left wall
        { c: [-3.6, 1.175, -0.3], s: [0.2, 2.35, 0.6] },    // left wall
        { c: [-3.6, 0.875, -0.9], s: [0.2, 1.75, 0.6] },    // left wall
        { c: [-3.6, 0.575, -1.6], s: [0.2, 1.15, 0.8] },    // left wall
        { c: [-2.075, 0.375, -2.1], s: [3.25, 0.75, 0.2] }, // front wall
        { c: [2.075, 0.375, -2.1], s: [3.25, 0.75, 0.2] },  // front wall
        { c: [3.6, 0.275, 0], s: [0.2, 0.55, 4] },          // right wall
        { c: [-6, 0.47, -0.4], s: [1.2, 0.94, 1] },         // block pallet A
        { c: [-6, 0.47, 1], s: [1.2, 0.94, 1] },            // block pallet B
        { c: [-4.75, 0.2, 1], s: [1.2, 0.4, 1] },           // bag pallet
        { c: [-5.35, 0.7, -2.625], s: [1.24, 1.4, 2.05] },  // mixer
        { c: [6.25, 1.175, -3], s: [1.18, 2.35, 1.18] },    // toilet
        { c: [5.05, 0.33, -0.4], s: [1, 0.66, 3.6] },       // lumber
      ],
    },
    seat: 2.7,
    park: { x: 0, z: -4.6, halfX: 3.2, halfZ: 1.5 },
  },

  // ASSET-84 — the TACKLE SHOP, 1627 tris, 8 materials, one 1024x512 atlas (the BAIT & TACKLE board and
  // the fridge's LIVE BAIT label; generic, the name rolls per seed). The tackleShop POI: a teal board-and-
  // batten shack under a galvanized gable roof whose front slope runs on over a plank porch, a leaping bass
  // (geometry) on the ridge. A LIVE BAIT fridge and a bench on the porch, a red canoe on two sawhorses off
  // the -X end, a fish-cleaning table and buckets off the +X end. Built by assets/models/src/tackle-shop.py,
  // which prints every number below.
  //
  // On a 14 x 8 LAY-BY. seat 3.5: the back wall stands 1.3 m past the pad's far edge, inside poi-yard's
  // PAD_RIM_HOLD - 0.25. The porch step ends at the pad center, so the ring stands at its foot (no `park`
  // box: an ordinary giver, like the burger joint).
  //
  // COLLISION per part. The porch is a box from the deck to its roof, so it is not driven under. The
  // fish, the board, the porch step and the stovepipe are not colliders.
  tackleShop: {
    url: 'assets/models/tackle-shop.glb',
    collision: {
      shape: 'box', size: [6, 3.85, 3.6],   // the shack's walls, centered on the origin (story-poi's fits-its-pad probe)
      boxes: [
        { c: [0, 1.925, 0], s: [6, 3.85, 3.6] },                   // shack
        { c: [0, 1.2, -2.5], s: [6.3, 2.401, 1.4] },               // porch
        { c: [-5.5, 0.54, -0.9], s: [4.2, 1.08, 1] },              // canoe on its sawhorses
        { c: [4.335, 0.675, -0.675], s: [1.57, 1.35, 0.85] },      // cleaning table + buckets
      ],
    },
    seat: 3.5,
  },

  // ASSET-13 — the GAS STATION, 1482 tris, 7 materials, one 1024x512 atlas (FOOD MART, GAS x3, ICE,
  // PROPANE, the pump register face). The station IS the convenience store (FEAT-123, owner 2026-10-16).
  // Layout by the owner (2026-10-19): the store at the back, ONE island right in front of its doors with
  // a lane either side running ALONG the street, so you drive straight through; two nose-in storefront
  // bays beside the store's +X end wall; one concrete slab, road edge to the store's back wall, under it all.
  // Built by assets/models/src/gas-station.py, which prints every number below — copy them across.
  //
  // ON THE FARM PAD (22 x 11.2 m), the big-pad kind it shares with the general store and the barns; a
  // region with no spot for one stands the placeholder cube on a lay-by (the slot's fallbackModel null).
  //   seat 0.6: the slab's road edge (model z -6.2) ON the pad's road edge (5.6). The store's back wall
  //   then stands 1.2 m past the far edge, inside the 1.6 m band the carve holds at pad depth
  //   (road-carve.js PAD_RIM_HOLD) — the barn's precedent.
  //   seatAlong -2.4: the slab (model x -5.5..10.3) centered on the pad, 3.1 m bare at each end.
  //
  // MATERIALS. StationFascia (white) and StationAccent (red) are the brand — recolorable, no palette
  // declared yet (nothing passes a variant). StationLamp (six soffit lenses) and StationSign (every
  // lettered face) are the NIGHT HOOKS: unlit in the file (ticket rule — no glow baked in); attach lights
  // / emissive at placement.
  //
  // COLLISION, per part, so the forecourt is DRIVABLE — never one box. The canopy (soffit 4.6 m, 2.8 m
  // over the truck), the slab, the stoop and the painted bays are not colliders.
  gasStation: {
    url: 'assets/models/gas-station.glb',
    collision: {
      shape: 'box', size: [9.0, 4.58, 5.0],
      boxes: [
        { c: [0, 2.29, 3.7], s: [9.0, 4.58, 5.0] },          // the store, to the coping
        { c: [0, 0.95, -3.0], s: [5.0, 1.9, 1.2] },          // the island, up to the pump's head
        { c: [-1.8, 2.3, -3.0], s: [0.5, 4.6, 0.5] },        // canopy post (collar width)
        { c: [1.8, 2.3, -3.0], s: [0.5, 4.6, 0.5] },         // canopy post
        { c: [3.63, 1.092, 0.7], s: [1.5, 2.184, 0.8] },     // ice chest + placard, on the stoop
        { c: [-3.7, 1.0, 0.72], s: [1.3, 2.0, 0.8] },        // propane cage + placard, on the stoop
      ],
    },
    pad: 'farm',
    seat: 0.6,
    seatAlong: -2.4,
    // FEAT-50 PUMP ZONES — one per lane, each side of the island (gasPump's convention: inner edge
    // 0.25 m off the island's collision face, the 4.6 x 1.85 m truck with slack). Each keeps 0.35 m to
    // the pad's road edge / the stoop face.
    pumpZones: [
      { x: 0, z: -4.85, halfX: 2.6, halfZ: 1.0 },   // road-side lane
      { x: 0, z: -1.15, halfX: 2.6, halfZ: 1.0 },   // store-side lane, in front of the doors
    ],
    // FEAT-233 THE LIVE FACE (src/pump-face.js). Measured off the .glb: the two StationSign plates whose UVs span
    // the atlas's "gauge" region (gas-station.py REG); the windows are the bake's two glass rects. Rest = the bake.
    pumpFace: {
      material: 'StationSign', region: [0, 368, 192, 144], scale: 2,
      plates: [{ x: 0, y: 1.17, z: -3.258, n: -1 }, { x: 0, y: 1.17, z: -2.742, n: 1 }], w: 0.80, h: 0.60,
      bg: '#383c38', wheel: '#1e1f1e', ink: '#ece8da', dot: '#ece8da',
      windows: [
        { r: [34, 16, 124, 32], show: 'sale', n: 4, dp: 2 },
        { r: [34, 56, 124, 32], show: 'gal', n: 5, dp: 3 },
      ],
      rest: { sale: 12.47, gal: 3.899 },
    },
    // FEAT-123 STOREFRONT — the two bays, line to line (2.55 x 6.0 m each). 2.3 m along the road from
    // both pump zones, so parking for the shop never trips the pump; entered from the store-side lane.
    park: { x: 7.45, z: 2.8, halfX: 2.55, halfZ: 3.0 },
    // FEAT-302 (DEC-498): the parking LOT a driveway meets — the forecourt slab, x -5.5..10.3, road edge at model
    // z -4.8 (gas-station.py SLAB), 3 cm thick (SLAB_Z) and not a collider.
    lot: { x: 2.4, z: 0.7, halfX: 7.9, halfZ: 5.5, paved: true },
  },

  // ── The office, the school and the doctor (owner approved all three, 2026-10-31) ──────────────────
  // One per region each, on a 14 x 8 lay-by, front to -Z (the road), length along +X, so no yawOffset.
  // Every sign is generic on purpose: the tenant, the school and the doctor are named per seed
  // (data/offer-names.js), so a board never names one. No yard (src/poi.js YARD_POOLS) and no park
  // box: you park in the ring. Walls are centered on the origin; the stoops, steps and ramps reach past
  // them on the road side and, like the trailer's stoop, are not colliders.

  // ASSET-69 — the OFFICE, 996 tris, 8 materials, one 512x128 image (the JOB WORK board, owner
  // 2026-10-30). Stucco over a brick wainscot, a blue parapet whose false front carries the board, a
  // glass storefront under a canopy. Walls 10.0 x 5.0; 10.9 x 6.2 x 4.5 m overall.
  // Built by assets/models/src/office.py. BODY ONLY: walls + parapet band; stoop and canopy left out.
  //   seat 1.1: the back coping (z +2.59) 0.31 m inside the pad's back edge, 1.5 m of pad before the stoop.
  office: {
    url: 'assets/models/office.glb',
    collision: { shape: 'box', size: [10.08, 3.83, 5.08] },
    seat: 1.1,
  },

  // ASSET-70 — the DOCTOR'S OFFICE, 1140 tris, 8 materials, one 512x256 image (the CLINIC post sign,
  // with a GREEN cross: the red cross is a protected emblem). A converted bungalow: porch landing,
  // the old steps off one side, a 1:12 wheelchair ramp along the front off the other.
  // Walls 9.0 x 5.0; 9.8 x 7.0 x 5.3 m overall. Built by assets/models/src/doctors-office.py.
  // BODY ONLY: walls + foundation, to the eave. The landing, steps and 4.8 m ramp are drive-through
  // (owner, 2026-10-31).
  //   seat 0.85: the back eave 0.30 m off the pad's back edge, the sign 0.70 m inside its road edge.
  doctorsOffice: {
    url: 'assets/models/doctors-office.glb',
    collision: { shape: 'box', size: [9.06, 3.04, 5.06] },
    seat: 0.85,
  },

  // ASSET-91 — three small HOUSES whose porch floor is a paper-route target (FEAT-295): a paper thrown
  // at the wall or door drops onto it, and one landing on it rests there. Kit generator
  // assets/models/src/porch-houses.py; 7 materials each, no images. NOT tagged 'residence' yet: placing
  // them is FEAT-295 (owner rule: an asset ticket closes when the .glb ships). FEAT-295: tagged 'routeHouse' — the
  // pool a paper-route stop draws its house from (src/poi.js ROUTE_HOUSE_POOL); `porch` is the index in
  // collision.boxes of the porch floor, whose center is put on the stop's target.
  // Two boxes each: the BODY (walls + foundation to the eave) and the PORCH FLOOR (ground to floor top,
  // wall to front edge; the board crowns sit on its top). Steps, stair, posts, porch roof and the main
  // roof are left soft, so a paper on a roof sinks to the body box's top at the eave.
  // `seat` puts the back eave 0.30 m inside the pad's back edge (numbers printed by the generator).
  //   cottagePorch  1484 tris. Folk cottage, walls 7.2 x 4.4; 8.1 x 7.1 x 5.3 m overall. Full-width
  //                 covered porch 7.2 wide x 1.77 deep, floor 0.50 m. Front 0.64 m inside the pad.
  //   ranchDeck     1098 tris. Ranch, walls 8.8 x 4.8; 9.5 x 7.4 x 4.6 m overall. Open deck 3.2 wide x
  //                 1.87 deep, floor 0.40 m, no railing. Front 0.27 m inside the pad.
  //   cabinLanding  1266 tris. Front-gable cabin on piers, walls 5.4 x 5.0; 6.0 x 7.1 x 5.4 m overall.
  //                 Landing 2.4 wide x 1.47 deep, floor 0.72 m, open stair down +X. Front 0.63 m inside.
  cottagePorch: {
    url: 'assets/models/cottage-porch.glb',
    collision: {
      shape: 'box', size: [8.14, 5.34, 7.06],
      boxes: [
        { c: [0, 1.55, 0], s: [7.26, 3.1, 4.46] },         // body
        { c: [0, 0.25, -3.115], s: [7.2, 0.5, 1.77] },     // porch floor
      ],
    },
    seat: 1.2,
    palette: COTTAGE_PAINT,
    tags: ['routeHouse'],
    porch: 1,
  },
  ranchDeck: {
    url: 'assets/models/ranch-deck.glb',
    collision: {
      shape: 'box', size: [9.54, 4.6, 7.43],
      boxes: [
        { c: [0, 1.425, 0], s: [8.86, 2.85, 4.86] },       // body
        { c: [1.2, 0.2, -3.365], s: [3.2, 0.4, 1.87] },    // deck floor
      ],
    },
    seat: 0.85,
    palette: RANCH_PAINT,
    tags: ['routeHouse'],
    porch: 1,
  },
  cabinLanding: {
    url: 'assets/models/cabin-landing.glb',
    collision: {
      shape: 'box', size: [6.0, 5.42, 7.07],
      boxes: [
        { c: [0, 1.51, 0], s: [5.46, 3.02, 5.06] },        // body (on piers, but solid to the ground)
        { c: [-1.0, 0.36, -3.265], s: [2.4, 0.72, 1.47] }, // landing floor
      ],
    },
    seat: 0.63,
    palette: CABIN_PAINT,
    tags: ['routeHouse'],
    porch: 1,
  },

  // ASSET-73 — the COUNTRY SCHOOL, 1141 tris, 7 materials, one 512x512 atlas (the SCHOOL plaque + the
  // flag). White lapped clapboard, six-over-six windows with burgundy curtains, an entry vestibule
  // with red doors, a bell cupola, a flagpole. Main block 9.6 x 4.8; 10.2 x 7.0 x 7.8 m overall (to
  // the finial). Built by assets/models/src/school.py.
  // Two boxes, because the vestibule stands 1.2 m proud on the road side and one box round the main
  // block would let the truck into it. Walls to the eaves; the steps and the flagpole are left out.
  //   seat 0.95: the back eave 0.30 m off the pad's back edge, the steps 0.72 m inside its road edge.
  school: {
    url: 'assets/models/school.glb',
    collision: {
      shape: 'box', size: [9.66, 3.54, 6.07],
      boxes: [
        { c: [0, 1.77, 0], s: [9.66, 3.54, 4.86] },        // main block
        { c: [0, 1.64, -3.02], s: [2.46, 3.27, 1.23] },    // entry vestibule
      ],
    },
    seat: 0.95,
  },

  // ASSET-31 — ROAD FURNITURE: seven Californian roadside signs on a timber 4x4.
  // 52 tris each, three materials (SignPost / SignBack / SignFace), one 512x512 baked face
  // per sign. Built by ONE generator, assets/models/src/road-signs.py — the steel-drum
  // packaging: a variant is a .glb of its own, so a spawner brings in one sign, not a set.
  //
  // THE PLACEMENT RULE, AND IT IS THE WHOLE RISK OF THIS ASSET (ASSET-31's own warning):
  // A SIGN THAT LIES IS WORSE THAN NO SIGN. A curve warning on a straight, or a left-curve
  // sign on a right bend, teaches the player that their instruments are untrustworthy. The
  // road system already knows the truth — the router prices curvature as k^2 and the
  // centerline carries real min-radius and honest 1-D EMA grade — so these must be DERIVED
  // FROM THE ROUTED CENTERLINE, never scattered. signCurves reads minR on the run ahead;
  // signGrade reads the grade profile; signTee / signCross read the node degree ahead;
  // signStop belongs at a junction the player must actually stop at. signRockslide is in the
  // kit but unplaced (DEC-512: no slides in the game yet; DEC-507 stands it on the camp leg);
  // signIcy has no truth behind it (no ice) and stays unplaced.
  //
  // NO POOL TAG. 'roadSign' would be a pool of things scattered at random, which is exactly
  // the mistake above. Placement is src/road-signs.js (FEAT-72), a road-geometry query, not a scatter.
  //
  // Collision is the POST ONLY and it is knockable — the blank is 12 mm of sheet 1.6 m up,
  // and clipping it should cost a mirror, not stop a truck.
  // FEAT-72 (DEC-501): placed by src/road-signs.js; knocked as a 13 kg body (a 4x4 timber post ~10 kg + the
  // aluminum blank ~3 kg, the work signs' mass in demolition.js), standing again when its area re-streams (DEC-473).
  signGrade: { url: 'assets/models/sign-grade.glb', collision: SIGN_POST_BOX, knockable: SIGN_KNOCK },
  signCurves: { url: 'assets/models/sign-curves.glb', collision: SIGN_POST_BOX, knockable: SIGN_KNOCK },
  signRockslide: { url: 'assets/models/sign-rockslide.glb', collision: SIGN_POST_BOX, knockable: SIGN_KNOCK },
  signTee: { url: 'assets/models/sign-tee.glb', collision: SIGN_POST_BOX, knockable: SIGN_KNOCK },
  signCross: { url: 'assets/models/sign-cross.glb', collision: SIGN_POST_BOX, knockable: SIGN_KNOCK },
  signStop: { url: 'assets/models/sign-stop.glb', collision: SIGN_POST_BOX, knockable: SIGN_KNOCK },
  signIcy: { url: 'assets/models/sign-icy.glb', collision: SIGN_POST_BOX, knockable: SIGN_KNOCK },
  // DEC-512: the hairpin (mirrored at placement like the winding road) and the advisory double signs, one file per
  // hand because the plaque carries words. The double sign carries a second blank: ~4 kg more aluminum.
  signHairpin: { url: 'assets/models/sign-hairpin.glb', collision: SIGN_POST_BOX, knockable: SIGN_KNOCK },
  signAdv10L: { url: 'assets/models/sign-adv-10-l.glb', collision: SIGN_DOUBLE_BOX, knockable: SIGN_DOUBLE_KNOCK },
  signAdv10R: { url: 'assets/models/sign-adv-10-r.glb', collision: SIGN_DOUBLE_BOX, knockable: SIGN_DOUBLE_KNOCK },
  signAdv20L: { url: 'assets/models/sign-adv-20-l.glb', collision: SIGN_DOUBLE_BOX, knockable: SIGN_DOUBLE_KNOCK },
  signAdv20R: { url: 'assets/models/sign-adv-20-r.glb', collision: SIGN_DOUBLE_BOX, knockable: SIGN_DOUBLE_KNOCK },
  signAdv30L: { url: 'assets/models/sign-adv-30-l.glb', collision: SIGN_DOUBLE_BOX, knockable: SIGN_DOUBLE_KNOCK },
  signAdv30R: { url: 'assets/models/sign-adv-30-r.glb', collision: SIGN_DOUBLE_BOX, knockable: SIGN_DOUBLE_KNOCK },
  signAdv40L: { url: 'assets/models/sign-adv-40-l.glb', collision: SIGN_DOUBLE_BOX, knockable: SIGN_DOUBLE_KNOCK },
  signAdv40R: { url: 'assets/models/sign-adv-40-r.glb', collision: SIGN_DOUBLE_BOX, knockable: SIGN_DOUBLE_KNOCK },
  signAdv50L: { url: 'assets/models/sign-adv-50-l.glb', collision: SIGN_DOUBLE_BOX, knockable: SIGN_DOUBLE_KNOCK },
  signAdv50R: { url: 'assets/models/sign-adv-50-r.glb', collision: SIGN_DOUBLE_BOX, knockable: SIGN_DOUBLE_KNOCK },
  signAdv60L: { url: 'assets/models/sign-adv-60-l.glb', collision: SIGN_DOUBLE_BOX, knockable: SIGN_DOUBLE_KNOCK },
  signAdv60R: { url: 'assets/models/sign-adv-60-r.glb', collision: SIGN_DOUBLE_BOX, knockable: SIGN_DOUBLE_KNOCK },

  // DEC-430 — the WORK-ZONE SIGNS, the work site's demolition line (data/offers.js oldSignLine): "Demolition signs
  // should be from a different sign pool … visually distinct from road signs" (owner, 2026-11-18). Same generator,
  // same 4x4 and 36 in blank as the seven above, in the barricade's orange: a worker, an arrow, a bare blank, and a
  // striped rail board. They stand ONLY as demolition targets (src/demolition.js TARGET_TYPES, 13 kg like the road
  // signs they replace): NO TAG, so no pool and no road-furniture pass may draw them, and no demolition line may draw
  // a road sign (test/demolition-site.mjs holds both).
  workSignWorker: { url: 'assets/models/work-sign-worker.glb', collision: SIGN_POST_BOX },
  workSignArrow: { url: 'assets/models/work-sign-arrow.glb', collision: SIGN_POST_BOX },
  workSignBlank: { url: 'assets/models/work-sign-blank.glb', collision: SIGN_POST_BOX },
  workBoardStripes: { url: 'assets/models/work-board-stripes.glb', collision: SIGN_POST_BOX },

  // ASSET-77 — the TURN-BACK SIGNS, the camp's demolition line (FEAT-65, data/offers.js reqSigns): a
  // hand-sawn 0.9 x 0.6 m ply board screwed to two 2x2 stakes at a lean, 1.30 m tall, the owner's
  // words painted on. 360 tris, 4 materials, the face one baked image. One generator,
  // assets/models/src/turn-back-sign.py, the steel-drum packaging: a wording is a .glb of its own
  // (a palette can recolor, never re-letter). They stand only as demolition targets: within
  // DEMOLITION_PARAMS.onM each becomes a debris body hulled from the whole .glb (src/demolition.js
  // TARGET_TYPES), so the box below is the whole sign, used for spacing on the shoulder.
  turnBackSign: { url: 'assets/models/turn-back-sign.glb', collision: TURN_BACK_BOX },
  turnBackSignKeepOut: { url: 'assets/models/turn-back-sign-keep-out.glb', collision: TURN_BACK_BOX },
  turnBackSignBeware: { url: 'assets/models/turn-back-sign-beware.glb', collision: TURN_BACK_BOX },
  turnBackSignNoEntry: { url: 'assets/models/turn-back-sign-no-entry.glb', collision: TURN_BACK_BOX },

  // ASSET-22 — ROAD FURNITURE: the rural mailbox, ELEVEN flavors. 132–248 tris each (budget
  // 250, hard — this is the most-repeated object in the game), 2–6 flat materials, NO TEXTURES.
  // One generator, assets/models/src/mailbox.py, the steel-drum packaging: a flavor is a .glb
  // of its own, so a spawner brings in one mailbox, not a set.
  //
  // WHY ELEVEN AND NOT ONE. A single mailbox repeated down a road reads as a metronome. The kit
  // spends its variety on SILHOUETTE — a bank of three, a masonry pillar, a barn, a chicken and a
  // derelict do not look like the same object at 40 m — and then on the recolor pools below,
  // which are free. SIX OF THE ELEVEN REUSE THE SAME BOX unchanged and vary only what it is
  // mounted on; only the barn and the cast one replace the box itself. The ticket's 512x256 albedo (rust at the seams, timber grain, a faint house number)
  // was DROPPED: three of those four are wear, which ART-STYLE rule 1 names as the
  // anti-pattern and gas-pump already had stripped, and the fourth is sub-pixel lettering with
  // no addressing system behind it to carry information into. Five files also cannot share one
  // image (three.js does not dedupe across .glb loads), so a texture here costs five bakes.
  //
  // THE FLAG IS AN ADDRESSABLE CHILD NODE named `Flag`, parented to the body, origin ON its
  // pivot. Down is a transform, not a second model:   flag.rotation.x = +1.35   (~77 deg,
  // blade swings rearward to +Z). The axis is node-local X and the sign is derived, not
  // eyeballed — mailbox.py's header has the working. mailboxLeaning has NO Flag node on
  // purpose (its flag is snapped off): CHECK FOR THE NODE, do not assume it.
  //
  // POOL 'mailbox' (FEAT-275, owner 2026-11-17: "add the mailboxes to Larry's pool"; DEC-429). Consumed ONLY by
  // src/poi.js (mailboxKey / _residenceMailbox): one per residence that is not an RV (`rv` below), out on the
  // road shoulder at one end of its pad, door to the road. No lone roadside ones (FEAT-280, withdrawn by the
  // owner in DEC-429: "remove the random clutter boxes"). NOT 'lawnFurniture': the yard scatter must not draw
  // eleven of them. Knockable (DEC-394): a mailbox is a box on a post, so it breaks away and tumbles with the
  // mass below (box ~2 kg + a 4x4 post ~6 kg; the pillar is masonry, the planter holds soil); crushN is the post.
  // CHECK FOR the Flag node: mailboxLeaning has none.
  //
  // Reachable meanwhile via spawnModel('mailboxClassic') etc.
  //
  // CURATED RECOLOR POOL on MailBox (owner ruling 2026-08-21, gnome precedent). Five real
  // mailbox colors, LINEAR RGB, index 0 = the authored galvanized gray. Post, flag, hardware,
  // stone and cap are all FIXED. Seven flavors share it; the pillar, chicken and cast one have
  // shorter pools of their own, and the barn is never recolored (owner, 2026-10-01).
  mailboxClassic: {
    url: 'assets/models/mailbox-classic.glb',
    tags: ['mailbox'], knockable: { massKg: 8, crushN: 1500 },
    // 132 tris. 0.223 wide (the flag is the widest part) x 1.235 tall (flag tip; the BOX top
    // is at the ticket's 1.15) x 0.478 deep. Knockable set dressing, not a wall.
    collision: { shape: 'box', size: [0.223, 1.235, 0.478] },
    palette: { MailBox: MAILBOX_PAINT },
  },
  mailboxTube: {
    url: 'assets/models/mailbox-tube.glb',
    tags: ['mailbox'], knockable: { massKg: 8, crushN: 1500 },
    // 212 tris. Same box on a steel pipe post, with a newspaper tube slung under it — the
    // paper-route drop point that reads as one from the road, and the thing news-roll.glb
    // actually goes in. The tube is deliberately oversize (0.145 bore vs a real 0.115) and
    // wears MailBox rather than the dark hardware colour: at true size in dark it rendered as
    // a flat bar on a dark post and vanished. Its bore is dark so the mouth reads as a hole.
    collision: { shape: 'box', size: [0.223, 1.235, 0.478] },
    palette: { MailBox: MAILBOX_PAINT },
  },
  mailboxLeaning: {
    url: 'assets/models/mailbox-leaning.glb',
    tags: ['mailbox'], knockable: { massKg: 7, crushN: 1500 },
    // 148 tris. The derelict: post canted on two axes and sitting 54 mm low, box dented and
    // crooked, door hanging open past horizontal over a real recessed cavity, flag snapped to
    // a bracket stub. NO `Flag` NODE.
    //
    // COLLISION IS THE BODY ONLY, 0.48 deep — NOT the 0.586 the bounding box reports. The
    // extra 106 mm is the door dangling in mid-air; boxing it would put an invisible wall out
    // over the road for a 12 mm sheet of steel you should be able to clip.
    collision: { shape: 'box', size: [0.285, 1.085, 0.480] },
    palette: { MailBox: MAILBOX_PAINT },
  },
  mailboxCluster: {
    url: 'assets/models/mailbox-cluster.glb',
    tags: ['mailbox'], knockable: { massKg: 18, crushN: 1500 },
    // 204 tris. Three small boxes on a shared rail between two posts — the shared-driveway
    // bank, and the multi-customer drop point ASSET-22's 2026-09-30 note anticipates ("a
    // cluster of mailboxes can serve several customers at one stop"). The one WIDE silhouette
    // in the kit, which is what breaks the rhythm of a road of single posts.
    //
    // Its three boxes use a RECESSED door (a rim ring stepping back to an inset cap) rather
    // than the proud slab the single-box flavors carry: three proud doors do not fit in 250
    // tris, and at a bank's viewing distance the rim shadow reads better than the slab edge.
    // One flag up, one snapped to a stub, one bare — the `Flag` node is the up one.
    collision: { shape: 'box', size: [0.840, 1.197, 0.400] },
    palette: { MailBox: MAILBOX_PAINT },
  },
  mailboxBucket: {
    url: 'assets/models/mailbox-bucket.glb',
    tags: ['mailbox'], knockable: { massKg: 9, crushN: 1500 },
    // 192 tris. Post set in a 5-gallon pail of concrete — the renter's fix, and
    // the cheapest thing in the kit to read as "nobody owns this place".
    collision: { shape: 'box', size: [0.268, 1.235, 0.478] },
    palette: { MailBox: MAILBOX_PAINT },
  },
  mailboxPlanter: {
    url: 'assets/models/mailbox-planter.glb',
    tags: ['mailbox'], knockable: { massKg: 40, crushN: 1500 },
    // 236 tris. Galvanized wash tub of flowers at the foot, a flat-capped post
    // that runs past the box (the pyramid finial read as a spike — removed
    // 2026-10-01). THE COUNTERWEIGHT TO THE
    // DERELICT: place these where a road should read as cared for.
    //
    // Its post runs straight THROUGH the box — both are closed solids, so the
    // overlap is invisible and it reads as a post standing behind the box, the
    // way the reference does.
    //
    // COLLISION IS THE TUB, 0.554 square — this is the one flavor whose
    // footprint is wider than its box, and a mailbox-sized collider would let
    // you drive through the planter.
    collision: { shape: 'box', size: [0.554, 1.235, 0.554] },
    palette: { MailBox: MAILBOX_PAINT },
  },
  mailboxBarn: {
    url: 'assets/models/mailbox-barn.glb',
    tags: ['mailbox'], knockable: { massKg: 12, crushN: 1500 },
    // 192 tris. A barn, cut down to the three cues that survive fog: a gable, a
    // dark roof overhanging on all four sides, and white trim on red. The
    // X-braced barn door IS the mailbox door — the gable end is the -Z face,
    // which is the opening, and that coincidence is why the silhouette works.
    //
    // NEVER RECOLORED (owner, 2026-10-01): barn red is the only barn, so it
    // declares no palette at all.
    //
    // Walls raised 2026-10-01 (ridge 1.22 m). The flag now rides outboard of
    // the eave on a hardware standoff, so this one has a MailHardware draw call.
    collision: { shape: 'box', size: [0.303, 1.222, 0.486] },
  },
  mailboxLimb: {
    url: 'assets/models/mailbox-limb.glb',
    tags: ['mailbox'], knockable: { massKg: 10, crushN: 1500 },
    // 188 tris. A tree limb for the post, standard box on top — the owner's
    // call: reuse the box, change what it stands on. The limb WANDERS in x and
    // y as it rises and carries a lopped branch stub; a straight tapered
    // hexagon reads as a turned post, not as something cut out of the woodlot.
    collision: { shape: 'box', size: [0.257, 1.235, 0.478] },
    palette: { MailBox: MAILBOX_PAINT },
  },
  mailboxChicken: {
    url: 'assets/models/mailbox-chicken.glb',
    tags: ['mailbox'], knockable: { massKg: 10, crushN: 1500 },
    // 244 tris, the tightest fit in the kit. Jigsawn chicken cut-outs bolted to
    // a standard box — which is how the real ones are made, so flat plates thin
    // in X are both the cheap way and the honest way.
    //
    // THE WHOLE BIRD RECOLORS WITH THE BOX: neck and tail share ChickenBody,
    // so a palette swap paints the chicken too. WHITE OR BLACK ONLY (owner,
    // 2026-10-01) — its own material and pool, authored cream. Comb and wattle reuse
    // MailFlag; beak and legs share ChickenBeak, so the one material the bird
    // added earns its draw call twice.
    //
    // 1.41 m tall — the tallest thing in the kit after the cast one. Its
    // collision is the box footprint; the bird is cut-outs you should be able
    // to clip.
    collision: { shape: 'box', size: [0.223, 1.410, 0.596] },
    palette: { ChickenBody: CHICKEN_PAINT },
  },
  mailboxFancy: {
    url: 'assets/models/mailbox-fancy.glb',
    tags: ['mailbox'], knockable: { massKg: 14, crushN: 1500 },
    // 248 tris, THREE MATERIALS (white casting, dark knob, flag). Rebuilt
    // 2026-10-01 from the owner's reference photo: a chunky paneled box
    // CANTILEVERED FORWARD (-Z, toward the road) off a square post on a wide
    // base sleeve, scroll bracket under it, name plaque on the lid, capped post
    // and ball above. Recolors on FancyWhite/FANCY_PAINT — white, black or
    // pewter only (owner, 2026-10-01).
    //
    // COLLISION IS THE POST AND SLEEVE ONLY. Boxes here are centered on the
    // origin with no offset, and the cantilevered box runs 0.47 m forward of
    // it - a box big enough to cover that would be solid air behind the post.
    // The mail box itself is clippable, like the chicken's cut-outs.
    collision: { shape: 'box', size: [0.188, 1.507, 0.188] },
    palette: { FancyWhite: FANCY_PAINT },
  },
  mailboxPillar: {
    url: 'assets/models/mailbox-pillar.glb',
    tags: ['mailbox'], knockable: { massKg: 150, crushN: 1500 },
    // 180 tris. Box on a dry-stacked stone pillar under a cast cap. The only wide dark base in
    // the kit, so it is the only flavor that reads as a PROPERTY rather than as road
    // furniture — use it where a driveway means money, not on a logging spur.
    //
    // A WALL, NOT KNOCKABLE: 0.53 x 0.50 of masonry is the one thing in this kit you should
    // not be able to drive through.
    //
    // PillarBox/PILLAR_PAINT, never the galvanized grey: gray box on gray stone
    // read as one monotone lump (owner, 2026-10-01).
    collision: { shape: 'box', size: [0.528, 1.273, 0.497] },
    palette: { PillarBox: PILLAR_PAINT },
  },

  // ---- 2026-10-10 promotion: the overnight review batch (36 models, 12 generators in src/). Measured off the
  // GLBs; cargo boxes are the LOAD without its straps (every strap runs out to the bed tie-downs at x = ±0.70,
  // so a strapped model's own bbox is 1.4 m wide). Untagged unless a live pool is its role: lawn furniture
  // goes to FEAT-71's pool; camp gear waits for FEAT-66, yard dressing for FEAT-91/74, bed cargo is listed
  // by data/freight.js (FEAT-96/97) and loose haul by FEAT-88 — never re-tag to make one appear.

  // ASSET-07 — potted plant, 324 tris. Thirteen geometry leaves on stems out of an 8-sided pot (no alpha cards,
  // ART-STYLE rule 7). The box is the POT; the leaves clip.
  // FEAT-251: 14 kg — a ~4 kg terracotta pot and ~0.015 m³ of moist potting mix (~600 kg/m³, 9 kg) under the plant.
  // Uniform density over the hull puts its center of mass at the hull's middle, above the real one (low in the pot).
  pottedPlant: { url: 'assets/models/potted-plant.glb', collision: { shape: 'box', size: [0.32, 0.69, 0.32] }, tags: ['lawnFurniture'],
    knockable: { massKg: 14 } },
  // ASSET-08 — brick fire ring, 644 tris, 1.26 m across at 1.2x (ASSET-76, owner: "20% bigger"), footing 3.6 cm
  // below grade. One log pokes 16 cm past the ring; the box is the ring, the log is clippable.
  // FEAT-251 (owner, 2026-11-17): the ONE lawn item the truck truly collides with — never knockable.
  firePit: { url: 'assets/models/fire-pit.glb', collision: { shape: 'box', size: [1.26, 0.40, 1.26] }, tags: ['lawnFurniture'],
    yardMax: 1 },   // FEAT-290 (owner, 2026-11-18): a house has one fire pit
  // ASSET-12 — lumber yard kit, sawmill dressing (FEAT-91; pools FEAT-74). One generator, src/lumber.py, shared
  // with ASSET-38. Boards are modeled, ends in LumberEnd. Offcut pile was settled by a rigid-body sim and baked.
  lumberStack: { url: 'assets/models/lumber-stack.glb', collision: { shape: 'box', size: [1.30, 0.68, 4.05] } },   // 792 tris, 60 boards in two stickered units, no straps (a loose yard stack); no recolor hook
  timberRack: { url: 'assets/models/timber-rack.glb', collision: { shape: 'box', size: [5.19, 2.50, 1.50] } },   // 552 tris, orange three-post cantilever rack, timbers across the arms; no recolor hook
  offcutPile: { url: 'assets/models/offcut-pile.glb', collision: { shape: 'box', size: [2.50, 0.42, 2.99] } },   // 480 tris, 40 settled pieces; no recolor hook
  // ASSET-23 / ASSET-06 / ASSET-25 / ASSET-26 — camp gear: renders at the campsite under FEAT-66's slots
  // (src/camp-gear.js) when the item is PACKED, not placed from here. No camp gear spawns a body: the
  // truck is held while camped.
  tent: { url: 'assets/models/tent.glb', collision: { shape: 'box', size: [1.4, 1.1, 2.2] } },   // 200 tris, ridge tent, door -Z; the fly is double-sided so the open door shows the inside. 2.44 x 3.18 m with the guys
  awning: { url: 'assets/models/awning.glb', collision: { shape: 'none', size: [3.04, 2.50, 2.54] } },   // 240 tris, striped canopy on four poles, open front -Z (ASSET-06, moved to camp gear by R-19); no recolor hook
  // The camp bed slot (FEAT-66): the item thumbnails' own models, exported lying flat from
  // assets/models/src/items.py (export_glb), length along Z, head end at +Z (the back of the tent). They all
  // share that frame, so src/camp-gear.js stacks them by draping each layer over the ones under it (FEAT-171);
  // the bedding's slabs are gridded so they can bend.
  bedroll: { url: 'assets/models/bedroll.glb', collision: { shape: 'none', size: [0.88, 0.16, 2.04] } },   // 8308 tris, ASSET-78: unrolled on its canvas, head folded back with a pillow on it, foot still curled, straps loose
  sleepingBag: { url: 'assets/models/sleeping-bag.glb', collision: { shape: 'none', size: [0.86, 0.22, 1.92] } },   // 9037 tris, flannel corner turned back on the opened half of the head, a pillow beside it
  airMattress: { url: 'assets/models/air-mattress.glb', collision: { shape: 'none', size: [0.78, 0.19, 1.88] } },   // 4670 tris, flocked quilted top
  sleepingPad: { url: 'assets/models/sleeping-pad.glb', collision: { shape: 'none', size: [0.51, 0.08, 1.83] } },   // 8878 tris, baffled, valve at the foot
  deluxeSleepingPad: { url: 'assets/models/deluxe-sleeping-pad.glb', collision: { shape: 'none', size: [0.64, 0.14, 1.93] } },   // 6798 tris, raised pillow end
  // ASSET-79 / ASSET-81: the blanket layer. Its ORIGIN IS THE BED'S CENTER at its own underside; it lies FLAT
  // across the foot (−Z), and the drape hangs it over the bedding's edges (FEAT-171).
  blanket: { url: 'assets/models/blanket.glb', collision: { shape: 'none', size: [1.06, 0.03, 0.80] } },   // 5324 tris, buffalo check folded in thirds
  quilt: { url: 'assets/models/quilt.glb', collision: { shape: 'none', size: [1.10, 0.04, 0.80] } },   // 2012 tris, patchwork in five colors, each patch puffed between its seams
  cookingKit: { url: 'assets/models/cooking-kit.glb', collision: { shape: 'box', size: [1.24, 1.08, 0.82] } },   // 388 tris, two iron A-frames, crossbar, chain, Dutch oven; no recolor hook
  shadeTarp: { url: 'assets/models/shade-tarp.glb', collision: { shape: 'none', size: [3.73, 2.01, 3.53] } },   // 224 tris, 3 x 2.4 m fabric with a loose skirt on leaning poles and guy lines — drive-through; no recolor hook
  // ASSET-38 — lumber bundle (freight) and the three loose boards it was split into for haul (FEAT-88: single
  // boards as physics bodies). THE BOARDS' ORIGIN IS THE BBOX CENTER, not base-seated — rigid bodies.
  lumberBundle: { url: 'assets/models/lumber-bundle.glb', collision: { shape: 'hull-from-mesh', size: [0.56, 0.38, 1.78] } },   // 678 tris, 54 boards (1.73 m) under three bands, 1.78 m overall with the ragged ends — fits the 1.835 m bed with the tailgate shut; no recolor hook
  board2x4: { url: 'assets/models/board-2x4.glb', collision: { shape: 'hull-from-mesh', size: [0.09, 0.04, 1.80] } },   // 12 tris, 1.8 m; no recolor hook
  board2x6: { url: 'assets/models/board-2x6.glb', collision: { shape: 'hull-from-mesh', size: [0.14, 0.04, 1.80] } },   // 12 tris; no recolor hook
  board2x8: { url: 'assets/models/board-2x8.glb', collision: { shape: 'hull-from-mesh', size: [0.18, 0.04, 1.80] } },   // 12 tris; no recolor hook
  // Bed cargo, ASSET-39..64 — freight (FEAT-96) and fragile (FEAT-97). Loads ride long-axis down -Z so the straps
  // cross the bed. The ticket budgets (200–400) were overruled by the owner 2026-10-09: ≈1000-tri floor, model the
  // actual pieces, straps double-sided over the load's hull. debris.js hulls the mesh, straps included.
  pelicanCase: { url: 'assets/models/pelican-case.glb', collision: { shape: 'hull-from-mesh', size: [1.09, 0.61, 0.51] } },   // ASSET-39, 380 tris, black ribbed rolling case, no straps; recolor hook CaseShell
  glassPanes: { url: 'assets/models/glass-panes.glb', collision: { shape: 'hull-from-mesh', size: [1.02, 1.14, 1.40] } },   // ASSET-40, 284 tris, ten panes leaning on an A-frame, the 1.4 m ridge DOWN the bed and 1.02 m across so it sits between the wheelhouses (owner 2026-10-10); no recolor hook
  ornateVase: { url: 'assets/models/ornate-vase.glb', collision: { shape: 'hull-from-mesh', size: [0.50, 0.77, 0.50] } },   // ASSET-41, 400 tris; recolor hook VaseGlaze
  uprightPiano: { url: 'assets/models/upright-piano.glb', collision: { shape: 'hull-from-mesh', size: [0.62, 1.28, 1.54] } },   // ASSET-42, 482 tris, fallboard open, keyboard to the side; no recolor hook
  sculptureA: { url: 'assets/models/sculpture-a.glb', collision: { shape: 'hull-from-mesh', size: [0.80, 1.08, 0.80] } },   // ASSET-43, 166 tris, bronze abstract on a plinth; no recolor hook
  sculptureB: { url: 'assets/models/sculpture-b.glb', collision: { shape: 'hull-from-mesh', size: [0.80, 1.54, 0.80] } },   // ASSET-43, 678 tris, marble figure, face carved into the head's own rings; no recolor hook
  framedArtwork: { url: 'assets/models/framed-artwork.glb', collision: { shape: 'hull-from-mesh', size: [0.90, 0.15, 1.20] } },   // ASSET-44, 262 tris, crated, lying face up; no recolor hook
  xrayMachine: { url: 'assets/models/xray-machine.glb', collision: { shape: 'hull-from-mesh', size: [0.89, 1.74, 2.36] } },   // ASSET-45, 440 tris, lengthwise; no recolor hook
  softDrinkPallet: { url: 'assets/models/soft-drink-pallet.glb', collision: { shape: 'hull-from-mesh', size: [1.00, 0.65, 1.20] } },   // ASSET-46, 1706 tris, one brand, kraft trays, slip sheet on top; recolor hook SodaCan
  concretePallet: { url: 'assets/models/concrete-pallet.glb', collision: { shape: 'hull-from-mesh', size: [1.00, 0.47, 1.20] } },   // ASSET-47, 2384 tris, 18 bags six a layer; recolor hook ConcreteBag
  pottingSoilPallet: { url: 'assets/models/potting-soil-pallet.glb', collision: { shape: 'hull-from-mesh', size: [1.00, 0.53, 1.20] } },   // ASSET-47, 1952 tris, yellow bags with a green end third; recolor hook SoilBag
  drumStack: { url: 'assets/models/drum-stack.glb', collision: { shape: 'hull-from-mesh', size: [1.06, 0.85, 1.66] } },   // ASSET-48, 1352 tris, four of ASSET-30's closed drums ZIGZAGGED down the bed, no pallet (owner 2026-10-11: 2 x 2 was 1.18 m across the 1.09 m arch gap) — ±0.24 m alternating at a 0.36 m pitch, one strap each; recolor hook DrumPaint
  // Longer than the bed, so they ride ANGLED (owner 2026-10-10): front edge at the headboard, underside on the
  // tailgate's top edge, the rest hanging past the gate. The mesh's forward-most point is the headboard contact and
  // its lowest point (the strap anchors) is the floor, so main.js's bbox placement lands the overhang by itself.
  railwayTies: { url: 'assets/models/railway-ties.glb', collision: { shape: 'hull-from-mesh', size: [0.75, 0.94, 2.70] } },   // ASSET-52, 72 tris, five ties 3 + 2 tilted 13.3° from the floor at the headboard onto the gate; no recolor hook
  expeditionLoad: { url: 'assets/models/expedition-load.glb', collision: { shape: 'hull-from-mesh', size: [1.40, 0.69, 1.79] }, floorSeated: true },   // ASSET-94 (DEC-532), 3138 tris, the boss run's load: a tarp over the front half, crates at the tailgate; built AROUND the wheelhouses to the bed's own numbers, so `floorSeated` keeps the loader from lifting it onto them; no recolor hook
  plywoodSheets: { url: 'assets/models/plywood-sheets.glb', collision: { shape: 'hull-from-mesh', size: [1.24, 0.60, 2.46] }, floorSeated: true },   // ASSET-54, 156 tris, twelve sheets tilted 8.7° on the wheelhouse front corners and the gate — the model already stands on the arches, so `floorSeated` keeps the loader from lifting it onto them again; no recolor hook
  cinderBlockPallet: { url: 'assets/models/cinder-block-pallet.glb', collision: { shape: 'hull-from-mesh', size: [1.00, 0.71, 1.20] } },   // ASSET-55, 778 tris, 45 blocks in three courses; no recolor hook
  producePalletTomatoes: { url: 'assets/models/produce-pallet-tomatoes.glb', collision: { shape: 'hull-from-mesh', size: [1.00, 0.72, 1.20] } },   // ASSET-56, 2880 tris, eight slatted crates on one fill, whole fruit clipped at the fill; recolor hook Produce
  producePalletSquash: { url: 'assets/models/produce-pallet-squash.glb', collision: { shape: 'hull-from-mesh', size: [1.00, 0.79, 1.20] } },   // ASSET-56, 2916 tris; recolor hook Produce
  producePalletPeppers: { url: 'assets/models/produce-pallet-peppers.glb', collision: { shape: 'hull-from-mesh', size: [1.00, 0.72, 1.20] } },   // ASSET-56, 2954 tris; recolor hook Produce
  jobBox: { url: 'assets/models/job-box.glb', collision: { shape: 'hull-from-mesh', size: [0.69, 0.66, 1.29] } },   // ASSET-57, 390 tris, green jobsite chest, its 1.2 m DOWN the bed so it sits between the wheelhouses, two straps over the lid (owner 2026-10-10); recolor hook JobBoxPaint
  diningChairs: { url: 'assets/models/dining-chairs.glb', collision: { shape: 'hull-from-mesh', size: [0.53, 0.90, 0.97] } },   // ASSET-59, 448 tris, two inverted pairs; recolor hook FurnWood
  diningTable: { url: 'assets/models/dining-table.glb', collision: { shape: 'hull-from-mesh', size: [0.90, 0.75, 1.60] } },   // ASSET-60, 534 tris, top down, its 1.6 m DOWN the bed (it is wider than the bed the other way), straps across between the legs; recolor hook FurnWood
  spareTire: { url: 'assets/models/spare-tire.glb', collision: { shape: 'hull-from-mesh', size: [0.73, 0.24, 0.73] } },   // the inventory spare's thumbnail model (assets/models/src/items.py export_glb), 2802 tris, P235/75R15 on a steel wheel LYING FLAT — its rest pose; the stranded motorist's loose bed load
  tireStack: { url: 'assets/models/tire-stack.glb', collision: { shape: 'hull-from-mesh', size: [1.00, 0.99, 1.33] } },   // ASSET-61, 2136 tris, two stacks of four on a pallet; no recolor hook
  gardenFountain: { url: 'assets/models/garden-fountain.glb', collision: { shape: 'hull-from-mesh', size: [1.04, 0.89, 1.04] } },   // ASSET-62, 570 tris, column in a nested basin; no recolor hook
  wardrobe: { url: 'assets/models/wardrobe.glb', collision: { shape: 'hull-from-mesh', size: [0.71, 2.00, 1.28] } },   // ASSET-63, 344 tris, STANDING 2 m — the high-CG load; recolor hook FurnWood
  fullLengthMirror: { url: 'assets/models/full-length-mirror.glb', collision: { shape: 'hull-from-mesh', size: [0.64, 1.70, 0.61] } },   // ASSET-64, 72 tris, leaning 7° on its kickstand, glass to the tailgate (owner 2026-10-10); no recolor hook
  // Palletized singles (FEAT-96, owner 2026-10-10): the freight list's drum, barrel and crates as ONE item on a
  // pallet under two straps, so each is a real bed load. The bare drumClosed / barrelPlastic / smallCrate /
  // largeCrate above are untouched for mixes and yard dressing. assets/models/src/freight-pallet.py.
  drumPallet: { url: 'assets/models/drum-pallet.glb', collision: { shape: 'hull-from-mesh', size: [0.80, 1.00, 0.80] } },   // 592 tris, closed drum on the small pallet; recolor hook DrumPaint
  barrelPallet: { url: 'assets/models/barrel-pallet.glb', collision: { shape: 'hull-from-mesh', size: [0.80, 1.04, 0.80] } },   // 612 tris, blue HDPE barrel on the small pallet; recolor hook BarrelBlue
  smallCratePallet: { url: 'assets/models/small-crate-pallet.glb', collision: { shape: 'hull-from-mesh', size: [0.80, 0.60, 0.80] } },   // 496 tris, one small crate on the small pallet; no recolor hook
  largeCratePallet: { url: 'assets/models/large-crate-pallet.glb', collision: { shape: 'hull-from-mesh', size: [1.00, 0.96, 1.20] } },   // 580 tris, the 0.81 m crate on the full pallet; no recolor hook
  // FEAT-143: every other inventory item as it lies on the ground once dropped (src/world-items.js; main.js
  // _groundHandle keys it by ITEMS[id].thumb ?? id). items.py export_glb, laid in its rest pose, base-seated.
  rottenFood: { url: 'assets/models/item-rotten-food.glb', collision: { shape: 'hull-from-mesh', size: [0.25, 0.27, 0.24] } },   // 486 tris (ASSET-96)
  apple: { url: 'assets/models/item-apple.glb', collision: { shape: 'hull-from-mesh', size: [0.08, 0.09, 0.08] } },   // 600 tris (ASSET-115)
  coffee: { url: 'assets/models/item-coffee.glb', collision: { shape: 'hull-from-mesh', size: [0.10, 0.15, 0.09] } },   // 346 tris
  chiliDog: { url: 'assets/models/item-chili-dog.glb', collision: { shape: 'hull-from-mesh', size: [0.21, 0.06, 0.09] } },   // 1246 tris
  emergencyGas: { url: 'assets/models/item-emergency-gas.glb', collision: { shape: 'hull-from-mesh', size: [0.38, 0.37, 0.12] } },   // 1090 tris
  tirePlugKit: { url: 'assets/models/item-tire-plug-kit.glb', collision: { shape: 'hull-from-mesh', size: [0.17, 0.03, 0.22] } },   // 3200 tris
  rubberBedMat: { url: 'assets/models/item-rubber-bed-mat.glb', collision: { shape: 'hull-from-mesh', size: [0.59, 0.17, 0.41] } },   // 1556 tris
  compressor: { url: 'assets/models/item-compressor.glb', collision: { shape: 'hull-from-mesh', size: [0.39, 0.26, 0.34] } },   // 2338 tris
  energyDrink: { url: 'assets/models/item-energy-drink.glb', collision: { shape: 'hull-from-mesh', size: [0.07, 0.17, 0.07] } },   // 664 tris
  stopLeak: { url: 'assets/models/item-stop-leak.glb', collision: { shape: 'hull-from-mesh', size: [0.07, 0.20, 0.07] } },   // 1043 tris
  zipTies: { url: 'assets/models/item-zip-ties.glb', collision: { shape: 'hull-from-mesh', size: [0.33, 0.07, 0.07] } },   // 1712 tris
  ductTape: { url: 'assets/models/item-duct-tape.glb', collision: { shape: 'hull-from-mesh', size: [0.18, 0.12, 0.05] } },   // 548 tris
  jerryCan: { url: 'assets/models/item-jerry-can.glb', collision: { shape: 'hull-from-mesh', size: [0.38, 0.61, 0.28] } },   // 1104 tris
  quickJack: { url: 'assets/models/item-quick-jack.glb', collision: { shape: 'hull-from-mesh', size: [0.97, 0.51, 0.65] } },   // 856 tris
  pack: { url: 'assets/models/item-pack.glb', collision: { shape: 'hull-from-mesh', size: [0.28, 0.40, 0.18] } },   // 802 tris
  daypack: { url: 'assets/models/item-daypack.glb', collision: { shape: 'hull-from-mesh', size: [0.29, 0.47, 0.19] } },   // 422 tris (FEAT-182)
  duffel: { url: 'assets/models/item-duffel.glb', collision: { shape: 'hull-from-mesh', size: [0.72, 0.40, 0.34] } },   // 556 tris (FEAT-182)
  rucksack: { url: 'assets/models/item-rucksack.glb', collision: { shape: 'hull-from-mesh', size: [0.36, 0.49, 0.26] } },   // 1204 tris (FEAT-182)
  framePack: { url: 'assets/models/item-frame-pack.glb', collision: { shape: 'hull-from-mesh', size: [0.44, 0.48, 0.85] } },   // 664 tris (FEAT-182), on its back
  springs: { url: 'assets/models/item-springs.glb', collision: { shape: 'hull-from-mesh', size: [0.15, 0.30, 0.15] } },   // 872 tris
  dampers: { url: 'assets/models/item-dampers.glb', collision: { shape: 'hull-from-mesh', size: [0.13, 0.06, 0.52] } },   // 1310 tris
  pads: { url: 'assets/models/item-pads.glb', collision: { shape: 'hull-from-mesh', size: [0.15, 0.02, 0.14] } },   // 704 tris
  shoes: { url: 'assets/models/item-shoes.glb', collision: { shape: 'hull-from-mesh', size: [0.22, 0.20, 0.19] } },   // 2344 tris
  arb: { url: 'assets/models/item-arb.glb', collision: { shape: 'hull-from-mesh', size: [0.88, 0.07, 0.69] } },   // 1764 tris
  diff: { url: 'assets/models/item-diff.glb', collision: { shape: 'hull-from-mesh', size: [0.18, 0.17, 0.17] } },   // 968 tris
  lift: { url: 'assets/models/item-lift.glb', collision: { shape: 'hull-from-mesh', size: [0.39, 0.16, 0.38] } },   // 1408 tris
  engine: { url: 'assets/models/item-engine.glb', collision: { shape: 'hull-from-mesh', size: [0.74, 0.77, 0.85] } },   // 4430 tris
  headlight: { url: 'assets/models/item-headlight.glb', collision: { shape: 'hull-from-mesh', size: [0.27, 0.17, 0.50] } },   // 386 tris
  // The school lunch's world model (data/items.js schoolLunch: thumb 'packedLunch'); before it, a dropped lunch was the pink cube.
  packedLunch: { url: 'assets/models/item-packed-lunch.glb', collision: { shape: 'hull-from-mesh', size: [0.23, 0.20, 0.14] } },   // 1230 tris
  tire: { url: 'assets/models/item-tire.glb', collision: { shape: 'hull-from-mesh', size: [0.73, 0.25, 0.73] } },   // 6856 tris
  wheel: { url: 'assets/models/item-wheel.glb', collision: { shape: 'hull-from-mesh', size: [0.40, 0.20, 0.40] } },   // 2574 tris
  hiLiftJack: { url: 'assets/models/item-hi-lift-jack.glb', collision: { shape: 'hull-from-mesh', size: [1.48, 0.16, 0.78] } },   // 1164 tris
  radiator: { url: 'assets/models/item-radiator.glb', collision: { shape: 'hull-from-mesh', size: [0.89, 0.07, 0.52] } },   // 1924 tris
  airFilter: { url: 'assets/models/item-air-filter.glb', collision: { shape: 'hull-from-mesh', size: [0.30, 0.05, 0.20] } },   // 240 tris

  // ---- DEC-837 — the knockable kit: "more lawn ornaments maybe some random cones and signs and barriers occasionally"
  // (owner). One generator, assets/models/src/knockables.py; sizes measured off the GLBs, no textures, every bounding box
  // centered on its origin. The yard things are tagged into the two yard pools (FEAT-71's draw); the orange ones carry no
  // tag: they are road furniture, placed from the road (src/roadside.js), never demolition targets (DEC-430 keeps the
  // work-zone SIGNS for those lines).
  // Masses are the real article's; crushN is the force at which a thin shell folds, so a tire cannot fire it off;
  // flattenN is the same idea for the frame: rigid, the sawhorse, the boards and the barrier hung the truck up at 3 m/s.

  // By the road.
  // ASSET-97 — 28 in highway cone, 704 tris: a 1.4 kg PVC body on a 1.8 kg rubber base.
  trafficCone: { url: 'assets/models/traffic-cone.glb', collision: { shape: 'hull-from-mesh', size: [0.37, 0.71, 0.37] },
    knockable: { massKg: 3.2, friction: 0.8, restitution: 0.2, crushN: 800 } },
  // ASSET-98 — 42 in delineator post, 760 tris: a 1.3 kg tube in a 6 kg recycled-rubber foot.
  delineator: { url: 'assets/models/delineator.glb', collision: { shape: 'hull-from-mesh', size: [0.38, 1.10, 0.38] },
    knockable: { massKg: 7.3, friction: 0.8, restitution: 0.2, crushN: 1200 } },
  // ASSET-99 — sawhorse barricade with a striped rail and an amber flasher, 856 tris: ~0.024 m³ of pine and the lamp.
  sawhorse: { url: 'assets/models/sawhorse.glb', collision: { shape: 'hull-from-mesh', size: [1.22, 1.24, 0.58] },
    knockable: { massKg: 14, friction: 0.6, restitution: 0.15, crushN: 3000, flattenN: 3000 } },
  // ASSET-100 — folding A-frame board, two faces off one builder: ROAD WORK (1044 tris) and EGGS (1100). Lettering is
  // geometry. ~9 kg of 9 mm ply and pine frame.
  sandwichSignWork: { url: 'assets/models/sandwich-sign-work.glb', collision: { shape: 'hull-from-mesh', size: [0.62, 1.00, 0.55] },
    knockable: { massKg: 9, friction: 0.6, restitution: 0.15, crushN: 2500, flattenN: 2500 } },
  sandwichSignEggs: { url: 'assets/models/sandwich-sign-eggs.glb', collision: { shape: 'hull-from-mesh', size: [0.62, 1.00, 0.55] }, tags: ['yardClutter'], yardYaw: 0.3, yardMax: 1,
    knockable: { massKg: 9, friction: 0.6, restitution: 0.15, crushN: 2500, flattenN: 2500 } },
  // ASSET-101 — 1.2 m water-filled plastic barrier, 828 tris. 18 kg of polyethylene; full is 95 % of its 0.27 m³, 252 kg.
  waterBarrier: { url: 'assets/models/water-barrier.glb', collision: { shape: 'hull-from-mesh', size: [1.27, 0.83, 0.49] },
    knockable: { emptyKg: 18, fullKg: 270, shell: 'box', friction: 0.5, restitution: 0.1, flattenN: 2500 } },
  // ASSET-102 — one worn 235/75R15 lying flat, no wheel, 1344 tris; `stack` makes the pile of three. On its tread it rolls.
  oldTire: { url: 'assets/models/old-tire.glb', collision: { shape: 'hull-from-mesh', size: [0.72, 0.23, 0.72] }, tags: ['yardClutter'], yardMax: 2,
    knockable: { massKg: 11, friction: 0.9, restitution: 0.45, crushN: 1500 }, stack: [{ key: 'oldTire', y: 0.2285 }, { key: 'oldTire', y: 0.457 }] },
  // ASSET-103 — small square bale with orange twine, 1272 tris; loose straws reach ~6 cm past the 0.95 x 0.36 x 0.45 m bale.
  hayBale: { url: 'assets/models/hay-bale.glb', collision: { shape: 'hull-from-mesh', size: [1.07, 0.41, 0.57] }, tags: ['yardClutter'], yardGroup: [1, 3],
    knockable: { massKg: 23, friction: 0.8, restitution: 0.05, crushN: 3000, flattenN: 3000 } },

  // In yards.
  // ASSET-104 — concrete bird bath, two bodies: the column (656 tris) and the bowl that sits on it by its own weight (636).
  birdBath: { url: 'assets/models/bird-bath-pedestal.glb', collision: { shape: 'hull-from-mesh', size: [0.34, 0.64, 0.34] }, tags: ['lawnFurniture'], yardMax: 1,
    knockable: { massKg: 26, friction: 0.7, restitution: 0.1 }, stack: [{ key: 'birdBathBowl', y: 0.64 }] },
  birdBathBowl: { url: 'assets/models/bird-bath-bowl.glb', collision: { shape: 'hull-from-mesh', size: [0.60, 0.29, 0.70] },
    knockable: { massKg: 14, friction: 0.7, restitution: 0.1 } },
  // ASSET-105 — contractor's wheelbarrow, 1040 tris, wheel to -Z. The body is the hull, so the wheel does not turn.
  wheelbarrow: { url: 'assets/models/wheelbarrow.glb', collision: { shape: 'hull-from-mesh', size: [0.70, 0.74, 1.61] }, tags: ['lawnFurniture', 'yardClutter'], yardMax: 1,
    knockable: { massKg: 17, friction: 0.5, restitution: 0.25, crushN: 3000, flattenN: 3000 },
    palette: { BarrowTray: [[0.020, 0.150, 0.055], [0.300, 0.022, 0.016], [0.025, 0.110, 0.300]] } },   // green — AUTHORED · barn red · blue
  // ASSET-106 — 31 gal galvanized can (1704 tris, a full black bag inside) and its loose lid (760). 5 kg empty, 20 kg of trash.
  trashCan: { url: 'assets/models/trash-can.glb', collision: { shape: 'hull-from-mesh', size: [0.62, 0.68, 0.53] }, tags: ['lawnFurniture'], yardMax: 1,
    knockable: { emptyKg: 5, fullKg: 25, shell: 'cylinder', friction: 0.4, restitution: 0.3, crushN: 2000 }, stack: [{ key: 'trashCanLid', y: 0.68 }] },
  trashCanLid: { url: 'assets/models/trash-can-lid.glb', collision: { shape: 'hull-from-mesh', size: [0.57, 0.13, 0.57] },
    knockable: { massKg: 1.2, friction: 0.4, restitution: 0.4, crushN: 800 } },
  // ASSET-107 — one-piece plastic patio chair, 472 tris (the silhouette is all there is), sitter faces -Z.
  plasticChair: { url: 'assets/models/plastic-chair.glb', collision: { shape: 'hull-from-mesh', size: [0.62, 0.86, 0.65] }, tags: ['lawnFurniture'], yardYaw: 0.6, yardGroup: [1, 2],
    knockable: { massKg: 2.6, friction: 0.4, restitution: 0.3, crushN: 800 },
    palette: { ChairPlastic: [[0.760, 0.760, 0.730], [0.020, 0.120, 0.050], [0.110, 0.230, 0.360]] } },   // white — AUTHORED · hunter green · faded blue
  // ASSET-108 — lawn windmill, 1384 tris: lapped tower, gallery, four lattice sails facing -Z (they do not turn).
  gardenWindmill: { url: 'assets/models/garden-windmill.glb', collision: { shape: 'hull-from-mesh', size: [0.56, 0.93, 0.40] }, tags: ['lawnFurniture'], yardYaw: 0.4, yardMax: 1,
    knockable: { massKg: 6, friction: 0.5, restitution: 0.2, crushN: 1500 } },
}

/** Every registry key carrying `tag`, in registry order — the pool a roster slot draws from. */
export function modelsTagged (tag) {
  return Object.keys(PROP_MODELS).filter(k => PROP_MODELS[k].tags?.includes(tag))
}

/** The debris.js load() spec of a `knockable` row: what its body is made of (main.js _spawnSatellite). FEAT-268: a drum or
 *  crate loads at its empty mass; each one's own load is set at spawn (poi.js knockMass). */
export function knockSpec (key) {
  const { massKg, emptyKg, friction = 0.6, restitution = 0.3, crushN, flattenN } = PROP_MODELS[key].knockable
  return { model: key, massKg: massKg ?? emptyKg, friction, restitution, crushN, flattenN }
}

/** A placed model as the bodies it is made of: itself, then its row's `stack`, each a satellite of its own above it (along
 *  `up`, the normal of the ground it stands on, when it has one: src/roadside.js). */
export function satPieces (sat) {
  const { x, y, z } = sat.up ?? { x: 0, y: 1, z: 0 }
  return [sat, ...(PROP_MODELS[sat.key].stack ?? []).map(p => ({ ...sat, key: p.key, x: sat.x + x * p.y, y: sat.y + y * p.y, z: sat.z + z * p.y }))]
}
