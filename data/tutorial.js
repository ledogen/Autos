import { RANGER_PARAMS } from './ranger.js'

// ── FEAT-184: the tutorial seed ─────────────────────────────────────────────────────────────
// THE SEED IS THE WHOLE WORLD (as data/scenarios.js). The owner's pick 2026-12-10 (DEC-676) from BUG-315's search of 120
// random seeds, after the set-back search (DEC-673) re-picked the POIs and moved 2557780911's places: the lowest ground
// (121 m mean), the greenest (21 %), the least hard driving (560 m over 15 %); a 12.70 km day, longest leg 3.14 km,
// steepest climb 23.8 %. Re-walked at the 4 m set-back cap (DEC-675). It replaced DEC-674's provisional 3086786342 and
// DEC-526's 2557780911, which replaced 1872706826 (DEC-402; the rounded ridges, DEC-513, moved its places so the tutorial no longer played),
// which replaced 3590618618 (DEC-351, too steep), which replaced 822480141 (FEAT-184's pick).
// It is the owner's named exception to "there is no default seed" (DEC-111, DEC-149): the first playthrough
// ever is on it, and so is the main menu's "tutorial". Every other world stays random unless the player
// types one. A world-generation change can move its places (BUG-121 moved every region once): re-pick then.
// `paved` (FEAT-423, DEC-838): the roads the tutorial's legs drive, by their two junctions, kept paved whatever the seed's draw
// (road-surface.js). test/tutorial-seed.mjs plans the legs and fails, printing the list, when a road is missing or idle here.
export const TUTORIAL = {
    seed: '3260616168',
    paved: [
        '2,-1,0|2,0,2', '1844469,-366185,-1|2,-1,0', '1,0,0|2,0,2', '1,0,0|845858,294226,-1', '0,0,1|845858,294226,-1', '0,-1,0|0,0,1',
        '-1,0,0|0,-1,0', '-1,0,0|-628631,145314,-1', '-2,0,0|-628631,145314,-1', '0,1,1|845858,294226,-1', '2,0,2|2,1,1', '-1,0,0|-418848,689866,-1',
    ],
}

// FEAT-184 (DEC-238), FEAT-424 (DEC-850, owner: "close enough that you can almost definitely pick it up from anywhere in the
// box"): where mom sets Larry's old pack down, model-local m, from her parking spot `park` (a strip along the road): beside the
// middle of its long side toward her door, on the flank of a truck parked on the very edge of what the spot accepts (camp.js
// MOMS_SLACK over the line, half its width over that). A fresh item is set down its own bounding circle past its mark (main.js
// _updateWorldItems, ~0.6 m), so it never lands on the truck. test/tutorial-seed.mjs holds the reach (world-items.js REACH_M)
// from every truck inside the box. y: dropped from this high.
const SPOT_SLACK = 0.3
export function packToss (park) {
    const out = park.halfZ + SPOT_SLACK + RANGER_PARAMS.bodyWidth / 2, a = park.dyaw ?? 0
    return { x: park.x + out * Math.sin(a), z: park.z + out * Math.cos(a), y: 1.2 }
}

// FEAT-395 part 1 (DEC-713): the tutorial's first job, Larry's pack from mom's to his. Forced (the tutorial gate locks the
// abandon; a decline re-opens the card) and no-fail (`pay` makes it noFail: it never expires), it pays by its rank on time.
// `pay` [DEFAULT] is $ by letter: D is the base, the rest the tip. It is also mom's top-up line: the morning after, she brings
// the wallet up to pay.S (main.js), and a skip starts there (withholdPaycheck), so every run opens on the same money: the
// last paycheck (economy.js startCash) + pay.S. `spec` is the board offer's fixed content (offer-board.js postTutorial);
// postTutorial adds destId (Larry's POI). Off the books: no deed, no mission count. `thresholdScale` (DEC-835): this job's own rank
// lines, a quarter looser than the table's, so a calm drive (about 1.10 of par in every recorded run) is a C.
/** FEAT-403 (DEC-802): mom tops a played run up to this at breakfast; the manager's fixed $10 paycheck (economy.js
 *  startCash) then brings every run to $20, and a skip starts on the same pocket + paycheck. */
