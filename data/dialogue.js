// Authored dialogue lines (FEAT-61). Data only — no logic, no imports. src/dialogue.js runs these.
//
// The player is BILLY (DEC-343). He has just been fired from the burger joint (opening.md, ratified 2026-08-05)
// and has gone to his uncle Larry, who runs the delivery service, for a source of income.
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
 * the camp from Katie in person (TUT 'tut-katie') and Larry's call (LARRY_CALL) after the paycheck; a skip (after the
 * manager's check) and a run with no opening hear both as two short calls: Katie's (below), then the same LARRY_CALL.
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
 *  Katie's on a skip (RUN_INTRO). Never the camp: that is Katie's. [DEFAULT] words (see above). */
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
 *  frames each call. In person (her door, Larry's house, the manager, Katie at the camp): no field, neither card. */
export const PHONE = { ring: { speaker: 'Phone', text: `Ring ring ring` }, click: `&lt;click&gt;` }

/** The firing: played over the camera's slow move round the burger joint (owner, 2026-11-05), at 07:00 (DEC-299). The boss
 *  fires him (DEC-320); DEC-800 dropped Katie's wrap-up call before it. DEC-307 → DEC-324: not a word about the paycheck. */
export const FIRING = [   // FEAT-403 (DEC-800): the manager's line alone — Katie speaks in the tutorial only
    { speaker: 'The manager', text: `Billy, I've had it! This is the last time you'll be coming to work late, because you're fired. I don't want to see you in my kitchen anymore.` },
]

/** Mom's call, once the player chose the tutorial at the intro's card (FEAT-184). FEAT-403 (DEC-775): Billy calls her once
 *  the truck is rolling ("as if you just told her the news and she tells you to come home"), so the call is already going
 *  (`answered`: no ring) and her greeting (DEC-321's "Hey, how's everything going?") is gone; then her reaction (DEC-321),
 *  come by the house (DEC-304). Live cards (src/dialogue.js `live`): read while driving, each turning by itself. The key and
 *  the pedals left her call: the System prompts before it teach them (index.html #ignition-hint, #drive-hint). */
export const MOM_CALL = [
    { speaker: 'Mom', phone: true, answered: true, live: true, text: `He what?&hellip; I can't believe it. Just like that, after all the time you've been there.` },
    { speaker: 'Mom', phone: true, live: true, text: `Come on by the house, honey. I've got something for you.` },
    { speaker: 'Mom', phone: true, live: true, text: `Press <span class="kc-kb"><span class="dlg-key">M</span></span><span class="kc-pad"><span class="dlg-key">◂ Back</span></span> for the map if you forgot the way.` },   // DEC-782: the pad's map button too
]

/** FEAT-184 (DEC-153): the played tutorial's last act — parked at the burger joint the morning after, the last paycheck,
 *  at 07:00 on day 0, 24 h after the firing (DEC-159, DEC-299). The owner's words, character for character (DEC-277). */
export const PAYCHECK = [
    { speaker: 'The manager', text: `Don't come back asking to run the grill again. If someone want's their food delivered you can have a cut, but I dont want you running the kitchen no more.` },
]

/** FEAT-184 (DEC-152, DEC-150): a skip lands outside the burger joint, and the manager hands over the last check. The
 *  line is the owner's words (FEAT-184 dive, 2026-11-14). */
export const BOSS_CHECK = [
    { speaker: 'The manager', text: `And just so you have no excuse to come back, here's your last check.` },
]

/** FEAT-184 (DEC-305, DEC-322 -> DEC-470): parked at Larry's with his old pack — the first time Billy speaks with him. Five
 *  cards, in person (DEC-470, owner 2026-11-20: his meeting explains jobs and the map, about 4 to 6 cards, and no longer
 *  names the expedition camp; Katie's picnic and his later call do). Card 1 is the owner's own greasebeard line; card 5 is
 *  the owner's words from DEC-322 (hang onto the pack). Cards 2, 3 and 4 (work around here, the map, the mission types) are
 *  the orchestrator's [DEFAULT] wording, awaiting the owner's edit. */
export const LARRY_PACK = [
    { speaker: 'Uncle Larry', text: `Hey sport, I heard ol' <i>greasebeard</i> let you go. It's too bad you got fired.` },
    { speaker: 'Uncle Larry', text: `Tell ya what though, there's always work around here. Everybody needs something hauled somewhere.` },
    { speaker: 'Uncle Larry', text: `Open up your map and you'll see who's asking. Park at their place and they'll tell ya what the job is.` },
    { speaker: 'Uncle Larry', text: `It ain't all the same work, neither. Some loads just need to get there quick. Some are fragile and need to show up in one piece. Some are heavy freight. And some folks just want old junk knocked down.` },
    // FEAT-395 (DEC-713: "larry has to give us the pack, too. not just cash"): his gift, the bedroll named (DEC-322's "mentions
    // bedroll, etc."); the sentence about it is an agent's.
    { speaker: 'Uncle Larry', text: `What's that? You brought my old pack? Ah well, thanks kiddo. Say, I think it would be a great idea if you hang onto it. There's a bedroll rolled up in there and everything. I think it could come in handy while you're out and about.` },
]

/**
 * The tutorial's cards: each plays once, the first time the player meets the thing, and only while the tutorial is on
 * (DEC-442: no tip after it). They play once no other card is up and hold the sim while they are (main.js _tut). Mom is the tutorial's voice; Katie calls after Larry's (the picnic, DEC-345), meets you at the camping area
 * (DEC-347). *
 * A lesson card (`until`, DEC-359) is also the tutorial gate's STEP (FEAT-288 P2, src/tut-gate.js): `allow` names the
 * locked actions it opens (gamepad.js BINDINGS names: 'inventory', 'damage screen', 'camp', 'recovery', …) and the card /
 * screen elements it frees (CSS selectors; an element matches when it or an ancestor does), and every other button, slot
 * and row of the in-game cards is locked while it is up. `hi` is what gets the yellow ring. test/tut-gate.mjs checks them.
 */
export const TUT = {
    'tut-fuel': [{ speaker: 'Mom', hi: ['#cluster'], text: `Fill up here. That old truck drinks &mdash; keep an eye on the fuel gauge on the dashboard, `
        + `because running dry out there means a bill you can't afford.` }],   // DEC-363: mom's, not Larry's (placeholder words)
    'tut-service': [{ speaker: 'Mom', text: `The shop fixes what you broke and sells what you need. `
        + `Every repair has a price on it &mdash; drive gentle and you'll keep more of your pay.` }],

    // FEAT-170 stage 4: the opening's lessons, in mom's voice, in the order they come. PLACEHOLDER words
    // (Lane A's draft, 2026-11-06; the owner writes them — FEAT-148).
    // FEAT-229 (DEC-304): the order is the firing day's — to hers, Larry's, the station, a camping area, the trouble on the
    // way home, her bed — then the morning's drive to the paycheck.
    // (The key and the pedals are System prompts before her call: FEAT-403, DEC-775.)
    // FEAT-229 (DEC-345): parked at Larry's, his pack cards over, Katie calls — the picnic at the old McGill ranch is the
    // reason for the snack and the camp. DEC-355: her call opens "Hey Billy! How you doing? Sorry about yesterday..." (the
    // owner's words: the firing was this same morning, kept as he wrote it) and names the bag of peanuts. The owner's
    // words but the snack ask, a PLACEHOLDER.
    'tut-picnic': [
        { speaker: KATIE, phone: true, text: `Hey Billy! How you doing? Sorry about yesterday&hellip;` },
        { speaker: KATIE, phone: true, text: `Anyway, since I know you got nothing going on today, why don't we go picnic out at the old McGill ranch. `
            + `I'll let you pick a spot and I'll meet you out there.` },
        { speaker: KATIE, phone: true, text: `Grab us a bag of peanuts at the gas station on your way, would you?` },
        // FEAT-288 P3b (DEC-422: "explain the list on the side, setting a waypoint, direct the player to the legend"): the
        // map beat, inside her call — open the map, the Shopping list, a waypoint on her station (main.js fills {snack}
        // with its POI id; _tutWaypointOk takes a drop on it alone), the legend pointed at, the map closed. She holds the
        // line to the store (`holds`), where tut-shop picks the call up.
        { speaker: KATIE, phone: true, until: 'map', allow: [], text: `Not sure which station? Open your map: `
            + `<span class="dlg-key">M</span>.` },
        { speaker: KATIE, phone: true, until: 'shoptab', allow: [], hi: ['#map-list-head [data-tab="shopping"]'],
            text: `That list on the side shows every shop around here. Switch it to Shopping: `
            + `<span class="kc-kb"><span class="dlg-key">Q</span></span><span class="kc-pad"><span class="dlg-key">X</span></span>.` },
        { speaker: KATIE, phone: true, until: 'waypoint', allow: ['map: drop / clear the waypoint'], hi: ['#map-list .ml-row[data-key="{snack}"]'],
            text: `There's the station. Walk the list to it with <span class="kc-kb"><span class="dlg-key">↑</span> <span class="dlg-key">↓</span></span>`
            + `<span class="kc-pad">the <span class="dlg-key">D-pad</span></span> and drop a waypoint on it: `
            + `<span class="kc-kb"><span class="dlg-key">N</span></span><span class="kc-pad"><span class="dlg-key">Y</span></span>.` },
        { speaker: KATIE, phone: true, holds: true, until: 'mapshut', allow: [], hi: ['#map-legend'],
            text: `And the key to all those little marks is down in the corner. Close the map `
            + `(<span class="dlg-key">M</span>) and holler when you're at the store.` },
    ],
    // FEAT-288 P3b (DEC-422: "Katie needs to guide you through the shopping process, how to select an item, how to check
    // out"): parked at the store, the shop open, she is still on the line — the peanuts row and its add to cart only, then
    // check out only (discard and the cart's × locked: mom's money always covers the bag, main.js _momCash), then her
    // send-off (DEC-345, the owner's words) until you leave the shop, and her click. Mom's gas call follows (tut-gas).
    'tut-shop': [
        { speaker: KATIE, phone: true, answered: true, until: 'cart', allow: ['#svc-screen [data-act="shop"]', '#svc-screen [data-item="bagOfPeanuts"]'],
            hi: ['#svc-screen [data-act="shop"]', '#svc-screen .sv-line[data-item="bagOfPeanuts"]', '#svc-screen [data-item="bagOfPeanuts"] [data-act="stow"]'],
            text: `Got it? Pick the peanuts off the shelf: <span class="kc-kb"><span class="dlg-key">↑</span> <span class="dlg-key">↓</span> to the row, `
            + `<span class="dlg-key">Enter</span></span><span class="kc-pad">the <span class="dlg-key">D-pad</span> to the row, <span class="dlg-key">A</span></span> to open it, then add to cart.` },
        { speaker: KATIE, phone: true, until: 'bought', allow: ['#svc-screen [data-act="checkout"]'], hi: ['#svc-screen [data-act="checkout"]', '#svc-screen .sv-wallet'],
            text: `Now check out. That pays for whatever's in your cart.` },
        { speaker: KATIE, phone: true, until: 'shopshut', allow: [], hi: ['#svc-screen [data-act="close"]'], text: `You know where to go, I'll see you there!` },
    ],
    // …and the gauge. FEAT-403 (DEC-776, DEC-777): mom calls back right after Billy's call (main.js _eveningBeats), live on
    // the drive (DEC-804): the gas, first stop the station nearest the joint, and her $3 lands in the wallet on the card that
    // names it (`pays`, main.js _gasCallPaid). The owner's words (DEC-345, DEC-719), but "You're right there, honey. Back out
    // of that spot," is dropped: she now calls on the road, not at the store.
    'tut-gas': [
        { speaker: 'Mom', phone: true, live: true, text: `Hey, is everything alright? I almost forgot, when I looked over the truck last night I noticed it was plumb outta gas.` },
        { speaker: 'Mom', phone: true, live: true, pays: 'gas', hi: ['#cluster'], text: `Pull up at a pump and put three dollars in her. You can check how much is in the tank on the fuel gauge on the dashboard.` },
    ],
    // FEAT-184 (DEC-151): the handbrake held at the station's pump while money is left. PLACEHOLDER words.
    'tut-fillup': [{ speaker: 'Mom', phone: true, answered: true, holds: true, text: `Not yet, honey &mdash; put the whole three dollars in. You won't get far on fumes.` }],   // DEC-719
    // FEAT-184 stage 4, the worst day: the flat halfway home, the screen it shows on, the spare that's flat too, the tow,
    // and the shop it lands at (main.js _eveningBeats, _pickSpare, _toggleRecovery, _updateParkTriggers).
    // FEAT-288 P3a (DEC-422: "force them out of the diagnostics menu and into the inventory, force them to select the correct
    // item"): V (or the B menu's vehicle condition) and only that; then the screen to look at, its swap locked, until you
    // back out; then the inventory and the spare only, onto a corner in the picker; then the recovery menu's tow to the shop
    // (main.js _TUT_TOW). The pad's halves name hold B (kc-pad, FEAT-174).
    'tut-flat': [{ speaker: 'Mom', until: 'damage', allow: ['damage screen'], hi: ['#hud-b-hint', '#dmg-icon'], text: `Was that a bang? That's a flat, honey. Pull over, come to a full stop, set the handbrake, `
        + `and <span class="kc-kb">press <span class="dlg-key">V</span></span><span class="kc-pad">hold <span class="dlg-key" data-pad="menu">B</span> and pick Truck</span> to look at it.` }],
    // FEAT-403 (DEC-781: "swap from the condition screen"): one screen, the fix beside the trouble — its "Fit the spare", then
    // the flat corner (DEC-422's route out through Esc and the inventory is gone). The first sentence is the old card's; the
    // second is [DEFAULT] words (the owner's to change).
    'tut-damage': [
        { speaker: 'Mom', until: 'spare', allow: ['damage screen', '.ds-row', '.ds-part', '#dmg-screen [data-act="spare"]', '#dmg-screen.picking'],
            hi: ['#dmg-screen .ds-row[data-track="tireFL"]', '#dmg-screen .ds-part[data-track="tireFL"]', '#dmg-screen [data-act="spare"]', '#dmg-screen.picking .ds-pbtn[data-track="tireFL"]'],
            text: `That's your truck, part by part, and how worn each one is: green is fine, red is trouble. The front left's flat. `
            + `Put your spare on right here: <span class="dlg-key">Fit the spare</span>, then the front left.` },
    ],
    'tut-spareflat': [{ speaker: 'Mom', until: 'recovery', allow: ['recovery'], hi: ['#hud-b-hint', '#recovery-icon'], text: `The spare's flat too? Of course it is. Call a tow: `
        + `<span class="kc-kb"><span class="dlg-key">X</span> is the tow truck</span><span class="kc-pad">hold <span class="dlg-key" data-pad="menu">B</span> and pick Tow truck</span>.` }],
    'tut-tow': [{ speaker: 'Mom', text: `The tow takes you to the nearest auto shop. It's on me this time.` }],
    // FEAT-184 (DEC-151): the fix is on mom — the patch, or a mounted tire and its fitting — paid at the cart's check out
    // (FEAT-212). FEAT-305 (owner: "It should show you what buttons to click like any other menu. It should direct you to fix
    // the tire with the patch and then show you that there's (rb) a shop where you can pick up some tire plugs or even get a
    // new tire"): the patch first — the whole menu walkable (DEC-443), the next row down the tree to the front left's patch
    // ringed (the open rows lose theirs), then check out — and then the Shop tab. [DEFAULT] words (the owner writes them).
    'tut-shopfix': [
        { speaker: 'Mom', until: 'patched',
            allow: ['#svc-screen [data-act="shop"]', '#svc-screen [data-act="node"]', '#svc-screen [data-act="tab"]', '#svc-screen [data-act="patch"][data-track="tireFL"]', '#svc-screen [data-act="checkout"]'],
            hi: ['#svc-screen [data-act="shop"]', '#svc-screen:not(:has([data-act="checkout"])) [data-act="tab"][data-tab="maint"]:not(.on)',
                '#svc-screen:not(:has([data-act="checkout"])) .sv-line[data-d="0"][data-id="twbs"]:not(.on)',
                '#svc-screen:not(:has([data-act="checkout"])) .sv-line[data-d="1"][data-id="tw"]:not(.on)',
                '#svc-screen:not(:has([data-act="checkout"])) .sv-line[data-d="2"][data-id="FL"]:not(.on)',
                '#svc-screen:not(:has([data-act="checkout"])) .sv-line[data-id="FL"].on + .sv-kids > .sv-line[data-id="tire"]:not(.on)',
                '#svc-screen:not(:has([data-act="checkout"])) [data-act="patch"][data-track="tireFL"]',
                '#svc-screen [data-act="checkout"]'],
            text: `That one's on me, honey. Patch that front left tire: <span class="kc-kb"><span class="dlg-key">↑</span> <span class="dlg-key">↓</span> and <span class="dlg-key">Enter</span></span>`
            + `<span class="kc-pad">the <span class="dlg-key">D-pad</span> and <span class="dlg-key">A</span></span> down the list, then check out at the counter.` },
        { speaker: 'Mom', until: 'svcshop', allow: ['#svc-screen [data-act="shop"]', '#svc-screen [data-act="tab"]'], hi: ['#svc-screen [data-act="shop"]', '#svc-screen [data-act="tab"][data-tab="shop"]'],
            text: `A patch won't last forever. The shop has tire plugs, and even new tires: `
            + `<span class="kc-kb"><span class="dlg-key">E</span></span><span class="kc-pad"><span class="dlg-key">RB</span></span>. Then come home, it's late.` },
    ],
    // Stage 5: the night drive home after the shop.
    'tut-lights': [{ speaker: 'Mom', until: 'lights', allow: [], text: `It's pitch dark out there. `
        + `<span class="kc-kb"><span class="dlg-key">L</span> turns</span><span class="kc-pad">the <span class="dlg-key">left stick</span> click turns</span> `
        + `the headlights on. Follow the line home.` },
        { speaker: 'Mom', live: true, text: `And remember, honey: slowing down is the best way to avoid crashing.` }],   // DEC-325; FEAT-403 (DEC-804): read on the move
    'tut-park': [{ speaker: 'Mom', until: 'park', allow: [], hi: ['#poi-prompt'], text: `Pull over and park out front, in the marked spot. Come to a full stop, then `
        + `<span class="kc-kb">tap <span class="dlg-key">Space</span></span><span class="kc-pad">tap <span class="dlg-key" data-pad="brake">RB</span></span> to set the handbrake.` }],
    // At hers that night, when her sleep card opens: glad you're home safe (DEC-325), then hunger and energy (DEC-315: the
    // owner's words; true of day.js — past the last meal's hold energy drains faster than an hour per hour, and low energy
    // is sleepy, tired, exhausted), then her bed.
    'tut-home': [{ speaker: 'Mom', text: `There you are! I'm so happy you're home, and safe.` }],
    'tut-hungry': [{ speaker: 'Mom', text: `Oh my, you must be hungry by now. Just be careful: when you get hungry you run out of energy `
        + `really quickly, and then you get tired.` }],
    'tut-moms': [
        { speaker: 'Mom', text: `You can always rest here. It's better than sleeping in the truck.` },
        // FEAT-339 (DEC-024; owner 2026-11-17): the parked clock. PLACEHOLDER words (the owner writes them).
        { speaker: 'Mom', text: `And here's a secret, honey: while you're parked with the handbrake up, time doesn't pass, unless you've got a job going.` },
        { speaker: 'Mom', text: `When you're out late, find flat ground off the road and make camp. A nice spot rests you better than a bad one.` },
        { speaker: 'Mom', text: `And first thing tomorrow, go get your last paycheck from work.` },   // DEC-422: mom's, not Katie's
        // DEC-357 / DEC-426 (Q1): the last card, as it waits for the night: sleep, the slider and its Sleep only (grayed
        // until the slider reads the alarm, main.js _syncSleepRow); "leave" is locked.
        { speaker: 'Mom', until: 'slept', allow: ['#cp-sleep', '#cp-hours', '#cp-sleep-go'], hi: ['#cp-sleep', '#cp-hours', '#cp-sleep-go:not(:disabled)'],
            text: `Sleep is how a day ends. Set your alarm clock for {alarm}: pick sleep and slide it until it reads wake {alarm}, then sleep. The bar shows how rested you'll wake up.` },
    ],
    // The morning: breakfast at hers (it feeds you), then mom's word about the paycheck (DEC-422).
    // FEAT-184 stage 5: breakfast is yours to eat — one of her packed lunches, from the inventory. DEC-422/426 (Q4): she hands
    // them over here (main.js grants four as you wake at hers), you eat one and leave with three; nothing else in the bag.
    'tut-breakfast': [{ speaker: 'Mom', until: 'lunch', allow: ['inventory', '.inv-slot[data-id="packedLunch"]', '#inv-screen:has(.inv-slot.sel[data-id="packedLunch"]) [data-act="use"]'],
        hi: ['#hud-b-hint', '#inv-icon', '#cp-item', '.inv-slot[data-id="packedLunch"]'], text: `Morning! I packed you some lunches for the road. Eat one before you go &mdash; `
        + `you'll run out of steam early on an empty stomach. Open your inventory, `
        + `<span class="kc-kb"><span class="dlg-key">Tab</span></span><span class="kc-pad">hold <span class="dlg-key" data-pad="menu">B</span> and pick the inventory</span>, then a packed lunch.` }],   // FEAT-403 (DEC-782) [DEFAULT]: the page's key named
    // FEAT-184 (DEC-153, DEC-326): after breakfast, mom's reminder (DEC-422: it was Katie's) — the last drive on rails, back to the joint for the check.
    'tut-morning': [{ speaker: 'Mom', text: `Now go get that paycheck, honey. Drive safe.` }],
    // FEAT-229 (DEC-305): parked at her door on the firing day, her hand-over — she tosses Larry's old pack out her front
    // door — then the pick-up lesson. The hand-over is the owner's words (tidied only in capitals and punctuation); "a
    // couple bucks" is the peanuts' price plus the gas money she does not mention (DEC-306). The pick-up lesson is a
    // PLACEHOLDER; its keys are the game's (D-pad ↓ / G).
    // FEAT-395 (DEC-713): the errand is her job now, and she dangles the reward (the owner's words, in full sentences; DEC-714).
    'tut-handover': [{ speaker: 'Mom', text: `Your uncle Larry left his pack here. I'll give you some spending money if you take it over to him. Also, here's a couple bucks for food.` }],
    // FEAT-395 part 1 (DEC-713, DEC-705): her job's card is up (main.js _openTutJob) — the clock and the rank (the owner's
    // words), then take it; only accept acts (DEC-443), and a decline just opens it again.
    'tut-joboffer': [{ speaker: 'Mom', until: 'accepted', allow: ['#mp-accept'], hi: ['#mp-accept'],
        text: `If you want to maximize your reward, watch the clock. The rank shows you what kind of tip you'll get. `
        + `Take the job with <span class="kc-kb"><span class="dlg-key">Enter</span></span><span class="kc-pad"><span class="dlg-key">A</span></span>.` }],
    // …taken: dropping a job, one line, never a forced step (DEC-705; the owner's words). The keys are the game's
    // (gamepad.js: J twice parked, or the B list's last row), and dropping is locked in the tutorial (src/tut-gate.js).
    'tut-abandon': [{ speaker: 'Mom', hi: ['#job-block'], text: `And if a job gets away from you, honey, you can drop it. No harm done, but you won't get paid. `
        + `<span class="kc-kb">Park and press <span class="dlg-key">J</span> twice.</span><span class="kc-pad">Park, hold <span class="dlg-key" data-pad="menu">B</span> and pick abandon job, then <span class="dlg-key">A</span>.</span>` }],
    // …and on the road, the job details folded away: how to bring them back. [DEFAULT] words (the dive's t-details is unanswered).
    'tut-details': [{ speaker: 'Mom', until: 'details', allow: ['#jobdet-row'], hi: ['#hud-b-hint', '#jobdet-row'],
        text: `Forget where you're going? <span class="kc-kb">Press <span class="dlg-key">N</span></span><span class="kc-pad">Hold <span class="dlg-key" data-pad="menu">B</span> and pick job details</span> to see the job again.` }],
    // The morning after, at hers: she gives the difference up to the starting money (DEC-713), when there is one. [DEFAULT] words.
    'tut-topup': [{ speaker: 'Mom', text: `And here's a little extra spending money, honey, so you've got something to start out with.` }],
    'tut-pickup': [{ speaker: 'Mom', until: 'pickup', allow: [], hi: ['#poi-prompt'], quest: 'pack', text: `<span class="dlg-key">Park</span> next to it and `
        + `<span class="kc-kb">press <span class="dlg-key">G</span></span><span class="kc-pad">press <span class="dlg-key">D-pad ↓</span></span> `
        + `to load anything loose nearby. Then run it over to Larry's.` }],
    // DEC-345/346: at the waypoint Katie calls (the owner's words), then she walks you through the camp: the camp menu, the
    // vibe bar's four terrain segments (camp.js VIBE_W: flat, view, shade, water), then the snack. Her camp instruction is
    // the owner's (DEC-355; the keyboard's half names its own key, Z, as every line by input does, FEAT-174); she stays on
    // the line through the hunt (`holds`) and the vibe cards hang up. The vibe cards are PLACEHOLDER words.
    'tut-ranch': [
        { speaker: KATIE, phone: true, text: `Oh, you're already there? I'm just a couple minutes out. Go ahead and find a good spot. I'll just pull over where I see your truck.` },
        // FEAT-395 (DEC-713): the owner's line; the pad learns the B list, the keyboard its hotkey.
        { speaker: KATIE, phone: true, holds: true, until: 'campmenu', allow: ['camp'], hi: ['#hud-b-hint', '#camp-icon'], text: `<span class="kc-kb">Press <span class="dlg-key">Z</span></span><span class="kc-pad">Hold <span class="dlg-key" data-pad="menu">B</span> and select the camping menu</span> `
            + `to look for a campsite. Then drive slowly down the road and look for the best site. Anything flat enough will do!` },
    ],
    // FEAT-403 (DEC-804): read during the hunt, on the move — live cards.
    'tut-vibe': [
        { speaker: KATIE, phone: true, answered: true, live: true, text: `See that bar? That's the vibe. The yellow is how flat it is &mdash; that counts the most, you don't want to roll out of the tent.` },
        { speaker: KATIE, phone: true, live: true, text: `Orange is the view, green is shade from the trees, and blue is water close by. `
            + `Fill the bar as far as you can, then park and make camp.` },
    ],
    // DEC-355: at camp the side menu is not there (B is the card's back), so she names the camp card's own button.
    'tut-campmade': [{ speaker: KATIE, until: 'snack', allow: ['inventory', '.inv-slot[data-id="bagOfPeanuts"]', '#inv-screen:has(.inv-slot.sel[data-id="bagOfPeanuts"]) [data-act="use"]'],
        hi: ['#cp-item', '.inv-slot[data-id="bagOfPeanuts"]'], text: `Nice spot! Go ahead and break out that snack: select <span class="dlg-key">inventory</span> and eat the peanuts.` }],
    // DEC-324 → DEC-347: what now, the expedition camp and its good deeds (DEC-236's cards 2–4 in her voice), and the
    // send-off (DEC-422: the paycheck is mom's) — now said in person, she having pulled over by your truck (no model is drawn). {dir} and
    // {deeds} are filled from the game, as RUN_INTRO's are (main.js _fillCamp).
    'tut-katie': [
        { speaker: KATIE, text: `So what are you gonna do now that you don't have a job?` },   // DEC-355: in person, no opener
        { speaker: KATIE, text: `Say, I hear there's an expedition camp up at the old {dir} road. I think they're looking to make a new supply route. `
            + `I heard them say they'd take anyone with {deeds} good deeds to their name.` },
        { speaker: KATIE, text: `Don't expect it to be easy if you join up with them, but it might be the best way to get connected back up with the outside world.` },
        { speaker: KATIE, text: `Getting a good deed is as simple as taking delivery jobs and keeping the pace. Damage fragile cargo and it comes out of your pay. Break it and you get nothing. `
            + `Listen closely to the customer, because they'll tell you exactly what they need.` },
        { speaker: KATIE, text: `The customer will also tell you the base pay ahead of time. Usually they tip better if you drive better. Some folks might even `
            + `throw in an item.` },
        { speaker: KATIE, text: `Well, I better get going. Break camp whenever you're ready, and head on home.` },   // DEC-422: the paycheck is mom's
    ],

    // DEC-821: drafted by a lane 2026-12-22, the owner edits these. The calls on the three silent drives, live cards read on
    // the move (data/tutorial.js DRIVE_CALLS says which drive, main.js _driveCall when). A longer call starts only where it
    // still ends before the stop; test/tut-gate.mjs fails when one no longer fits its drive.
    // To Larry's with the pack, the job's clock running: mom, what a letter costs.
    'tut-callrank': [
        { speaker: 'Mom', phone: true, live: true, text: `Hi honey, it's just me. I forgot to tell you how the tip works.` },
        { speaker: 'Mom', phone: true, live: true, hi: ['#job-block'], text: `See that clock? You start out on an S, and an S gets you the whole tip.` },
        { speaker: 'Mom', phone: true, live: true, text: `The second it slips to an A, some of that money is gone. It's the same every time it drops another letter.` },
        { speaker: 'Mom', phone: true, live: true, text: `But a quick A pays the same as a slow one, so the S is the one worth hurrying for.` },
        { speaker: 'Mom', phone: true, live: true, text: `And if you miss it, don't you go flying off the road over it. Just hold on to the letter you've got.` },
    ],
    // To the peanuts: Katie, still on the line from tut-picnic (`answered`) and on it into tut-shop (`holds`). What a good deed
    // is and what counts as one; what they open stays hers to tell at the picnic (tut-katie). {deeds}: main.js _fillCamp.
    'tut-calldeeds': [
        { speaker: KATIE, phone: true, answered: true, live: true, hi: ['#run-hud'], text: `I'm still here! Hey, see where it says get {deeds} good deeds, up in the corner?` },
        { speaker: KATIE, phone: true, live: true, text: `When you do right by somebody around here, word gets around. That's a good deed.` },
        { speaker: KATIE, phone: true, live: true, text: `Finish a job with a B or better and you get one. A C only gets you half.` },
        { speaker: KATIE, phone: true, live: true, text: `Your uncle's pack was off the books, so that one didn't count. The offer always tells you if a job is like that.` },
        { speaker: KATIE, phone: true, live: true, holds: true, text: `I'll tell you what they're good for when I see you. It's kind of a big deal.` },
    ],
    // The morning, to the last paycheck: Katie (DEC-349: her morning call opens "Morning, Billy!"), the flat explained and the
    // camp on the map. What to buy is Larry's alone to say (DEC-805), and the paycheck is mom's (DEC-422).
    'tut-calltires': [
        { speaker: KATIE, phone: true, live: true, text: `Morning, Billy! Your mom told me about the flat. And then the spare was flat too? That's rough.` },
        { speaker: KATIE, phone: true, live: true, text: `Tires wear down just from driving on them. Once one is worn past half, it pops a lot easier.` },
        { speaker: KATIE, phone: true, live: true, text: `So take a look at yours before you go jumping off anything.` },
        { speaker: KATIE, phone: true, live: true, text: `Oh, and the expedition camp is already on your map. Once you've got your {deeds} good deeds, that's where you take them.` },
        { speaker: KATIE, phone: true, live: true, text: `Okay, I'll let you drive. I think you're going to be good at this.` },
    ],
}

// ── FEAT-396 (DEC-826): the free-play story beats ───────────────────────────────────────────────
// Main beats, every run, short, live cards over the drive (DEC-695); src/story-beats.js says when, main.js _beatTick plays
// them. World and character, never an instruction (DEC-692). "owner" = his words (DEC-714 / DEC-715), capitals and a full stop
// added, his spelling kept (DEC-277); [DEFAULT] = a lane's draft of 2026-12-22 for him to edit. {deeds} / {dir}: main.js _fillCamp.
const HANG = `You're getting the hang of this. Its a wonder you ever decided to work at that burger shop in the first place.`   // owner
export const BEATS = {
    'beat-firstjob': [
        { speaker: 'Uncle Larry', phone: true, live: true, text: `Wow, seems like people are finding you pretty handy.` },   // owner
        { speaker: 'Uncle Larry', phone: true, live: true, text: `Your mom is going to love this. I might even tell her it was my idea.` },   // [DEFAULT]
    ],
    // The second morning: mom only where you slept at hers, in person (DEC-714: never by call at camp); else Katie calls.
    'beat-morning': [{ speaker: KATIE, phone: true, live: true, text: `Good morning! ${HANG}` }],
    'beat-morning-mom': [{ speaker: 'Mom', live: true, text: `Good morning, honey. ${HANG}` }],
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

/** FEAT-148 (owner, 2026-10-31): the midnight overlay's words — the pressure is rising. The owner's lines. */
export const MIDNIGHT = { main: 'Supplies are drying up', sub: 'costs keep rising' }

/** FEAT-103: the eight words for a bearing, clockwise from north (0° = −Z, the map's up). */
export const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']

/** Sequence keys for DialogueSystem.play()'s once-per-run gate. TUT's keys are their own. */
export const DLG = {
    paperRouteIntro: 'paper-route-intro',
    runIntro: 'run-intro',
    firing: 'firing',         // FEAT-147 — also how main.js knows the run opened on the firing
    momCall: 'mom-call',
    skipped: 'opening-skipped',   // FEAT-170: the opening was held-to-skip — no first-use cards this run
    bossCheck: 'boss-check',   // FEAT-184: the skip's last check
    played: 'tutorial-played',   // FEAT-184: "play the tutorial" chosen at the intro's card
    morning: 'morning',          // FEAT-184 (DEC-153): the firing day is over; the morning goes to the joint (Katie says so: TUT 'tut-morning')
    paycheck: 'paycheck',        // FEAT-184: the tutorial's last act heard — free will from here
    larryPack: 'larry-pack',     // FEAT-184 (DEC-305): the errand's end — Larry gave you his old pack; the day goes on to the station
}
