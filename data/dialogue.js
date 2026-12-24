// Authored dialogue lines (FEAT-61). Data only — no logic, no imports. src/dialogue.js runs these.
//
// The player is BILLY (DEC-343). He has just been fired from the burger joint (opening.md, ratified 2026-08-05)
// and has gone to his uncle Larry, who runs the delivery service, for a source of income.
//
// `pose` (FEAT-427, optional): how the speaker stands while the card is up, a data/people.js GESTURES name, where they are there
// in person to be seen. No `pose` = as they were.
//
// `text` is TRUSTED AUTHORED MARKUP: <span class="dlg-key">…</span> colors a control glyph. Never
// put player input or a formatted number through this field — the renderer sets innerHTML.
// A line that differs by input says it once per input: <span class="kc-kb">…</span><span class="kc-pad">…</span>,
// and CSS shows the half for the device driving now (body.pad-on), switching live (FEAT-174). Never both in words.
// A pad half's driving button that a pad layout moves carries data-pad="menu" (the side menu), "throw" (the paper throw) or "brake" (the
// handbrake): main.js writes the chosen layout's button over it (DEC-431; Professor's B / RB as authored).

/** The uncle's one-time briefing, played the first time a paper route is accepted in a run. */
export const PAPER_ROUTE_INTRO = [
    {
        speaker: 'Uncle Larry',
        text: `So you're finally ready to run the paper route? Here's what ya gotta do.`,
    },
    {
        speaker: 'Uncle Larry',
        // FEAT-174: one version per input, swapped live (kc-kb / kc-pad, as keycap() does).
        text: `Drive near the customer's house and `
            + `<span class="kc-kb">hold <span class="dlg-key">F</span> to aim your throw</span>`
            + `<span class="kc-pad">aim your throw with the <span class="dlg-key">right stick</span></span>. `
            + `When you're happy with your aim, `
            + `<span class="kc-kb"><span class="dlg-key">release F</span></span><span class="kc-pad">tap <span class="dlg-key" data-pad="throw">RB</span></span> `
            + `to yeet that newspaper roll right onto their porch.`,
    },
]

/**
 * FEAT-403 (DEC-805: "Larry tells you how to upgrade and buy stuff and Katie tells you how to get to the expedition camp and
 * beat the game ... redisplay that information briefly for players who skip"): one voice per purpose. A played run hears
 * the camp from Katie in person (TUT 'tut-katie') and Larry's call (LARRY_CALL) after the paycheck; a skip (after
 * mom's two cards, SKIP_HOME) and a run with no opening hear both as two short calls: Katie's (below), then the same LARRY_CALL.
 * [DEFAULT] words, condensed from the owner's own (DEC-236's four Larry cards, tut-katie): the owner's to change. Two fills,
 * both from the game, never typed (main.js _fillCamp): {dir} is the expedition camp's true compass direction from the spawn
 * (COMPASS below), {deeds} the camp's gate, ECONOMY_PARAMS.campDeeds. Both are words or digits of our own, so they are safe
 * in this markup.
 */
const KATIE = 'Katie'
const KATIE_CALL = [
    { speaker: KATIE, phone: true, text: `Billy! I heard what happened. Say, I hear there's an expedition camp up at the old {dir} road. `
        + `They're looking to make a new supply route, and they'd take anyone with {deeds} good deeds to their name.` },
    { speaker: KATIE, phone: true, text: `Getting a good deed is as simple as taking delivery jobs and keeping the pace. Damage fragile cargo and it comes `
        + `out of your pay. Break it and you get nothing.` },
]

/** DEC-326 → DEC-805: Larry's call, the money's purpose — once the played tutorial's last paycheck is in hand, and after
 *  Katie's on a skip (RUN_INTRO). Never the camp: that is Katie's. DEC-835: after a played tutorial main.js makes the cards
 *  live, so it plays on the move. [DEFAULT] words (see above). */
export const LARRY_CALL = [
    { speaker: 'Uncle Larry', phone: true, text: `Heyyo Billy, it's your uncle Larry! Take a look on the map and find yourself some work. `
        + `And if you need a little cash you can always sling a few papers on the route for me.` },
    { speaker: 'Uncle Larry', phone: true, text: `Put that money to good use, too: something to eat, better camping gear, better tires, `
        + `upgrades for the truck. You know how sometimes these roads can surprise ya.` },
]

/** A skip's (and a no-opening run's) two calls: Katie's, then Larry's — src/dialogue.js _frame rings and hangs up each caller. */
export const RUN_INTRO = [...KATIE_CALL, ...LARRY_CALL]

// ── FEAT-147: the opening ─────────────────────────────────────────────────────────────────────
// FEAT-229 (owner's dialogue pass, 2026-11-16, DEC-320..326): the lines below are written from the owner's paraphrases;
// the script is his to finalize.

/** DEC-320 → DEC-348: Billy's best friend, a voice only (no model, no POI): on the phone, and at the camping area in
 *  person, pulled over by your truck (DEC-345) with nothing drawn. One constant, so a rename is one edit. */

/** DEC-354 (owner, 2026-11-16): the phone's framing cards — "a card that just says phone and then ring ring ring", and a
 *  call ends on "<click>" in the caller's name. A card said over the phone carries `phone: true` (`answered`: the call
 *  was already going, no ring; `holds`: the caller stays on the line into a later script, no click); src/dialogue.js
 *  frames each call: two cards round a live one, the two sounds alone round one that waits for a press (DEC-835). In person (her door, Larry's house, the manager, Katie at the camp): no field, neither card. */
export const PHONE = { ring: { speaker: 'Phone', text: `Ring ring ring` }, click: `&lt;click&gt;` }

/** The firing: played over the camera's slow move round the burger joint (owner, 2026-11-05), at 07:00 (DEC-299). The boss
 *  fires him (DEC-320); DEC-800 dropped Katie's wrap-up call before it. DEC-307 → DEC-324: not a word about the paycheck. */
