---
id: FEAT-342
type: feature
status: open
severity: major
opened: 2026-11-29
source: owner, tracker inbox 2026-11-29 — "we need to unify the ui. lets use the map style to guide us. prompt me to pick a bunch of references i can give you to rework all the menus and styles to match."
relates: DEC-546, DEC-547, DEC-548, DEC-549, DEC-550, DEC-551, DEC-552, DEC-553, DEC-554, DEC-555, DEC-556, DEC-557, DEC-558, DEC-559, DEC-560, DEC-063, DEC-383, DEC-421, DEC-528, .planning/research/UI-STYLE.md, src/map2d.js, index.html
---
lane: unplaced

# FEAT-342: Unify the Roamer storyline's UI on the map's style

## Next steps
Owner picked Style B for the vehicle diagnostics on 2026-12-02 (DEC-598), with the colour legend under the diagram on the left. Land `land/feat-342-diag` with that legend placement. Other open items stay as they were.

## Summary
Every menu, card and HUD piece is reworked to one style, guided by the in-game map. The owner supplies the references.

## Tracker
- [ ] Owner's references in (card `feat342-ui-references`)
- [ ] Conflicts with DEC-063 ruled on (two families, real objects copy the object, the token palette)
- [ ] Proposal sheet: each surface, today next to the new style, approved by the owner
- [ ] UI-STYLE.md rewritten to the new style; menus and HUD rebuilt to it

- [x] Round one built (DEC-566, DEC-567): double-rule gap halved (`--r-dr-gap`), BETA tag gone, scroller edge fade, one-line rows + "S rank - 02:56", OBJECTIVE band, abandoned card band, inventory + map sidebar/legend/teleport chip on Roamer
- [x] Round two built (DEC-568): side column left of the panel (one symbol wide, hold over B, keys under symbols, widens on held B / hover), tow truck symbol, details on accept, fragile style A rows, diagnostics palette; shots in `wip/feat-342/current2/` (manifest.json)
- [x] Round three built (DEC-570): Job details N, skip prompt top centre, tutorial objectives "<dist> <verb phrase>", scrollers centred on the whole tape, dock = energy/hunger left of the wallet at equal height, side list moves nothing (words to the right, Close menu row = default cursor, kb mirrors the pad, grey while moving but the tent, whole-row hover/click); shots in `wip/feat-342/current3/`
- [ ] Owner look at `wip/feat-342/current3/`; cdp-smoke / pad-e2e on main after landing (two selectors and one expected string edited blind, see Log)
- [ ] (old) Owner look at round-two shots `wip/feat-342/round2/`; cdp-smoke / pad-e2e on main after landing (not run on the branch)

