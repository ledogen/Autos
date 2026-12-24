// data/people.js — DEC-836: the people who stand in the world, one .glb per person and pose; FEAT-427 cuts them into parts that move.
// Built by assets/models/src/people.py from the portrait recipes; src/portraits.js figureFor(name, sex, pose) picks one, and
// spawnModel(key) loads it like any prop (src/model-service.js reads this table beside PROP_MODELS; same row fields).
//
// Model frame: origin on the ground at the middle of the feet, seated figures too; forward −Z; +X the figure's right.
// A person is SOLID and immovable for the alpha: `collision` is a fixed box and no row is `knockable` (nobody is knocked over).
// `boxes` is what is solid; `size` is only the footprint, as in prop-models.js.

/** What each pose is, and what the placement needs to know about it. `still`: never cut into moving parts (FEAT-427): the arm-up
 *  model is only the far look of a wave, and nobody leans yet. */
export const POSES = {
  stand: { collision: { shape: 'box', size: [0.55, 1.80, 0.40] } },
  /** The right hand up, flagging the truck down. */
  wave:  { still: true, collision: { shape: 'box', size: [0.55, 1.80, 0.40] } },
  /** Arms folded, left shoulder on a post, a door frame or a cab: put the upright's face at x = leanX (shoulder height 1.3 m). */
  lean:  { still: true, leanX: -0.38, collision: { shape: 'box', size: [0.70, 1.80, 0.45] } },
  /** On the ground, knees up. `seat` = the middle of the seat: a bedroll or a blanket goes under it (raise the figure by its height). */
  sit:   { seat: [0, 0, 0.56], collision: { shape: 'box', size: [0.60, 0.95, 1.30], boxes: [{ c: [0, 0.47, 0.20], s: [0.60, 0.95, 0.85] }] } },
  /** On a chair, a tailgate or a step 0.42 m high, its front edge near z = 0.20. */
  chair: { seat: [0, 0.42, 0.46], collision: { shape: 'box', size: [0.60, 1.35, 1.10], boxes: [{ c: [0, 0.67, 0.22], s: [0.60, 1.35, 0.90] }] } },
}

/** FEAT-427: what a person near the camera does with their arms (src/people-rig.js), on top of the pose they are modeled in. A
 *  dialogue card names one in `pose` (data/dialogue.js); a person whose card names none stands as modeled ('neutral').
 *  An arm: `at` = the wrist off the shoulder, m, [out, up, back]; `pole` = the way the elbow points, the same axes; `twist` =
 *  the palm turned about the forearm, rad; `chest`: `at`'s third number is off the front of the chest instead. No arm = as modeled. */
export const GESTURES = {
  neutral: {},
  hips:    { right: { at: [0.10, -0.33, -0.02], pole: [1, 0, 0.45] }, left: { at: [0.10, -0.33, -0.02], pole: [1, 0, 0.45] } },
  point:   { right: { at: [0.32, -0.03, -0.42], pole: [0.6, -1, 0] } },
  crossed: { right: { at: [-0.15, -0.20, -0.045], pole: [1, -0.9, -0.5], chest: true }, left: { at: [-0.15, -0.155, -0.075], pole: [1, -0.9, -0.5], chest: true } },
  /** Not for a card: the wave itself, by the host as the truck parks and leaves, and by somebody hailing it. */
  wave:    { right: { at: [0.24, 0.40, -0.08], pole: [1, -0.3, 0.2], twist: 1.57 } },
}

/** Which poses each face ships in: the cast by scene, every pool face standing and waving. The generator's SHIP is the same list. */
export const FIGURES = {
  mom: ['stand', 'wave'], larry: ['stand', 'lean'], katie: ['sit', 'stand'], manager: ['stand'], dell: ['stand', 'chair'],
  ...Object.fromEntries(['m', 'f'].flatMap(s => Array.from({ length: 10 }, (_, i) => [s + i, ['stand', 'wave']]))),
}

export const PEOPLE = Object.fromEntries(Object.entries(FIGURES).flatMap(([face, poses]) => poses.map(pose =>
  [`person-${face}-${pose}`, { url: `assets/models/person-${face}-${pose}.glb`, ...POSES[pose] }])))