export const TUT_TOPUP = 10

export const TUT_JOB = {
    // FEAT-403 (DEC-779 -> DEC-802: "let the mission pay out properly"): $1 base, a $1 (D) to $5 (S) tip on top, so no rank
    // reads a zero tip; all of it under TUT_TOPUP, so mom's top-up still levels every run.
    base: 1,
    pay: { D: 2, C: 3, B: 4, A: 5, S: 6 },
    spec: { family: 'delivery', thingId: 'larrysPack', phrase: "Uncle Larry's old pack", person: { first: 'Mom' }, tut: true,
        bonus: null, bonusPick: null, massKg: 1.5, stock: null, payMult: 1, deadlineSlack: 1, traits: [], tipMult: 1,
        thresholdScale: 1.25, deeds: 'none', shape: 'courier', from: null, stops: null, multiPhrase: null, destKind: 'poi',
        placeName: "Larry's", to: null, passenger: false, own: false, load: null, loose: null, atPickup: null, targets: null,
        fragile: null },
}

// FEAT-288 P4 (DEC-422: "Move the flat to be a little bit earlier in the sequence before you go into the tunnel"; DEC-426
// Q5: about 250 m into the drive home, "depending on the seed"): the flat goes off alongM meters along the GPS's line home
// from where the truck set off, rolling on the road, clear of the camping area. FEAT-424: it was a crow radius round mom's,
// measured from the area's door, and a camp on the near side of the area stood inside it (37 of the 253 spots that offer
// one): the tire blew at Katie's fire. test/tutorial-seed.mjs drives home from every spot and holds the tunnel >= 150 m on.
export const FLAT = { alongM: 250, rollMs: 3 }   // rollMs [DEFAULT]: slower than this the truck is pulling in or out, not driving
/** Does the flat go off now? `fromM` / `leftM`: the line's meters left at the set-off and now. */
export const flatDue = ({ fromM, leftM, speed, onRoad, atCamp }) =>
    fromM - leftM >= FLAT.alongM && speed >= FLAT.rollMs && onRoad && !atCamp

// FEAT-147 / FEAT-288 P6 (DEC-422: "I like the slow rotation in the opening sequence, but you should also be able to rotate
// with the right stick freely, and if you stop then it will start slowly rotating again"): the firing's orbit of the burger
// joint's ROAD face. radius m from the aim point; lift m, the aim point's height over the pad; swing rad, the start's angle
// short of square-on; rate rad/s (0.05 ≈ 2.9°/s: square-on at ~7 s, a full turn in ~2 min). The right stick or a drag with
// the RIGHT mouse button (the left one turns the card) turns it by hand; resumeS s after the last touch the slow turn picks
// up again from where the player left it, its rate eased in linearly from 0 over easeS s, so it never jerks.
export const FIRING_CAM = { radius: 16, lift: 2, swing: 0.35, rate: 0.05, resumeS: 3, easeS: 1.5 }

// DEC-821 (owner, 2026-12-22: "I'm all about phone calls to break up long tutorial drives"), DEC-835: what is said on the long
// drives, by the tutorial's stop (main.js _dayStop): [card key (data/dialogue.js TUT), atM] each, due once atM m of the leg are
// behind, and only while the road left holds the whole of it at kmh plus spareM, so it is over before the stop whatever the
// pace (DEC-804); a resume further along than that goes without it. Spaced so no drive goes 90 s in silence at the test bot's
// pace (test/tut-gate.mjs section 7). All [DEFAULT].
export const DRIVE_CALLS = {
    mom: [['tut-callrank', 600], ['tut-calldeeds', 2000]],
    larry: [['tut-abandon', 950], ['tut-details', 1900]],
    camp: [['tut-picnic', 300]],
}
export const CALL = { kmh: 90, spareM: 200 }
/** Is a drive's call due: `goneM` of the leg behind, `leftM` of road to the stop, `callS` the call's length in seconds, its `atM`. */
export const callDue = (goneM, leftM, callS, atM) => goneM >= atM && leftM >= callS * CALL.kmh / 3.6 + CALL.spareM