export const FIRING = [   // FEAT-403 (DEC-800): the manager's line alone — Katie speaks in the tutorial only
    { speaker: 'The manager', pose: 'hips', text: `Billy, I've had it! This is the last time you'll be coming to work late, because you're fired. I don't want to see you in my kitchen anymore.` },
]

/** Mom's call, once the player chose the tutorial at the intro's card (FEAT-184). FEAT-403 (DEC-775): Billy calls her once
 *  the truck is rolling ("as if you just told her the news and she tells you to come home"), so the call is already going
 *  (`answered`: no ring): her reaction (DEC-321), come by the house (DEC-304), and the gas first. DEC-835: one call, not two —
 *  the pump is the stop from the start (DEC-776) and her money, $3 of gas and the peanuts', lands in the wallet on the card that
 *  names it (`pays`, main.js _gasCallPaid). She stays on the line to the store (`holds`). Live cards (src/dialogue.js `live`): read while driving, each turning by itself. The key and the pedals are
 *  the System prompts' before it (index.html #ignition-hint, #drive-hint); the map is Larry's (LARRY_PACK). */
export const MOM_CALL = [
    { speaker: 'Mom', phone: true, answered: true, live: true, text: `He what?&hellip; I can't believe it. Just like that, after all the time you've been there.` },
    { speaker: 'Mom', phone: true, live: true, text: `Come on by the house, honey. I've got something for you.` },
    { speaker: 'Mom', phone: true, live: true, hi: ['#cluster'], text: `But stop for gas first. I looked over the truck last night and it was plumb outta gas.` },
    { speaker: 'Mom', phone: true, live: true, pays: 'gas', holds: true, text: `Here's three dollars for the tank and a couple bucks for a bag of peanuts.` },
]

/** DEC-835: the played tutorial's last act, at mom's breakfast table: she hands over the last paycheck (the drive back to the
 *  burger joint for it is gone), at 07:00, 24 h after the firing (DEC-159, DEC-299). "run the grill again" is the owner's (DEC-277). */
export const PAYCHECK = [
    { speaker: 'Mom', pose: 'hips', text: `Your last paycheck came, too. Your boss says don't come back asking to run the grill again. Drive safe, honey.` },
]

/** DEC-874: a skip lands where the played tutorial ends, parked at mom's at 07:00: one line that says how you got there, then her
 *  own last card, the paycheck from her hand. [DEFAULT] words on the first (after the owner's "then you went home", DEC-299). */
export const SKIP_HOME = [
    { speaker: 'Mom', text: `Morning, honey. After he fired you, you came home to my place and slept on it. I packed you some lunches.` },
    ...PAYCHECK,
]

/** FEAT-184 (DEC-305, DEC-322 -> DEC-470 -> DEC-835): parked at Larry's with his old pack — the first time Billy speaks with
 *  him, in person. His meeting explains jobs and the map, and never names the expedition camp (DEC-470; that is Katie's). Card 1
 *  is the owner's own greasebeard line; the pack is his gift, the bedroll named (DEC-713). Cards 3 to 5 are lessons: the map up,
 *  its Shopping page, a waypoint on the ranch, where Katie's call then sends you (FEAT-400: main.js getNextStop puts it first on
 *  the list; the tutorial's own pin on it takes over once the map is shut). [DEFAULT] words. */
export const LARRY_PACK = [
    { speaker: 'Uncle Larry', pose: 'crossed', text: `Hey sport, I heard ol' <i>greasebeard</i> let you go. It's too bad you got fired.` },
    { speaker: 'Uncle Larry', pose: 'point', text: `What's that? You brought my old pack? Thanks, kiddo. Hang onto it. There's a bedroll in there and everything.` },
    { speaker: 'Uncle Larry', until: 'map', allow: [], text: `There's always work around here. Some of it's a rush, some of it's fragile, some of it's heavy, and some folks just want old junk knocked down. `
        + `Open up your map and you'll see who's asking: <span class="dlg-key">M</span>.` },
    { speaker: 'Uncle Larry', until: 'shoptab', allow: [], hi: ['#map-list-head [data-tab="shopping"]'],
        text: `That list on the side is everybody with work. The other page is the shops: `
        + `<span class="kc-kb"><span class="dlg-key">Q</span></span><span class="kc-pad"><span class="dlg-key">X</span></span>.` },
    { speaker: 'Uncle Larry', pose: 'point', until: 'mapshut', allow: ['map: drop / clear the waypoint'], hi: ['#map-list .ml-shop:first-child'],
        text: `Your friend Katie's been going on about the old McGill ranch. It's first on the list. Pick it with <span class="kc-kb"><span class="dlg-key">↑</span> <span class="dlg-key">↓</span></span>`
        + `<span class="kc-pad">the <span class="dlg-key">D-pad</span></span> and drop a waypoint on it: `
        + `<span class="kc-kb"><span class="dlg-key">N</span></span><span class="kc-pad"><span class="dlg-key">Y</span></span>. `
        + `Then close the map: <span class="dlg-key">M</span>.` },
]

/** FEAT-424 (DEC-854): the map shut before he was through (main.js _lessonShut): the lesson goes on from the same card once it is
 *  open again. [DEFAULT] words. */
export const MAP_AGAIN = { speaker: 'Uncle Larry', until: 'map', allow: [], text: `Hold on, sport, I wasn't done. Open your map back up: <span class="dlg-key">M</span>.` }

