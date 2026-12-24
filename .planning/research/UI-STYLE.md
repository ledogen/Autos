# UI Style — the 2D layer

The rules for everything drawn over the world: menus, HUD, cards, prompts, the map's chrome. The 3D
look is `ART-STYLE.md`; this is its sibling for the screen.

**Baselined 2026-10-20 from what was already shipped** (owner ruling the same day). Nothing here is
a new look: it names the language the game already speaks so new UI stops inventing near-copies of
it. Where today's code disagrees with this file, this file is the target.

**Where the tokens live:** the `:root` block at the top of `index.html`'s `<style>`. They are CSS
custom properties (named values declared once, used as `var(--key)`). They work in `index.html`, in
the CSS strings that `damage-screen.js` / `inventory-screen.js` inject, and in inline
`style="color:var(--money)"` markup built by JS. **Canvas drawing cannot read them.** The map,
gauge cluster and debug plots set colours in JS and stay outside this palette. Never pick a value
"close to" an existing one: that habit is how the game ended up with four "press this" yellows.

## 1. One family: paper (DEC-637)

**Everything is paper** (owner, 2026-12-04: "Free Rome's driving HUD should drop the dark look and adopt paper. Everything should
be paper. Just get rid of the autos style we were maintaining."). There is ONE look, the Roamer's (§8), in every mode: menus,
pause, settings, free roam's HUD and cards, story. The old dark "System / AUTOS" set (black glass panels, `#00ff88` green) is
deleted: `body.roamer` is on from page load (index.html `<body>`), so every rule prefixed with it applies everywhere.

Two accents remain, picked by who is talking, not by where the element sits:

| Accent | Who is talking | Where | Token |
|---|---|---|---|
| **System** | The game as software | boot splash, main menu, pause, settings, run setup, seed prompt, load caption | `--accent-system` = olive (the title, the focus bar, slider fills) |
| **Story** | The world, talking to the driver | offer, camp, paper, dialogue and scenario cards; the run HUD; prompts | `--accent-story` = blue, on the card title and the speaker name |

Developer chrome is outside this guide: the debug HUD (`#hud`, its own `--dev` green), lil-gui, stats,
the debug plots and the damage diagnostic readout (`damage-hud.js`). It takes the pinned font, and
nothing else here applies.

## 2. Real objects copy the object

If a UI element *represents a real-world thing*, it looks like that thing: its colours, its
material, its typography. Everything else is a paper card (§8). This is the screen-side version of
ART-STYLE's "man-made objects are saturated".

- **Reference piece: the pump face** (`#pump-display`, FEAT-50). It copies the gauge on
  `gas-pump.glb`: black bezel, red GASOLINE band, cream face, mechanical drum digits.
- The camp tent icon is the National Park Service tent sign: white stencil on NPS brown.

The gauge cluster (`cluster.js`) is a real object too: an instrument face drawn on a canvas.

Real-object elements are exempt from the token palette, the type scale and the minimum font size,
because the object sets them. They still use the pinned font unless the real object clearly does
not (the pump's drums are mono anyway).

## 3. Tokens

These are the role tokens. Since DEC-637 every one of them points at a Roamer palette token (§8), which
holds the only raw values; the old dark values are gone. The "Replaces" columns are history: the
drifted copies the 2026-10-20 baseline folded in.

Every text, line and meaning colour is a token. Shading may stay literal: shadows, gloss
gradients, and translucent tints of a token colour (e.g. `rgba(255,159,67,0.14)` behind a `--poi`
border).

### Surfaces and lines

| Token | Value | Use | Replaces |
|---|---|---|---|
| `--hud-bg` | `--r-paper` | Readouts: mission HUD, wallet, energy, GPS | 0.55, 0.62, 0.66 |
| `--card-bg` | `--r-paper` | Things you *read*: mission, paper, dialogue and scenario cards | 0.72 |
| `--menu-bg` | `--r-paper` | Menus: pause, seed prompt, camp card, the boot splash | 0.82 |
| (wash) | `--r-paper` 70 % + `--r-rule` 30 %, opaque; `--r-dim` 5 px edge band | The main menu's cut page (FEAT-365, DEC-647; rules in index.html). The load caption keeps `--r-paper` toward transparent | the old `rgba(4,7,10,α)` scrim |
| `--line` | `--r-rule` | HUD box border, dividers | `#3b4753`, `#3a4650`, `#2c343d` |
| `--line-card` | `--r-ink` | Card / modal border | `#444` |
| `--line-control` | `--r-ink` | Button border, bar outline | `#555` |
| `--line-hover` | `--r-olive` | Hovered button border | `#888` |

### Text

| Token | Value | Use | Replaces |
|---|---|---|---|
| `--text-bright` | `--r-ink` | The number that is the news, hovered text | `#fff` |
| `--text` | `--r-ink` | HUD readouts | — |
| `--text-body` | `--r-ink` | Card and menu body text | `#cccccc`, `#d8d8d0`, `#b9c4cd` |
| `--text-dim` | `--r-dim` | Secondary lines, labels | `#8fa0b0`, `#9fb3c8`, `#a8b0b8` |
| `--text-faint` | `--r-dim` | Hints, footers, placeholders | `#55636f`, `#6b747d` |

### Meaning colours

One colour, one job. The JS palettes (`RANK_COLOR`, `STAGE_COLOR`, `FAMILY_COLOR`) already share
this ramp. The CSS drifted from it; the CSS is what moves.

| Token | Value | Means | Replaces |
|---|---|---|---|
| `--accent-system` | `--r-olive` | System accent (§1) | `#00c870` |
| `--accent-story` | `--r-blue` | Story accent, navigation and GPS | `#7fc3ff` |
| `--key` | `--r-mustard` | "Press this": key glyphs, countdowns, good deeds | `#ffd54a`, `#ffd43b` |
| `--money` | `--r-money` | Money, GO, a hit, good news | `#2fe6ff`, `#7ed957` |
| `--accept` / `-text` | `--r-olive` (both) | The affirmative button | — |
| `--warn` / `-line` / `-text` | `--r-orange` (all) | Caution that is not failure: load verdicts, refused seed, a missed throw | `#ffd43b` |
| `--bad` / `-line` / `-text` | `--r-red` (all) | Failure, abandon, overload, damage | `#ff6b6b`, `#ff6b5b`, `#ff8f7a`, `#c0392b`, `#e0705c` |
| `--poi` / `-text` | `--r-orange` (both) | Points of interest, recovery | `#ff7a18`, `#ffd9a8` |
| `--haul` | `#9b5fd1` | The haul mission family's diamond (DEC-421, owner 2026-11-18: purple may designate a mission type). Not for anything else | — |
| `--camp` / `-text` | `--r-mustard` (both) | Camping (map casing, tent "on", camp prompt) | — |
| `--dev` | `#00ff88` | Developer chrome only (the debug `#hud`); never on a player-facing element | the old `--accent-system` |
| `--rarity-common` | `#8a929b` | Part rarity: common, the tint behind a part's icon (owner, 2026-10-20: gray) | — |
| `--rarity-uncommon` | `#4fa35a` | Part rarity: uncommon (green) | — |
| `--rarity-rare` | `#3f7fd6` | Part rarity: rare (blue) | — |
| `--rarity-legendary` | `#e0892c` | Part rarity: legendary (orange) | — |

The `--rarity-*` tokens are set in JS, not in `:root`: `RARITY_COLOR` in `src/ui-colors.js` is their one copy (§3 domain palettes), tinted with an alpha suffix behind icons.

The `-text` variant is the light tint used for body text on that colour's panel. The `-line`
variant is a darker border for a resting state.

On paper `--key` and `--camp` are the same mustard and `--warn` is orange, so "press this" and
caution still never share a colour. **Do not add a third yellow.**

### Domain palettes: one owner each, never copied

Some data needs its own colour code. Each code lives in exactly ONE place, and every surface that
shows it reads from that place.

| Palette | Owner | Notes |
|---|---|---|
| Rank S/A/B/C/D | `RANK_COLOR`, `src/ui-colors.js` | rank timer strip, tiles, cards |
| Energy stages | `STAGE_COLOR`, `src/ui-colors.js` | energy meter, sleep bar |
| Hunger words | `HUNGER_COLOR`, `src/ui-colors.js` | the energy box's hunger line and bar; built from `STAGE_COLOR`'s ramp (FEAT-198) |
| Job family (papers = `--key` yellow, haul = `--haul` purple, DEC-421) | `FAMILY_COLOR`, `data/map-icons.js` | map diamonds, the offer panel's diamond, list rows, legend |
| Camp vibe (flat / view / shade / water) | `.vseg-*` / `.lg-*` / `.cp-*` in `index.html` | currently copied in 3 places; a future cleanup folds them into vars |
| Part condition (sound / worn / damaged / failing) | condition bands, `src/damage-screen.js` | damage pictogram and legend |
| Equipped item | `#c9a24a`, `src/inventory-screen.js` | slot border, tag, tooltip |
| Item rarity (common / uncommon / rare / legendary; epic proposed `#9b5fd1`, FEAT-192) | `RARITY_COLOR`, `src/ui-colors.js` | the tint behind an item or part icon (inventory, service screen) |

## 4. Type

- **One font: JetBrains Mono, bundled** at `assets/fonts/jetbrains-mono.woff2`: the Latin subset,
  variable weight (one 40 KB file covers every weight), licence in `assets/fonts/OFL.txt`. The SIL
  Open Font License permits commercial use, as CLAUDE.md's content rule requires. Use `var(--font)`,
  never a bare `monospace`: the bare keyword resolves to Menlo on Mac and Consolas on Windows.
  Glyphs outside the subset (◂ ▸ ↑) fall back to the system mono per character. The `@font-face`
  overrides the font's vertical metrics to Menlo's, so swapping the font did not change any layout
  height. Keep those overrides if the font is ever swapped again.
- **Floor: 12 px.** Nothing below 12 px. Keycaps and badges sized in `em` must resolve to ≥ 12 px.
  This is for TV and gamepad play (FEAT-125). Real-object faces (§2) are exempt, and so is
  text inside an SVG drawing: its sizes are drawing units that scale with the picture.
- **Scale:** `12 · 14 · 16 · 18 · 22 · 30 · 44` px. Use these sizes only.

| Size | Use |
|---|---|
| 12 | hints, legends, keycaps, footers, group labels |
| 14 | body: cards, menus, HUD lines |
| 16 | the primary HUD readout, menu items |
| 18 | toasts, payout line |
| 22 | the big value on a card |
| 30 | menu title |
| 44 | countdown / GO |

- **Titles:** uppercase, `letter-spacing: 2px`, the family accent, 12–14 px. Bigger titles get
  wider spacing (the main-menu title is 48 px at 14 px spacing, DEC-415; its text is the page's `<title>`, FEAT-365).
- **Text over the world with no box** (toasts, the rank readout, the due line) carries a dark
  `text-shadow`. There is no background to rely on.

## 5. Shape and controls

- **Panels and cards are square-cornered.** Rounding is reserved for small things: HUD icon chips
  (8 px), the rank tile (6 px), keycaps and small buttons (3 px).
- **One button per family.** Do not write a new button style.
  - *System:* no box. A 2 px left bar that turns `--accent-system` on hover/focus and slides the
    label right (`#main-menu button`). Pause-menu buttons are the boxed variant: 1 px
    `--line-control`, white-tinted fill on hover.
  - *Story:* 1 px `--line-control` box, transparent fill; hover = `rgba(255,255,255,0.09)` +
    `--line-hover`. The affirmative button gets `--accept`, a destructive one `--bad`.
- **Focus (keyboard and pad) looks exactly like hover.** On story cards it is a 2 px
  `--accent-system` outline, offset 2 px (FEAT-133). Every interactive element must show focus.
- **Key hints use `.keycap`** inline, or `--key` text for a bare key name. Never a raw letter in
  brackets.
- **Motion:** 0.1–0.12 s colour transitions on controls. Pop-ins use the overshoot curve
  `cubic-bezier(.2,1.4,.4,1)`. Never animate a value something reads every frame (the energy and
  rank strips move by per-frame transform with no transition).

## 6. Layers (z-index)

z-index is the CSS stacking order: a higher number draws on top. Put new elements into an existing
band; do not invent a number between bands.

| Band | z | Members |
|---|---|---|
| World chrome | 86–89 | gauge cluster 86, HUD readouts / dock / prompts 88, pump face 89 |
| Map | 90 | the map window (FEAT-211: its list head repeats the run HUD's clock, so the HUD no longer lifts over it) |
| Story cards | 95–97 | cards 95, dialogue / quick-job / toasts 96, aim reticle + throw readout 97 |
| Pause | 100 | pause menu |
| Full-screen fades | 150–160 | doze lids 150, camp fade 160 |
| System screens | 200–220 | load caption 200, main menu 205, seed modal 215, boot splash 220 (nothing outranks it) |

## 7. Do not

- Do not type a hex value that is not in §3. If none fits, ask before adding a token.
- Do not copy a panel's CSS block to make a new panel. Join the shared selector instead (the story
  cards already share one chrome block).
- Do not put a meaning colour on decoration. Yellow is a promise that a key does something.
- Do not use a size below 12 px or off the scale.
- Do not hand-draw a domain palette in a second place. Read it from its owner (§3).

## 8. Roamer (FEAT-342; DEC-546 to DEC-560)

The storyline's look: a USFS brochure, flat colour blocks on paper, small-town midwestern, never pretending it is not a game.
It applies **everywhere, always** (DEC-637: "Everything should be paper"): `body.roamer` is on from page load (index.html
`<body>`), so every Roamer rule (prefixed `body.roamer`) applies in free roam, the menus and story alike. `body.roamer` is the
LOOK only: a rule that switches a story FEATURE on (the run HUD's deeds and wallet, the camp and tow rows) keys on
`body.story-run`, and the job block's LAYOUT is mounted by `main.js _mountRoamerHud`; both are set in `onRegionLive` and cleared in
`onRegionExit` (scenarios count).
Developer chrome keeps its own look (§1). The mock-ups that are the spec: `wip/feat-342/mocks/*.dc.html` (px x 1.23 = real px at Small).

**Palette** (tokens `--r-*` in the `:root` block; type a raw hex nowhere else):

| Token | Hex | Role |
|---|---|---|
| `--r-paper` | #F4ECD6 | every card, label and panel ground |
| `--r-ink` | #2B2620 | text, borders, rules, the double rule |
| `--r-olive` | #556B1C | the ONE header band; Accept; "good" |
| `--r-brown` | #5C3E26 | signs (tent sign, wooden things) |
| `--r-blue` | #2F6FA8 | map water, S rank, story accent |
| `--r-red` | #C4302A | trouble: the red band, warnings, "bad" |
| `--r-money` | #1F5F3A | the wallet and cash only (pay and deeds on a card are plain ink) |
| `--r-dim` | #6B604F | labels, secondary text |
| `--r-mustard` | #A8862A | caution step of the scrollers; the key colour |
| `--r-orange` | #B5622A | worse step of the scrollers; warnings, POI text |
| `--r-rule` | #C9BFA6 | hairlines between rows |

The role tokens (`--card-bg`, `--text*`, `--line*`, `--accept`, `--bad`, ...; §3) point at these in the one `:root` block.

**Rules**
- One olive band per card: white bold title, the job type on its right, the family diamond on it (DEC-421). A **red band replaces
  it only on trouble cards** (failed, expired, damage). Under the band a **double rule** (3 px ink, a paper gap, 1 px ink). The gap is the token `--r-dr-gap` (1.5 px; DEC-566 halved it from 3 px); the card, the inventory screen, the map's list column and the map legend all use it. There is no BETA tag anywhere in the UI (DEC-567).
- Cards are opaque paper with a 2 px ink border. Rows are a label (dim) and a value (ink bold) between hairlines.
- Buttons are bordered: Accept olive with white text; every other button paper with an ink border.
- An accepted job is inked with a slightly crooked **rubber stamp** for a moment.
- **Expandable items** (a fact or modifier with more to say) carry a dotted underline and a small + box; the detail opens on mouse
  hover, and on a controller when the cursor rests on the item for a short pause. The controller cursor starts on Accept; D-pad up
  walks the expandable items.
- **Prompts:** controller buttons are round glyphs, keyboard keys square keycaps (the existing `.kc-round` / `.keycap`).
- **Type** stays JetBrains Mono on the §4 scale (12 px floor); a mock size snaps to the nearest scale step.

**The driving HUD** (stage 3, DEC-552, DEC-553, DEC-555 to DEC-560; spec `wip/feat-342/mocks/Hud3.dc.html`)
- Top right: the energy and hunger tag, then (to its right) the wallet tag (money, deeds, clock), same height, always visible (DEC-570). Top left
  is left empty for a future minimap. Bottom left is the **job block**: olive band (JOB and the giver), the distance large, Due in
  and Pays rows in plain ink, the rank scroller, with the **action symbols** as a column on its left (`main.js _mountRoamerHud` moves the
  existing nodes in; ids unchanged). A click on the block or the list's first row opens it to the job
  details sheet in place.
- **Scroller** (rank, energy, hunger; `.sc`): a label, a tape of equal-width cells sliding under a fixed small top arrow, the cell
  colours behind white words (olive, mustard, orange, red; rank S blue). `tapeX` (src/rank-timer.js) places the value; the creep
  toward the next cell is the only warning. The last cell is open-ended and the arrow stops mid-cell. Colour owners:
  `STAGE_COLOR` / `HUNGER_COLOR` / `RANK_COLOR` (src/ui-colors.js). The tape fades out at both edges of its window (a CSS mask, DEC-567). The rank scroller keeps the offer's gold gate mark and the
  "optional item lost" / "too slow" word. Where the letter earns the deed the bar also draws its rule (DEC-822): a pip and "1 deed" ending on the B line, a half pip
  and "1/2 deed" on the C line, under the tape; a line gone past strikes its pip. A pip is drawn only while its own line is in the window, never parked under another
  letter; until the first line comes into view the rule is words at the right edge, "B or better: 1 deed" (`pipLayout`, src/rank-timer.js).
- **Rows** (job block): every row is ONE line and never wraps. A dim 13 px label in sentence case and a bold ink 13 px value, in one
  two-column grid (`7ch` label column) shared by `#jb-rows` (Due in, Pays) and `#job-promise` (Clock "S rank - 02:56 real time", Cargo); a value
  that is too long is clipped. **Objective** (no job, a destination on the readout): the same olive band reading OBJECTIVE, the text
  only the distance and the place ("1.5 mi - Mom's"), one line in the lighter 15 px / 600 `mh-obj` type (DEC-785); on arrival the action alone ("take the pack"); one 2 px rule under it. "leave the green circle to start" is the lighter
  15 px / 500 `mh-sub` line.
- **Inventory and map** (DEC-566, DEC-567): the inventory screen is a paper card with an olive title band and the double rule; in a story
  run the map's list column is paper with an olive band holding the tabs and the clock, and the legend canvas (map2d.js, tokens read
  off the page) is a boxed panel with the same band and rule. The "double click to teleport" chip takes the paper-label style. Free
  roam has the same look (DEC-637).
- **The side column** (DEC-568, DEC-570; spec `wip/feat-342/mocks/R2Menu.dc.html`): the action symbols are a vertical column at the
  top right, UNDER the status block (`#hud-icons` stays in `#hud-dock`, right-aligned; DEC-629 replaced the old "left of the job panel"
  placement), 46 px wide incl. its 2 px ink frame at Small UI (a symbol is 32 px at x = 5). The hold-B prompt is a ROW of the column, between
  Inventory and Camp (not a tab). EVERY row is one box of
  one height (36 px; the "hold B" row 40): a 20 px symbol with its 12 px key UNDER it (ONE rule, `body.roamer .hud-icon .keycap`; its
  comment holds the corner-tag variant). **Opening the list moves nothing**: the column keeps its width, each row grows to the LEFT
  (280 px, right-aligned, symbol at the screen edge) and the words appear beside the symbol, like a minimised menu popping open (`#hud-icons::after` is the words' paper).
  The top row is "hold" over the B glyph (a keycap B on the keyboard too); in the list it reads **Close menu**, and it is the default cursor.
  Held B (RB in Ventura Highway) on the controller **or the keyboard** (`body.hud-menu-on`, hud-menu.js drives both): arrow keys Up / Down
  (D-pad) walk the cursor, the ends hold, **releasing B picks**; picking Close menu closes with no action. While B is held the arrow keys
  only move the cursor (main.js swallows them in the capture phase, so they do not also drive the truck). The mouse over the column
  opens the same words (`body.hud-list`); the **whole row** (symbol, key, words) is one target: it highlights (ink outline + 9 % ink tint,
  the cursor's look too) and a click anywhere on it presses the symbol. **While the truck is moving every symbol goes grey (opacity .38) except
  the tent** (`body.rolling`, set on the 10 Hz block poll from `!vehicleState.parked`); parked they are inked again, a locked row in the list reads
  "park first". Dim = cannot act, full = can, a 2 px olive ring = in use. Keys: Tab inventory, V truck, X tow truck, Z camp, J abandon, **N Job
  details** (the first free of Z X C V B N; N on the open map drops a waypoint, map-only, so the two never both fire). Job details open on their
  own right after accepting and fold away when the truck leaves the start circle or the list opens (no animation yet).
- **The dock** (DEC-629, replacing DEC-570's one row): top right is ONE status block in a column (`#hud-dock`): line 1 good deeds left and the
  wallet right, line 2 date and time, line 3 energy, line 4 hunger; the side column sits under it. Every scroller's label (Energy, Hunger, Rank) is centred on the WHOLE scroller (window plus its arrow), not on the
  tape. The tutorial's "hold M to skip" prompt is top centre (`#skip-hint`, centred on the screen).
- **Fragile readout** (DEC-568, style A): two rows in the rows' grammar inside the block: "Cargo 95% [bar]" (the load's condition, olive
  to red; under it "pay drops below 90%", then "−10% pay · next cut below 85%", the line marked on the bar, DEC-823) and "Shock [track marked where one hit costs 1 %, 10 %, 100 %]" (the felt g of the latest hit, held 1 s, log scale,
  mustard past the 1 % mark, red at the break). Same nodes as the free-roam tall bars, driven by `--jg-v` / `--jg-pos` / `--jg-h`.
- **Vehicle diagnostics** (DEC-568, style A): the damage screen's four bands read olive (80-100), mustard (50-80), orange (30-50), red
  (0-30) (`--ds-sound/-worn/-damaged/-failing`, src/damage-screen.js), every part outlined in ink, the legend bar the same four. Whether the
  screen's band is red or olive is not ruled; it stays red. The palette is the colour-blind-hostile one the owner accepted; an
  accessibility scale is his later idea. No night dimming (ruled out).