## Decisions
- 2026-11-29, owner: reads like a USFS brochure, styled after USFS/USGS maps, flat colour blocks, a warmer green, slightly midwestern small town, does not pretend it is not a video game; current font unless it conflicts with USGS styling (DEC-546).
- 2026-11-29, owner: scope is the Roamer storyline only; the AUTOS main menu is the engine's and is not restyled (DEC-547).
- 2026-11-29, owner: in-run pause/settings stay AUTOS style (may be simplified to sit under any theme); Roamer cards on cream paper; real-object pieces stay, tent sign redone USGS-style, pump may move to the common colours if it keeps its spinning drums and americana (DEC-548).
- 2026-11-29, owner: the driving HUD is small paper labels; the mission information may move to a corner, several layouts to be drawn (DEC-549).
- 2026-11-29, owner: green = dry-hills olive #556B1C; palette approved; one green band; current font set by USGS rules (DEC-550).
- 2026-11-29, owner, on the HUD layouts (not a ruling yet): "i like the look of 4 the best but dont hate 2. 4 gets rid of the b side bar. spend some cycles rectifying the side menu control style with the visual style and give me a couple more permutations".
- 2026-11-29, owner, canvas comment on the job card: "needs weight if freight, type of fragile if fragile, current stock if haul, etc. use "available for" for the time limit, needs to show the modifier. to reduce the amount of text we can use hover expands to describe the mission modifier, maybe the haul stock information, etc. show me a card for each mission type in the next rev". Drawn on the canvas board Cards (six mission types).
- 2026-11-29, owner: ink tent on a paper chip; pump per the proposal; accents = double rule + rubber stamp; dry-hills olive everywhere (DEC-551).
- 2026-11-29, owner: job block bottom left; wallet, time, energy and hunger always visible; room for a minimap top left; layouts 1 and 3 removed (DEC-552).
- 2026-11-29, owner: side menu = symbol row in the job block (permutation C); job details open from a row in the hold-B menu, click or one key on mouse and keyboard (DEC-553).
- 2026-11-29, owner: job card keeps both time rows; on a controller the cursor starts on Accept, D-pad up walks the expandable items, detail opens after a short pause; allow for pages; no Decline button (DEC-554).
- 2026-11-29, owner: red band for trouble cards; details key = first free of Z, X, C, V, B; pay and deed plain ink; hover mark stays; rank timer, hunger and energy are one creeping scroller under a top arrow, the creep is the only warning (DEC-555).
- 2026-11-29, owner: energy and hunger scrollers get colours; job-details row only in the open hold-B menu; job card = long Accept + narrower Back with the B glyph; controller prompts use round glyphs (DEC-556).
- 2026-11-29, owner: abandon job = the lowest row of the hold-B menu, reached with D-pad down; no B+up (DEC-557).
- 2026-11-29, owner on the red trouble-card example: "9 looks right". Scroller colours moved behind the state words at his word (olive, mustard #A8862A, orange #B5622A, red); the two new colours await his sign-off.
- 2026-11-29, owner: scroller colour ramp accepted, more vertical separation between scrollers (DEC-558). Every item on the canvas is now decided.
- 2026-11-29, owner: rank scroller coloured, S blue then A-D olive to red; scrollers share one geometry; "go for it" on writing the build plan (DEC-559).
- 2026-11-29, owner, signing off the canvas ("happy with it"): "i also wanna match the map sidebar to the stule and maybe take a pass over the map itself too." Map sidebar is in scope; the map itself is a maybe, to be mocked first.
- 2026-12-02, owner (card feat342-diagnostics-style, DEC-598): "Style B: list on the right, wide; detail under the list (agent's pick)". Note: "this. its cleanest. move color legend to under the diagram (left side)".

## Build plan (2026-11-29, planning agent; APPROVED by the owner 11-29, DEC-560; calls 1b 2a 3a 4b 5a). Mock-up copies: `CarGame-feat342/wip/feat-342/mocks/`
Mock-ups are the spec: session scratchpad `roamer-ui/project/*.dc.html` (also on the canvas). Mock px x 1.23 = real px at Small.
- **Stage 0, scope class.** `body.roamer` on while a story run is live: on at `storySystem.enter` (main.js ~10377), off at the exit cleanup (~10160). Every new rule is prefixed with it. Pause and settings reset the tokens on themselves (DEC-548).
- **Stage 1, style guide + tokens.** Roamer section in `.planning/research/UI-STYLE.md`; tokens in index.html `:root`; under `body.roamer` re-point the existing tokens (`--hud-bg`, `--card-bg`, `--text*`, `--line*`, `--accent-story`, `--money`, `--bad`, `--accept`) so most story CSS flips with no per-rule edit.
- **Stage 2, job cards.** `#mission-panel` (index.html ~1811-1848, chrome CSS ~443-607), `_renderMissionUI` 'offer' (main.js ~7957), `OfferBoard.card()` (offer-board.js ~1058) gains an additive `rows: [{label, value, detail}]`. `#mp-prev/#mp-next` become the pager, `#mp-decline` becomes the narrow Back (already Esc / pad B). New: focusable expandable items, double rule, ACCEPTED stamp. Risk: `#mp-body` is rewritten at 10 Hz (drops focus): key the repaint like `_updateJobPromise`. `#paper-panel` is the sixth card.
- **Stage 3, HUD + hold-B menu + scrollers.** New `#job-block` bottom left; MOVE the existing nodes (`#mission-hud .hud-text`, `#job-promise`, `#rank-timer`, `#hud-icons`). hud-menu.js: "Job details" first row, abandon last, `#hud-menu-label` removed; B+up print removed (gamepad.js ~152, `.bh-abandon`). Scrollers: one pure `tapeX(value, boundaries, cellW)` in src/rank-timer.js for rank, energy, hunger; colours in `STAGE_COLOR`/`HUNGER_COLOR` (day.js ~126) and `RANK_COLOR` (economy.js ~244). Job details sheet reuses Stage 2 `rows`; keyboard key **B** (the only free one of Z, X, C, V, B). Risks: `--job-stack-b` alert anchor, `#skip-hint` bottom left, Big overrides at index.html ~61, tutorial highlight ids must survive.
- **Stage 4, trouble cards.** `data-trouble` on `#mission-panel` set by `_expiredCard` / the failed 'done' case; damage-screen.js injected CSS gets `body.roamer` rules.
- **Stage 5, tent sign.** `#camp-icon` SVG fills to `currentColor`, ink on paper.
- **Stage 6, pump face.** `#pump-display` CSS only (index.html ~722-758); drums untouched. The 3D pump model keeps its own colours.
- **Stage 7, map sidebar.** `#map-side` DOM/CSS (index.html ~1567-1623; rows built in map2d.js ~1089). The LEGEND and CONTROLS boxes are canvas drawing (map2d.js ~3387-3520), not CSS.
- **Stage 8 (optional), the map itself.** All canvas constants in src/map2d.js (`LEGEND_GREEN`, `LEGEND_GOLD`, `COLLAR_CREAM`, label font Open Sans). The map is shared with free roam, so a Roamer-only look needs a flag.
- **Checks.** Gates: rank-timer (greps index.html CSS), tut-gate (highlight ids), offer-board, economy (`RANK_COLOR` hex), paper-route. Browser: cdp-smoke and pad-e2e have blocks for the B+up abandon, `#hud-menu-label`, `#job-stack`, `#hud-icons` that must follow.

### Conflicts with older rulings (owner calls, on card `feat342-build-calls`)
1. DEC-298 + FEAT-87 rank-timer extras (46 px letter tile, live Deed/Item rows, gate mark, "bonus lost"/"too slow" beats, glow, heartbeat) vs DEC-555 "creep only".
2. DEC-528 boss HUD ("distance remaining shown at the top") vs DEC-552 job block bottom left.
3. FEAT-233 note "the 2D pump display stays as is" (2026-11-16) vs DEC-551 pump proposal.
4. Is an ABANDONED job a trouble card (red), or only failed / expired / damage?
5. Hold-B menu wraps today: up from the top row lands on abandon. Clamp, or keep the wrap.
Orchestrator defaults unless told otherwise: scenarios and the paper scenario get the Roamer style (they are story runs); DEC-119 wording "based on speed" stays; text sizes snap to the existing type scale (12 px floor); the job block's pay is plain ink like the card, the wallet stays money green; Ventura Highway shows its RB glyph as a pill; the family diamond stays on the card band (DEC-421) pending canvas item 12.

## Open questions
- The map sidebar in the brochure style (mock-up owed on the canvas); whether the map itself gets a pass, and what.
- (answered, DEC-570) Job details key: N.

## Links
Design canvas (private to the owner): https://claude.ai/artifact/JpDVyzxcvHzWcJr9esVWhp
Reference images: `wip/ui-refs/` in the main checkout (git-invisible).

## Log
- 2026-11-29 — minted by the orchestrator from the inbox note.
- 2026-11-29 — lane s, stages 0-2 on `land/feat-342-roamer-ui` (78bdb92b, 88c9f9c8, d8007881 + gate fix): `body.roamer` (onRegionLive..onRegionExit), `--r-*` tokens + UI-STYLE section 8, job cards (rows table, expand boxes, pager, Back, ACCEPTED stamp, paper card on the same builder). Portraits dropped from the card. Shot pair in `wip/feat-342/s2-offer-*.png`. Unverified: pad cursor/rest, the other five types by eye, result cards. Stage 3 next.
- 2026-11-29 — lane s, stage 3 on `land/feat-342-roamer-ui` (dd023daf + follow-up): job block, scrollers (`tapeX`, one geometry for rank / energy / hunger, new colours), hold-B list (details first, abandon last, no wrap, no B+up), details sheet (click / B key / menu row), stage-2 touch-ups. Removed: letter tile, live Deed/Item rows, glow, heartbeat (heartbeat-audio.js deleted), `closeAfterDS`. 65 affected gates green; heavy world gates skipped. Shots `wip/feat-342/s3-*.png`. Unverified: cdp-smoke / pad-e2e edits (blind), Big UI, a real pad, a courier job's rank bar live, Ventura pill.
- 2026-11-29 — lane s, stages 4-6 + stage-3 fixes on `land/feat-342-roamer-ui`: red band via `data-trouble` (expired / out of papers; abandoned stays olive) + damage screen; action chips ink on paper (symbols in currentColor, tent plain / ready = parked / on = olive border); pump face on the palette (stars, blue rule); scroller window track; hold-B abandon row has a symbol and a capital; FEAT-120 heartbeat row retired. 12 affected gates green (rank-timer, tut-gate, economy, offer-board, ...); heavy world gates + cdp-smoke not run. Shots `wip/feat-342/s46-*.png`. Unverified: a real failed card (forced by DOM), the damage screen filled, Big UI, pad.
- 2026-11-30 — owner drove stages 0-6 on :3893 (card `feat342-roamer-ui-drive`, no option picked, note only): "Overall it's pretty good", but it does not quite match the boards. His points, to workshop on the canvas, none a ruling yet: (1) no coloured band on the bottom-left job block, even with a mission; (2) the opening objective ("1.3 mi to Mom's, park at her door") is very bold and wraps awkwardly; a mission should use the mission-card font, maybe a double rule under it; (3) with keyboard prompts the symbol row leaves awkward empty space; do not shrink the width; the box looks better with a mission in it; (4) he prefers the mock's symbols (simpler, smaller, unframed) but will not lose the hotkeys; (5) the cream palette at night: he expects an automatic night mode from twilight (darker paper and the greyed scroller track; bands and red/yellow/green stay); the map at night was fine before. Ask: put the CURRENT UI on the canvas, every screen (no mission, map, etc). Capture agent started (Sonnet), output `wip/feat-342/current/` in CarGame-feat342. NOT landing: the branch stays off main until the workshop settles.
- 2026-11-30 — workshop round one: DEC-566 (map picks 11a, 12a, 13 a+d; double rule gap halved) and DEC-567 (objective band and wording, unframed symbols, faded scroller edges, inventory restyle, rank timer line then scroller, one-line rows, details shown after accept, no beta tag, abandon from the hold-B list while parked). Canvas round two holds the open picks: side menu as a column, night dimming, fragile bars x3, diagnostics colours x3.
- 2026-11-30 — lane s, round one built on `land/feat-342-roamer-ui` (main merged first; STAGE/HUNGER/RANK colours now in ui-colors.js). DEC-566 + DEC-567 items 1-8 (symbol row, hold-B layout, night, fragile bars, diagnostics untouched). 29 affected gates green before the last edits; tut-gate / offer-board / rank-timer / economy / inventory re-run green after. cdp-smoke line 2614 edited for the shorter objective text (not run). Shots `wip/feat-342/round2/` (drivers r.mjs, r2.mjs). Unverified: pad on the new rows, cdp-smoke, pad-e2e.
- 2026-11-30 — canvas comments (owner): halved double rule approved; faded scroller style approved; the reset symbol "should be a tow truck symbol"; the side column "only works if it's the width of the symbols and no wider. The solution for gamepad is put hold above B vertically… I like expand on keyboard B and hover". Board R2Menu redrawn to that; open: key letter under the symbol or as a corner tag. Not yet a decision record: the column itself is settled by the next pick.
- 2026-11-30 — canvas comment (owner), fragile readout: "pick style A" (two rows with horizontal bars: Cargo % and Shock on a track marked 1 % / 10 % / 100 %). Goes into the round-two decision record with the column, diagnostics and night picks when those are in.
- 2026-11-30 — canvas comment (owner), vehicle diagnostics: "A is the most readable at a glance. sorry to r/g colorblind players. we can add an accessibility option to change the color scale" (palette fills olive / mustard / orange / red with ink outlines). The colour-scale accessibility option is an idea, not asked for now: no ticket until he says so.
- 2026-11-30 — DEC-568 written (round two: column one symbol wide, hold above B, keyboard hold-B and hover expand, tow truck, fragile A, diagnostics A, no night mode). Build of it waits for the PERF-57 bench to finish (quiet machine). Open: key placement, red band scope, out-of-time band.
- 2026-11-30 — owner in chat: "6. that bogus card. 7. sounds good." So the red band on trouble cards stands (DEC-555), and an out-of-time job keeps its olive band with red text, as built (the orchestrator's reading of "sounds good"; read back to him). Only open pick: keyboard key placement in the column.
- 2026-11-30 — lane s, round two built (DEC-568) on `land/feat-342-roamer-ui`: #job-block is a flex row (#hud-icons column | #jb-panel); column 34 px at rest, widens on `body.hud-menu-on` (pad) or `body.hud-list` (keyboard B held, mouse hover, armed abandon); tow truck symbol, "Tow truck" row; details auto-open at accept, fold on leaving `staging` or opening the list; fragile rows via --jg-v/--jg-pos/--jg-h; damage bands via --ds-* vars. **C clashes**: camera.js C cycles chase/hood, so Job details has no key (list row or click). DAMAGE = felt g of the latest hit (peak held 1 s, log scale vs the 1/10/100 % cost marks), HEALTH = the load's condition: the orchestrator's reading was right; rows read Shock and Cargo. Shots + manifest in `wip/feat-342/current2/`; haul offer unreachable by teleport (firewood yard), listed missing.
- 2026-11-30 — canvas comments (owner) on the redrawn column board: on frame 2 (keyboard, key letter under each symbol) "this one is cleanest key indicators"; on frame 4 (controller, hold stacked above the B glyph) "love this". The orchestrator reads the first as the key-placement pick: under the symbol. That is what the round-two build already makes. No design pick is open.
- 2026-11-30 — round two (DEC-568) built on `land/feat-342-roamer-ui` (0d55d78a..38dab40e): column 34 px at Small / 47.6 at Big, 14 affected gates green, `vite build` passes. cdp-smoke and pad-e2e not run and not edited. C clashes (camera chase/hood, map pan): Job details has NO keyboard key until the owner picks one. Shots in the branch's `wip/feat-342/current2/` (56 + 31 crops, manifest). Missing shots: haul offer, out-of-time result card, pad list with no job while parked. Canvas wiped to this build only at the owner's word. Card `feat342-round2-drive`.
- 2026-11-30 — round three (DEC-570) built, branch @ a231c02a, then a049fd5f (orchestrator: the damage screen's cursor ring is ink in Roamer; it was the one System-green stroke, the owner asked why). 14 affected gates green, build ok. Blind test edits: cdp-smoke (B list's first pick is `close-icon`; ranch objective regex distance-first), pad-e2e (`#hud-b-hint .kc-pad`). Shots `wip/feat-342/current3/`. Open for the owner on card `feat342-round3-drive`: Job details grey in motion, 36 px row pitch, tutorial objective wording, the B quick tap now doing nothing.
- 2026-11-30 — lane s, round three (DEC-570) built on `land/feat-342-roamer-ui`. Side column: every row one 36 px box (hold row 40), column 44 px, list rows grow right to 280 px over the panel, nothing moves (measured identical shut/open, Small and Big, kb and pad). Close menu is the default cursor; kb B held walks with arrow Up/Down (swallowed in capture so they do not steer), release picks. `body.rolling` greys all symbols but the tent. N = Job details. Tutorial strings in main.js `_renderMissionUI` (agent wording, owner edits). 14 affected gates green (--serial), `vite build` ok. Blind test edits: cdp-smoke B-list first row = close-icon, ranch objective regex; pad-e2e `#hud-b-hint .kc-pad`. Haul offer card still unreachable (firewood yard is a drop POI; the prompt never turns to shop).
- 2026-12-01 — orchestrator: rounds two to four landed on main; smoke and pad test green; diagnostics A/B built on land/feat-342-diag, awaiting the owner's pick.
- 2026-12-02: owner picked diagnostics Style B (DEC-598); legend moves under the diagram, left side. Branch land/feat-342-diag not on main yet.