/**
 * The tutorial's cards: each plays once, the first time the player meets the thing, and only while the tutorial is on
 * (DEC-442: no tip after it). They play once no other card is up and hold the sim while they are (main.js _tut).
 * Mom is the tutorial's voice; Katie calls on the drive to mom's (good deeds) and after Larry's (the picnic, DEC-345), and
 * meets you at the camping area (DEC-347).
 * A lesson card (`until`, DEC-359) is also the tutorial gate's STEP (FEAT-288 P2, src/tut-gate.js): `allow` names the
 * locked actions it opens (gamepad.js BINDINGS names: 'inventory', 'damage screen', 'camp', 'recovery', …) and the card /
 * screen elements it frees (CSS selectors; an element matches when it or an ancestor does), and every other button, slot
 * and row of the in-game cards is locked while it is up. `hi` is what gets the yellow ring. test/tut-gate.mjs checks them.
 */
export const TUT = {
    // The order (DEC-835): the pump and the peanuts at the station by work, mom's and her job, Larry's, the picnic, the flat, the
    // tow and the shop, mom's night, her breakfast and the last paycheck. PLACEHOLDER words unless a line says otherwise.
    // (The key and the pedals are System prompts before mom's call: FEAT-403, DEC-775.)
    // The tank paid for: mom, still on the line from her call, sends you over to the store. Read on the move.
    'tut-store': [{ speaker: 'Mom', phone: true, answered: true, holds: true, live: true, text: `There you go. Now pull up to the store and park in the marked spot.` }],
    // FEAT-288 P3b (DEC-422: "how to select an item, how to check out"), DEC-835 (mom's now, on the same call): the shop open,
    // the peanuts row and its add to cart only, then check out only (discard and the cart's × locked: her money always covers
    // the bag, main.js _momCash), then the way home until you leave the shop, and her click.
    'tut-shop': [
        { speaker: 'Mom', phone: true, answered: true, until: 'cart', allow: ['#svc-screen [data-act="shop"]', '#svc-screen [data-item="bagOfPeanuts"]'],
            hi: ['#svc-screen [data-act="shop"]', '#svc-screen .sv-line[data-item="bagOfPeanuts"]', '#svc-screen [data-item="bagOfPeanuts"] [data-act="stow"]'],
            text: `Pick the peanuts off the shelf: <span class="kc-kb"><span class="dlg-key">↑</span> <span class="dlg-key">↓</span> to the row, `
            + `<span class="dlg-key">Enter</span></span><span class="kc-pad">the <span class="dlg-key">D-pad</span> to the row, <span class="dlg-key">A</span></span> to open it, then add to cart.` },
        { speaker: 'Mom', phone: true, until: 'bought', allow: ['#svc-screen [data-act="checkout"]'], hi: ['#svc-screen [data-act="checkout"]', '#svc-screen .sv-wallet'],
            text: `Now check out. That pays for whatever's in your cart.` },
        { speaker: 'Mom', phone: true, until: 'shopshut', allow: [], hi: ['#svc-screen [data-act="close"]'], text: `That's everything. Now come on home.` },
    ],
    // FEAT-184 (DEC-151): the handbrake held at the station's pump while money is left. PLACEHOLDER words.
    'tut-fillup': [{ speaker: 'Mom', phone: true, answered: true, holds: true, text: `Not yet, honey &mdash; put the whole three dollars in. You won't get far on fumes.` }],   // DEC-719
    // FEAT-184 stage 4, the worst day: the flat halfway home, the screen it shows on, the spare that's flat too, the tow,
    // and the shop it lands at (main.js _eveningBeats, _pickSpare, _toggleRecovery, _updateParkTriggers).
    // FEAT-288 P3a (DEC-422: "force them out of the diagnostics menu and into the inventory, force them to select the correct
    // item"): V (or the B menu's vehicle condition) and only that; then the screen to look at, its swap locked, until you
    // back out; then the inventory and the spare only, onto a corner in the picker; then the recovery menu's tow to the shop
    // (main.js _TUT_TOW). The pad's halves name hold B (kc-pad, FEAT-174).
    // FEAT-424: every card of the flat leaves the camp card free. In a camp the pad has no B menu (B is the card's back), so with
    // "break camp" locked it had no way to the damage screen at all.
    'tut-flat': [{ speaker: 'Mom', until: 'damage', allow: ['damage screen', '#camp-panel'], hi: ['#hud-b-hint', '#dmg-icon'], text: `Was that a bang? That's a flat, honey. Pull over, come to a full stop, set the handbrake, `
        + `and <span class="kc-kb">press <span class="dlg-key">V</span></span><span class="kc-pad">hold <span class="dlg-key" data-pad="menu">B</span> and pick Truck</span> to look at it.` }],
    // {tire} / {corner}: the corner that went flat, the most worn one (main.js _fillTire).
    // FEAT-403 (DEC-781: "swap from the condition screen"): one screen, the fix beside the trouble — its "Fit the spare", then
    // the flat corner (DEC-422's route out through Esc and the inventory is gone). The first sentence is the old card's; the
    // second is [DEFAULT] words (the owner's to change).
    'tut-damage': [
        { speaker: 'Mom', until: 'spare', allow: ['damage screen', '#camp-panel', '.ds-row', '.ds-part', '#dmg-screen [data-act="spare"]', '#dmg-screen.picking',
            'inventory', '.inv-slot[data-id="spareTire"]', '#inv-screen:has(.inv-slot.sel[data-id="spareTire"]) [data-act="use"]'],   // FEAT-424: the way he went works too
            hi: ['#dmg-screen .ds-row[data-track="tire{tire}"]', '#dmg-screen .ds-part[data-track="tire{tire}"]', '#dmg-screen [data-act="spare"]', '#dmg-screen.picking .ds-pbtn[data-track="tire{tire}"]', '.inv-slot[data-id="spareTire"]', '#inv-screen:has(.inv-slot.sel[data-id="spareTire"]) [data-act="use"]'],
            text: `That's your truck, part by part: green is fine, red is trouble. Your {corner} tire was worn past half, and a worn tire pops a lot easier. `
            + `Your spare goes on from this screen: <span class="dlg-key">Fit the spare</span>, up top, then the {corner}. It's in your inventory too.` },
    ],
    'tut-spareflat': [{ speaker: 'Mom', until: 'recovery', allow: ['recovery', '#camp-panel'], hi: ['#hud-b-hint', '#recovery-icon'], text: `The spare's flat too? Of course it is. Call a tow, it's on me: `
        + `<span class="kc-kb"><span class="dlg-key">X</span> is the tow truck</span><span class="kc-pad">hold <span class="dlg-key" data-pad="menu">B</span> and pick Tow truck</span>.` }],
    // FEAT-184 (DEC-151): the fix is on mom — the patch, or a mounted tire and its fitting — paid at the cart's check out
    // (FEAT-212). FEAT-305 (owner: "It should show you what buttons to click like any other menu. It should direct you to fix
    // the tire with the patch and then show you that there's (rb) a shop where you can pick up some tire plugs or even get a
    // new tire"): the patch first — the whole menu walkable (DEC-443), the next row down the tree to the flat corner's patch
    // ringed (the open rows lose theirs), then check out — and then the Shop tab. [DEFAULT] words (the owner writes them).
    'tut-shopfix': [
        { speaker: 'Mom', until: 'patched',
            allow: ['#svc-screen [data-act="shop"]', '#svc-screen [data-act="node"]', '#svc-screen [data-act="tab"]', '#svc-screen [data-act="patch"][data-track="tire{tire}"]', '#svc-screen [data-act="checkout"]'],
            hi: ['#svc-screen [data-act="shop"]', '#svc-screen:not(:has([data-act="checkout"])) [data-act="tab"][data-tab="maint"]:not(.on)',
                '#svc-screen:not(:has([data-act="checkout"])) .sv-line[data-d="0"][data-id="twbs"]:not(.on)',
                '#svc-screen:not(:has([data-act="checkout"])) .sv-line[data-d="1"][data-id="tw"]:not(.on)',
                '#svc-screen:not(:has([data-act="checkout"])) .sv-line[data-d="2"][data-id="{tire}"]:not(.on)',
                '#svc-screen:not(:has([data-act="checkout"])) .sv-line[data-id="{tire}"].on + .sv-kids > .sv-line[data-id="tire"]:not(.on)',
                '#svc-screen:not(:has([data-act="checkout"])) [data-act="patch"][data-track="tire{tire}"]',
                '#svc-screen [data-act="checkout"]'],
            text: `The shop fixes what you broke, and every repair has a price. This one's on me, honey. Patch that {corner} tire: `
            + `open <span class="dlg-key">Tires, Wheels, Brakes and Suspension</span>, then <span class="dlg-key">Tires and Wheels</span>, the {corner}, its <span class="dlg-key">Tire</span>, and <span class="dlg-key">patch</span>. `
            + `The next one to press is always ringed. Then check out.` },
        { speaker: 'Mom', until: 'svcshop', allow: ['#svc-screen [data-act="shop"]', '#svc-screen [data-act="tab"]'], hi: ['#svc-screen [data-act="shop"]', '#svc-screen [data-act="tab"][data-tab="shop"]'],
            text: `A patch won't last forever. The shop has tire plugs, and even new tires. `
            + `<span class="kc-kb"><span class="dlg-key">E</span></span><span class="kc-pad"><span class="dlg-key">RB</span></span> shows you what's on the shelf. Then come home, it's late.` },
    ],
    // Stage 5: the night drive home after the shop. It speaks over the open shop, whose free tire it must not gray out.
    'tut-lights': [{ speaker: 'Mom', until: 'lights', allow: ['#svc-screen'], text: `<span class="kc-kb"><span class="dlg-key">L</span> turns</span><span class="kc-pad">the <span class="dlg-key">left stick</span> click turns</span> `
        + `the headlights on. Follow the line home.` },
        { speaker: 'Mom', live: true, allow: ['#svc-screen'], text: `It's dark out there. Take your time and make sure you get home safe.` }],   // the owner's words (DEC-859); FEAT-403 (DEC-804): read on the move
    'tut-park': [{ speaker: 'Mom', until: 'park', allow: [], hi: ['#poi-prompt'], text: `Pull over and park out front, in the marked spot. Come to a full stop, then `
        + `<span class="kc-kb">tap <span class="dlg-key">Space</span></span><span class="kc-pad">tap <span class="dlg-key" data-pad="brake">RB</span></span> to set the handbrake.` }],
    // At hers that night, when her sleep card opens: glad you're home safe (DEC-325), then hunger and energy (DEC-315: the
    // owner's words; true of day.js — past the last meal's hold energy drains faster than an hour per hour, and low energy
    // is sleepy, tired, exhausted), then her bed.
    'tut-home': [{ speaker: 'Mom', pose: 'hips', text: `There you are! I'm so happy you're home, and safe. You must be hungry by now. When you get hungry you run out of energy really quickly.` }],
    'tut-moms': [
        // FEAT-339 (DEC-024; owner 2026-11-17): the parked clock. PLACEHOLDER words (the owner writes them).
        { speaker: 'Mom', pose: 'crossed', text: `Here's a secret, honey: while you're parked with the handbrake up, time doesn't pass, unless you've got a job going.` },
        // DEC-357 / DEC-426 (Q1): the last card, as it waits for the night: sleep, the slider and its Sleep only (grayed
        // until the slider reads the alarm, main.js _syncSleepRow); "leave" is locked.
        { speaker: 'Mom', until: 'slept', allow: ['#cp-sleep', '#cp-hours', '#cp-sleep-go'], hi: ['#cp-sleep', '#cp-hours', '#cp-sleep-go:not(:disabled)'],
            text: `Set your alarm clock for {alarm}: pick sleep and slide it until it reads wake {alarm}, then sleep.` },
    ],
    // The morning: breakfast at hers (it feeds you), then the last paycheck (PAYCHECK, DEC-835) and the tutorial is over.
    // FEAT-184 stage 5: breakfast is yours to eat — one of her packed lunches, from the inventory. DEC-422/426 (Q4): she hands
    // them over here (main.js grants four as you wake at hers), you eat one and leave with three; nothing else in the bag. Her
    // spending money (DEC-713, DEC-802) lands as this card, which names it, comes up (`pays`, main.js _pumpTut).
    'tut-breakfast': [{ speaker: 'Mom', pose: 'hips', pays: 'topup', until: 'lunch', allow: ['inventory', '.inv-slot[data-id="packedLunch"]', '#inv-screen:has(.inv-slot.sel[data-id="packedLunch"]) [data-act="use"]'],
        hi: ['#hud-b-hint', '#inv-icon', '#cp-item', '.inv-slot[data-id="packedLunch"]'], text: `Morning! I packed you some lunches, and here's a little extra spending money. Eat one before you go: open your inventory, `
        + `<span class="kc-kb"><span class="dlg-key">Tab</span></span><span class="kc-pad">hold <span class="dlg-key" data-pad="menu">B</span> and pick the inventory</span>, then a packed lunch.` }],   // FEAT-403 (DEC-782) [DEFAULT]: the page's key named
    // FEAT-229 (DEC-305): parked at her door on the firing day, her hand-over — she tosses Larry's old pack out her front
    // door — then the pick-up lesson. The hand-over is the owner's words (tidied only in capitals and punctuation); her
    // money for food came with her call (MOM_CALL, DEC-835). The pick-up lesson is a
    // PLACEHOLDER; its keys are the game's (D-pad ↓ / G).
    // FEAT-395 (DEC-713): the errand is her job now, and she dangles the reward (the owner's words, in full sentences; DEC-714).
    'tut-handover': [{ speaker: 'Mom', pose: 'point', text: `Your uncle Larry left his pack here. I'll give you some spending money if you take it over to him.` }],
    // FEAT-395 part 1 (DEC-713, DEC-705): her job's card is up (main.js _openTutJob) — the clock and the rank (the owner's
    // words), then take it; only accept acts (DEC-443), and a decline just opens it again.
    'tut-joboffer': [{ speaker: 'Mom', pose: 'hips', until: 'accepted', allow: ['#mp-accept'], hi: ['#mp-accept'],
        text: `If you want to maximize your reward, watch the clock. The rank shows you what kind of tip you'll get. `
        + `Take the job with <span class="kc-kb"><span class="dlg-key">Enter</span></span><span class="kc-pad"><span class="dlg-key">A</span></span>.` }],
    // …under way (data/tutorial.js DRIVE_CALLS says when): dropping a job, one line, never a forced step (DEC-705; the owner's words). The keys are the game's
    // (gamepad.js: J twice parked, or the B list's last row), and dropping is locked in the tutorial (src/tut-gate.js).
    // DEC-835: her call on the way there, read on the move; she stays on the line for the next one.
    'tut-abandon': [{ speaker: 'Mom', phone: true, live: true, holds: true, hi: ['#job-block'], text: `And if a job gets away from you, honey, you can drop it. No harm done, but you won't get paid. `
        + `<span class="kc-kb">Park and press <span class="dlg-key">J</span> twice.</span><span class="kc-pad">Park, hold <span class="dlg-key" data-pad="menu">B</span> and pick abandon job, then <span class="dlg-key">A</span>.</span>` }],
    // FEAT-424 (DEC-853): …and THIS one is not for dropping (main.js, on the gate's refusal). The owner's words.
    'tut-nodrop': [{ speaker: 'Mom', phone: true, answered: true, holds: true, live: true, text: `No, not this one, honey.` }],
    // …and further on, the job details folded away: how to bring them back. [DEFAULT] words (the dive's t-details is unanswered).
    'tut-details': [{ speaker: 'Mom', phone: true, answered: true, until: 'details', allow: ['#jobdet-row'], hi: ['#hud-b-hint', '#jobdet-row'],
        text: `Forget where you're going? <span class="kc-kb">Press <span class="dlg-key">N</span></span><span class="kc-pad">Hold <span class="dlg-key" data-pad="menu">B</span> and pick job details</span> to see the job again.` }],
    'tut-pickup': [{ speaker: 'Mom', until: 'pickup', allow: [], hi: ['#poi-prompt'], quest: 'pack', text: `<span class="dlg-key">Park</span> next to it and `
        + `<span class="kc-kb">press <span class="dlg-key">G</span></span><span class="kc-pad">press <span class="dlg-key">D-pad ↓</span></span> `
        + `to load anything loose nearby. Then run it over to Larry's.` }],
    // DEC-345/346: at the waypoint Katie calls (the owner's words), then she walks you through the camp: the camp menu, the
    // vibe bar's four terrain segments (camp.js VIBE_W: flat, view, shade, water), then the snack. Her camp instruction is
    // the owner's (DEC-355; the keyboard's half names its own key, Z, as every line by input does, FEAT-174); she stays on
    // the line through the hunt (`holds`) and the vibe cards hang up. The vibe cards are PLACEHOLDER words.
    'tut-ranch': [
        { speaker: KATIE, phone: true, text: `You're already there? I'll just pull over where I see your truck.` },
        // FEAT-395 (DEC-713): the owner's line; the pad learns the B list, the keyboard its hotkey.
        { speaker: KATIE, phone: true, holds: true, until: 'campmenu', allow: ['camp'], hi: ['#hud-b-hint', '#camp-icon'], text: `<span class="kc-kb">Press <span class="dlg-key">Z</span></span><span class="kc-pad">Hold <span class="dlg-key" data-pad="menu">B</span> and select the camping menu</span> `
            + `to look for a campsite, then drive slowly down the road. Anything flat enough will do!` },
    ],
    // FEAT-403 (DEC-804): read during the hunt, on the move — live cards.
    'tut-vibe': [
        { speaker: KATIE, phone: true, answered: true, live: true, text: `See that bar? That's the vibe. The yellow is how flat it is &mdash; that counts the most, you don't want to roll out of the tent.` },
        { speaker: KATIE, phone: true, live: true, text: `Orange is the view, green is shade from the trees, and blue is water close by. `
            + `Fill the bar as far as you can, because a better spot rests you better, then park and make camp.` },   // DEC-835: the rest was mom's to say (tut-moms)
    ],
    // DEC-355: at camp the side menu is not there (B is the card's back), so she names the camp card's own button.
    'tut-campmade': [{ speaker: KATIE, until: 'snack', allow: ['inventory', '.inv-slot[data-id="bagOfPeanuts"]', '#inv-screen:has(.inv-slot.sel[data-id="bagOfPeanuts"]) [data-act="use"]'],
        hi: ['#cp-item', '.inv-slot[data-id="bagOfPeanuts"]'], text: `Nice spot! Go ahead and break out that snack: select <span class="dlg-key">inventory</span> and eat the peanuts.` }],
    // DEC-324 → DEC-347: what now, the expedition camp and its good deeds (DEC-236's cards 2–4 in her voice), and the
    // send-off (DEC-422: the paycheck is mom's) — now said in person, she having pulled over by your truck (no model is drawn). {dir} and
    // {deeds} are filled from the game, as RUN_INTRO's are (main.js _fillCamp).
    // Three cards that carry (DEC-835): who the expedition is, why you want in, what gets you in. The clock runs up to 17:00
    // under them (main.js TUT_STAMPS.home), so the last one says so.
    'tut-katie': [
        { speaker: KATIE, text: `So what are you gonna do now that you don't have a job? I hear there's an expedition camp up at the old {dir} road. `
            + `Supplies are drying up around here, so they're looking to make a new supply route.` },
        { speaker: KATIE, text: `It won't be easy if you join up with them, but it might be the best way to get connected back up with the outside world.` },
        { speaker: KATIE, pose: 'point', text: `They'd take anyone with {deeds} good deeds to their name. That's all it takes, and you're in! Wow, we talked until five. `
            + `I better get going. Break camp whenever you're ready, and head on home.` },   // DEC-422: the paycheck is mom's
    ],

    // DEC-821, DEC-835: drafted by a lane, the owner edits these. The calls on the silent drives, live cards read on the move
    // (data/tutorial.js DRIVE_CALLS says which drive and how far along, main.js _driveCall when). A call starts only where it
    // still ends before the stop; test/tut-gate.mjs fails when one no longer fits its drive.
    // The pump to mom's: mom, what the clock on a job means, before the first one starts.
    'tut-callrank': [
        { speaker: 'Mom', phone: true, live: true, text: `It's me again. I've got a little job for you when you get here, honey, and it pays.` },
        { speaker: 'Mom', phone: true, live: true, text: `It works like every job around here: there's a clock, and you'll get your score in the form of a rank. S rank is the best, and it gets you the whole tip.` },
        { speaker: 'Mom', phone: true, live: true, text: `You start out with an S. Every time it drops a letter, some of that money is gone.` },
        { speaker: 'Mom', phone: true, live: true, text: `But don't you go flying off the road over it.` },
    ],
    // …and further along the same drive, Katie: what a good deed is and what counts as one, minutes in instead of a job later.
    // What they open stays hers to tell at the picnic (tut-katie). {deeds}: main.js _fillCamp. Card 1 is DEC-355's, the day right.
    'tut-calldeeds': [
        { speaker: KATIE, phone: true, live: true, text: `Hey Billy! How you doing? Sorry about this morning&hellip;` },
        { speaker: KATIE, phone: true, live: true, hi: ['#run-hud'], text: `See where it says get {deeds} good deeds, up in the corner? When you do right by somebody around here, word gets around.` },
        { speaker: KATIE, phone: true, live: true, text: `Finish a job with a B or better and that's a good deed. A C only gets you half.` },
        { speaker: KATIE, phone: true, live: true, text: `I'll tell you what they're good for when I see you. It's kind of a big deal.` },
    ],
    // Leaving Larry's: the picnic at the old McGill ranch (DEC-345, the owner's words but the peanuts and the map).
    'tut-picnic': [
        { speaker: KATIE, phone: true, live: true, text: `Hey, since I know you got nothing going on today, why don't we go picnic out at the old McGill ranch? Your mom says you've got peanuts. Bring those!` },
        { speaker: KATIE, phone: true, live: true, text: `It's on your map already. I'll let you pick a spot and I'll meet you out there.` },
    ],
}