/** Who is always at a place, by POI type: the people who speak there in person (data/dialogue.js) and whom the offer board
 *  does not name. `noWave`: does not greet the truck (he fired you). `pose: 'wave'`: hails it till it has been by. A phone call (`phone: true`) puts nobody anywhere; Katie's one scene is the picnic (camp-gear.js `guest`). */
export const AT_POI = {
  momsHouse:      [{ name: 'Mom', pose: 'wave' }],
  foodVendor:     [{ name: 'The manager', noWave: true }],
  expeditionCamp: [{ name: 'The camp foreman' }],
}

/** FEAT-424 (DEC-857): a business that has ONE person standing there, day and night: its first, who speaks for it. The others it
 *  names still post work on the board. */
export const ONE_ON_DUTY = ['autoShop', 'gasStation', 'generalStore', 'tackleShop']

/** Where the first person stands at a model whose own front says so: [x, z] in the model's frame, or the nearest free spot to
 *  it (src/people.js). A third number is a post of their own: the way they face (0 = the model's front, the road) in place of
 *  the parked cab, and the spot need not be in view of it. Any other model's people stand at the front of the pad, ahead of the parked truck. */
export const STAND_AT = {
  trailerHomeA:     [4.0, -3.2],    // out from the stoop (the door is at x 1.05), ahead of the truck in the spot
  burgerJoint:      [3.3, -3.8],    // in front of the menu board: above the card in the firing's orbit, ahead of the parked truck
  gasStation:       [2.1, 0.6, 0],   // FEAT-424: on the step between the doors and the ice chest, minding the pumps (she read as Mom, alone on the grass past the stall)
  serviceStation:   [-1.9, -2.65, 0],   // FEAT-424 (DEC-857): at the lift's controls beside your truck, back to the service screen's camera
  generalStore:     [0.9, -3.5],    // on the store's step, between the stalls and the wall
  constructionSite: [0.9, -1.4],    // on the slab, behind the doorway's low wall
  splittingYard:    [0.3, 0.75],    // off the end of the lane the drop zone lies in
  office:           [0.9, -3.1],    // under the awning, on the step
  doctorsOffice:    [1.9, -3.3],    // at the top of the ramp
  expeditionCamp:   [2.3, -1.4],    // road side of the map table
}

/** What a model has underfoot that is not in its collision: [x0, x1, z0, z1, y] in its frame. A step or a deck is stood on at
 *  its height y; without a y (a stoop, a ramp, a chair) nobody stands there. */
export const UNDERFOOT = {
  trailerHomeA:     [[0.3, 1.8, -2.65, -1.75]],
  tackleShop:       [[-2.2, -1.2, -3.6, -3.1]],
  generalStore:     [[-3.7, 4.7, -4.25, -2.8, 0.15]],
  gasStation:       [[-4.5, 4.5, 0.2, 1.2, 0.15]],
  serviceStation:   [[-1.3, -0.7, -1.4, -0.6], [-0.8, 1.5, -2.7, -2.2]],
  constructionSite: [[-4, 3.7, -2.5, 2.5, 0.15], [3.8, 4.9, -4.35, -3.2], [-1.3, -0.7, 0.8, 1.8]],
  produceStall:     [[-1.7, 2.75, -1.2, 1.2]],
  office:           [[-1.7, 1.7, -3.6, -2.54, 0.17]],
  school:           [[-0.8, 0.8, -4.3, -3.6], [3.7, 4.3, -3.8, -3.2]],
  doctorsOffice:    [[-4, 0.95, -4.2, -2.5], [0.95, 2.55, -4.2, -2.5, 0.4], [2.55, 3.4, -4.2, -2.5]],
  brokenCar:        [[1, 1.8, 0.9, 2.1]],
  burgerJoint:      [[-3.4, 1, -2.7, -1.75]],
  expeditionCamp:   [[-2.5, 1, -3.6, -2.5], [3.2, 3.9, -1.5, -0.6], [0.7, 1.4, -0.9, 0.4], [0.7, 6.5, 1.6, 3.5], [5, 6, -3, -2]],
}
