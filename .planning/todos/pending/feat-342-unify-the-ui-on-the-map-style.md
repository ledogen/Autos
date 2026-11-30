---
id: FEAT-342
type: feature
status: open
severity: major
opened: 2026-11-29
source: owner, tracker inbox 2026-11-29 — "we need to unify the ui. lets use the map style to guide us. prompt me to pick a bunch of references i can give you to rework all the menus and styles to match."
relates: DEC-546, DEC-547, DEC-548, DEC-549, DEC-550, DEC-551, DEC-552, DEC-553, DEC-554, DEC-555, DEC-556, DEC-557, DEC-558, DEC-559, DEC-063, DEC-383, DEC-421, DEC-528, .planning/research/UI-STYLE.md, src/map2d.js, index.html
---
lane: unplaced

# FEAT-342: Unify the Roamer storyline's UI on the map's style

## Next steps
The discussion lives on a design canvas (Links). Orchestrator: add real screenshots and the remaining boards when lane s hands back its materials. Owner: pick on the canvas or in chat. No game screen changes before that.

## Summary
Every menu, card and HUD piece is reworked to one style, guided by the in-game map. The owner supplies the references.

## Tracker
- [ ] Owner's references in (card `feat342-ui-references`)
- [ ] Conflicts with DEC-063 ruled on (two families, real objects copy the object, the token palette)
- [ ] Proposal sheet: each surface, today next to the new style, approved by the owner
- [ ] UI-STYLE.md rewritten to the new style; menus and HUD rebuilt to it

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

## Open questions
- The map sidebar in the brochure style (mock-up owed on the canvas); whether the map itself gets a pass, and what.
- Which of Z, X, C, V, B is free for job details (check at build).

## Links
Design canvas (private to the owner): https://claude.ai/artifact/JpDVyzxcvHzWcJr9esVWhp
Reference images: `wip/ui-refs/` in the main checkout (git-invisible).

## Log
- 2026-11-29 — minted by the orchestrator from the inbox note.