// ── FEAT-396 (DEC-826): the free-play story beats ───────────────────────────────────────────────
// Main beats, every run, short, live cards over the drive (DEC-695); src/story-beats.js says when, main.js _beatTick plays
// them. World and character, never an instruction (DEC-692). "owner" = his words (DEC-714 / DEC-715), capitals, a full stop
// and an apostrophe added; [DEFAULT] = a lane's draft of 2026-12-22 for him to edit. {deeds} / {dir}: main.js _fillCamp.
const HANG = `You're getting the hang of this. It's a wonder you ever decided to work at that burger shop in the first place.`   // owner
export const BEATS = {
    'beat-firstjob': [
        { speaker: 'Uncle Larry', phone: true, live: true, text: `Wow, seems like people are finding you pretty handy.` },   // owner
        { speaker: 'Uncle Larry', phone: true, live: true, text: `Your mom is going to love this. I might even tell her it was my idea.` },   // [DEFAULT]
    ],
    // The second morning: mom only where you slept at hers, in person (DEC-714: never by call at camp); else Katie calls.
    'beat-morning': [{ speaker: KATIE, phone: true, live: true, text: `Good morning! ${HANG}` }],
    'beat-morning-mom': [{ speaker: 'Mom', live: true, text: `Good morning, honey. ${HANG}` }],
    // FEAT-400: the calls do not stop on day 2. The third morning is Larry's, the last deed Katie's (DEC-805: the camp is hers). [DEFAULT]
    'beat-morning3': [
        { speaker: 'Uncle Larry', phone: true, live: true, text: `Good morning, sport! Everybody keeps asking me who the kid in the truck is.` },
        { speaker: 'Uncle Larry', phone: true, live: true, text: `I told them that's my nephew, and he's going to drive for that expedition one of these days.` },
    ],
    'beat-prices': [   // DEC-026: why everything costs more each day, and that it does not stop. [DEFAULT]
        { speaker: 'Uncle Larry', phone: true, live: true, text: `Hey sport! Did you see the price tags today? The supplies are drying up around here, so everything costs a little more every day.` },
        { speaker: 'Uncle Larry', phone: true, live: true, text: `It won't stop until that new supply route opens. Whatever you want for that truck, it's never going to be cheaper than it is today.` },
    ],
    'beat-halfway': [   // Larry's, like the third morning: 3 of the 6 deeds
        { speaker: 'Uncle Larry', phone: true, live: true, text: `Hey sport! I hear you're halfway to that expedition already.` },
        { speaker: 'Uncle Larry', phone: true, live: true, text: `Your mom is telling everybody she knows. When she tells you, act surprised.` },
    ],
    'beat-note': [   // the payoff of the private note's own line, "Keep it secret, would ya?"
        { speaker: KATIE, phone: true, live: true, text: `Billy, were you the one who carried that private note? The whole town knows about it already!` },
        { speaker: KATIE, phone: true, live: true, text: `They said yes! There's going to be a wedding, and you delivered the question.` },
    ],
    'beat-oneshort': [
        { speaker: KATIE, phone: true, live: true, text: `Billy, I've been counting. One more good deed and the expedition has to take you!` },
        { speaker: KATIE, phone: true, live: true, text: `I always knew you were too good for that burger shop.` },
    ],
    // The sixth good deed. Katie's: the camp is hers to tell (DEC-805). [DEFAULT], from his "they need a driver for a special expedition".
    'beat-deeds': [
        { speaker: KATIE, phone: true, live: true, text: `Billy! Everybody is talking about you. That's {deeds} good deeds to your name!` },
        { speaker: KATIE, phone: true, live: true, text: `You know what that means, right? The expedition camp will take you now. They need a driver for a special expedition.` },
        { speaker: KATIE, phone: true, live: true, text: `They're still up there at the old {dir} road, waiting on somebody like you.` },
    ],
    'beat-road': [   // [DEFAULT]
        { speaker: KATIE, phone: true, live: true, text: `Wait, are you on your way up to the camp right now? You're really going!` },
        { speaker: KATIE, phone: true, live: true, text: `Call me from up there, okay? I want to hear everything.` },
    ],
    'beat-camp': [
        { speaker: 'The camp foreman', live: true, text: `You're the driver everyone is talking about? We need ya. Make sure your truck is up to the task.` },   // owner
        { speaker: 'The camp foreman', live: true, text: `The mountain keeps coming down on that road. You'll hear it before you see it.` },   // [DEFAULT] the slides, hinted (DEC-692)
    ],
    'beat-final': [   // [DEFAULT]
        { speaker: 'Uncle Larry', phone: true, live: true, text: `I hear you took the run! Nobody has made it up that road in a good long while.` },
        { speaker: 'Uncle Larry', phone: true, live: true, text: `Drive it like it's mine, kiddo. That truck has been through worse than a few rocks.` },
    ],
    // DEC-715: the shopkeeper's, beside the shop's screen, once per run each. The speaker is that shop's own person (main.js _shopBeat).
    'beat-tire-sport': [{ live: true, text: `Those will have more grip than you need, so long as you keep it on the road.` }],   // owner
    'beat-tire-offroad': [{ live: true, text: `Now that's a capable tire you can depend on.` }],   // owner
    'beat-tire-hd': [{ live: true, text: `Good choice. That's a workhorse of a tire.` }],   // owner
    'beat-upgrade': [{ live: true, text: `Would you look at that. This old truck is starting to turn into something, kid.` }],   // [DEFAULT]
    'beat-bigorder': [{ live: true, text: `That's a hell of an order for a kid.` }],   // owner
    'beat-order': [{ live: true, text: `Pleasure doing business with you.` }],   // owner
    'beat-order2': [{ live: true, text: `Thanks, kid. Come again.` }],   // owner
    'beat-tow': [{ live: true, text: `At least its in one piece.` }],   // owner
}

