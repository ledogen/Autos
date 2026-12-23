// data/people.js — DEC-836: the people who stand in the world, static figures, one .glb per person and pose.
// Built by assets/models/src/people.py from the portrait recipes; src/portraits.js figureFor(name, sex, pose) picks one, and
// spawnModel(key) loads it like any prop (src/model-service.js reads this table beside PROP_MODELS; same row fields).
//
// Model frame: origin on the ground at the middle of the feet, seated figures too; forward −Z; +X the figure's right.
// A person is SOLID and immovable for the alpha: `collision` is a fixed box and no row is `knockable` (nobody is knocked over).
// `boxes` is what is solid; `size` is only the footprint, as in prop-models.js.

/** What each pose is, and what the placement needs to know about it. */
export const POSES = {
  stand: { collision: { shape: 'box', size: [0.55, 1.80, 0.40] } },
  /** The right hand up, flagging the truck down. */
  wave:  { collision: { shape: 'box', size: [0.55, 1.80, 0.40] } },
  /** Arms folded, left shoulder on a post, a door frame or a cab: put the upright's face at x = leanX (shoulder height 1.3 m). */
  lean:  { leanX: -0.38, collision: { shape: 'box', size: [0.70, 1.80, 0.45] } },
  /** On the ground, knees up. `seat` = the middle of the seat: a bedroll or a blanket goes under it (raise the figure by its height). */
  sit:   { seat: [0, 0, 0.56], collision: { shape: 'box', size: [0.60, 0.95, 1.30], boxes: [{ c: [0, 0.47, 0.20], s: [0.60, 0.95, 0.85] }] } },
  /** On a chair, a tailgate or a step 0.42 m high, its front edge near z = 0.20. */
  chair: { seat: [0, 0.42, 0.46], collision: { shape: 'box', size: [0.60, 1.35, 1.10], boxes: [{ c: [0, 0.67, 0.22], s: [0.60, 1.35, 0.90] }] } },
}

/** Which poses each face ships in: the cast by scene, every pool face standing and waving. The generator's SHIP is the same list. */
export const FIGURES = {
  mom: ['stand', 'wave'], larry: ['stand', 'lean'], katie: ['sit', 'stand'], manager: ['stand'], dell: ['stand', 'chair'],
  ...Object.fromEntries(['m', 'f'].flatMap(s => Array.from({ length: 10 }, (_, i) => [s + i, ['stand', 'wave']]))),
}

export const PEOPLE = Object.fromEntries(Object.entries(FIGURES).flatMap(([face, poses]) => poses.map(pose =>
  [`person-${face}-${pose}`, { url: `assets/models/person-${face}-${pose}.glb`, ...POSES[pose] }])))