// ── FEAT-400 (finding 8): what the person at the door says ──────────────────────────────────────
// One line per hand-over, on the result card or the "next stop" message; src/story-beats.js doorLine picks it. Full sentences, no
// jokes that need context (DEC-714). [DEFAULT], a lane's drafts of 2026-12-23, the owner's to edit. good: on time and whole ·
// late: a C or a D on the clock · rough: a fragile load docked, a haul short, papers thrown wide. No row for mom's house:
// DEC-714 lets her speak only when you sleep there, so her door is silent until the owner says otherwise.
export const DOOR = {
    /** Whoever is always at a place (data/people.js AT_POI, and Larry): their own lines, whatever the job. */
    cast: {
        larrysHouse: { who: 'Uncle Larry',
            good: [`Look at you, kiddo! I barely had time to put my boots on.`, `Nice driving, sport. I might just have to take the credit.`, `Right to my door! You're a natural.`],
            late: [`You took the scenic route, huh? I always do.`, `There you are, kiddo. I was about to come looking.`],
            rough: [`It got a little banged up, huh? It happens to the best of us.`] },
        expeditionCamp: { who: 'The camp foreman',
            good: [`That's one less thing for me to worry about. Thank you, driver.`, `We needed that. You drive like you know the road.`],
            late: [`That doesn't get us there. I still need it done, driver.`],
            rough: [`You lost some on the way. We'll make do with what's left.`] },
        foodVendor: { who: 'The manager',
            good: [`You again? Fine. Put it by the back door.`, `You're on time. Where was this when you worked for me?`],
            late: [`You're late. Some things never change.`],
            rough: [`It's banged up, and it's from you. Why am I not surprised?`] },
    },
    /** Everyone else, by what the job was: a thing's own row, else its family's. */
    kind: {
        takeout: {
            good: [`It's still hot! You're my new favorite person.`, `I could smell it coming up the road.`, `You're just in time. I was about to eat the napkins.`],
            late: [`It's gone a little cold, but I'm hungry enough.`, `I was starting to think you ate it.`] },
        delivery: {
            good: [`That was quick! Thank you.`, `You're a lifesaver. Thank you.`, `That's the one. You just saved me a drive.`],
            late: [`There it is. I was starting to wonder about you.`, `You made it. I'd almost given up for today.`, `Better late than never, I guess.`] },
        fragile: {
            good: [`It's all in one piece! I was holding my breath.`, `You must have gone easy on the bumps. Thank you.`],
            late: [`You took your time, and it's in one piece. I'll take that.`],
            rough: [`Well, most of it made it.`, `It was in better shape when it left, wasn't it?`] },
        freight: {
            good: [`Set it down right here. I'll take it from there.`, `It's all here. That truck of yours earned its keep.`],
            late: [`That's a lot to haul. I figured it would take a while.`, `There you are. I was starting to think it was too heavy.`] },
        haul: {
            good: [`It's all here! That'll keep the stove going.`, `You didn't lose a single piece. I counted.`],
            rough: [`I was told there'd be a little more than that.`, `Some of it's still out on the road, isn't it?`] },
        demolition: {   // a neighbor: the giver is not at the site
            good: [`I came out just to watch that.`, `Good riddance. That stretch looks better already.`],
            late: [`That took a while, but they're gone.`] },
        papers: {   // the last house
            good: [`There's my paper! Tell Larry thanks.`, `That's the last one, isn't it? Tell Larry I said hi.`],
            late: [`I almost gave up and read yesterday's again.`],
            rough: [`I'll find it. It's in the bushes somewhere.`] },
        fetch: {   // back at the giver's
            good: [`You came back! I owe you one.`, `That was fast. I'd barely sat down.`],
            late: [`You came back. I was starting to worry.`] },
        ride: {   // the passenger, getting out
            good: [`This is me. Thanks for the lift, and for the company.`, `You got me here quicker than a tow truck would. Thanks.`],
            late: [`We got here. That's all I asked for.`] },
    },
    /** A courier's thanks where it was brought, beside the family's own; `roadside`: a drop with no place on the map. */
    place: {
        generalStore: `Put it on the counter. I'll find room for it.`,
        autoShop: `Set it on the bench. I'll get to it next.`,
        gasStation: `Thanks. Now I don't have to close up and go get it.`,
        workSite: `Drop it over there. We were waiting on this.`,
        residence: `Thanks! I'd invite you in, but the place is a mess.`,
        farm: `Thanks for coming all the way out here. Not many do.`,
        office: `Leave it at the front desk. Somebody will sign for it.`,
        school: `The kids are going to be glad to see this.`,
        doctor: `Thank you. That's one less thing for the nurse to chase.`,
        firewoodYard: `Set it down by the splitter. Watch your step.`,
        tackleShop: `You're not here to fish? That's a shame. Thanks, though.`,
        roadside: `You found it! Everybody drives right past this spot.`,
    },
}

/** FEAT-400 (finding 8): a stranded driver's three lines on the way to the shop, in the cab, so no ring (DEC-354). One set a
 *  ride. True of any of them: the car quit and was left on the shoulder. [DEFAULT], as DOOR. */
export const RIDE = [
    [`You're the first truck I've seen all day.`, `You drive this thing every day? I can feel every bump.`, `I should have had that noise looked at weeks ago. I just turned up the radio.`],
    [`She made a noise, then a worse noise, and then no noise at all.`, `I walked around her twice. I don't know what I was looking for.`, `If they tell me it's the engine, I might just leave her there.`],
    [`I'm glad you came along. I didn't want to spend the night out there.`, `You know these roads pretty well. I'd be lost by now.`, `I hope they can fix her. I really don't want to walk home.`],
]

/** FEAT-400: the expedition camp to a driver short of its deeds: the number, and where they are going. [DEFAULT]. {deeds}: ECONOMY_PARAMS.campDeeds. */
export const CAMP_GATE = `{deeds} good deeds and you're in.<br>the expedition is opening a new route past the end of this road`

/** FEAT-148 (owner, 2026-10-31): the midnight overlay's words — the pressure is rising. The owner's lines. */
export const MIDNIGHT = { main: 'Supplies are drying up', sub: 'costs keep rising' }

/** Sequence keys for DialogueSystem.play()'s once-per-run gate. TUT's keys are their own. */
export const DLG = {
    paperRouteIntro: 'paper-route-intro',
    runIntro: 'run-intro',
    firing: 'firing',         // FEAT-147 — also how main.js knows the run opened on the firing
    momCall: 'mom-call',
    skipped: 'opening-skipped',   // FEAT-170: the opening was held-to-skip — no first-use cards this run
    played: 'tutorial-played',   // FEAT-184: "play the tutorial" chosen at the intro's card
    tutJob: 'tut-job',           // DEC-835: mom's job was taken — the day goes on to Larry's
    morning: 'morning',          // FEAT-184 (DEC-153): the firing day is over; breakfast at mom's
    paycheck: 'paycheck',        // FEAT-184: the tutorial's last act heard — free will from here (DEC-874: a skip hears it too, SKIP_HOME)
    larryPack: 'larry-pack',     // FEAT-184 (DEC-305): the errand's end — Larry gave you his old pack; the day goes on to the picnic
}
