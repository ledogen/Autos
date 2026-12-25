// src/map2d.js — FEAT-16: 2D top-down map (dev / validation overlay, toggled with M).
//
// A self-contained HTML5 2d-context overlay for eyeballing the road network's MACRO shape
// (parallel runs, intersection density, disconnected pockets, sparse-vs-dense) without
// freecaming. It is a DEV/VALIDATION surface, kept entirely off the physics/frame-critical
// path (CLAUDE.md "src/ is the product") — no scene mutation, no per-frame hot-loop cost when
// closed.
//
// Data source = a SEPARATE, read-only RoadSystem instance dedicated to the map, NOT the live
// play network: the play network only holds the ~320 m streamed window the truck + ribbon mesh
// consume, so re-streaming IT around a pan cursor would re-shape the road under the truck. The
// road network is window-invariant (a pure fn of seed + coords), so the map builds its own
// `new RoadSystem(seed, params)` streamed around the PAN CURSOR at a large radius, fully
// independent of play (the same construct-and-update path the headless gates use). It stays pure
// data (no THREE objects).
//
// Built to graduate: the render is a plain canvas draw, so it can later feed a CanvasTexture
// for the fluttering map-prop (ticket "Future") without a rewrite.

import * as THREE from 'three'
import { formatDistance, bearingWord, isMetric, FT_PER_M, M_PER_MI } from './units.js'   // FEAT-332 (DEC-519)
import { RoadSystem } from './road.js'
import { POI_ICONS, POI_ICON_PX, NEWSPAPER, FAMILY_COLOR, FAMILY_LABEL, EMPTY_DIAMOND_COLOR } from '../data/map-icons.js'   // FEAT-60/67: map glyphs; R-08 family labels
// R-21 (owner, 2026-10-24, tentative): the POI title and HUD wear the story blue (FEAT-359: the card body no longer does — CARD_INK) — the paper
// card's blue here, --accent-story on the HUD and the panels.
const DEED_INK = '#2a5d9f'
const CARD_INK = '#1a1a1a'   // FEAT-359: the offer card's one text color
import { chunkCover, slopeFromGradient, COVER_CELL, CELLS_PER_CHUNK, DENSE_MIN }
    from './map-cover.js'
import { biomeAt, isWetGround, BIOME } from './biome.js'
import { REGION_RADIUS_M } from './story.js'   // MIN_VIEW_SPAN_M — the widest the map may zoom out to
import { REGION_MARGIN } from './mission.js'   // BUG-103: the map's edge is the edge fade's line, from the same constants main.js _checkEdge uses
import { POI_PARAMS } from './poi.js'
import { FLORA_PARAMS } from '../data/flora.js'
import { pad, PAD_PARAMS } from './gamepad.js'   // FEAT-133: the right stick drives a virtual cursor
import { _esc } from './job-card.js'
import { portraitUrl } from './portraits.js'

// Streamed radius of the map's own RoadSystem around the pan cursor. Sized by the AREA it covers,
// not the radius: the streamed band carries a wide margin, so 2200 actually built a 6.3 × 6.2 km
// network. Measured coverage vs radius (seed 6 spawn, the test seed):
//   1200 → 4.0 × 3.6 km (38 edges) · 1400 → ~4.3 × 4.0 km · 1800 → 5.6 × 4.8 km · 2200 → 6.3 × 6.2 km
// (This used to be pinned to the mission planner's own radius, back when planning streamed a
// second private network. Planning is on the play instance now, so this number is the map's alone.)
const MAP_RADIUS      = 1400
// Progressive (chunked) streaming radii. Growing the radius in steps fills the network
// incrementally (first ring paints fast, then the rest streams in) instead of one long freeze.
// Each step yields between chunks (PROGRESSIVE_GAP), and each step's routing is warmed on the
// road Worker BEFORE the synchronous update runs — see _pump.
const MAP_RADIUS_STEPS = [400, 650, 900, 1150, MAP_RADIUS]
// Story mode plans over a WIDER network than the map streams by default (the frozen region band,
// REGION_RADIUS_M + WARM_MARGIN_M), so a mission route can run past the edge of what the map has
// built — which reads exactly like the route being drawn over empty ground. setRadiusTarget lets
// the mission tell the map how far it must reach; the extra rings append to the progressive stream.
// Capped so the map never streams more than ~4 x 4 km of world: at 3000 m it built a 6 km-wide
// network and took 20+ s, which is the load the owner was seeing. The mission ROUTE is drawn from
// the mission's own segment data regardless, so the map's network is context, not the subject — it
// does not need to reach the far end of every route.
// Story mode raises this cap past MAP_RADIUS_MAX (FEAT-43): the 20+ s cost the cap exists to avoid
// is ROUTING, and story mode has already routed its whole region up front (the warm behind the
// loading screen). The map adopts the play instance's route cache, so those rings are cache hits.
// BUG-68 moved that raise INTO the map (_syncRegionWindow) — main.js's M handler used to be the
// only thing that did it, so every other way of opening the map left the cap at the free-roam
// value and the region lock could not engage.
const MAP_RADIUS_MAX = 2000
// HOW FAR OUT THE MAP MAY ZOOM (owner, 2026-09-14: "limit map minimum zoom so we don't freeze
// framing a huge region"). The freeze is a WORLD-SPAN cost, not a pixel cost: every contour cell,
// cover texel, road polyline and glyph in view is walked per redraw, so the bill scales with the
// square of the meters on screen and is indifferent to how big the window is. The cap is therefore
// stated as a world span and converted to a px/m floor against the live sheet — a small window and
// a large one both stop at the same amount of WORLD.
//
// First sized at 20% PAST the story-mode region (owner, 2026-09-14: "20% bigger than the story mode
// region is sufficient for max zoomed out"), then pulled in on 2026-09-21 after driving it:
// "minimum zoom should be limited to a slightly smaller map size. about 20%". 6000 -> 4800 m.
//
// Worth naming, because it crosses a line: 4800 m is UNDER the 5 km region, so at full zoom-out you
// no longer quite fit the whole region on the short edge — about 96% of it, where the first sizing
// deliberately left 20% of context around it. That is the owner's call after seeing it; if the
// intent were "the region exactly, no margin" the factor is 1.0, not 0.96.
//
// Still read from REGION_RADIUS_M rather than written out, so moving the region moves this with it.
const MIN_VIEW_SPAN_M  = 2.4 * REGION_RADIUS_M        // 6000 m — the widest view the map will give (FEAT-329, owner 2026-11-25: "Zoom out further, to about 6000 m"; was 5000, before that 4800)
// BUG-68: how far past a story region's wall the map builds. The COVERAGE requirement is the
// region radius itself; these are cosmetic fringe, so the drawn boundary ring sits on drawn road
// instead of on the ragged edge of the built network.
const REGION_PAD_M     = 200     // m — streamed past the wall
const REGION_CAP_PAD_M = 400     // m — the cap that pad is allowed to grow into
const ZOOM_MAX         = 4       // px/m — the tight end, unchanged
const ZOOM_FLOOR_ABS   = 0.005   // px/m — backstop for a degenerate (unsized) sheet only
const PROGRESSIVE_GAP  = 16    // ms — yield between stream chunks so the page stays responsive
const STREAM_DEBOUNCE = 120    // ms — re-stream only after a pan settles (a stream is expensive)
const RESTREAM_MOVE   = 300    // m — floor; see _anchorDrifted (threshold scales with streamed radius)

// ── Topographic paper (the map's whole visual identity) ───────────────────────────────────────
// The map is drawn as a USGS/Forest-Service quadrangle: pale green vegetated ground, burgundy
// contours off the binned coarse-height field, black-cased roads. Every color below is picked
// against the paper green, not against the old dark canvas — anything light-on-dark (the road
// stroke, the crossing dots, the scale bar) had to be re-inked when the ground went pale.
// Vegetated ground. Sampled off the owner's USGS reference sheet (2026-08-15): the brightest,
// UNSHADED cluster of its green family. That distinction matters — on the reference the green runs
// #eaf2dd down to #d2d9c2, and that spread is hillshade already multiplied in, not four tints. So
// this is the LIT end of the ramp and _groundTile darkens from it (see HILLSHADE_MIN).
//
// One green tint only: the dense-vs-scattered distinction is carried by tree GLYPHS, not by a
// darker fill (owner, 2026-08-15), which is what the reference does — a single pale wash with
// conifer marks stamped through the parts that are genuinely forested.
//
// (Supersedes the note that stood here on 2026-08-11, that tree cover was uniform worldwide and had
// nothing to key off. It has something to key off now: the scatter itself, read via map-cover.js.)
const PAPER_GREEN   = '#e9f1db'
// Open ground — meadow, grassland, bare rock. Not pure white: the reference's cleared ground sits a
// hair under the collar cream, and #ffffff against COLLAR_CREAM reads as a hole punched in the sheet.
const PAPER_OPEN    = '#fbfbfa'
// Both contour inks run DARKER than they look on a swatch: at sub-pixel widths antialiasing
// blends most of the stroke into the paper, so a mid-tone burgundy comes out mauve on screen.
const CONTOUR_COLOR = '#7e2f3f'   // intermediate contour — dark burgundy
const INDEX_COLOR   = '#4d1622'   // index contour (every INDEX_EVERY-th), deeper burgundy
// Contour weights, CSS px (the context is pre-scaled by devicePixelRatio, so on a retina panel
// these are 2x as many device pixels and stay crisp). Fining these down past ~0.4 stops making the
// line thinner and starts making it fainter — antialiasing has no sub-pixel left to give — which
// is why the inks below are darker than the weights alone would suggest.
const CONTOUR_W     = 0.5         // px — intermediate contour weight
const INDEX_W       = 0.85        // px — index contour weight
const ROAD_INK      = '#0b0b0b'   // roads — solid black, for maximum contrast against the sheet
const ROAD_W        = 2.2         // px — road stroke weight
const LOOSE_DASH = [6, 5]         // FEAT-423: a gravel or dirt road (the round caps take 2 px of each gap)
// Bored stretches — the road, seen through the hill. OPAQUE on purpose: as 38%-black alpha this
// took its color from whatever happened to be underneath, so the moment another layer painted
// road-black under it (the camp-zone casing pass did exactly that) the bore rendered solid black
// and the bug looked like it lived in the tunnel code. This value is the exact composite of that
// alpha over PAPER_GREEN, so it is byte-identical on bare paper and immune everywhere else.
const TUNNEL_INK    = '#808c75'
const TUNNEL_W      = 1.8         // px — bore stroke weight
const PORTAL_W      = 2.2         // px — portal bar weight (matches the surface road)
const PORTAL_LEN    = 8           // px — portal bar length, square across the roadway
// FEAT-45 camping casing — a highlighter swipe along the road rather than the dark ochre ink it
// used to be (owner, 2026-08-11). Kept translucent on purpose: a highlighter marks a sheet
// without hiding it, so the contours it crosses must still read straight through the stripe.
const CAMP_CASING   = 'rgba(248,226,54,0.55)'
const CAMP_CASING_W = 10          // px — BUG-208 (owner pick, 2026-11-24: 'wider yellow casing, about 10 px, both lines'): wider than the 7 px job halo, so yellow shows either side
const MAP_INK       = '#1a1a1a'   // rules — neatline, collar ticks, scale bar
const LEGEND_CTL_ROW = 22   // FEAT-327: one controls row in the legend
/**
 * FEAT-342 (DEC-566): the Roamer palette, read off the page's `--r-*` tokens (no hex typed here). The paper look is on always (DEC-637),
 * so this never returns null.
 */
function roamerInk() {
    const cs = getComputedStyle(document.body), v = n => cs.getPropertyValue(n).trim()
    return { paper: v('--r-paper'), ink: v('--r-ink'), olive: v('--r-olive'), white: v('--r-white'), gap: parseFloat(v('--r-dr-gap')) || 1.5 }
}
// Lettering is deliberately LIGHTER than the rules it sits between. On a sheet this dense the
// type is reference, not content: full-strength black pulled the eye to the margin and away from
// the terrain. Two strengths only — marginalia (which you read once) and place labels (which you
// hunt for), both alpha over the paper so they sit down into it rather than on top.
const MAP_TEXT      = 'rgba(26,26,26,0.5)'    // collar index, scale/interval notes, coords
const MAP_TEXT_POI  = 'rgba(16,16,16,0.68)'   // POI + mission-pin labels — still findable
const ROUTE_BLUE    = '#2f55d4'   // FEAT-67: the drawn mission route + its start chevron (royal blue)
const WAYPOINT_HIT_PX = 16        // FEAT-211: px — a click / N / Y this near the waypoint's pin clears it
const CLICK_SLOP_PX   = 4         // FEAT-211: px — a press that moves less than this before its release is a click
const INDEX_EVERY   = 5           // every Nth contour is an index contour (so 50 m at CONTOUR_IV)
// Map lettering. No web font is loaded (browser-only, single origin, no external requests — see
// CLAUDE.md), so this is a stack that lands on Open Sans where it's installed and on the nearest
// humanist grotesque otherwise. Deliberately NOT monospace: the rest of the HUD is a terminal, the
// map is a printed sheet.
const MAP_LABEL_FONT = `'Open Sans', 'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif`


// Contour interval, meters — a CONSTANT, the way a printed quadrangle states one interval for the
// whole sheet (owner, 2026-08-11). An earlier pass chose it per redraw from the terrain's slope so
// lines held a fixed screen spacing at any zoom; that read as the ground changing shape when you
// scrolled the wheel, which is exactly what a map must never do.
//
// The cost of the constant is at the extremes of the zoom range, and it is real: zoomed far out the
// 10 m lines pack tighter than a pixel and collapse into a burgundy wash. That is the honest
// behavior of a fixed-interval sheet viewed at the wrong scale.
const CONTOUR_IV = 20

// Height-field sampling. The field is `road._coarseH` — the SAME closure the router prices grade
// off and terrain.js builds the mesh from, so the contours describe the ground the truck drives.
// Its finest octave is a 250 m wavelength (coarseFreq 0.0005 × 2^3), so the step is capped well
// under half of that or the contours alias into noise.
const TOPO_STEP_PX  = 4           // target screen size of one sample cell
const TOPO_STEP_MIN = 4           // m — no finer than this (the field has no detail below it)
const TOPO_STEP_MAX = 24          // m — Nyquist guard against the 250 m octave
// Cells per axis, bounding the marching-squares cost per redraw. Scaled with BG_OVERSCAN below:
// the cached bitmap now covers OVERSCAN× the screen per axis, and holding the old cap would have
// silently coarsened the sample step by the same factor — aliasing the contours as a side effect
// of an unrelated change.
const TOPO_GRID_MAX = 480

// ── Hillshade ─────────────────────────────────────────────────────────────────────────────────
// Relief shading, multiplied into the ground fill. It is free in the sense that matters: it reads
// the height lattice the ground tile already samples, so it adds a pass over an array in hand and
// not one new sample of the field. It lands in the ground tile, so it is paid once per tile for the
// life of the seed (PERF-38).
//
// Lit from the upper-LEFT of the screen. That is the cartographic convention, not a physical sun:
// lighting relief from the upper left is what makes a reader see ridges standing up instead of
// valleys — get it wrong and the terrain inverts perceptually.
//
// The angle is in WORLD xz, and the map draws +z DOWN the screen (see _sy), so "upper-left" means
// the light lies toward (−x, −z): azimuth 5π/4, not the 3π/4 this shipped with. 3π/4 puts it at
// (−x, +z) — lower-left — which is why the sheet read as lit from the bottom edge.
//
// The band is deliberately shallow. On the owner's reference the shading only takes the green from
// #e9f1db to about #d2d9c2, ~12%, and a heavier hand turns a printed sheet into a render — the
// contours are what carry the relief, the shade only tells you which way it faces.
const HILLSHADE_AZ  = Math.PI * 1.25   // rad — light from the screen's upper-left
const HILLSHADE_MIN = 0.88             // darkest multiplier on a fully-shaded slope
const HILLSHADE_K   = 2.2              // gradient → shade gain; ~1.0 saturates on a mild grade

// ── Ground cover raster ───────────────────────────────────────────────────────────────────────
// The green/white sheet is a small bitmap — one texel per COVER_CELL of world — scaled up under
// the contours with smoothing ON. That upscale is the whole trick: it costs one drawImage, and the
// bilinear filter is what gives clearings the soft organic edge of the reference instead of the
// stair-stepped 16 m blocks a per-cell fillRect would print.
//
// The raster is keyed to a FIXED WORLD LATTICE, never to the view. Same discipline as the terrain
// and scatter (D-16 window-invariance): a clearing has to have the same shape and the same edge
// whatever zoom you found it at, and a view-aligned raster would reshape it under the cursor.
// The three cover bins. Two fill colors only — COVER_HIGH prints the same green as COVER_MED and
// is told apart by carrying foliage glyphs, which is the reference's own vocabulary (owner,
// 2026-08-15: "low cover is white, med cover is green and high cover is foliage icon").
const COVER_LOW  = 0
const COVER_MED  = 1
const COVER_HIGH = 2
// Texels per lattice cell in the composed ground bitmap. 4 puts a texel every 4 m, which is what
// buys a hard cover boundary that still curves — the bins are interpolated and re-thresholded at
// this resolution rather than being blended by the upscale. Costs COVER_SS² array writes, all of
// them trivial, inside a redraw that is already debounced.
const COVER_SS   = 4
// Radius, in cells, the tree COUNTS are area-averaged over before they are binned. Since white
// became biome-only, this has exactly ONE remaining consumer: the MED/HIGH split, i.e. where
// foliage glyphs are stamped. Widened to 4 (a 144 m window) purely to make that region hold
// together — at r=1 a 42%-coverage cut has an edginess of ~1.07, which is visually indistinguishable
// from static; at r=4 the same coverage reads 0.69.
//
// ⚠ HONESTY NOTE — the med/high distinction is not describing anything real, and no tuning here can
// make it so. `clustersPerChunk` is a flat 4 and `treesPerCluster` a uniform [4,11], so per-cell
// tree count is Poisson sampling noise with NO low-frequency field behind it: this world has no
// dense stands and no thin stands, only uniform forest sampled unevenly. Every threshold on it
// therefore prints smoothed noise, and pushing for a smaller, "denser-looking" subset makes it
// worse, not better (blur r=4: 42% → edginess 0.69, but 2% → 1.86).
//
// This is the same shape of problem as white ground before biomes existed, and it has the same two
// honest fixes: collapse to two bins (open / forest), or give the scatter a real low-frequency
// density field that BOTH the world and the map read. Flagged to the owner 2026-08-15; the current
// values are the best available compromise pending that ruling, not a solution.
const COVER_COUNT_BLUR = 4

// ── Water ─────────────────────────────────────────────────────────────────────────────────────
// Rivers and ponds, straight off the play WaterSystem (injected — see the getWater ctor option).
// Both queries are cell-cached inside that system, so this is a fetch and not a generation pass.
const WATER_INK     = '#4da2e8'   // stream centerline + pond outline — the reference's blue
const WATER_FILL    = '#bcdcf5'   // pond body
const WATER_W       = 1.6         // px — stream stroke weight
const WATER_MARGIN  = 200         // m — bbox slop so a stream entering from off-sheet is drawn
// Max texels per side of a pond's shoreline raster — see _pondRaster. Bounds the cost of a large
// pond at high zoom; past this the shore is resolved coarser than one screen pixel, which no
// reader can tell from the exact one.
const POND_TEXELS_MAX = 192

// ── Vegetation + wet-ground glyphs ────────────────────────────────────────────────────────────
// Both are stamped on a JITTERED WORLD LATTICE, for the same reason the cover raster is
// world-keyed: a glyph has to stay on the tuft of marsh it marks when you zoom, and a
// screen-space scatter would make the whole sheet crawl.
const GLYPH_TREE_INK = '#4a7f3c'   // conifer marks in forested cells
const GLYPH_WET_INK  = '#7db6de'   // marsh tick-tufts on wet ground
const GLYPH_CELL     = 26          // m — nominal lattice spacing between glyph slots
const GLYPH_PX       = 7           // px — drawn size of one glyph
// Glyphs are a texture, not data: below this on-screen spacing they merge into a smear and are
// simply not drawn. This is also the cost bound — it caps how many can ever land on one sheet.
//
// 9 → 12 → 16 (owner, 2026-08-15: "a little more zoomed in", then "even more"). ONE number now
// governs BOTH marks, which
// it did not in practice before: the marsh tufts appeared here while the conifers waited for the
// scatter replay, and the replay was being held off by a chunk budget until a noticeably closer
// zoom, so the two plates popped in at different heights. That is fixed: both marks come out of
// the same glyph tile, which always runs the replay (see _glyphTile).
const GLYPH_MIN_PX   = 16

// Drainage — what makes ground read as WET — lives in src/biome.js (isWetGround) with its
// thresholds in data/biomes.js, alongside the meadow test it is the small-radius sibling of. It was
// once inlined here on its own lattice with its own constants, which made it impossible to see that
// the two were the same idea, and left it covering 0.47% of ground.

// ── Background overscan ───────────────────────────────────────────────────────────────────────
// The cached background is rendered OVERSCAN× the screen in each axis, centered on the view, so
// half a screen of map already exists off every edge. Mid-drag, render() blits that bitmap at an
// offset (the sharp redraw waits for the gesture to settle — see _deferBgRedraw); at 1× the
// leading edge had nothing to reveal and scrolled in blank until you let go, which read as the
// map being generated under you. With the margin the sheet feels pre-printed: you are dragging a
// window over paper that is already drawn.
//
// It is a cheat, not a guarantee — drag further than the margin in one gesture and you outrun it.
// Costs OVERSCAN² in redraw work and bitmap memory, which is why it is 2 and not 3.
const BG_OVERSCAN = 2

// ── Background rebuild: world tiles (PERF-38) ─────────────────────────────────────────────────
// Everything in the cached background except water and roads is a property of the WORLD, not of
// the view: the ground wash, the contours, the glyph slots. They used to be re-sampled for the whole
// overscanned view after every settled pan — 50–150 ms (measured 2026-10-20, 1400×900: ~60% the
// ground raster, ~30% contours), drawn in 16 bands at 6 ms a frame, and the owner's map session
// (PERF-37) spent up to 950 ms/s of main thread there. Now each is built ONCE per square tile of
// world and memoized for the life of the seed (_tile), and a rebuild only composites the tiles.
// Missing tiles are built BG_SLICE_MS at a time while render() keeps blitting the old bitmap through
// the transform delta; once the view's tiles are all in, the sheet is drawn off screen (PERF-46: under
// the same budget, see _stepBackground) and swaps in whole.
//
// Ground tiles come in levels of detail: GROUND_TEX texels a side at all levels, a texel of
// GROUND_TEXEL_M · 2^level meters, and a view uses the finest level whose texel still spans
// GROUND_TEXEL_PX device pixels. That bounds both the tiles a view needs (~100 on a 2066×1200
// canvas zoomed all the way out) and their memory: the whole-map view used to compose ONE 4 m image
// of the overscanned sheet per rebuild, ~100 MB at that canvas size.
const GROUND_TEX      = 256    // texels a ground tile side (+ a 1-texel apron)
const GROUND_TEXEL_M  = COVER_CELL / COVER_SS   // m — a level-0 texel (4 m)
const GROUND_TEXEL_PX = 2      // device px a texel may shrink to before the next coarser level takes over
const GROUND_LEVELS   = 4      // levels 0..3: texels of 4, 8, 16, 32 m
const TOPO_TILE_CELLS = 64     // contour cells a contour tile side, at its own step
const GLYPH_TILE_M    = 512    // m — a glyph tile side (a multiple of COVER_CELL)
const TILE_MEMO_MAX   = 384    // tiles of all kinds kept, least-recently-used out (a ground tile is ~260 KB)
const BG_SLICE_MS     = 10     // ms of rebuild per frame (always at least one unit — see _stepBackground). PERF-46: 6 → 10
                               // when the steps stopped overrunning: under 4× slow-CPU emulation a step then runs
                               // ≤ ~13 ms and every frame still lands in 16.7, and the sheet sharpens about as fast as
                               // before (at 6 a zoom-out took 1.8–2× as long)
const WATER_BAND_M    = 2048   // m — one unit of a whole-sheet water query (_waterQuery): 4 water cells of rows
const COVER_WATER_M   = 64     // m — the cover samplers fetch the water rejects this far past their rect
const BG_SEAM_M       = 96     // m — (COVER_COUNT_BLUR + 2) cover cells, the widest edge effect: a tile's cover
                               //     lattice runs this far past it, so tiles meet without a seam
// Contour sample steps a tile is built at. The step _topoStep wants is continuous in zoom; it is
// rounded UP to one of these, so contour tiles are reused across a band of zoom instead of
// re-sampled at every wheel notch (each tier is ≤ 1.33× the one below, so the line stays as fine).
const TOPO_TIERS      = [4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64]

// ── The collar (border) ───────────────────────────────────────────────────────────────────────
// The sheet is buried in an off-white margin carrying tick marks and an A–Z / 1–n index, so any
// single frame reads as a photograph of a whole printed map rather than as a viewport onto one.
// The collar is drawn PER FRAME over the top of everything (never into the cached background):
// it is fixed to the screen while the sheet slides under it, and painting it last also masks
// whatever the map layer bled into the margin — no clip-region juggling.
const COLLAR_CREAM  = '#f2efe4'   // the off-white paper of the margin
// FEAT-326 PROTOTYPE (DEC-507): the fog past the region's edge is the margin's blank paper (_drawFog).
const FOG_RGB       = '242,239,228'   // COLLAR_CREAM
const FOG_IN_M      = 60    // m inside the edge fade's line where the fog starts [DEFAULT]
const FOG_OUT_M     = 140   // m past it where the fog is opaque: short of the trim at region + 100 m (2600 m vs 2550 m) [DEFAULT]
const FOG_BAR_M     = 100   // m from that line a barricade row is marked on the map [DEFAULT]
const BARRIER_BAR_PX = 14   // px — the closed-road bar across the road [DEFAULT]
const BARRIER_INK   = '#ff965a'   // the old region ring's orange (FEAT-43), now only the closed-road bar
const COLLAR        = 30          // px — margin on the top/left/right edges
const COLLAR_BOTTOM = 56          // px — deeper: it also carries the scale bar + interval note
const COLLAR_TICK   = 7           // px — length of a grid tick into the margin
// World size of one index cell, meters. Chosen per frame from this ladder so a cell lands near
// GRID_CELL_PX on screen — the index has to stay countable across the whole zoom range.
const GRID_LADDER   = [50, 100, 200, 250, 500, 1000, 2000, 5000, 10000, 20000]
const GRID_CELL_PX  = 165
const GRID_LETTERS  = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
// Car marker, nose-to-tail half-length in px (9 originally, 18 at the 2x pass). The triangle's
// half-width is derived from it so the arrow keeps its taper instead of going stubby or needly.
const CAR_ICON_L = 16.2   // 13.5 + 20 % with the POI icons (FEAT-210)
// FEAT-210: mission diamonds, half-diagonal in px. Alone (a giver with no pictogram) it is the old
// 0.4 × icon size; behind a pictogram it is drawn big enough that its tips stand clear of the glyph
// on all four sides, so the family color still reads around the icon.
const DIAMOND_R      = POI_ICON_PX * 0.4
const DIAMOND_BACK_R = POI_ICON_PX * 0.72

// ── Ground-wash helpers (module scope: pure, no instance state) ────────────────────────────────

/**
 * Separable box blur over a scalar field. Softens the printed edge of a clearing so the cover
 * raster's 16 m lattice does not read as squares once it is scaled up.
 */
function boxBlur(src, w, h, r) {
    if (r < 1) return src
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h)
    for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
            let sum = 0, n = 0
            for (let k = -r; k <= r; k++) {
                const ii = i + k
                if (ii < 0 || ii >= w) continue
                sum += src[j * w + ii]; n++
            }
            tmp[j * w + i] = sum / n
        }
    }
    for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
            let sum = 0, n = 0
            for (let k = -r; k <= r; k++) {
                const jj = j + k
                if (jj < 0 || jj >= h) continue
                sum += tmp[jj * w + i]; n++
            }
            out[j * w + i] = sum / n
        }
    }
    return out
}

/**
 * Is (x,z) inside a stream's channel? The same test WaterSystem.streamChannelAt runs, against a
 * stream record the caller has ALREADY fetched — the map tests hundreds of points against the same
 * handful of streams, and going through streamChannelAt would re-run a bbox stream query per point.
 */
function inStreamChannel(st, x, z) {
    const pad = (st.maxWidth ?? st.width) + st.bankWidth
    const pts = st.points
    for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i]
        const abx = b.x - a.x, abz = b.z - a.z
        const len2 = abx * abx + abz * abz
        if (len2 < 1e-9) continue
        let t = ((x - a.x) * abx + (z - a.z) * abz) / len2
        t = t < 0 ? 0 : t > 1 ? 1 : t
        const px = a.x + abx * t - x, pz = a.z + abz * t - z
        if (px * px + pz * pz < pad * pad) return true
    }
    return false
}

export class Map2D {
    /**
     * @param {object}   o
     * @param {HTMLCanvasElement} o.canvas   — the #map2d overlay canvas
     * @param {() => number}      o.getSeed  — current world seed (numeric); map rebuilds its instance on change
     * @param {() => object}      o.getParams— live RANGER_PARAMS ref (so the map mirrors the graph knobs)
     * @param {() => {x:number,z:number,fx:number,fz:number}} o.getCar — car world XZ + world-forward XZ
     * @param {(pose:{x:number,z:number,roadTopY:?number,heading:?number}) => void} [o.onTeleport]
     *        — called on double-click with the nearest-road snap (roadTopY/heading null only when the map has no network)
     * @param {() => boolean} [o.canTeleport] — gate: teleport prompt + double-click only when true (free-roam)
     * @param {() => ?{start:{x,z}, end:{x,z}, poly:{x,z}[]}} [o.getMission]
     *        — story-mode mission overlay (route + start/end pins); null when no mission is live
     * @param {() => ?object} [o.getBoard] — FEAT-67: the mission board as a VIEW (main.js builds it;
     *        this module stays economy-free). null outside story mode. Shape:
     *          status(poiId) → { source:boolean, family:string|null, families:string[] }   (FEAT-271: no stock timer under the icon)
     *          view(poiId, idx) → { count, idx, card, poly, start, end, nextText } | null
     *          name(poiId) → string; clock() → string (FEAT-211, the list's head)
     *          shop(poi, open) → FEAT-211, the Shopping row of a POI that sells (null for one that doesn't):
     *            { price:?string (a pump's, "$3.12/gal"), next:?string ("new stock in 5 h"), opens:boolean,
     *              items: (open && opens ? [{ name, price, cond:?number, color:?string, left, desc }] : null) }
     *        `card` is OfferBoard.card()'s view-model; `nextText` is the time to the next turnover,
     *        already formatted ("18 min") — main.js owns the one duration format.
     * @param {(delta:number)=>void} [o.onCycle] — FEAT-67: Q/E pressed while a card is up over the map —
     *        main.js steps the parked offer panel (the map is open behind it).
     * @param {() => ?{x:number, z:number, poly:?{x,z}[], fixed?:boolean}} [o.getWaypoint] — FEAT-211: the player's waypoint and the line
     *        the GPS guides along to it (poly null while a job has the guide: the pin only), or null. `fixed`: a pin that
     *        is not the player's (the tutorial's leg, FEAT-288 P4) — a press on it drops a waypoint there, never clears
     * @param {(p:?{x:number,z:number}) => boolean} [o.onWaypoint] — FEAT-211: drop the waypoint at world p, or clear it
     *        (null); true if it acted (main.js snaps it to a road and plans the line)
     * @param {() => ?{x:number, z:number, name:string}} [o.getNextStop] — FEAT-400: the place the tutorial's map lesson is about,
     *        first on the Shopping list whatever its distance, or null
     * @param {() => boolean} [o.hoverLocked] — true while the player is parked at a giver browsing its
     *        offers: no other POI's hover card (offers or shelf) then, so an accidental icon hover never
     *        claims the mouse or distracts from the panel (owner, 2026-10-30).
     */
    constructor({ canvas, getSeed, getParams, getCar, onTeleport, canTeleport, getMission, getRegion, getBarriers, getPois, getCustomers, getCampZones, getWater, getRouteState, getBoard, onCycle, hoverLocked, getWaypoint, onWaypoint, getNextStop }) {
        this._canvas    = canvas
        this._ctx       = canvas.getContext('2d')
        // BUG-182: a GPU reset blanks every 2D canvas (contextrestored fires on each): the cached tiles and background
        // rebuild through the path new water takes (setWaterNoGo), and the legend repaints.
        canvas.addEventListener('contextrestored', () => { this._tileMemo.clear(); this._bgJob = null; this._bgDirty = true; this._paintLegend() })
        // FEAT-211: the window the canvas sits in, and its list column (index.html #map-window).
        this._win       = document.getElementById('map-window')
        this._list      = document.getElementById('map-list')
        this._legendEl  = document.getElementById('map-legend')
        this._side      = document.getElementById('map-side')
        this._atGiver   = false    // BUG-219 (DEC-587): parked at a giver browsing its offers — no list column, the legend in a corner of the sheet
        this._legendOpen = true    // FEAT-327: open by default; a click on its green band folds it away to the bottom of the column
        this._legendEl?.addEventListener('click', (e) => { if (e.offsetY < this._legendBox().HEAD) { this._legendOpen = !this._legendOpen; this._paintLegend() } })
        this._legendEl?.addEventListener('mousemove', (e) => { this._legendEl.style.cursor = e.offsetY < this._legendBox().HEAD ? 'pointer' : '' })
        this._clockEl   = document.getElementById('map-clock')
        this._getSeed   = getSeed
        this._getParams = getParams
        this._getCar    = getCar
        this._onTeleport  = onTeleport   || null
        this._canTeleport = canTeleport  || (() => false)
        this._getMission  = getMission   || (() => null)
        // FEAT-43: story-mode region boundary — {x,z,r} or null. Drawn as a wall + dimmed exterior
        // so the player can see where the region ends instead of discovering it by hitting it.
        this._getRegion   = getRegion    || (() => null)
        this._getBarriers = getBarriers  || (() => [])   // FEAT-326 (DEC-509): the barricade rows, marked where a closed road meets the fog
        // FEAT-46: story-mode POIs. This is how the player finds one — see an icon, drive to it,
        // park (latch the handbrake). Empty outside story mode.
        this._getPois     = getPois      || (() => null)
        this._getCustomers = getCustomers || (() => null)   // FEAT-61 newspaper customers
        // FEAT-61: `{ onRoute: boolean, arrow: {x,z,ang}|null }`, or null when nothing is driving it.
        // onRoute is TRUE ONLY ON A PAPER ROUTE and drives the customer glyph (see _drawCustomers);
        // arrow is the start direction of whatever mission line is drawn (see _drawStartArrow), and
        // the two are independent — a POI mission has an arrow and onRoute false.
        this._getRouteState = getRouteState || (() => null)
        // FEAT-67: the mission board view + the parked-panel cycle hook (see the constructor doc).
        this._getBoard = getBoard || (() => null)
        this._onCycle = onCycle || null
        this._hoverLocked = hoverLocked || (() => false)
        this._getWaypoint = getWaypoint || (() => null)
        this._onWaypoint = onWaypoint || (() => false)
        this._getNextStop = getNextStop || (() => null)
        pad.mapActive = () => this._open   // FEAT-133: the pad switches to its map layout (gamepad.js MAP_KEYS)
        this._hoverPoi = null      // the source POI under the cursor, or null
        this._hoverIdx = 0         // which of its live offers the card shows (Q / E)
        this._hoverView = null     // this frame's board view for it (card + route)
        // FEAT-45: story-mode dispersed-camping zones (camp.js zones(): runs of road), empty outside
        // story mode. See _drawCampZones.
        this._getCampZones = getCampZones || (() => null)
        // The play WaterSystem. Read-only, and OPTIONAL — without it the sheet simply prints no
        // rivers and the cover raster stops rejecting trees for standing in water, which is a
        // degradation and not a crash (the headless gates construct the map this way).
        this._getWater    = getWater     || null
        // FEAT-60: one Path2D per POI type, built on first draw (see _drawPois).
        this._iconPaths = new Map()

        // Tree-cover memo, keyed 'cx,cz'. Cover is a property of the WORLD, so an entry stays valid
        // across every pan and zoom for the life of the seed — this is what makes _coverRaster
        // affordable. Cleared on a seed change (see _ensureRoad), never on a view change.
        this._coverMemo   = new Map()
        // PERF-38: the world tiles the cached background is composited from, keyed 'tx,tz' — world
        // properties like the cover memo, so cleared with it (seed / params) and on new water.
        this._tileMemo    = new Map()

        this._open       = false
        this._road       = null          // the map's own RoadSystem; KEPT ALIVE across opens (route cache)
        this._netClient = null           // PERF-30: network-Worker client (whole builds off-thread); set via setNetworkClient
        this._playNetSource = null       // PERF-30: live play RoadSystem getter; set via setPlayNetworkSource
        this._sharedRouteSource = null   // QUAL-14 perf: getter for the play RoadSystem (shared route cache)
        this._sig        = null          // seed+road-param signature the current _road was built for
        this._pendingSig = null          // a newer signature whose debounced rebuild is queued
        this._streamAt   = null          // THREE.Vector3 the network was last streamed around
        this._streamTimer = 0            // pan-debounce handle
        this._paramTimer  = 0            // road-slider-change debounce handle (live rebuild while open)
        // FEAT-211: the map opens centered on the truck and follows it, until a pan input (stick, WASD, drag) or a
        // list pick lets go; the center key ('c', the pad's stick click) takes it back.
        this._tracking   = false
        this._listId     = null          // the row the list has highlighted (a POI id; a shop's item is 'id#n'), or null
        this._rows       = []            // the list's rows as last built: { id, x, z, poi, shop }, nearest first
        this._tab        = 'missions'    // FEAT-211: the list's mode, 'missions' | 'shopping' (pad X, Q on the keyboard)
        this._openShop   = null          // the POI id of the shop the Shopping list has open, or null
        this._listHtml   = ''            // what #map-list holds, so it is written only on a change
        this._listT      = 0             // performance.now() the rows were last rebuilt
        this._panKeys    = new Set()     // WASD held on the map (keyboard pan)

        // Progressive (chunked) streaming state — see MAP_RADIUS_STEPS.
        this._streaming   = false        // a chunked stream is in flight
        this._streamStep  = 0            // next index into MAP_RADIUS_STEPS to stream
        this._radiusTarget = MAP_RADIUS  // grown by setRadiusTarget (story mode)
        this._radiusCap    = MAP_RADIUS_MAX   // FEAT-43: raised by setRadiusCap inside story mode
        this._streamFull  = false        // network is streamed out to the final radius around _streamAt
        // BUG-68: _regionKey() of the story region the map BUILT for itself, which it does only
        // when play's own region is not adoptable. Story mode generates its roads ONCE (owner,
        // 2026-09-17: "we don't need to regenerate any roads once they are initially mapped"), so
        // that build is never repeated. The ADOPT path does not set this — see _playOutgrewMap.
        this._regionFrozen = null
        this._pumpTimer   = 0            // setTimeout handle between chunks
        this._pumpToken   = 0            // invalidates in-flight warm polls when a new stream starts

        // View transform: pan = world center of the view; zoom = px per world meter.
        this._panX = 0
        this._panZ = 0
        this._zoom = 0.1

        // Cached background layer (terrain + roads + nodes + crossings) — only depends on the
        // transform + streamed network, NOT the car. Rebuilt when dirty; the moving car marker
        // is drawn on top each frame, so an idle (non-panning) map costs ~nothing per frame.
        //
        // Pan/zoom do NOT rebuild it per-move (that redraw — terrain shading + every road — is the
        // stutter the owner reported while dragging). Instead render() BLITS the cached bitmap with
        // an offset/scale derived from (bg transform → current transform), and a short idle timer
        // triggers one sharp rebuild after the gesture settles. Content changes (stream chunks,
        // params) still set _bgDirty for an immediate rebuild.
        this._bg      = document.createElement('canvas')
        this._bgOffX  = 0                // overscan margin (px); real values set in _resize
        this._bgOffY  = 0
        this._bgDirty = true
        this._sheetRect = this._computeSheet(0, 0)   // the drawable sheet; real values set in _resize
        this._bgPanX  = 0                // transform the cached bg was rendered at
        this._bgPanZ  = 0
        this._bgZoom  = 0                // 0 = no valid sheet: render() blits nothing until a rebuild swaps one in
        this._bgBox   = null             // { cx, cy, x, y, w, h }: the canvas the cached bg was drawn FOR, CSS px (its sheet center, the bitmap's corner and size)
        this._bgTimer = 0                // settle-redraw debounce handle
        this._bgNext  = document.createElement('canvas')   // the rebuild in progress — see GROUND_TEX
        this._bgJob   = null             // { panX, panZ, zoom, rect, lv, step, glyphs, todo, done, work } while one is in flight
        this._bgDeadline = 0             // performance.now() the running _stepBackground stops at

        // Drag-pan state.
        this._dragging = false
        this._lastX = 0
        this._lastY = 0

        // FEAT-133: true while _hoverX/_hoverY belong to the pad's virtual cursor, not the mouse.
        this._padCursor = false
        this._padT = 0                   // performance.now() of the last _padStep, for its dt

        // Bound listeners (so show/hide can add+remove the exact same refs).
        this._onDown  = this._onMouseDown.bind(this)
        this._onMove  = this._onMouseMove.bind(this)
        this._onUp    = this._onMouseUp.bind(this)
        this._onWheel = this._onWheelEvent.bind(this)
        this._onDbl   = this._onDblClick.bind(this)
        this._onKey   = this._onKeyDown.bind(this)
        this._onKeyUp = (e) => this._panKeys.delete(e.key.toLowerCase())
        this._onWinResize = () => this._measure()
        this._list?.addEventListener('mouseover', (e) => {   // hovering a row picks it, as the D-pad does
            if (pad.cardActive() || pad.menuActive() || !pad.mouseLive) return   // …unless a card is up over the map: it owns the screen; FEAT-255: or the pad has it
            const id = e.target.closest?.('[data-key]')?.dataset.key
            if (id && id !== this._listId) this._pickRow(id)
        })
        // FEAT-211: a click on a Shopping row opens or closes its shop (A / Enter on the pad and keyboard); a click on a
        // tab in the head swaps the list (pad X).
        this._list?.addEventListener('click', (e) => {
            const id = e.target.closest?.('[data-key]')?.dataset.key
            if (id && !(pad.cardActive() || pad.menuActive())) { this._pickRow(id); this._toggleShop() }
        })
        document.getElementById('map-list-head')?.addEventListener('click', (e) => {
            const tab = e.target.closest?.('[data-tab]')?.dataset.tab
            if (tab && tab !== this._tab) this._swapTab()
        })
        this._onLeave = () => { this._hoverX = undefined; this._hoverPoi = null }
    }

    /** PERF-30: the network-Worker client — the whole map build runs off-thread (client 'map'). */
    setNetworkClient(c) { this._netClient = c }

    /**
     * PERF-30: getter for the LIVE play RoadSystem. When the map is region-locked (story mode) the
     * play instance already holds the ENTIRE region's network, so the map ADOPTS it instead of
     * building its own — the 15 s story-mode map open becomes one export/adopt pass.
     */
    setPlayNetworkSource(fn) { this._playNetSource = fn }

    /**
     * FEAT-43: raise the streaming cap above MAP_RADIUS_MAX. Story mode calls this so the map can
     * draw the network out to its region boundary — otherwise the outer ring of a 2.5 km region is
     * blank map inside a drawn wall, which reads as "the roads stop here" rather than "the map
     * hasn't built that far". Safe there because the region's routes are already cached; do NOT
     * call it from free roam, where those rings would route cold.
     */
    setRadiusCap(r) { this._radiusCap = Math.max(MAP_RADIUS, r) }

    /**
     * Story exit: drop back to the free-roam streaming window.
     *
     * setRadiusTarget only ever RAISES (it early-returns on a smaller value), and only the
     * constructor ever set it back — so before this existed, a map opened once inside story mode
     * left free roam streaming to the region radius for the rest of the session. That is exactly
     * what setRadiusCap's own docstring warns against ("do NOT call it from free roam, where those
     * rings would route cold"), and it also stretched the progress ladder from 5 rungs to 8 (the
     * owner's "13% > 25% > 38%" instead of 20% steps). Re-streams if the map is open so the drop
     * takes effect immediately rather than on the next pan.
     */
    resetRadiusTarget() {
        const had = this._radiusTarget
        this._radiusCap = MAP_RADIUS_MAX
        this._radiusTarget = MAP_RADIUS
        this._streamFull = false
        this._regionFrozen = null   // BUG-68: story exit releases the freeze with the window
        if (had > MAP_RADIUS && this._open) this._startStream()
    }

    /**
     * Ensure the map streams at least `r` meters around the pan cursor. Used by story mode so the
     * network always extends past the blue route — without this the map looks like it is
     * missing roads the mission "invented", when in fact it simply had not built that far.
     * Only ever grows, and re-streams if the current pass already finished short of the new target.
     */
    setRadiusTarget(r) {
        const want = Math.max(MAP_RADIUS, Math.min(this._radiusCap ?? MAP_RADIUS_MAX, r))
        if (want <= this._radiusTarget) return
        this._radiusTarget = want
        this._streamFull = false
        if (this._open) this._startStream()
    }

    /**
     * FEAT-43: in story mode the network is streamed ONCE, around the region center, and then left
     * alone (owner, 2026-08-11).
     *
     * Free roam has to chase the pan cursor: the world is unbounded, so the only way to show the
     * road under your cursor is to re-stream around it. A story-mode region is not unbounded —
     * main.js already asks for `region.r + 200` on open, so a single stream anchored at the center
     * covers everything the player can legally reach, and re-centering it on every pan is pure
     * churn. Measured on a 2.5 km region: each re-stream update ran ~2.2 s and the map issues one
     * per radius step, and because the window is a DISC being dragged around a region it already
     * covered, an 850 m pan dropped 21 edges off the trailing side while gaining 15 on the leading
     * one — strictly less map, for seconds of main-thread work.
     *
     * Returns the region whenever there is one — BUG-68 removed the coverage TEST that used to
     * gate this, because _syncRegionWindow() now makes coverage true instead of checking for it.
     */
    _regionLock() {
        const reg = this._getRegion()
        if (!reg) return null
        // BUG-68: no coverage test any more — _syncRegionWindow() GUARANTEES the streaming window
        // covers the region, so a story region is always locked. The old `_radiusTarget >= reg.r`
        // test is what let the lock silently not engage; see that method for the failure it caused.
        return reg
    }

    /**
     * BUG-68 — make one stream from the region center COVER the region, rather than testing whether
     * it happens to. Called on open and every frame the map is open, so the map self-manages its
     * story window no matter who opened it.
     *
     * This used to live ONLY in main.js's M-key handler, which is why the region lock could quietly
     * fail to engage. Anything that opened or re-targeted the map without going through that
     * keypress left `_radiusCap` at the free-roam MAP_RADIUS_MAX (2000 m) — mission framing is the
     * live path, it calls frameBounds() + setRadiusTarget() when an offer appears. setRadiusTarget
     * then clamped to that 2000 m cap, which is SHORT of a 2500 m region, so _regionLock() returned
     * null and the map fell back to free roam's cursor-follow streaming.
     *
     * What the owner saw (2026-09-17): panning past the wall streamed a fresh window around the
     * CURSOR — roads built outside the region, and the ones behind the drag dropped off the
     * trailing edge of the disc. "Generates roads outside the area and erases the ones inside it."
     */
    _syncRegionWindow() {
        const reg = this._getRegion()
        if (!reg) return
        // setRadiusCap is the free-roam-UNSAFE door ("those rings would route cold"); calling it
        // here is safe because we are already inside the "a story region exists" guard, and the
        // `<` keeps it monotonic so a wider cap set by a tool (test/map-shot.mjs) is never lowered.
        const cap = reg.r + REGION_CAP_PAD_M
        if (this._radiusCap < cap) this.setRadiusCap(cap)
        this.setRadiusTarget(reg.r + REGION_PAD_M)
    }

    /**
     * BUG-68: is play showing more road than we are? adoptNetwork() copies play's network
     * wholesale, so straight after an adopt the two sizes are EQUAL — which makes "play is bigger"
     * a self-extinguishing trigger rather than a per-frame re-copy. True only inside a locked
     * story region, and only while nothing is already in flight.
     */
    _playOutgrewMap() {
        if (this._streaming || !this._regionLock()) return false
        const play = this._playNetSource?.()
        if (!play?._network || play._worldSeed !== this._getSeed()) return false
        return play._network.size > (this._road?._network?.size ?? 0)
    }

    /** Identity of the region currently frozen — seed + geometry. Null outside a story region. */
    _regionKey() {
        const reg = this._getRegion()
        return reg ? `${this._getSeed()}|${reg.x}|${reg.z}|${reg.r}` : null
    }

    // The world point the network is streamed around: the region center when locked, else the pan
    // cursor. Single source of truth for both _startStream and the drift checks that trigger it —
    // if those two disagreed, a locked map would re-stream forever chasing a center it never moves to.
    _streamAnchor() {
        const lock = this._regionLock()
        return lock ? { x: lock.x, z: lock.z } : { x: this._panX, z: this._panZ }
    }

    // Has the anchor moved far enough from what we last streamed around to need another pass?
    // Always false once a locked region is fully streamed — which is the whole point.
    _anchorDrifted() {
        // BUG-68: a frozen story region is done, permanently. This is the explicit half of the
        // freeze — the lock already keeps the anchor pinned to the region center, but stating it
        // here means no future caller can re-open the question by resetting _streamAt.
        if (this._regionFrozen && this._regionFrozen === this._regionKey()) return false
        if (!this._streamAt) return true
        const a = this._streamAnchor()
        // PERF (owner, 2026-09-01: "map regenerates the whole thing even when zooming"): the flat
        // 300 m tripped on ordinary zoom-about-cursor pan drift and re-streamed a network whose
        // 1450+ m radius still covered the view several times over. Re-stream only when the drift
        // eats a real fraction of the streamed radius — coverage, not motion, is the criterion.
        const R = this._radiusSteps()[this._radiusSteps().length - 1]
        return Math.hypot(a.x - this._streamAt.x, a.z - this._streamAt.z) > Math.max(RESTREAM_MOVE, 0.35 * R)
    }

    _radiusSteps() {
        const steps = [...MAP_RADIUS_STEPS]
        for (let r = MAP_RADIUS + 500; r <= this._radiusTarget + 1e-6; r += 500) steps.push(r)
        if (steps[steps.length - 1] < this._radiusTarget) steps.push(this._radiusTarget)
        return steps
    }

    // QUAL-14 perf: share the PLAY RoadSystem's per-connection route cache. Centerlines are pure
    // fns of (seed, road params) and this map rebuilds its instance on any sig change, so aliasing
    // the two instances' cache Maps is safe — the map never re-routes a connection play already
    // paid for (cold map open stops recomputing the whole play band), and map panning pre-fills
    // the cache play will stream into later. A GETTER, not an instance: play swaps RoadSystem
    // instances on seed regen and the map must re-adopt the live one on its own rebuild.
    setSharedRouteSource(fn) { this._sharedRouteSource = fn }

    // FEAT-17: the same water no-go injection the play RoadSystem gets (see main.js
    // rebuildWaterSystem) — the map must route with the identical pond exclusion or the network it
    // validates differs from the one the player drives. Stored + applied to the current instance
    // and every rebuild.
    setWaterNoGo(noGoFn, discsFn) {
        this._waterNoGoFns = [noGoFn, discsFn]
        this._bgDirty = true   // the blue plate is read off this water — see show()
        this._tileMemo.clear() // …and the tiles' cover replay rejects trees standing in it
        this._bgJob = null     // …and a half-built rebuild may hold tiles from before (PERF-46: builds span frames)
        if (this._road) this._road.setWaterNoGo(noGoFn, discsFn)
    }

    isOpen() { return this._open }

    /**
     * BUG-219 (DEC-587, owner 2026-12-02): while the player is parked at a giver browsing its offers (hoverLocked: the
     * mission system is in state 'offer', its card up over the map) there is no Missions / Shopping column, so no tab
     * to switch: the column is display:none and the legend moves to the sheet's top-right corner (index.html
     * #map-legend.corner). The map's own hover or list-picked cards are NOT this state: the lists stay there.
     * Returns true when the layout changed (the caller re-measures).
     */
    _syncGiver() {
        const g = !!this._hoverLocked()
        if (g === this._atGiver || !this._side) return false
        this._atGiver = g
        this._side.style.display = g ? 'none' : ''
        const el = this._legendEl
        if (el) { (g ? this._win : this._side).appendChild(el); el.classList.toggle('corner', g) }
        this._measure()
        this._paintLegend()
        return true
    }

    toggle() { this._open ? this.hide() : this.show() }

    show() {
        if (this._open) return
        this._open = true
        this._win.style.display = 'flex'
        this._syncGiver()
        this._measure()
        // Resize only when the window actually changed: _resize asks for a new background.
        if (this._sizeStale()) this._resize()

        // Rebuild the map's RoadSystem only when the seed or a road param actually changed (so the
        // tool always reflects the graph knobs being validated) — otherwise REUSE
        // the kept instance, whose warm route cache makes a reopen instant. The terrain layer paints
        // immediately; the network then streams in progressively (see _startStream).
        const sig = this._paramSig()
        if (!this._road || sig !== this._sig) { this._buildRoad(); this._sig = sig }

        // FEAT-211 (owner, 2026-11-13): every open is centered on the truck and follows it.
        const car = this._getCar()
        this._panX = car.x; this._panZ = car.z
        this._tracking = true
        this._listId = null
        this._listT = 0
        // BUG-68: cover the story region before the stream decision below reads the lock.
        this._syncRegionWindow()
        // Resume/begin the chunked stream unless the anchor is already fully streamed — or the
        // story region is already built and frozen, which is the end of the matter.
        const frozen = this._regionFrozen && this._regionFrozen === this._regionKey()
        if (!frozen && (!this._streamFull || this._anchorDrifted() || this._playOutgrewMap())) this._startStream()

        this._canvas.addEventListener('mousedown', this._onDown)
        window.addEventListener('mousemove', this._onMove)
        window.addEventListener('mouseup', this._onUp)
        this._canvas.addEventListener('wheel', this._onWheel, { passive: false })
        this._canvas.addEventListener('dblclick', this._onDbl)
        this._canvas.addEventListener('mouseleave', this._onLeave)
        window.addEventListener('keydown', this._onKey, true)   // FEAT-67/211: the map's keys (capture: see _onKeyDown)
        window.addEventListener('keyup', this._onKeyUp, true)
        window.addEventListener('resize', this._onWinResize)
        // NOT marking the background dirty here. A reopen with nothing changed blits the bitmap
        // left from the last open: repainting it was the whole open hitch (measured 2026-10-15,
        // dpr 2: ~100 ms free roam, ~300 ms story — the ground's cover raster, not the network).
        // Everything the bitmap depends on dirties it at the source: pan/zoom (frameBounds, the
        // gesture debounce), the network (_pump), the world (_buildRoad), water (setWaterNoGo)
        // and the window size (_resize). The view check below catches a close mid-gesture, where
        // hide() canceled the settle timer before it could ask for the sharp redraw.
        if (this._bgPanX !== this._panX || this._bgPanZ !== this._panZ || this._bgZoom !== this._zoom) this._bgDirty = true
    }

    /**
     * PERF-52 (owner, 2026-11-16: the first open hangs 0.5–1 s): do the first open's work behind the loading screen.
     * That work is the first background build — the ground's cover raster, the water warm-up, the contours (a 2 s
     * long task on a loaded box, all of it noise2D / coarseHeight in the tiles) — and every tile and cover chunk of it
     * is memoized, so the first real open then rebuilds from memos in a frame or two. Runs the same world path show()
     * does (_paramSig → _buildRoad, which drops the memos with the old world), on the window laid out but not painted,
     * and starts no network stream: show() does that, as ever. The caller has the body OUT of stage-on (the stage hides
     * #map-window, and a hidden window has no size to build for). Synchronous: it is the loading screen's last step.
     */
    preload() {
        if (this._open) return
        const w = this._win
        w.style.visibility = 'hidden'; w.style.display = 'flex'
        try {
            this._measure()
            if (this._sizeStale()) this._resize()
            const sig = this._paramSig()
            if (!this._road || sig !== this._sig) { this._buildRoad(); this._sig = sig }
            const car = this._getCar()
            this._panX = car.x; this._panZ = car.z
            this._syncRegionWindow()
            this._startBackground(); this._bgDirty = false
            this._stepBackground(Infinity)
        } finally {
            w.style.display = 'none'; w.style.visibility = ''
        }
    }

    /**
     * Center + zoom so a world-XZ box fits on screen (story-mode mission framing: the whole
     * route should be readable the moment the offer appears, not somewhere off the edge).
     * Call AFTER show() — it needs the resized canvas. Sets _zoomInit so the first background
     * draw doesn't stomp the fit with the default whole-radius zoom.
     */
    frameBounds(minX, minZ, maxX, maxZ, marginFrac = 0.22) {
        // Fit to the SHEET, not the window — the collar is border, not map, and a route framed to
        // the full canvas would put its endpoints under the border.
        const { w, h } = this._sheet()
        if (!w || !h) return
        this._panX = (minX + maxX) / 2
        this._panZ = (minZ + maxZ) / 2
        const spanX = Math.max(1, maxX - minX), spanZ = Math.max(1, maxZ - minZ)
        const fit = Math.min(w / spanX, h / spanZ) * (1 - marginFrac)
        this._zoom = this._clampZoom(fit)
        this._zoomInit = true
        this._bgDirty = true
        this._tracking = false   // FEAT-211: a framed route is the subject, not the truck
        // A programmatic pan has no mouse-up to hang the usual debounced re-stream off, so without
        // this the route would be drawn over blank noise until the user nudged the map by hand
        // (owner-reported after hitting "regenerate" while panned away).
        if (this._anchorDrifted()) {
            this._streamFull = false
            if (this._open) this._startStream()
        }
    }

    hide() {
        if (!this._open) return
        this._open = false
        this._dragging = false
        this._canvas.style.cursor = 'grab'   // closed mid-drag: _onMouseUp never runs to reset it
        this._streaming = false
        clearTimeout(this._pumpTimer)
        clearTimeout(this._streamTimer)
        clearTimeout(this._paramTimer)
        this._pendingSig = null
        clearTimeout(this._bgTimer)
        this._win.style.display = 'none'
        this._canvas.removeEventListener('mousedown', this._onDown)
        window.removeEventListener('mousemove', this._onMove)
        window.removeEventListener('mouseup', this._onUp)
        this._canvas.removeEventListener('wheel', this._onWheel)
        this._canvas.removeEventListener('dblclick', this._onDbl)
        this._canvas.removeEventListener('mouseleave', this._onLeave)
        window.removeEventListener('keydown', this._onKey, true)
        window.removeEventListener('keyup', this._onKeyUp, true)
        window.removeEventListener('resize', this._onWinResize)
        this._panKeys.clear()
        this._hoverX = undefined         // the cursor is not over a closed map (stale card on reopen)
        this._hoverPoi = null
        this._hoverView = null
        this._padCursor = false
    }

    /**
     * Close and forget the network: the next show() rebuilds from nothing (_buildRoad clears the
     * stream state) and re-centers on the car. Called on every world change except story → free
     * roam on the same seed — a stale instance carried across a seed swap drew two worlds' roads.
     */
    reset() {
        this.hide()
        this._road = null
        this._campRunsMemo = null   // holds the old network's points — let them go with it
        this._mapGeo = null
    }

    /**
     * The map's keys, caught at window capture and stopped, so vehicle.js's document listener never sees them (a
     * stopped key is the map's alone: Q / E never shift a manual gearbox, WASD never drives). The pad reaches the
     * same keys through gamepad.js MAP_KEYS.
     *
     * FEAT-67: Q / E (the pad's bumpers) while a card or menu is up over the map — previous / next offer: they go to
     * main.js, which steps the parked offer panel the map is open behind. FEAT-211 (owner, 2026-11-13, the approved
     * scheme), only while no card or menu is up over the map (menu-nav.js owns the arrows, Enter and Esc then, and
     * WASD is the truck's):
     *   Q / E (pad X)    swap the list between Missions and Shopping (FEAT-239: the pad's LB / RB send ← / →)
     *   WASD             pan the map (the keyboard's stick)
     *   ↑ / ↓            walk the list; the map snaps to the row's place
     *   ← / → (pad LB / RB) flip the offers at the highlighted (or hovered) POI; the pad's D-pad ← / → send nothing here
     *   Enter (pad A)    Shopping: open or close the highlighted shop (a pump has nothing to open). FEAT-234: it no
     *                    longer drops the waypoint — that is N / Y / a click alone
     *   N (pad Y)        drop the waypoint under the cursor (the pad's is the sheet center, so a highlighted row's
     *                    place), or clear it when the cursor is on it (_waypointAt). A click on the sheet does the same.
     *   Esc (pad B)      close the open shop; else leave the list — the highlight clears and the map stays put; with
     *                    neither it falls through to main.js, which closes the map
     *   c (stick click)  back to centered on the truck, tracking
     */
    _onKeyDown(e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return
        const t = e.target
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
        const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
        const take = () => {
            e.stopPropagation(); e.preventDefault()
            if (e.isTrusted) pad.active = false   // gamepad.js's own trusted-key listener sits behind this stop
        }
        if (k === 'q' || k === 'e') {
            // FEAT-133: on the map Q / E never reach the gearbox — autorepeats are stopped too.
            take()
            if (e.repeat) return
            if (pad.cardActive() || pad.menuActive() || this._hoverLocked()) this._onCycle?.(k === 'q' ? -1 : 1)
            else this._swapTab()
            return
        }
        if (pad.cardActive() || pad.menuActive()) return
        if (e.shiftKey) return   // Shift+C is the free cam, Shift+R the spawn, Shift the clutch
        if (k === 'w' || k === 'a' || k === 's' || k === 'd') { take(); this._panKeys.add(k); return }
        if (k === 'c') { take(); if (!e.repeat) this._centre(); return }
        if (k === 'n') { take(); if (!e.repeat) this._waypointAt(); return }
        if (k === 'ArrowUp' || k === 'ArrowDown') { take(); this._stepList(k === 'ArrowUp' ? -1 : 1); return }
        if (k === 'ArrowLeft' || k === 'ArrowRight') { take(); if (this._hoverPoi) this._flip(k === 'ArrowLeft' ? -1 : 1); return }
        // Taken only when it opened or closed a shop: a dialogue card over the map (menu-nav does not count it as a card)
        // advances on Enter, and a map that ate every Enter held the tutorial's cards for ever (cdp-smoke, "opening").
        if (k === 'Enter' && this._toggleShop()) { take(); return }
        if (k === 'Escape' && this._openShop) { take(); this._listId = this._openShop; this._openShop = null; this._listT = 0; return }
        if (k === 'Escape' && this._listId) { take(); this._leaveList() }
    }

    /** The list's tab, 'missions' | 'shopping' (FEAT-288 P3b: the tutorial's map lesson waits on it). */
    get tab() { return this._tab }

    /** FEAT-211: Missions ↔ Shopping. The new list starts with nothing highlighted, the map where it is. */
    _swapTab() {
        this._tab = this._tab === 'missions' ? 'shopping' : 'missions'
        this._leaveList()
        this._list?.scrollTo?.(0, 0)
    }

    /** FEAT-211: open the highlighted shop's items in line, or close them (the header again). False if there is nothing
     *  to open: not the Shopping list, no highlight, a pump, or one of the open shop's item rows. */
    _toggleShop() {
        const r = this._tab === 'shopping' && this._rows.find(q => q.id === this._listId)
        if (!r?.shop?.opens || r.id !== r.poi) return false
        this._openShop = this._openShop === r.poi ? null : r.poi
        this._listT = 0
        return true
    }

    /**
     * FEAT-211: drop the waypoint at screen (sx, sy) — default the cursor (the mouse's, or the pad's at the sheet center),
     * else the sheet center — or clear it when that point is on the pin (WAYPOINT_HIT_PX). True if main.js acted.
     */
    _waypointAt(sx = this._hoverX ?? this._sheet().cx, sy = this._hoverY ?? this._sheet().cy) {
        const w = this._getWaypoint(), s = this._sheet()
        // On the pin = within WAYPOINT_HIT_PX of its head's centre (13 px over the point: _drawWaypoint), which takes in the tip.
        if (w && !w.fixed && Math.hypot(this._sx(w.x) - sx, this._sy(w.z) - 13 - sy) <= WAYPOINT_HIT_PX) return this._onWaypoint(null)
        return this._onWaypoint({ x: (sx - s.cx) / this._zoom + this._panX, z: (sy - s.cy) / this._zoom + this._panZ })
    }

    /** Step the hovered POI's offer card by d, wrapping. */
    _flip(d) {
        const n = this._hoverView?.count ?? 0
        if (n > 1) this._hoverIdx = ((this._hoverIdx + d) % n + n) % n
    }

    /** FEAT-211: back to centered on the truck, following it. */
    _centre() {
        const car = this._getCar()
        this._panX = car.x; this._panZ = car.z
        this._tracking = true
        this._leaveList()
        this._deferBgRedraw()
    }

    /** FEAT-211: a pan input — the map is the player's now: no tracking, and the list is left. */
    _panned() {
        this._tracking = false
        if (this._listId) this._leaveList()
    }

    _leaveList() { this._listId = null; this._openShop = null; this._listT = 0 }

    /** FEAT-211: move the list highlight by d rows (wrapping); the first press lands on the nearest row. */
    _stepList(d) {
        const rows = this._rows
        if (!rows.length) return
        const i = rows.findIndex(r => r.id === this._listId)
        this._pickRow(rows[i < 0 ? 0 : (i + d + rows.length) % rows.length].id)
    }

    /** FEAT-211: highlight a row and snap the map to its place. Its card shows through _updateHover. */
    _pickRow(id) {
        const r = this._rows.find(q => q.id === id)
        if (!r) return
        this._listId = id
        this._listT = 0
        this._tracking = false
        this._panX = r.x; this._panZ = r.z
        this._deferBgRedraw()
        this._restreamIfDrifted()
    }

    /**
     * FEAT-211: the list, nearest first (straight line from the truck). Rebuilt four times a second at most, and
     * written to the DOM only when it reads differently.
     *   Missions  every POI with work on offer now: its name, its distance and one diamond per job family on offer
     *             (FAMILY_COLOR, the map's own key).
     *   Shopping  every POI that sells, pumps included, stocked or not (board.shop decides which and words it): its
     *             name, its distance, then its pump price and its "new stock in…" timer. The open shop's items follow
     *             its header in line, each a row of its own for the D-pad: name and price, condition, how long it
     *             stays, the flavor text. A pump has nothing to open.
     */
    _refreshList() {
        const now = performance.now()
        if (now - this._listT < 250 || !this._list) return
        this._listT = now
        const board = this._getBoard(), car = this._getCar(), shopping = this._tab === 'shopping'
        const rows = []
        for (const q of (board && this._getPois()) || []) {
            if (q.hidden) continue
            const name = board.name?.(q.id) ?? POI_ICONS[q.type]?.label ?? q.type
            const row = { id: q.id, poi: q.id, x: q.x, z: q.z, d: Math.hypot(q.x - car.x, q.z - car.z),
                          name: name[0].toUpperCase() + name.slice(1) + (shopping && q.type === 'gasPump' ? `, ${bearingWord(q.x - car.x, q.z - car.z)}` : '') }   // a list starts its line: "The gas station"
            if (shopping) {
                const sh = board.shop?.(q, q.id === this._openShop)
                if (!sh) continue
                rows.push(Object.assign(row, { shop: sh }))
            } else {
                const st = board.status(q.id)
                if (!st?.source || !st.families.length) continue
                rows.push(Object.assign(row, { fams: st.families }))
            }
        }
        rows.sort((a, b) => a.d - b.d)
        const next = shopping ? this._getNextStop() : null
        if (next) rows.unshift({ id: 'next', poi: 'next', x: next.x, z: next.z, d: Math.hypot(next.x - car.x, next.z - car.z), name: next.name, shop: {} })
        if (shopping) {   // the open shop's items, in line under its header
            const i = rows.findIndex(r => r.id === this._openShop)
            if (i < 0) this._openShop = null
            else rows.splice(i + 1, 0, ...(rows[i].shop.items ?? []).map((it, n) => ({ ...rows[i], id: `${rows[i].id}#${n}`, item: it })))
        }
        this._rows = rows
        const clock = board?.clock?.() ?? ''
        if (this._clockEl && this._clockEl.textContent !== clock) this._clockEl.textContent = clock
        if (this._listId && !rows.some(r => r.id === this._listId)) this._listId = null   // its work (or the item) went
        const cls = (r, more) => `<div class="ml-row${more}${r.id === this._listId ? ' on' : ''}" data-key="${_esc(r.id)}">`
        const dist = (r) => `<span class="ml-dist">${formatDistance(r.d)}</span>`
        const shopRow = (r) => {
            const sh = r.shop, it = r.item
            if (it) return cls(r, ' ml-item') + `<span class="ml-name">${_esc(it.name)}</span><span class="ml-price">${_esc(it.price)}</span>`
                + `<span class="ml-sub">${it.cond != null ? `<span class="ml-bar"><i style="width:${Math.round(it.cond * 100)}%;background:${it.color}"></i></span>${it.cond < 1 ? 'used' : 'new'} · ` : ''}${_esc(it.left)}</span>`
                + `<span class="ml-desc">${_esc(it.desc)}</span></div>`
            const sub = [sh.price, sh.next].filter(Boolean).join(' · ')
            return cls(r, ' ml-shop') + `<span class="ml-open">${sh.opens ? (r.id === this._openShop ? '▾' : '▸') : ''}</span>`
                + `<span class="ml-name">${_esc(r.name)}</span>${dist(r)}${sub ? `<span class="ml-sub">${_esc(sub)}</span>` : ''}</div>`
                + (r.id === this._openShop && sh.opens && !sh.items?.length ? '<div class="ml-none ml-in">Nothing on the shelf.</div>' : '')   // [DEFAULT] words
        }
        const html = rows.length ? rows.map(r => shopping ? shopRow(r)
            : cls(r, '') + `<span class="ml-fams">${r.fams.map(f => `<i style="background:${FAMILY_COLOR[f] ?? EMPTY_DIAMOND_COLOR}"></i>`).join('')}</span>`
              + `<span class="ml-name">${_esc(r.name)}</span>${dist(r)}</div>`).join('')
            : `<div class="ml-none">${shopping ? 'No shops on the map.' : 'No work on offer right now.'}</div>`   // [DEFAULT] words
        const head = this._tab
        if (this._headTab !== head) {
            this._headTab = head
            for (const t of document.querySelectorAll('#map-list-head [data-tab]')) t.classList.toggle('on', t.dataset.tab === head)
        }
        if (html === this._listHtml) return
        this._listHtml = html
        this._list.innerHTML = html
        this._list.querySelector('.ml-row.on')?.scrollIntoView({ block: 'nearest' })
    }

    /**
     * FEAT-67: which source POI is under the cursor, and its board view for this frame. Hit radius
     * is the drawn icon's, so what you point at is what answers. A new POI starts at its first offer.
     */
    _updateHover() {
        const board = this._getBoard()
        const pois = this._getPois()
        const listed = this._tab === 'missions' ? this._listId : null   // FEAT-211: a Missions highlight answers instead of the cursor
        if (!board || !pois?.length || (this._hoverX === undefined && !listed) || this._dragging || this._hoverLocked()
            || (this._tab === 'shopping' && this._listId)) {   // a shop picked off the list is the subject, not a card
            this._hoverPoi = null; this._hoverView = null; return
        }
        const R = POI_ICON_PX * 0.75
        let best = listed ? pois.find(q => q.id === listed) ?? null : null, bestD = R * R
        if (!listed) for (const q of pois) {
            const dx = this._sx(q.x) - this._hoverX, dy = this._sy(q.z) - this._hoverY
            const d = dx * dx + dy * dy
            if (d < bestD && !q.hidden && board.status(q.id)?.source) { bestD = d; best = q }
        }
        if (!best) { this._hoverPoi = null; this._hoverView = null; return }
        if (best.id !== this._hoverPoi) { this._hoverPoi = best.id; this._hoverIdx = 0 }
        const v = board.view(best.id, this._hoverIdx)
        if (v) this._hoverIdx = v.idx ?? 0
        this._hoverView = v ? { ...v, x: best.x, z: best.z, name: board.name?.(best.id) ?? null } : null   // FEAT-328: the card's title
    }

    // ── RoadSystem (the map's own read-only instance) ────────────────────────────────────────
    // A signature over the seed + every road*/tunnel* param, so the kept instance is rebuilt iff
    // the network it represents could have changed (mode/graph-knob/tunnel tuning) — and reused
    // (instant) otherwise. tunnel* is separate from road* on purpose (it must not force a
    // re-route — FEAT-40), but it DOES change spans/profiles, so the map must re-stream.
    _paramSig() {
        const p = this._getParams()
        let s = 'seed=' + this._getSeed()
        // JSON.stringify OBJECT values: `'' + p[k]` renders any object as the constant
        // "[object Object]", so the nested v2 price list (params.roadV2) was invisible here and the
        // map kept a stale network through every router-price edit while the real road re-routed.
        for (const k of Object.keys(p)) {
            const v = p[k]
            if (!/^road|^tunnel/i.test(k) || typeof v === 'function') continue
            s += '|' + k + '=' + (v && typeof v === 'object' ? JSON.stringify(v) : v)
        }
        return s
    }

    // Called each render frame while open: if the seed / a road* param changed since the current
    // instance was built, note it as PENDING (so we don't re-queue every frame) and debounce a full
    // rebuild + restream. A settled value fires the timer once, while a still-dragging slider keeps
    // producing new sigs → the timer keeps resetting. `_sig` is adopted only when the rebuild runs:
    // hide() cancels the timer, and a sig adopted up front would then tell the next show() the
    // stale instance was current.
    _checkParamChange() {
        const sig = this._paramSig()
        if (sig === (this._pendingSig ?? this._sig)) return
        this._pendingSig = sig
        clearTimeout(this._paramTimer)
        this._paramTimer = setTimeout(() => {
            this._pendingSig = null
            if (!this._open) return
            this._buildRoad(); this._sig = sig   // fresh instance off the new params (resets the progressive cursor)
            this._startStream()   // restart the chunked stream around the current pan center
        }, 150)
    }

    // Fresh instance — wholly independent of the live play network. Cheap (constructor is ~0); the
    // cost is in streaming, which _startStream chunks. Resets the progressive cursor.
    _buildRoad() {
        this._road = new RoadSystem(this._getSeed(), this._getParams())
        // The cover memo is keyed by chunk only, so it MUST be dropped with the network it was
        // resolved under — a new seed puts a different forest in the same chunk coordinates, and a
        // stale entry would print the old world's clearings on the new one. Here, not in show(), so
        // a seed change made WHILE the map is open (the deferred rebuild below) drops it too.
        this._coverMemo.clear()
        this._tileMemo.clear()
        this._streamAt = null
        this._streamFull = false
        this._streamStep = 0
        this._regionFrozen = null   // BUG-68: a new seed / road params is a new world to freeze
        this._bgDirty = true        // the cached sheet shows the old world — see show()
        this._bgJob = null          // …and so would a half-built one
        this._bgZoom = 0            // BUG-184: …so nothing is valid to blit: bare paper until the sliced rebuild is in,
                                    // never the last world under it
        // FEAT-17: re-apply the water no-go so the fresh instance routes around ponds like play does.
        if (this._waterNoGoFns) this._road.setWaterNoGo(this._waterNoGoFns[0], this._waterNoGoFns[1])
        // PERF-30: register with the network-Worker client (whole builds off-thread — see _pump).
        // wireDispatcher:false — this instance is driven explicitly; its own update() stays the
        // synchronous fallback for the no-client case.
        if (this._netClient) this._netClient.register('map', this._road, { wireDispatcher: false })
        // QUAL-14 perf: adopt the play instance's route-cache Maps — strictly AFTER setWaterNoGo
        // above (it calls _invalidateProto, which CLEARS the caches it can see; it must not wipe
        // play's warm entries). Guarded on seed match; params match by construction (both read the
        // live RANGER_PARAMS, and a road-param change rebuilds this instance via _paramSig).
        const src = this._sharedRouteSource?.()
        if (src && src._worldSeed === this._getSeed()) {
            const p = src._proto, q = this._road._proto
            q.cls = (p.cls ??= new Map())
        }
    }

    // Begin/restart the chunked stream around the anchor (pan cursor in free roam, region center in
    // story mode — see _regionLock): grow the radius through MAP_RADIUS_STEPS one chunk per timer
    // tick, marking the bg dirty after each so the network visibly fills in. Already-routed edges
    // hit the warm route cache, so re-streaming a center that's already covered is comparatively
    // cheap — but not free, which is why a locked region never asks for a second pass.
    _startStream() {
        clearTimeout(this._pumpTimer)
        // Restart the radius growth from the smallest step for the NEW center (first ring paints fast).
        // PERF (2026-09-01): the ladder exists so a COLD open paints something quickly. On a warm
        // re-stream (a network already exists — its stale picture keeps drawing while the new one
        // builds) the ladder just multiplies the cost ~2.3x: five synchronous re-plans of growing
        // windows instead of one at full radius. Jump straight to the final step when warm.
        this._streamStep = (this._road && this._road._network && this._road._network.size > 0)
            ? this._radiusSteps().length - 1 : 0
        this._streamFull = false
        const a = this._streamAnchor()
        this._streamCenter = new THREE.Vector3(a.x, 0, a.z)
        this._streaming = true
        // Defer the FIRST chunk one tick so the next render paints the terrain layer + "streaming…"
        // badge immediately (the overlay appears instantly; the network then fills in).
        this._pumpTimer = setTimeout(() => this._pump(), 0)
    }

    _pump() {
        if (!this._open || !this._streaming) { this._streaming = false; return }
        // ── PERF-30: build on the network Worker (owner: map cold-open froze 8 s free roam /
        // 15 s story) ─────────────────────────────────────────────────────────────────────────
        // The sync ladder below warms ROUTES off-thread but still runs the whole BUG-56 plan
        // layer on the main thread once per radius step. With the client wired: ONE build at
        // full radius on the worker (the stale picture keeps drawing, the "streaming…" badge
        // shows), adopted atomically when it lands. In story mode there is no build at all —
        // the region-locked map adopts the play network, which already IS the region.
        if (this._netClient) {
            const steps = this._radiusSteps()
            const token = ++this._pumpToken
            const done = () => {
                this._streamAt = this._streamCenter
                this._bgDirty = true
                this._streaming = false
                this._streamFull = true
                this._streamStep = steps.length
            }
            const play = this._playNetSource?.()
            const lock = this._regionLock()
            // Coverage test is the REGION radius, not the +200 m padded target the M handler sets
            // (that pad is cosmetic fringe past the wall) — play's frozen region network reaches
            // the wall, which is what the pad exists to guarantee.
            if (lock && play && play._worldSeed === this._getSeed()
                && play._network && play._network.size > 0 && play._proto.radius >= lock.r - 1e-6) {
                this._road.setRadius(steps[steps.length - 1])
                // PERF-61: a job whose route runs past the region asks for a wider ring (setRadiusTarget), but in story the copy is the
                // whole region already. Copying the same network again rebuilt every junction ring twice to diff the two (94 ms on the
                // owner's PC, on the offer's open), so play's network is copied once per revision of it.
                const copied = this._copied
                if (copied?.from !== play || copied.rev !== play._networkRev || copied.into !== this._road) {
                    this._road.adoptNetwork(play.exportNetwork())
                    this._copied = { from: play, rev: play._networkRev, into: this._road }
                }
                done()
                // BUG-68: deliberately NOT frozen. Adoption is a COPY of play's region, not a
                // generation of one — the "generate once" already happened on the play instance,
                // behind the entry loading screen. Play REGISTERS that region progressively while
                // it warms, so a map opened mid-warm adopts a partial network: measured, the map
                // took 8 edges and play went on to 163. Freezing there would have pinned a nearly
                // empty map for the rest of the run. _playOutgrewMap() re-takes the copy instead.
                return
            }
            // COLD opens paint the FIRST ring, then jump straight to the final radius — two
            // builds, not five. Each rung here is a whole worker build of a superset window, so
            // the middle rungs' output is entirely superseded by the last one: measured 2026-09-05,
            // a cold free-roam open walked 400/650/900/1150/1400 in 4.2+1.8+2.1+2.4+3.1 = 13.6 s,
            // of which the three middle rungs were ~6.3 s of thrown-away work. The ladder predates
            // the worker, when every rung painted synchronously and was the only way to get
            // anything on screen; now the first ring covers that (owner 2026-09-05: "i do want
            // something on screen fast, but the first 20% suffices"). Story keeps its zero-build
            // adopt above; WARM restreams keep the one-step full-radius jump (_startStream set
            // _streamStep to the last ring — the d08d016 zoom-drift fix).
            // Ring 0 paints fast; every later pump goes straight to the FINAL radius. _streamStep
            // stays the honest badge index (0 → 1 → done, i.e. "20%" after the first ring) while
            // the second build already covers the whole map, so the two never disagree about how
            // much of the network is actually drawn.
            const cold = this._streamStep === 0
            const R = cold ? steps[0] : steps[steps.length - 1]
            this._road.setRadius(R)
            this._netClient.buildNow('map', this._streamCenter.x, this._streamCenter.z, R).then((ok) => {
                if (token !== this._pumpToken || !this._open) return
                if (!ok) { this._streaming = false; return }   // stale (seed/params changed) — the rebuild path re-streams
                this._streamAt = this._streamCenter
                this._bgDirty = true
                this._streamStep = cold ? 1 : steps.length
                if (this._streamStep < steps.length) this._pumpTimer = setTimeout(() => this._pump(), PROGRESSIVE_GAP)
                else { this._streaming = false; this._streamFull = true; this._regionFrozen = this._regionKey() }
            })
            return
        }
        const R = this._radiusSteps()[this._streamStep]
        this._road.setRadius(R)
        // No network client (USE_NETWORK_WORKER off, or no Worker at all): warmBandComplete has no
        // dispatcher, returns true immediately, and this collapses to the fully synchronous path the
        // headless gates run. QUAL-27 removed the main-thread route pool that used to feed it.
        const token = ++this._pumpToken
        const t0 = performance.now()
        const poll = () => {
            if (!this._open || !this._streaming || token !== this._pumpToken) return
            let done = true
            try { done = this._road.warmBandComplete(this._streamCenter) } catch (e) { console.warn('[map2d] warm failed', e) }
            // Safety valve: if the worker wedges, fall through to the sync path rather than a map
            // that never finishes painting.
            if (!done && performance.now() - t0 < 20000) { this._pumpTimer = setTimeout(poll, 120); return }
            this._road.update(this._streamCenter)
            this._streamAt = this._streamCenter
            this._bgDirty = true
            this._streamStep++
            if (this._streamStep < this._radiusSteps().length) {
                this._pumpTimer = setTimeout(() => this._pump(), PROGRESSIVE_GAP)
            } else {
                this._streaming = false
                this._streamFull = true
            }
        }
        poll()
    }

    // ── Transform helpers ────────────────────────────────────────────────────────────────────
    // The sheet — the drawable map area inside the collar. The collar is deeper at the bottom
    // (scale bar + interval note), so this rect is NOT canvas-centered, and the whole view
    // transform hangs off ITS center instead. Anything that converts between world and screen
    // must go through here, or the map slides out from under its own border: _sx/_sy, the
    // wheel-zoom anchor, the double-click pick, the cached-background blit delta, and the
    // world transform of the cached layers (_worldXf) all share this one definition.
    // Computed once per _resize (the canvas CSS size is set there and nowhere else) and returned
    // by reference — _sx/_sy run per vertex, and a fresh object + a layout read each call was the
    // map's per-vertex cost. Treat the result as read-only.
    _sheet() { return this._sheetRect }

    _computeSheet(W, H) {
        const x0 = COLLAR, y0 = COLLAR, x1 = W - COLLAR, y1 = H - COLLAR_BOTTOM
        return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 }
    }

    /**
     * Zoom limits, px per world meter. The floor is MIN_VIEW_SPAN_M of world fitted to the SHORT
     * edge of the sheet: fitting the short edge (not the long one) is what guarantees the whole
     * span is visible on both axes. Recomputed per call because the sheet changes with the window.
     */
    _minZoom() {
        const s = this._sheet()
        const short = Math.min(s.w, s.h)
        return short > 0 ? Math.max(ZOOM_FLOOR_ABS, short / MIN_VIEW_SPAN_M) : ZOOM_FLOOR_ABS
    }

    /** Clamp a proposed zoom into [_minZoom(), ZOOM_MAX]. The one place either limit is applied. */
    _clampZoom(z) { return Math.max(this._minZoom(), Math.min(ZOOM_MAX, z)) }

    _sx(wx) { return (wx - this._panX) * this._zoom + this._sheetRect.cx }
    _sy(wz) { return (wz - this._panZ) * this._zoom + this._sheetRect.cy }

    /**
     * FEAT-211: read the sheet canvas's laid-out size (CSS flex inside #map-window decides it). A layout read, so only
     * on open and on a window resize — never per frame; _sizeStale and _resize use what it stored.
     */
    _measure() {
        const r = this._canvas.getBoundingClientRect()
        this._layoutW = Math.round(r.width); this._layoutH = Math.round(r.height)
    }

    _sizeStale() {
        const dpr = window.devicePixelRatio || 1
        return this._canvas.width !== Math.round(this._layoutW * dpr)
            || this._canvas.height !== Math.round(this._layoutH * dpr)
    }

    _resize() {
        const dpr = window.devicePixelRatio || 1
        const w = this._layoutW, h = this._layoutH
        this._canvas.width = Math.round(w * dpr)
        this._canvas.height = Math.round(h * dpr)
        // The cached background is bigger than the screen on every side — see BG_OVERSCAN.
        this._bgOffX = Math.round(w * (BG_OVERSCAN - 1) / 2)
        this._bgOffY = Math.round(h * (BG_OVERSCAN - 1) / 2)
        // The old sheet stays in _bg and on screen (_bgBox places it) while the new size builds in slices (_bgWork sizes its own
        // canvas). Clearing it here made the next frame build a whole one: 1.8 s on the PC when the side column hid at a giver.
        this._bgJob = null    // a half-built one is the old size
        // The CSS size, kept so render-time code never reads clientWidth/Height (a layout read —
        // forced synchronous if any HUD DOM was written earlier in the frame). Equal by
        // construction: #map2d has no border or padding (index.html).
        this._cssW = w; this._cssH = h
        this._sheetRect = this._computeSheet(w, h)
        this._dpr = dpr
        // Fit MAP_RADIUS*2 to the short edge of the SHEET (not the window) on the very first
        // sizing — the collar is not drawable, so fitting to the window would push the outer ring
        // of the network under the border.
        if (!this._zoomInit) {
            const s = this._sheet()
            this._zoom = this._clampZoom(Math.min(s.w, s.h) / (MAP_RADIUS * 2))
            this._zoomInit = true
        }
        this._bgDirty = true
        this._paintLegend()
    }

    // ── Mouse: drag-pan + wheel-zoom ──────────────────────────────────────────────────────────
    _onMouseDown(e) {
        this._downX = e.clientX; this._downY = e.clientY   // FEAT-211: a press that never moves is a click (_onMouseUp)
        this._dragging = true
        this._lastX = e.clientX
        this._lastY = e.clientY
        this._canvas.style.cursor = 'grabbing'
    }

    _onMouseMove(e) {
        // FEAT-133: the mouse takes the hover back only when it really moves — Chrome fires a
        // zero-movement mousemove when the canvas appears under a resting pointer.
        if (this._padCursor) {
            if (!e.movementX && !e.movementY) return
            this._padCursor = false
            this._canvas.style.cursor = this._dragging ? 'grabbing' : 'grab'
        }
        // Road-Feel QoL: remember the hover position so render() can show world coords under the
        // cursor (correlates the map with test/road-character.mjs worst-offender x/z listings).
        const rect = this._canvas.getBoundingClientRect()
        const x = e.clientX - rect.left, y = e.clientY - rect.top
        // A window-wide listener (a drag may leave the sheet): only a pointer ON the sheet hovers it.
        if (x >= 0 && y >= 0 && x <= rect.width && y <= rect.height) {
            this._hoverX = x
            this._hoverY = y
            if (this._listId && (e.movementX || e.movementY)) this._leaveList()   // FEAT-211: the mouse is on the sheet now
        }
        if (!this._dragging) return
        this._panned()
        const dx = e.clientX - this._lastX
        const dy = e.clientY - this._lastY
        this._lastX = e.clientX
        this._lastY = e.clientY
        // Drag moves the world under the cursor: pan center shifts opposite the drag, scaled by zoom.
        this._panX -= dx / this._zoom
        this._panZ -= dy / this._zoom
        this._deferBgRedraw()   // render() blits the cached bg at an offset; sharp redraw on settle
    }

    // Transform gesture in progress: don't rebuild the (expensive) background per move — schedule
    // one sharp rebuild shortly after the gesture goes quiet. render() blits the stale bitmap with
    // the right offset/scale in the meantime, so dragging stays smooth even mid-stream.
    _deferBgRedraw() {
        clearTimeout(this._bgTimer)
        this._bgTimer = setTimeout(() => { this._bgDirty = true }, 140)
    }

    _onMouseUp(e) {
        if (!this._dragging) return
        this._dragging = false
        this._canvas.style.cursor = 'grab'
        // FEAT-211: a click (no drag) drops the waypoint there, or clears it on the pin. A double-click (the teleport) is
        // two of them, and they cancel out: the second lands on the pin the first dropped.
        if (e.button === 0 && Math.hypot(e.clientX - this._downX, e.clientY - this._downY) < CLICK_SLOP_PX) {
            const r = this._canvas.getBoundingClientRect()
            this._waypointAt(e.clientX - r.left, e.clientY - r.top)
        }
        this._restreamIfDrifted()
    }

    // Re-stream (chunked) only if the anchor drifted far from where we last streamed, and
    // debounced so a flurry of small drags doesn't kick off repeated streams. Inside a locked
    // story region the anchor never moves, so panning costs nothing at all.
    _restreamIfDrifted() {
        if (this._anchorDrifted()) {
            clearTimeout(this._streamTimer)
            this._streamTimer = setTimeout(() => this._startStream(), STREAM_DEBOUNCE)
        }
    }

    /**
     * FEAT-133: the pad's virtual cursor. Shown only while the pad is the active input (gamepad.js
     * pad.active — whichever moved last drives). It stays pinned at the sheet center and the left
     * stick (FEAT-175) slides the map under it at PAD_PARAMS.mapPanRate px/s (owner, 2026-10-19: the cursor
     * never travels the screen). It writes the SAME _hoverX/_hoverY the mouse does, so POI hover
     * cards, Q / E (LB / RB on the pad — gamepad.js MAP_KEYS) and the coordinate marginalia all work
     * unchanged. The right stick's vertical zooms about it (pad.zoom, PAD_PARAMS.mapZoomRate e-folds/s).
     */
    _padStep() {
        const now = performance.now()
        const dt = Math.min(0.1, (now - (this._padT || now)) / 1000)
        this._padT = now
        if (!pad.active) {   // a key was pressed: the keyboard (and so the mouse) drives again
            if (this._padCursor) { this._padCursor = false; this._hoverX = undefined; this._canvas.style.cursor = 'grab' }
            return
        }
        const s = this._sheet()
        if (!this._padCursor) {
            if (this._hoverX !== undefined && pad.mouseLive && !pad.panX && !pad.panY) return   // the mouse has it (FEAT-255: until a pad input says otherwise)
            this._padCursor = true
            this._canvas.style.cursor = 'none'   // one cursor on screen, not two
        }
        this._hoverX = s.cx; this._hoverY = s.cy
        if (pad.panX || pad.panY) this._panBy(pad.panX, pad.panY, dt)
        if (pad.zoom) this._zoomAbout(this._hoverX, this._hoverY, Math.exp(pad.zoom * PAD_PARAMS.mapZoomRate * dt))
    }

    /** Pan by a stick-like (x, y) in [-1, 1] over dt seconds — the pad's left stick and the keyboard's WASD. */
    _panBy(x, y, dt) {
        const r = PAD_PARAMS.mapPanRate * dt / this._zoom
        this._panX += x * r
        this._panZ += y * r
        this._panned()
        this._deferBgRedraw()
        this._restreamIfDrifted()
    }

    /** FEAT-211: WASD pans at the stick's full-deflection rate. */
    _keyPan() {
        const now = performance.now()
        const dt = Math.min(0.1, (now - (this._keyT || now)) / 1000)
        this._keyT = now
        const k = this._panKeys
        if (!k.size) return
        const x = (k.has('d') ? 1 : 0) - (k.has('a') ? 1 : 0), y = (k.has('s') ? 1 : 0) - (k.has('w') ? 1 : 0)
        if (x || y) this._panBy(x / Math.hypot(x, y), y / Math.hypot(x, y), dt)
    }

    // FEAT-133: the pad cursor — a ringed crosshair in map ink, so it reads on paper and over water.
    _drawPadCursor(ctx) {
        if (!this._padCursor) return
        const x = this._hoverX, y = this._hoverY
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(242,239,228,0.9)'
        for (const pass of [0, 1]) {
            ctx.beginPath()
            ctx.arc(x, y, 9, 0, Math.PI * 2)
            ctx.moveTo(x - 15, y); ctx.lineTo(x - 5, y); ctx.moveTo(x + 5, y); ctx.lineTo(x + 15, y)
            ctx.moveTo(x, y - 15); ctx.lineTo(x, y - 5); ctx.moveTo(x, y + 5); ctx.lineTo(x, y + 15)
            ctx.stroke()
            ctx.lineWidth = 1.5; ctx.strokeStyle = MAP_INK
        }
    }

    _onWheelEvent(e) {
        e.preventDefault()
        const rect = this._canvas.getBoundingClientRect()
        this._zoomAbout(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0015))
    }

    // Zoom about a screen point (the cursor) — a PURE canvas transform, no re-stream. The wheel and
    // the pad's triggers (FEAT-133) both come through here.
    _zoomAbout(mx, my, factor) {
        const s = this._sheet()
        // World point under the cursor before zoom.
        const wx = (mx - s.cx) / this._zoom + this._panX
        const wz = (my - s.cy) / this._zoom + this._panZ
        this._zoom = this._clampZoom(this._zoom * factor)
        // Keep that same world point under the cursor after zoom.
        this._panX = wx - (mx - s.cx) / this._zoom
        this._panZ = wz - (my - s.cy) / this._zoom
        this._deferBgRedraw()   // scale-blit until the wheel goes quiet, then one sharp redraw
    }

    // Double-click → teleport the truck here (free-roam only). ALWAYS snaps to the nearest point on
    // any road in the map's OWN read-only network (window-invariant, so world coords resolve
    // identically to play), passing the road-top Y + segment heading to main.js. No radius cap: the
    // old 500 m queryNearest snap missed whenever a zoomed-out click landed >500 m from a road and
    // dropped the truck on raw terrain (owner, 2026-10-12). Off-road placement is the free-cam's job.
    // Raw XZ only when the map has no network at all.
    _onDblClick(e) {
        if (!this._canTeleport() || !this._onTeleport || !this._road) return
        const rect = this._canvas.getBoundingClientRect()
        const s = this._sheet()
        const wx = (e.clientX - rect.left - s.cx) / this._zoom + this._panX
        const wz = (e.clientY - rect.top  - s.cy) / this._zoom + this._panZ
        // Brute-force projection onto every run polyline: one pass over the network per click.
        let bestD2 = Infinity, bx = wx, bz = wz, heading = null
        for (const entry of this._road._network?.values() ?? []) {
            const pts = entry.points
            if (!pts) continue
            for (let i = 1; i < pts.length; i++) {
                const ax = pts[i - 1].x, az = pts[i - 1].z
                const dx = pts[i].x - ax, dz = pts[i].z - az
                const L2 = dx * dx + dz * dz
                const t = L2 > 0 ? Math.min(1, Math.max(0, ((wx - ax) * dx + (wz - az) * dz) / L2)) : 0
                const px = ax + t * dx, pz = az + t * dz
                const d2 = (px - wx) ** 2 + (pz - wz) ** 2
                if (d2 < bestD2) { bestD2 = d2; bx = px; bz = pz; heading = L2 > 0 ? Math.atan2(dx, dz) : heading }
            }
        }
        const roadTopY = heading != null && typeof this._road.sampleRoadTopY === 'function'
            ? this._road.sampleRoadTopY(bx, bz) : null
        this._onTeleport({ x: bx, z: bz, roadTopY, heading })
    }

    // ── Render ────────────────────────────────────────────────────────────────────────────────
    // Called each frame from the main loop ONLY while open. Rebuilds the cached bg layer when the
    // transform/network changed, then blits it and draws the (moving) car marker + legend on top.
    render() {
        if (!this._open) return
        if (pad.active !== this._legendPad) this._paintLegend()   // FEAT-327: the controls rows follow the device that last drove
        // Live road-param tracking: show() only checks the signature on OPEN, so a road-slider change
        // made WHILE the map is open would otherwise leave the map's own read-only RoadSystem stale
        // (the play network rebuilds via main.js debouncedRoadRebuild; the map is decoupled). Re-check
        // each frame and rebuild+restream when the seed or a road* param drifts. Debounced (like
        // main.js's 150ms road rebuild) so dragging a slider doesn't thrash the expensive stream.
        this._checkParamChange()
        // BUG-68: the region is captured a beat AFTER story entry, so a map opened during the
        // settle grace would otherwise never learn about it. Idempotent once the window covers it.
        this._syncRegionWindow()
        // …and if play has registered more of its region since we copied it, re-take the copy.
        if (this._playOutgrewMap()) this._startStream()
        this._syncGiver()
        if (this._sizeStale()) this._resize()
        this._keyPan()           // FEAT-211: WASD, before the tracking below reads whether a pan let go of it
        if (this._tracking) {
            // FEAT-211: follow the truck. The cached sheet is blitted at the offset as it drifts; once the drift eats
            // half the overscan margin a rebuild starts (sliced, PERF-46), and free roam re-streams around the new
            // center like a pan would (a story region never drifts).
            const car = this._getCar()
            this._panX = car.x; this._panZ = car.z
            if (this._bgZoom && (Math.abs(this._panX - this._bgPanX) * this._zoom > this._bgOffX / 2
                              || Math.abs(this._panZ - this._bgPanZ) * this._zoom > this._bgOffY / 2)) this._bgDirty = true
            if (!this._streaming && this._streamAt && this._anchorDrifted()) this._startStream()
        }
        if (!this._atGiver) this._refreshList()
        if (this._bgDirty && !this._bgJob) { this._startBackground(); this._bgDirty = false }
        // Always in slices: only preload(), behind the loading screen, builds a whole sheet in one go.
        if (this._bgJob) this._stepBackground(BG_SLICE_MS)

        const ctx = this._ctx
        const W = this._cssW, H = this._cssH
        ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0)
        ctx.clearRect(0, 0, W, H)
        // Blit the cached bg through the delta between its transform and the current one — during a
        // drag/zoom gesture this is the whole cost of the background (the sharp rebuild waits for
        // the gesture to settle; see _deferBgRedraw). At rest the delta is identity.
        // The bitmap may have been drawn for another canvas size (a resize keeps it until the rebuild swaps), so
        // its own sheet center and corner come from _bgBox, the current ones from _sheet().
        if (this._bgZoom) {
            const k = this._zoom / this._bgZoom, s = this._sheet(), b = this._bgBox
            ctx.drawImage(this._bg,
                          s.cx + k * (b.x - b.cx) + (this._bgPanX - this._panX) * this._zoom,
                          s.cy + k * (b.y - b.cy) + (this._bgPanZ - this._panZ) * this._zoom,
                          b.w * k, b.h * k)
        }

        this._padStep()          // FEAT-133: before the hover pick, which reads the cursor it moves
        this._updateHover()      // FEAT-67: before the layers — the hovered offer replaces the drawn route
        this._drawCampZones(ctx) // FEAT-45: yellow casing on the road stretches inside a camp zone
        this._drawTunnels(ctx)   // FEAT-40: over the casing — a bore inside a zone must still read
        this._drawCustomers(ctx) // FEAT-61: newspaper customers, UNDER the POIs — there are 15 of
                                 // them and one of them is mom, so they must never mask a landmark
        this._drawPois(ctx)      // likewise furniture: placed at entry, so not in the cached bg
        this._drawFog(ctx)       // FEAT-326 (DEC-507): over the furniture, under the job line — the region's edge
        this._drawWaypoint(ctx)  // FEAT-211: UNDER the job's line and pins — a waypoint never hides a job's destination
        this._drawMission(ctx)   // under the car marker, over the cached bg
        this._drawStartArrow(ctx)   // FEAT-61: which way to set off, on any drawn mission line
        this._drawCar(ctx)
        this._drawCollar(ctx)    // LAST of the map layers: it masks the margin (see _drawCollar)
        this._drawCarEdge(ctx)   // FEAT-211: where the truck is when it is off the sheet
        this._drawOfferCard(ctx) // FEAT-67: over everything, clamped inside the sheet
        this._drawPadCursor(ctx) // FEAT-133: over the card it opened, or it would vanish under it
        this._drawCursorCoords(ctx)
        if (this._canTeleport()) this._drawTeleportPrompt(ctx)
        if (this._streaming) this._drawStreamingBadge(ctx)
    }

    // Top-center hint that double-clicking teleports (free-roam only).
    // Transient HUD chips (this and the streaming badge) sit just INSIDE the neatline — they are
    // app chrome rather than map content, so they must not cover the collar's index lettering.
    _drawTeleportPrompt(ctx) {
        const s = this._sheet()
        const txt = 'double click to teleport'
        ctx.font = `12px ${MAP_LABEL_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        const w = ctx.measureText(txt).width + 22
        const cx = (s.x0 + s.x1) / 2
        const R = roamerInk()   // FEAT-342 (DEC-566): the paper-label style
        ctx.fillStyle = R.paper; ctx.fillRect(cx - w / 2, s.y0 + 10, w, 24)
        ctx.strokeStyle = R.ink; ctx.lineWidth = 2
        ctx.strokeRect(cx - w / 2 + 1, s.y0 + 11, w - 2, 22)
        ctx.fillStyle = R.ink; ctx.fillText(txt, cx, s.y0 + 22)
        ctx.textAlign = 'left'
    }

    // Road-Feel QoL: seed / x / z of the world point under the cursor. Same screen→world transform
    // as the wheel-zoom anchor. Set as marginalia in the bottom collar (dev text belongs in the
    // margin, not over the map) — hence no dark chip behind it any more.
    _drawCursorCoords(ctx) {
        if (this._hoverX === undefined) return
        const H = this._cssH
        const s = this._sheet()
        const wx = (this._hoverX - s.cx) / this._zoom + this._panX
        const wz = (this._hoverY - s.cy) / this._zoom + this._panZ
        ctx.font = `11px ${MAP_LABEL_FONT}`
        ctx.textBaseline = 'middle'; ctx.textAlign = 'center'
        ctx.fillStyle = MAP_TEXT
        ctx.fillText(`seed ${this._getSeed()} · ${wx.toFixed(0)}, ${wz.toFixed(0)}`,
                     (s.x0 + s.x1) / 2, (s.y1 + H) / 2 + 8)
        ctx.textAlign = 'left'
    }

    // Small bottom-center badge while the network is still filling in (chunked stream in flight).
    _drawStreamingBadge(ctx) {
        const s = this._sheet()
        // A warm restream is ONE full-radius step (starts at the last ring), so a percentage there
        // would sit frozen near 100 — say what is happening instead. Cold ladders show real %.
        const n = this._radiusSteps().length
        const txt = this._streamStep >= n - 1
            ? 'updating map…'
            : `streaming network… ${Math.round(100 * this._streamStep / n)}%`
        ctx.font = `12px ${MAP_LABEL_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        const w = ctx.measureText(txt).width + 22
        const cx = (s.x0 + s.x1) / 2
        ctx.fillStyle = 'rgba(242,239,228,0.92)'; ctx.fillRect(cx - w / 2, s.y1 - 36, w, 24)
        ctx.strokeStyle = MAP_INK; ctx.lineWidth = 1
        ctx.strokeRect(cx - w / 2 + 0.5, s.y1 - 35.5, w - 1, 23)
        ctx.fillStyle = '#8a5a00'; ctx.fillText(txt, cx, s.y1 - 24)
        ctx.textAlign = 'left'
    }

    // Begin a rebuild for the CURRENT transform. A dirty raised mid-rebuild waits for this one to
    // finish (render() checks _bgJob) instead of restarting it, so a stream ticking in chunks can
    // never starve the sheet of a finished bitmap. The job lists the world tiles under the
    // overscanned bitmap: the ground at one level of detail and the contours at ONE step for the
    // whole sheet, so it samples one lattice.
    _startBackground() {
        const ox = this._bgOffX, oy = this._bgOffY, s = this._sheet(), z = this._zoom
        const rect = [this._panX + (-ox - s.cx) / z, this._panZ + (-oy - s.cy) / z,
                      this._panX + (this._cssW + ox - s.cx) / z, this._panZ + (this._cssH + oy - s.cy) / z]
        const cover = (side, f) => {
            const out = []
            for (let tz = Math.floor(rect[1] / side); tz * side < rect[3]; tz++)
                for (let tx = Math.floor(rect[0] / side); tx * side < rect[2]; tx++) out.push(f(tx, tz))
            return out
        }
        // Ground level: the finest whose texel still spans GROUND_TEXEL_PX device pixels.
        const lv = Math.max(0, Math.min(GROUND_LEVELS - 1,
            Math.ceil(Math.log2(GROUND_TEXEL_PX / (GROUND_TEXEL_M * z * this._dpr)) - 1e-9)))
        const step = this._topoStep(this._cssW + 2 * ox, this._cssH + 2 * oy)
        const glyphs = this._glyphsVisible()
        const todo = [
            ...cover(GROUND_TEX * GROUND_TEXEL_M * 2 ** lv, (tx, tz) => ['g', lv, tx, tz]),
            ...cover(TOPO_TILE_CELLS * step, (tx, tz) => ['c', step, tx, tz]),
            ...(glyphs ? cover(GLYPH_TILE_M, (tx, tz) => ['f', 0, tx, tz]) : []),
        ]
        this._bgJob = { panX: this._panX, panZ: this._panZ, zoom: z, rect, lv, step, glyphs, todo, done: [] }
        this._bgJob.work = this._bgWork(this._bgJob)
    }

    // PERF-46: run the job for up to `budgetMs`. The whole rebuild (cover and water warm-up, tile
    // builds, the water queries, the draw) is ONE generator, `_bgWork`, which yields between units of
    // work: a row of a tile, a cover chunk, a water cell, a band of a water query. The clock is read
    // between units, so a step overruns its budget by at most one unit. Before PERF-46 a step always
    // finished the tile it started, and the draw ran with the water queries and pond rasters inside
    // it: 10–25 ms steps under 4× slow-CPU emulation, one 140 ms. A memo hit yields nothing, so a
    // rebuild from cached tiles takes two frames: the water, then the draw.
    //
    // Every layer reads the view through _panX/_panZ/_zoom (_sx/_sy). The live view may have moved
    // since the job began, so the job's transform is swapped in for the step and back out. The new
    // sheet is drawn into _bgNext, which nothing shows until the job swaps it in whole: render()
    // keeps blitting the previous sheet while a rebuild is half done.
    _stepBackground(budgetMs) {
        const job = this._bgJob
        const live = [this._panX, this._panZ, this._zoom]
        this._panX = job.panX; this._panZ = job.panZ; this._zoom = job.zoom
        this._bgDeadline = performance.now() + budgetMs   // read by units that slice inside (water warm-up)
        try {
            while (!job.work.next().done && performance.now() < this._bgDeadline) { /* next unit */ }
        } finally {
            [this._panX, this._panZ, this._zoom] = live
        }
    }

    // The rebuild itself (see _stepBackground): build the job's tiles — a memo hit costs nothing —
    // then draw the sheet into _bgNext and swap it in.
    *_bgWork(job) {
        for (const [kind, a, tx, tz] of job.todo) {
            const build = kind === 'g' ? () => this._groundTile(a, tx, tz)
                : kind === 'c' ? () => this._contourTile(a, tx, tz) : () => this._glyphTile(tx, tz)
            job.done.push({ kind, tx, tz, ...(yield* this._tileGen(`${kind}${a}:${tx},${tz}`, build)) })
        }

        const water = yield* this._waterPlate(job.rect)
        // End the step here, so the draw starts a step of its own (unless the step is unbounded: preload).
        if (this._bgDeadline !== Infinity) this._bgDeadline = 0
        yield

        // The draw is ONE unit, all canvas calls: spread over frames, the canvas rasterizes it in several
        // flushes, and Chrome then antialiases the strokes differently (measured: the edge pixels of roads
        // and streams changed with frame timing).
        const n = this._bgNext, w = this._cssW * BG_OVERSCAN, h = this._cssH * BG_OVERSCAN
        const nw = Math.round(w * this._dpr), nh = Math.round(h * this._dpr)
        if (n.width !== nw || n.height !== nh) { n.width = nw; n.height = nh }
        const ctx = n.getContext('2d')
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.clearRect(0, 0, n.width, n.height)
        this._drawSheet(ctx, job)
        // Translate by the overscan margin so the screen-space layers keep drawing in ordinary
        // SCREEN coordinates via _sx/_sy — the margin then falls outside [0,W]x[0,H]. Water and the
        // vegetation/marsh glyphs go OVER the contours and UNDER the roads, which is the order a
        // quadrangle is printed in: the blue plate reads through the brown, and the black road
        // plate covers both.
        ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0)
        ctx.translate(this._bgOffX, this._bgOffY)
        if (water) this._drawWater(ctx, water)
        if (job.glyphs) this._drawGlyphs(ctx, job.done.filter(t => t.kind === 'f'))
        this._drawRoads(ctx, this._bgOffX, this._bgOffY)
        // Done: swap the bitmaps and record the transform this one is valid for — render() blits
        // through the delta.
        const b = this._bg; this._bg = n; this._bgNext = b
        this._bgPanX = job.panX; this._bgPanZ = job.panZ; this._bgZoom = job.zoom
        this._bgBox = { cx: this._sheetRect.cx, cy: this._sheetRect.cy, x: -this._bgOffX, y: -this._bgOffY, w, h }
        this._bgJob = null
    }

    // PERF-38: point `ctx` at WORLD meters through the current view (plus a CSS-px offset — the cached
    // bitmap's overscan margin), so the cached world-space Path2Ds stroke without re-projecting a
    // vertex. Line widths drawn under it are in meters: divide the px weight by the zoom.
    _worldXf(ctx, ox = 0, oy = 0) {
        const k = this._dpr * this._zoom, s = this._sheetRect
        ctx.setTransform(k, 0, 0, k, this._dpr * (ox + s.cx - this._panX * this._zoom), this._dpr * (oy + s.cy - this._panZ * this._zoom))
    }

    // The memoized tile `key`, built by `build()` on a miss. Least-recently-used: a hit moves to the
    // back, and past TILE_MEMO_MAX the front one goes.
    _tile(key, build) {
        const m = this._tileMemo
        let t = m.get(key)
        if (t) m.delete(key)
        else {
            t = build()
            if (m.size >= TILE_MEMO_MAX) m.delete(m.keys().next().value)
        }
        m.set(key, t)
        return t
    }

    // _tile for a resumable build: `build()` is a generator (it yields between rows), run only on a miss.
    *_tileGen(key, build) {
        const fresh = this._tileMemo.has(key) ? null : yield* build()
        return this._tile(key, () => fresh)
    }

    // (1) The topographic sheet — the ground wash and the contours, composited from the job's tiles.
    _drawSheet(ctx, job) {
        const dpr = this._dpr, ox = this._bgOffX, oy = this._bgOffY
        // Ground: each tile's bitmap onto its world square, the square's corners snapped to whole
        // DEVICE pixels so neighbors share an edge exactly (an antialiased fractional edge lets the
        // paper show through as a hairline). The 1-texel apron is what the filter reads across a
        // tile edge. Smoothing ON only to take the stair-steps off the texels: _groundTile's
        // threshold has already put every texel on one side of a cover boundary (or, at a coarse
        // level, antialiased it), so this never fades one bin into the next.
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        const X = (wx) => Math.round((this._sx(wx) + ox) * dpr), Y = (wz) => Math.round((this._sy(wz) + oy) * dpr)
        const side = GROUND_TEX * GROUND_TEXEL_M * 2 ** job.lv
        for (const t of job.done) {
            if (t.kind !== 'g') continue
            const x0 = X(t.tx * side), y0 = Y(t.tz * side)
            ctx.drawImage(t.img, 1, 1, GROUND_TEX, GROUND_TEX, x0, y0, X((t.tx + 1) * side) - x0, Y((t.tz + 1) * side) - y0)
        }
        // Contours: the tiles' world-space paths through the view transform, all intermediates then
        // all index lines. The index contour is told apart by INK first and weight second — both are
        // hairlines, so a width ratio alone would not carry it. Round caps hide the joins of the
        // disjoint segments (see _contourTile).
        this._worldXf(ctx, ox, oy)
        ctx.lineCap = 'round'
        for (const [color, width, key] of [[CONTOUR_COLOR, CONTOUR_W, 'thin'], [INDEX_COLOR, INDEX_W, 'thick']]) {
            ctx.strokeStyle = color
            ctx.lineWidth = width / this._zoom
            for (const t of job.done) if (t.kind === 'c') ctx.stroke(t[key])
        }
        ctx.lineCap = 'butt'
    }

    // Contour sample step (m) for a SCREEN rect of Wpx × Hpx at the current zoom: TOPO_STEP_PX on
    // screen, clamped to the field's useful band, coarsened if the grid would pass TOPO_GRID_MAX cells
    // on an axis, then rounded up to a TOPO_TIERS step. Computed once per rebuild for the WHOLE bitmap.
    _topoStep(Wpx, Hpx) {
        const step = Math.min(TOPO_STEP_MAX, Math.max(TOPO_STEP_MIN, TOPO_STEP_PX / this._zoom))
        const n = Math.ceil(Math.max(Wpx, Hpx) / (step * this._zoom)) + 3
        const want = n > TOPO_GRID_MAX ? step * n / TOPO_GRID_MAX : step
        return TOPO_TIERS.find(t => t >= want - 1e-9) ?? want
    }

    // One contour tile — TOPO_TILE_CELLS × TOPO_TILE_CELLS cells of sample `step` — as two world-space
    // Path2Ds, intermediate and index.
    //
    // Contours come straight off the height field the rest of the sim already agrees on
    // (`road._coarseH`, so the labels are the meters the truck actually climbs). The tile samples a
    // grid on the WORLD lattice of `step` and MARCHING SQUARES it once per crossed level: each grid
    // cell knows which levels pass through it from its own min/max, so the field is walked ONE time
    // regardless of how many contours cross it. Tiles are whole cells of their step, so neighbors
    // meet on a shared lattice line and the same lattice gives the same lines at every pan.
    //
    // Segments are emitted disjointly (no contour tracing / polyline stitching). With a round
    // lineCap the joins are invisible at any zoom this map supports, and it saves carrying the
    // edge-adjacency bookkeeping that tracing needs.
    *_contourTile(step, tx, tz) {
        const road = this._road
        const N = TOPO_TILE_CELLS, i0 = tx * N, j0 = tz * N, nx = N + 1
        const h = new Float32Array(nx * nx)
        for (let j = 0; j < nx; j++) {
            const wz = (j0 + j) * step
            for (let i = 0; i < nx; i++) h[j * nx + i] = road._coarseH((i0 + i) * step, wz)
            yield
        }
        const iv = CONTOUR_IV
        // Two paths: intermediate contours and index contours (every INDEX_EVERY-th, drawn heavier —
        // the reading aid that lets you count elevation without tracing every line).
        const thin = new Path2D(), thick = new Path2D()
        const seg = (out, x1, y1, x2, y2) => { out.moveTo(x1, y1); out.lineTo(x2, y2) }
        for (let j = 0; j < N; j++) {
            if (j % 8 === 0) yield
            const r0 = j * nx, r1 = r0 + nx
            const yt = (j0 + j) * step, yb = yt + step
            for (let i = 0; i < N; i++) {
                const a = h[r0 + i], b = h[r0 + i + 1], c = h[r1 + i + 1], d = h[r1 + i]
                let lo = a, hi = a
                if (b < lo) lo = b; else if (b > hi) hi = b
                if (c < lo) lo = c; else if (c > hi) hi = c
                if (d < lo) lo = d; else if (d > hi) hi = d
                const k0 = Math.ceil(lo / iv), k1 = Math.floor(hi / iv)
                if (k1 < k0) continue
                const xl = (i0 + i) * step, xr = xl + step
                for (let k = k0; k <= k1; k++) {
                    const v = k * iv
                    // Corner classification: a=top-left, b=top-right, c=bottom-right, d=bottom-left.
                    const idx = (a > v ? 8 : 0) | (b > v ? 4 : 0) | (c > v ? 2 : 0) | (d > v ? 1 : 0)
                    if (idx === 0 || idx === 15) continue
                    const out = (k % INDEX_EVERY === 0) ? thick : thin
                    // Crossing point on each edge, lerped by value. Only the edges the case needs
                    // are read (the ternaries below), so no wasted interpolation.
                    const ex = () => xl + (xr - xl) * ((v - a) / (b - a))     // top edge
                    const bx = () => xl + (xr - xl) * ((v - d) / (c - d))     // bottom edge
                    const ly = () => yt + (yb - yt) * ((v - a) / (d - a))     // left edge
                    const ry = () => yt + (yb - yt) * ((v - b) / (c - b))     // right edge
                    switch (idx) {
                        case 1: case 14: seg(out, xl, ly(), bx(), yb); break              // left ↔ bottom
                        case 2: case 13: seg(out, bx(), yb, xr, ry()); break              // bottom ↔ right
                        case 3: case 12: seg(out, xl, ly(), xr, ry()); break              // left ↔ right
                        case 4: case 11: seg(out, ex(), yt, xr, ry()); break              // top ↔ right
                        case 6: case  9: seg(out, ex(), yt, bx(), yb); break              // top ↔ bottom
                        case 7: case  8: seg(out, xl, ly(), ex(), yt); break              // top ↔ left
                        // Saddles: two disjoint arcs through the cell. Resolved the same way every
                        // time rather than by the corner average — at this cell size the two
                        // readings differ by a sub-pixel wiggle, and a consistent choice keeps
                        // neighboring cells agreeing on which way the pass runs.
                        case 5:  seg(out, xl, ly(), ex(), yt); seg(out, bx(), yb, xr, ry()); break
                        case 10: seg(out, ex(), yt, xr, ry()); seg(out, xl, ly(), bx(), yb); break
                    }
                }
            }
        }
        return { thin, thick }
    }

    // One ground tile at level `lv`: green where the forest stands, white where it does not,
    // hillshaded — GROUND_TEX texels a side of GROUND_TEXEL_M · 2^lv m, plus a 1-texel apron.
    //
    // Both layers resolve onto world-aligned lattices and leave as a single image, scaled up under
    // the contours with smoothing on. That is what buys the soft clearing edges — a per-cell fillRect
    // would print 16 m stair-steps no matter how the thresholds were tuned. The lattices are snapped
    // to the world, which is what makes the raster window-invariant: the texel covering a given patch
    // of world is the same texel at every pan, so a clearing keeps its shape.
    //
    // Hillshade samples `_coarseH` on a max(COVER_CELL, texel) lattice: 16 / 16 / 16 / 32 m, the same
    // 16 m main's view-wide raster shaded at, coarsened only where the texel itself is coarser (a finer
    // lattice than the texel buys nothing). A 2^lv lattice was tried and is wrong: level 3's 128 m sits
    // past the Nyquist limit of the field's finest octave (250 m wavelength) and flattened the shade.
    *_groundTile(lv, tx, tz) {
        const road = this._road
        const e = GROUND_TEXEL_M * 2 ** lv, side = GROUND_TEX * e, X0 = tx * side, Z0 = tz * side
        // Cover bins on the COVER_CELL lattice, run BG_SEAM_M past the tile on every side so the
        // cover blur sees real neighbors at its edge. Biome only: the fill never reads the MED/HIGH
        // split (see _coverRaster).
        const cx0 = X0 - BG_SEAM_M, cz0 = Z0 - BG_SEAM_M, cw = (side + 2 * BG_SEAM_M) / COVER_CELL
        const { bin: cover } = yield* this._coverRaster(cx0, cz0, cw, cw, false)
        // Heights for the hillshade, TWO cells past the tile each side: the texels read nodes up to one
        // cell out, and those need a real central difference — a one-sided one at the lattice border
        // shades the last cell differently from the neighbor tile's and prints a seam.
        const hc = Math.max(COVER_CELL, e), hx0 = X0 - 2 * hc, hz0 = Z0 - 2 * hc, hw = side / hc + 4
        const hg = new Float32Array(hw * hw)
        for (let j = 0; j < hw; j++) {
            const wz = hz0 + j * hc
            for (let i = 0; i < hw; i++) hg[j * hw + i] = road._coarseH(hx0 + i * hc, wz)
            yield
        }
        const gR = parseInt(PAPER_GREEN.slice(1, 3), 16), gG = parseInt(PAPER_GREEN.slice(3, 5), 16),
              gB = parseInt(PAPER_GREEN.slice(5, 7), 16)
        const oR = parseInt(PAPER_OPEN.slice(1, 3), 16), oG = parseInt(PAPER_OPEN.slice(3, 5), 16),
              oB = parseInt(PAPER_OPEN.slice(5, 7), 16)
        const lx = Math.cos(HILLSHADE_AZ), lz = Math.sin(HILLSHADE_AZ)

        // Per-cell shade, computed once on the lattice and interpolated per texel below.
        const shadeG = new Float32Array(hw * hw)
        for (let j = 0; j < hw; j++) {
            for (let i = 0; i < hw; i++) {
                // Central differences, clamped at the lattice border (two cells outside the tile, never read).
                const iL = i > 0 ? i - 1 : i, iR = i < hw - 1 ? i + 1 : i
                const jU = j > 0 ? j - 1 : j, jD = j < hw - 1 ? j + 1 : j
                const dx = (hg[j * hw + iR] - hg[j * hw + iL]) / ((iR - iL) * hc || 1)
                const dz = (hg[jD * hw + i] - hg[jU * hw + i]) / ((jD - jU) * hc || 1)
                // Slope-aspect dot with the light. Not a physical lambert — a shallow, clamped
                // ramp, because the job is to say which way a face turns, not to render it.
                const lit = Math.max(-1, Math.min(1, -(dx * lx + dz * lz) * HILLSHADE_K))
                shadeG[j * hw + i] = 1 + (lit < 0 ? lit : lit * 0.35) * (1 - HILLSHADE_MIN)
            }
            if (j % 8 === 0) yield
        }

        // Bilinear read of a w-wide lattice field at (u,v), in lattice units.
        const lerpG = (fld, w, u, v) => {
            const i0 = Math.min(w - 1, Math.max(0, Math.floor(u))), i1 = Math.min(w - 1, i0 + 1)
            const j0 = Math.min(w - 1, Math.max(0, Math.floor(v))), j1 = Math.min(w - 1, j0 + 1)
            const fu = u - i0, fv = v - j0
            const a = fld[j0 * w + i0], b = fld[j0 * w + i1]
            const c = fld[j1 * w + i0], d = fld[j1 * w + i1]
            return (a + (b - a) * fu) + ((c + (d - c) * fu) - (a + (b - a) * fu)) * fv
        }

        // ── Compose. A lattice node stands for its cell's CENTRE (node i ↔ origin + (i + ½)·cell).
        //
        // The cover is HARD-EDGED without printing 16 m squares: the bins are interpolated as a
        // continuous field and re-thresholded per sample, so a boundary follows a smooth curve
        // through the lattice while every sample on either side of it is exactly white or exactly
        // green. At level 0 a texel is one 4 m sample, never a blend; at a coarser level it is the
        // share of its sub-samples on each side (n² of them, n = 2^lv up to 4) — the hard edge
        // antialiased, the way the old view-wide raster's downscale did it. Letting the upscale
        // filter do it instead would fade green into white across the seam.
        //
        // Hillshade is interpolated normally: it IS a continuous quantity, and it is the one soft
        // thing the owner asked for.
        const iw = GROUND_TEX + 2, nSub = Math.min(4, 2 ** lv), cut = (COVER_LOW + COVER_MED) / 2
        const img = new ImageData(iw, iw)
        const px = img.data
        for (let jj = 0; jj < iw; jj++) {
            const wz = Z0 + (jj - 0.5) * e               // texel centre (texel 0 is the apron)
            const vh = (wz - hz0) / hc - 0.5
            for (let ii = 0; ii < iw; ii++) {
                const wx = X0 + (ii - 0.5) * e
                const shade = lerpG(shadeG, hw, (wx - hx0) / hc - 0.5, vh)
                let green = 0
                for (let sj = 0; sj < nSub; sj++) {
                    const v = (wz + ((sj + 0.5) / nSub - 0.5) * e - cz0) / COVER_CELL - 0.5
                    for (let si = 0; si < nSub; si++) {
                        const u = (wx + ((si + 0.5) / nSub - 0.5) * e - cx0) / COVER_CELL - 0.5
                        if (lerpG(cover, cw, u, v) >= cut) green++
                    }
                }
                const f = green / (nSub * nSub)
                const o = (jj * iw + ii) * 4
                px[o]     = Math.max(0, Math.min(255, (oR + (gR - oR) * f) * shade))
                px[o + 1] = Math.max(0, Math.min(255, (oG + (gG - oG) * f) * shade))
                px[o + 2] = Math.max(0, Math.min(255, (oB + (gB - oB) * f) * shade))
                px[o + 3] = 255
            }
            yield
        }
        const c = document.createElement('canvas')
        c.width = c.height = iw
        c.getContext('2d').putImageData(img, 0, 0)
        return { img: c }
    }

    // One glyph tile (GLYPH_TILE_M square), as world points: the marsh tufts and conifer marks whose
    // lattice slot lies in it. Both are stamped on a JITTERED WORLD LATTICE, so a glyph stays on the
    // tuft of marsh it marks when you zoom — a screen-space scatter would make the whole sheet crawl.
    // Built only while glyphs are visible (_glyphsVisible), and always with the scatter replay, so
    // the two marks arrive together (owner, 2026-08-15: one pop-in for both plates).
    *_glyphTile(tx, tz) {
        const X0 = tx * GLYPH_TILE_M, Z0 = tz * GLYPH_TILE_M
        const wx0 = X0 - BG_SEAM_M, wz0 = Z0 - BG_SEAM_M, gw = (GLYPH_TILE_M + 2 * BG_SEAM_M) / COVER_CELL
        const { bin: cover } = yield* this._coverRaster(wx0, wz0, gw, gw, true)
        // Height sampler for the drainage read. Sampled at the glyph's own world position rather
        // than off the cover lattice: isWetGround's ring is 48 m, finer than that lattice would
        // resolve, and a marsh symbol has to sit on the hollow it marks.
        const wetSamplers = { heightAt: (x, z) => this._road._coarseH(x, z) }
        const wet = [], tree = []
        for (let j = Math.ceil(Z0 / GLYPH_CELL); j * GLYPH_CELL < Z0 + GLYPH_TILE_M; j++) {
            for (let i = Math.ceil(X0 / GLYPH_CELL); i * GLYPH_CELL < X0 + GLYPH_TILE_M; i++) {
                // Deterministic per-slot jitter from world lattice indices. Same hash discipline as
                // the rest of the sim: the mark does not move because the view did.
                const hsh = Math.sin(i * 127.1 + j * 311.7) * 43758.5453
                const hx = hsh - Math.floor(hsh)
                const hs2 = Math.sin(i * 269.5 + j * 183.3) * 43758.5453
                const hz = hs2 - Math.floor(hs2)
                const wx = (i + 0.15 + hx * 0.7) * GLYPH_CELL
                const wz = (j + 0.15 + hz * 0.7) * GLYPH_CELL
                // Wet ground is independent of cover and layered over it, so a hollow under closed
                // canopy gets a marsh mark and a well-drained meadow does not.
                if (isWetGround(wx, wz, wetSamplers)) wet.push(wx, wz)
                // Foliage: the HIGH bin only. MED gets the same green and no mark — the whole
                // med-vs-high distinction is carried by this glyph, which is what the owner asked
                // for and what the reference sheet does.
                const k = Math.floor((wz - wz0) / COVER_CELL) * gw + Math.floor((wx - wx0) / COVER_CELL)
                if (cover[k] === COVER_HIGH) tree.push(wx, wz)
            }
            yield
        }
        return { wet, tree }
    }

    // The samplers the cover reads, with the water rejects fetched ONCE for the rect [x0,x1]×[z0,z1].
    _coverSamplers(x0, z0, x1, z1) {
        const road = this._road
        // Water rejects, fetched ONCE for the whole rect rather than queried per candidate. The
        // scatter asks `is this point in a pond / in a stream channel` per tree; asking the
        // WaterSystem that directly, ~44 times per chunk over hundreds of chunks, is the one way
        // this pass could have become expensive.
        const water = this._getWater ? this._getWater() : null
        const m = COVER_WATER_M
        const ponds = water ? water.pondsInBBox(x0 - m, z0 - m, x1 + m, z1 + m) : []
        const streams = water ? water.streamsInBBox(x0 - m, z0 - m, x1 + m, z1 + m) : []

        return {
            // Slope in the scatter's own units — see slopeFromGradient. The ±8 m offsets are half a
            // cover cell, matching the lattice the answer is binned into.
            slopeAt: (x, z) => {
                const e = 8
                const dx = (road._coarseH(x + e, z) - road._coarseH(x - e, z)) / (2 * e)
                const dz = (road._coarseH(x, z + e) - road._coarseH(x, z - e)) / (2 * e)
                return slopeFromGradient(dx, dz)
            },
            // Feeds the biome relief ring. Coarse field, matching slopeAt — the ring spans 70 m, so
            // the detail octave the map cannot see contributes nothing at that scale anyway.
            heightAt: (x, z) => road._coarseH(x, z),
            rejectAt: (x, z) => {
                for (const p of ponds) {
                    const dx = x - p.floorX, dz = z - p.floorZ
                    if (dx * dx + dz * dz < p.radius * p.radius) return true
                }
                for (const st of streams) if (inStreamChannel(st, x, z)) return true
                return false
            },
        }
    }

    // One flora chunk's memoized cover: the per-cell biome always, the scatter counts when `replay`.
    _coverChunk(cx, cz, replay, samplers) {
        const CH = FLORA_PARAMS.chunkSize, seed = this._getSeed()
        const key = cx + ',' + cz
        let cc = this._coverMemo.get(key)
        if (!cc) {
            // The per-CELL biome read — always resolved, and the thing that draws the
            // meadow's EDGE. The replay below evaluates biome once per CLUSTER, which is
            // correct for deciding whether a tree stands but far too coarse to draw a
            // boundary with: a chunk whose four clusters all landed in a meadow zeroes as
            // one 64 m square, and the sheet grows visible blocks. 16 evaluations a chunk,
            // and the edge then follows the terrain that defines it.
            const bio = new Uint8Array(CELLS_PER_CHUNK * CELLS_PER_CHUNK)
            for (let lj = 0; lj < CELLS_PER_CHUNK; lj++) {
                for (let li = 0; li < CELLS_PER_CHUNK; li++) {
                    const wx = cx * CH + (li + 0.5) * COVER_CELL
                    const wz = cz * CH + (lj + 0.5) * COVER_CELL
                    bio[lj * CELLS_PER_CHUNK + li] =
                        biomeAt(wx, wz, seed, samplers) === BIOME.FOREST ? 0 : 1
                }
            }
            cc = { counts: null, bio }
            this._coverMemo.set(key, cc)
        }
        // Counts fill in lazily. A chunk first resolved while zoomed out holds biome only;
        // zooming in upgrades it in place rather than discarding the biome read.
        if (replay && !cc.counts) cc.counts = chunkCover(cx, cz, seed, samplers)
        return cc
    }

    // PERF-38: resolve the cover chunks a rect will read, one chunk a unit (PERF-46: a generator,
    // run by _bgWork). The first biome read of a patch is the one expensive thing a tile does
    // (~10 µs a 16 m cell); built inside the tile it was one 40–80 ms call, here it slices.
    *_warmCover(x0, z0, x1, z1, replay) {
        // Samplers per 4×4-chunk BLOCK (256 m), not per rect: the first water query over unseen ground
        // generates its water cells, and over a whole tile's rect that was one 48 ms call. Per chunk
        // the query's own walk overhead made the warm-up 6× slower in total. The rejects only test
        // points in the block, so the block's own box gives the same answer. PERF-46: the block's
        // water cells are warmed first, a cell at a time (_warmWater), so the query is a cache walk —
        // cold, one was a 140 ms step under 4× slow-CPU emulation.
        const CH = FLORA_PARAMS.chunkSize, B = 4, m = COVER_WATER_M
        const water = this._getWater ? this._getWater() : null
        const missing = (cx, cz) => { const cc = this._coverMemo.get(cx + ',' + cz); return !cc || (replay && !cc.counts) }
        const cx0 = Math.floor(x0 / CH), cz0 = Math.floor(z0 / CH), cx1 = Math.floor(x1 / CH), cz1 = Math.floor(z1 / CH)
        for (let bz = cz0; bz <= cz1; bz += B) {
            for (let bx = cx0; bx <= cx1; bx += B) {
                const ex = Math.min(cx1, bx + B - 1), ez = Math.min(cz1, bz + B - 1)
                let samplers = null
                for (let cz = bz; cz <= ez; cz++) {
                    for (let cx = bx; cx <= ex; cx++) {
                        if (!missing(cx, cz)) continue
                        if (!samplers) {
                            const X0 = bx * CH, Z0 = bz * CH, X1 = (ex + 1) * CH, Z1 = (ez + 1) * CH
                            if (water) yield* this._warmWater(water, X0 - m, Z0 - m, X1 + m, Z1 + m)
                            samplers = this._coverSamplers(X0, Z0, X1, Z1)
                            yield
                        }
                        this._coverChunk(cx, cz, replay, samplers)
                        yield
                    }
                }
            }
            yield   // a coarse tile's scan for missing chunks, all memo hits, is itself ~17 k lookups
        }
    }

    // PERF-46: warm the water cells a query over [x0,x1]×[z0,z1] walks, one cell's detection at a time, until the
    // step's deadline (WaterSystem.warmRegion: pure cache priming, the query answers byte-identically either way).
    *_warmWater(water, x0, z0, x1, z1) {
        while (!water.warmRegion(x0, z0, x1, z1, this._bgDeadline - performance.now())) yield
    }

    /**
     * Resolve the tree-cover raster over a lattice rect, as one cover bin per cell (COVER_LOW /
     * _MED / _HIGH), plus whether the scatter replay ran (`replayed`).
     *
     * Per-chunk results are memoized FOREVER (keyed by chunk, cleared only when the seed changes),
     * which is the whole reason this is affordable: cover is a property of the world, not of the
     * view, so a chunk resolved once at one zoom is still valid at every other zoom and after any
     * pan. Only newly-revealed chunks ever cost anything.
     *
     * Always returns bins. `replay` runs the scatter replay, whose only product is the MED/HIGH
     * split: the glyph tiles ask for it, the ground tiles (biome fill only) do not.
     */
    *_coverRaster(wx0, wz0, gw, gh, replay) {
        const CH = FLORA_PARAMS.chunkSize
        const cx0 = Math.floor(wx0 / CH), cz0 = Math.floor(wz0 / CH)
        const cx1 = Math.floor((wx0 + gw * COVER_CELL) / CH), cz1 = Math.floor((wz0 + gh * COVER_CELL) / CH)
        // What is gated, and what never is (owner, 2026-08-15 — the fill is drawn at every zoom):
        //
        //   biome per cell   — cheap, and it ALONE decides green vs white. Always resolved.
        //   scatter replay   — ~44 candidates a chunk, and its only product is the MED/HIGH split,
        //                      which shows up solely as foliage glyphs — so only glyph tiles run it.

        yield* this._warmCover(wx0, wz0, wx0 + gw * COVER_CELL, wz0 + gh * COVER_CELL, replay)
        const out = new Float32Array(gw * gh)
        const open = new Uint8Array(gw * gh)   // 1 = biome says this cell is not forest at all
        for (let cz = cz0; cz <= cz1; cz++) {
            for (let cx = cx0; cx <= cx1; cx++) {
                const cc = this._coverMemo.get(cx + ',' + cz)   // resolved by the warm-up above
                for (let lj = 0; lj < CELLS_PER_CHUNK; lj++) {
                    const gj = Math.round((cz * CH + lj * COVER_CELL - wz0) / COVER_CELL)
                    if (gj < 0 || gj >= gh) continue
                    for (let li = 0; li < CELLS_PER_CHUNK; li++) {
                        const gi = Math.round((cx * CH + li * COVER_CELL - wx0) / COVER_CELL)
                        if (gi < 0 || gi >= gw) continue
                        // No counts (replay skipped) → the count stays 0. That cannot print as open
                        // ground: the biome alone decides white, and HIGH needs `replay` (binning below).
                        if (cc.counts) out[gj * gw + gi] = cc.counts[lj * CELLS_PER_CHUNK + li]
                        open[gj * gw + gi] = cc.bio[lj * CELLS_PER_CHUNK + li]
                    }
                }
            }
            yield
        }

        // ── Counts → one of THREE bins. No ramp between them (owner, 2026-08-15): a printed sheet
        //    states a category, it does not fade between two. So the sheet only ever carries two
        //    fill colors, and the third bin is distinguished by carrying foliage glyphs on the
        //    same green as the second:
        //
        //      COVER_LOW   → white   (meadow, bare rock, water margin — open ground)
        //      COVER_MED   → green
        //      COVER_HIGH  → green + foliage glyphs (see _drawGlyphs)
        //
        // The counts are AREA-AVERAGED before binning, and that order is the correctness of this
        // layer. "Is this ground forested" is a property of a neighborhood, not of a 16 m cell: a
        // cell with no trunk in it, ringed by cells full of trees, is the gap between two trunks,
        // not a meadow. Binning the bare counts put 41% of the world under white (measured, seed 6)
        // purely because the scatter drops trees in clusters.
        const area = replay ? boxBlur(out, gw, gh, COVER_COUNT_BLUR) : null   // only the HIGH bin reads it
        const bin = new Float32Array(out.length)
        for (let k = 0; k < out.length; k++) {
            // The biome is decisive. Meadow and bare rock are open ground by definition, and no
            // count of trees that happened to be replayed nearby may argue them back to green —
            // this is also what keeps the map's white agreeing with the world, since the scatter
            // clears exactly these cells.
            // White means "not the forest biome" and nothing else, so the biome alone decides the
            // fill and the counts only choose whether glyphs are stamped on top of the green.
            // That is what keeps both region types solid: the count can no longer punch white
            // holes into forest, and it never could paint green into a meadow.
            if (open[k]) { bin[k] = COVER_LOW; continue }
            bin[k] = (replay && area[k] >= DENSE_MIN) ? COVER_HIGH : COVER_MED
        }
        return { bin, replayed: replay }
    }

    /**
     * Is the glyph lattice far enough apart on screen to be read as separate marks?
     *
     * ONE definition, read once per rebuild (_startBackground): it decides both whether the glyph
     * tiles are built — the scatter replay's only product is the MED/HIGH split, which nothing but
     * those glyphs expresses — and whether they are stamped, so the map never pays for a replay it
     * cannot show nor stamps glyphs from densities it never resolved.
     */
    _glyphsVisible() { return GLYPH_CELL * this._zoom >= GLYPH_MIN_PX }

    // (1b) Rivers and ponds — the blue plate.
    //
    // Straight off the play WaterSystem, which is the same water the truck fords and the router
    // avoids, so the sheet cannot disagree with the world about where a creek runs. Both queries
    // are cell-cached inside that system, making this a fetch rather than a generation pass — the
    // reason water could be added to a per-redraw layer at all.
    // PERF-46: fetched and pathed ahead of the draw by _waterPlate (sliced), so this only draws.
    _drawWater(ctx, { ponds, streams }) {
        // Ponds first: a stream draining into one should read as running INTO the water body, so
        // its centerline is drawn over the pond fill rather than under it.
        for (const [p, img] of ponds) {
            const sx = this._sx(p.floorX - p.radius), sy = this._sy(p.floorZ - p.radius)
            const prev = ctx.imageSmoothingEnabled
            ctx.imageSmoothingEnabled = true
            ctx.drawImage(img, sx, sy, p.radius * 2 * this._zoom, p.radius * 2 * this._zoom)
            ctx.imageSmoothingEnabled = prev
        }
        ctx.strokeStyle = WATER_INK
        ctx.lineWidth = WATER_W
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.stroke(streams)
        ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'
    }

    // PERF-46: the blue plate's data for the job's rect, a unit at a time: the water cells are warmed first
    // (_warmWater), so the two queries are cache walks, then each pond's shore raster is built a row a unit.
    *_waterPlate(rect) {
        const water = this._getWater && this._getWater()
        if (!water) return null
        const x0 = rect[0] - WATER_MARGIN, z0 = rect[1] - WATER_MARGIN
        const x1 = rect[2] + WATER_MARGIN, z1 = rect[3] + WATER_MARGIN
        yield* this._warmWater(water, x0, z0, x1, z1)
        const ponds = []
        for (const p of yield* this._waterQuery(water, '_collectPonds', x0, z0, x1, z1)) {
            const img = yield* this._pondRaster(water, p)
            if (img) ponds.push([p, img])
        }
        // The streams' centerlines as ONE screen-space path, stroked once by _drawWater.
        const streams = new Path2D()
        for (const st of yield* this._waterQuery(water, '_collectStreams', x0, z0, x1, z1)) {
            const pts = st.points
            if (!pts || pts.length < 2) continue
            streams.moveTo(this._sx(pts[0].x), this._sy(pts[0].z))
            for (let i = 1; i < pts.length; i++) streams.lineTo(this._sx(pts[i].x), this._sy(pts[i].z))
            yield
        }
        return { ponds, streams }
    }

    // PERF-46: water.pondsInBBox / streamsInBBox over [x0,x1]×[z0,z1], a band of WATER_BAND_M a unit (zoomed all the
    // way out, the whole sheet's query was a 10–15 ms unit under 4× slow-CPU emulation). The queries walk WATER cells
    // row by row (z outer) and keep a feature at its first sighting, and `method` takes the walk box and the keep box
    // apart: so walking band after band, keeping against the whole box and each key's first sighting, returns the
    // whole-box list in the whole-box order (the ponds' draw order). A band re-walks its neighbors' margin rows.
    *_waterQuery(water, method, x0, z0, x1, z1) {
        const out = [], seen = new Set()
        for (let b = z0; b <= z1; b += WATER_BAND_M) {
            for (const f of water[method](x0, b, x1, Math.min(z1, b + WATER_BAND_M), x0, z0, x1, z1)) {
                if (!seen.has(f.key)) { seen.add(f.key); out.push(f) }
            }
            yield
        }
        return out
    }

    /**
     * One pond, clipped to its real shoreline.
     *
     * A pond record is a disc (floorX/floorZ/radius), but a pond is NOT disc-shaped. The water is a
     * flat plane at `waterLevel` and the land rises into it, so the shore is wherever the terrain
     * crosses that plane — which is what you see from above in-game, and why the map's perfect
     * circles disagreed with the world (owner, 2026-08-15).
     *
     * The test is WaterSystem.waterSurfaceY's own, not an approximation of it: inside the disc AND
     * ground below waterLevel. Same rule, so the printed shore is the shore the truck drives to.
     *
     * Rasterized rather than traced. Marching squares would give a path, but filling one needs the
     * segments stitched into closed rings — bookkeeping this map has deliberately avoided
     * everywhere else (see _contourTile's note on disjoint segments) — and a pond's outline can be
     * several disjoint rings anyway, once islands and inlets are in play. A small bitmap gets the
     * exact shape for none of that machinery, and the shoreline INK falls out of the same pass: a
     * water texel with a dry 4-neighbor is an edge texel.
     */
    *_pondRaster(water, p) {
        const rpx = p.radius * this._zoom
        if (rpx < 1.5) return null     // below a pixel and a half it is a blue speck, not a pond

        // Ground height. Prefer the WaterSystem's OWN height closure — it is the function that
        // decided waterLevel in the first place (full raw terrain), so shoreline and water level
        // come from one field and cannot disagree. The coarse fallback keeps this drawable if the
        // system is ever handed a different shape.
        const hAt = water._height ? (x, z) => water._height(x, z)
                                  : (x, z) => this._road._coarseH(x, z)

        // Texel grid over the pond's bounding square, ~1 screen px per texel (the square spans the
        // DIAMETER, 2·rpx px), so the shore resolves at the limit of what can be seen. Capped so a
        // large pond at high zoom cannot turn into an unbounded raster.
        // PERF-38: the raster is memoized per pond and resolution, the resolution rounded up to a
        // power of two so a zoom reuses it — the shore samples the RAW height field, ~25 ms a pass
        // when every visible pond re-rastered on every rebuild.
        const n = Math.min(POND_TEXELS_MAX, 2 ** Math.ceil(Math.log2(Math.max(8, rpx * 2))))
        const { img: pc } = yield* this._tileGen(`w${p.key}:${n}`, function* () {
            const d = (p.radius * 2) / n
            const img = new ImageData(n, n)
            const px = img.data
            const wet = new Uint8Array(n * n)

            for (let j = 0; j < n; j++) {
                const wz = p.floorZ - p.radius + (j + 0.5) * d
                for (let i = 0; i < n; i++) {
                    const wx = p.floorX - p.radius + (i + 0.5) * d
                    const dx = wx - p.floorX, dz = wz - p.floorZ
                    if (dx * dx + dz * dz > p.radius * p.radius) continue
                    if (hAt(wx, wz) >= p.waterLevel) continue
                    wet[j * n + i] = 1
                }
                yield
            }

            const fR = parseInt(WATER_FILL.slice(1, 3), 16), fG = parseInt(WATER_FILL.slice(3, 5), 16),
                  fB = parseInt(WATER_FILL.slice(5, 7), 16)
            const iR = parseInt(WATER_INK.slice(1, 3), 16), iG = parseInt(WATER_INK.slice(3, 5), 16),
                  iB = parseInt(WATER_INK.slice(5, 7), 16)
            for (let j = 0; j < n; j++) {
                for (let i = 0; i < n; i++) {
                    const k = j * n + i
                    if (!wet[k]) continue
                    // Edge texel = wet with a dry (or off-grid) 4-neighbor. Off-grid counts as dry,
                    // which is correct: the grid spans the whole disc, so there is no water past it.
                    const edge = (i === 0     || !wet[k - 1]) || (i === n - 1 || !wet[k + 1]) ||
                                 (j === 0     || !wet[k - n]) || (j === n - 1 || !wet[k + n])
                    const o = k * 4
                    px[o]     = edge ? iR : fR
                    px[o + 1] = edge ? iG : fG
                    px[o + 2] = edge ? iB : fB
                    px[o + 3] = 255
                }
            }

            const c = document.createElement('canvas')   // texels outside the shore stay transparent
            c.width = c.height = n
            c.getContext('2d').putImageData(img, 0, 0)
            return { img: c }
        })
        return pc
    }

    // (1c) Vegetation and wet-ground glyphs — the texture that tells you what the tint MEANS.
    //
    // Two marks on one shared lattice: a conifer where the cover raster says trees actually stand
    // thickly, and a marsh tick-tuft where the drainage test says the ground collects water. They
    // can and do coexist — a wet cell under forest gets both, exactly as on the reference, where
    // the tufts run under the tree marks along a creek.
    //
    // The lattice is WORLD-anchored and jittered by world position, not by index, so a glyph stays
    // on the patch it marks through every pan and zoom. A screen-space scatter would make the whole
    // sheet crawl under the cursor, which is the single fastest way to destroy the illusion of paper.
    // The glyph plate, stamped from the job's glyph tiles (_glyphTile) at a fixed screen size. One
    // path per mark, stroked once: wet ground first, the foliage over it.
    _drawGlyphs(ctx, tiles) {
        const s = GLYPH_PX
        ctx.lineWidth = 1
        // Marsh tuft: three short uprights off a baseline, the USGS wetland mark.
        ctx.strokeStyle = GLYPH_WET_INK
        ctx.beginPath()
        for (const t of tiles) {
            const a = t.wet
            for (let n = 0; n < a.length; n += 2) {
                const px = this._sx(a[n]), py = this._sy(a[n + 1])
                ctx.moveTo(px - s * 0.5, py); ctx.lineTo(px + s * 0.5, py)
                ctx.moveTo(px - s * 0.3, py); ctx.lineTo(px - s * 0.3, py - s * 0.45)
                ctx.moveTo(px,           py); ctx.lineTo(px,           py - s * 0.62)
                ctx.moveTo(px + s * 0.3, py); ctx.lineTo(px + s * 0.3, py - s * 0.45)
            }
        }
        ctx.stroke()
        // Conifer: a trunk and two boughs.
        ctx.strokeStyle = GLYPH_TREE_INK
        ctx.beginPath()
        for (const t of tiles) {
            const a = t.tree
            for (let n = 0; n < a.length; n += 2) {
                const px = this._sx(a[n]), py = this._sy(a[n + 1])
                ctx.moveTo(px, py - s * 0.55); ctx.lineTo(px, py + s * 0.35)   // trunk
                ctx.moveTo(px, py - s * 0.55); ctx.lineTo(px - s * 0.35, py + s * 0.1)
                ctx.moveTo(px, py - s * 0.55); ctx.lineTo(px + s * 0.35, py + s * 0.1)
            }
        }
        ctx.stroke()
    }

    // (2) Road centerlines — each streamed network run projected (x,z) → screen. A single solid
    //     black stroke (owner, 2026-08-11): the cased double line a quadrangle uses for a
    //     light-duty road needs ~4 px of width to show its fill, and below that it degrades into a
    //     gray smudge. One black line holds its weight at every zoom this map supports.
    // PERF-38: one world-space Path2D for the whole network, rebuilt only when the network changes, and
    // stroked through the view transform (_worldXf) — no per-vertex projection per rebuild.
    _drawRoads(ctx, ox, oy) {
        const road = this._road
        if (!road || !road._network) return
        const m = this._roadPathMemo
        let path = (m && m.road === road && m.rev === road._networkRev && m.size === road._network.size) ? m.path : null
        if (!path) {
            path = new Path2D()
            const loose = new Path2D()   // FEAT-423: gravel and dirt, dashed as a topo sheet draws an unimproved road
            for (const e of road._network.values()) {
                if (!e.points || e.points.length < 2 || e.mapHidden) continue   // FEAT-326 (DEC-507): the boss road is not drawn
                // Bored stretches are SKIPPED here and drawn by _drawTunnels in a lighter ink. Cutting
                // them out at the source is what makes that possible: the alternative — laying the
                // black road down whole and painting the tunnel over it — would need an opaque erase
                // stroke, and that would gouge a blank swath through the contours the bore runs under.
                // On a topo sheet the ground above a tunnel is exactly what must stay drawn.
                for (const seg of this._surfaceSlices(e)) {
                    const to = e.surface ? loose : path
                    to.moveTo(seg[0].x, seg[0].z)
                    for (let i = 1; i < seg.length; i++) to.lineTo(seg[i].x, seg[i].z)
                }
            }
            this._roadPathMemo = { road, rev: road._networkRev, size: road._network.size, path, loose }
        }
        ctx.save()
        this._worldXf(ctx, ox, oy)
        ctx.lineJoin = 'round'
        ctx.lineCap  = 'round'
        ctx.strokeStyle = ROAD_INK
        ctx.lineWidth = ROAD_W / this._zoom
        ctx.stroke(path)
        ctx.setLineDash(LOOSE_DASH.map(d => d / this._zoom))
        ctx.stroke(this._roadPathMemo.loose)
        ctx.restore()
    }

    /**
     * Sample a run polyline at arc-length `s` (the polyCum domain tunnelSpans are stated in),
     * returning the point, the unit tangent there, and the index of the segment it landed on.
     */
    _atArc(points, cum, s) {
        let lo = 0, hi = points.length - 1
        while (lo + 1 < hi) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m }
        const a = points[lo], b = points[lo + 1]
        const t = (s - cum[lo]) / ((cum[lo + 1] - cum[lo]) || 1)
        const dx = b.x - a.x, dz = b.z - a.z
        const m = Math.hypot(dx, dz) || 1
        return { x: a.x + dx * t, z: a.z + dz * t, tx: dx / m, tz: dz / m, i: lo }
    }

    // The sub-polyline of a run between arc-lengths a..b, endpoints interpolated exactly onto it.
    _arcSlice(points, cum, a, b) {
        const total = cum[cum.length - 1]
        a = Math.max(0, a); b = Math.min(total, b)
        if (!(b > a)) return null
        const A = this._atArc(points, cum, a), B = this._atArc(points, cum, b)
        const out = [{ x: A.x, z: A.z }]
        for (let i = A.i + 1; i <= B.i; i++) out.push(points[i])
        out.push({ x: B.x, z: B.z })
        return out
    }

    // A run's polyline minus its bored stretches — i.e. the parts that are actually on the surface.
    // Returns the whole polyline untouched when the run carries no tunnel.
    _surfaceSlices(e) {
        const { points, polyCum: cum, tunnelSpans } = e
        // QUAL-30: the ceded-span subtraction is gone with cededSpans itself. It existed because a
        // wye's loser carried the winner's vertices verbatim, so both runs stroked the same road and
        // doubled the ink. Under the T promotion the side road does not exist over the shared
        // ground at all — there is one run there and one stroke.
        if (!tunnelSpans?.length || !cum) return [points]
        const out = []
        let s = 0
        for (const sp of [...tunnelSpans].sort((p, q) => p.s0 - q.s0)) {
            const seg = this._arcSlice(points, cum, s, sp.s0)
            if (seg) out.push(seg)
            s = Math.max(s, sp.s1)
        }
        const tail = this._arcSlice(points, cum, s, cum[cum.length - 1])
        if (tail) out.push(tail)
        return out
    }

    // FEAT-40: bored stretches, drawn the way a quadrangle draws a tunnel (owner, 2026-08-11) —
    // the road continues through the hill in a LIGHTER ink, and each portal is stamped with a bar
    // square across the roadway. It replaces the arch pictogram that used to sit at the bore's
    // midpoint: an icon said "a tunnel is somewhere near here", whereas the portal bars say
    // exactly where you go underground and where you come out, which is the thing a driver reading
    // the map actually needs. Spans live on the net entries (netEntry.tunnelSpans, run-arc meters
    // in the polyCum domain set at assembly).
    //
    // Drawn as FURNITURE, not into the cached background (owner, 2026-08-07): a camp zone paints a
    // yellow casing along every road stretch inside it, and from the background the tunnels came
    // out underneath it — a tunnel inside a camping area simply vanished. Running the pass up here
    // also means it rides the LIVE transform instead of the background bitmap's blit delta, so the
    // portals stay pinned to their bores mid-pan rather than sliding with the stale bitmap.
    _drawTunnels (ctx, open = false) {
        const m = this._mapRoadGeometry()
        if (!m) return
        const set = open ? m.open : m.all
        ctx.lineJoin = 'round'
        // PERF-56 GAME-03: the bores are ONE world-space Path2D per set (memoised on the network), stroked through the view
        // transform with their pixel weight divided by the zoom, as _drawCampZones does. Only the portal bars re-project.
        ctx.save()
        this._worldXf(ctx)
        ctx.strokeStyle = TUNNEL_INK
        ctx.lineWidth = TUNNEL_W / this._zoom
        ctx.lineCap = 'butt'
        ctx.stroke(set.bores)
        ctx.restore()
        // The portals. Full-strength black, square across the road — the bar is what marks
        // the mouth, so it must hold the weight the surface road has, not the bore's.
        ctx.strokeStyle = ROAD_INK
        ctx.lineWidth = PORTAL_W
        ctx.lineCap = 'round'
        const half = PORTAL_LEN / 2
        for (const p of set.portals) {
            // Perpendicular to the roadway, in SCREEN space — the tangent is a world
            // direction and the two axes share a scale here, so rotating it 90° is enough.
            const px = -p.tz, pz = p.tx
            const sx = this._sx(p.x), sy = this._sy(p.z)
            ctx.beginPath()
            ctx.moveTo(sx - px * half, sy - pz * half)
            ctx.lineTo(sx + px * half, sy + pz * half)
            ctx.stroke()
        }
        ctx.lineCap = 'butt'
    }

    // PERF-56 GAME-03: the map's bore and exit-road geometry, built once per network (road object + its swap counter +
    // the boss road's mapOpen / mapHidden flags) instead of every frame the map is open. `all`: every bore not hidden;
    // `open`: the exit road's own (mapOpen) bores; `exitSurf`: its surface road (bores cut out). World metres.
    _mapRoadGeometry () {
        const road = this._road
        if (!road || !road._network) return null
        let h = 0
        for (const e of road._network.values()) h = (h * 3 + (e.mapOpen ? 1 : 0) + (e.mapHidden ? 2 : 0)) | 0
        const k = this._mapGeo
        if (k && k.road === road && k.net === road._network && k.rev === road._networkRev && k.h === h) return k
        const mk = () => ({ bores: new Path2D(), portals: [] })
        const geo = { road, net: road._network, rev: road._networkRev, h, all: mk(), open: mk(), exitSurf: new Path2D() }
        for (const e of road._network.values()) {
            if (e.mapOpen && e.points && e.points.length >= 2) {
                for (const seg of this._surfaceSlices(e)) {
                    geo.exitSurf.moveTo(seg[0].x, seg[0].z)
                    for (let i = 1; i < seg.length; i++) geo.exitSurf.lineTo(seg[i].x, seg[i].z)
                }
            }
            if (!e.tunnelSpans || !e.points || !e.polyCum || e.mapHidden) continue
            for (const set of e.mapOpen ? [geo.all, geo.open] : [geo.all]) {
                for (const sp of e.tunnelSpans) {
                    // The bore itself: same centerline, lighter ink and a shade thinner, so it reads as
                    // road-under-ground without competing with the surface network.
                    const seg = this._arcSlice(e.points, e.polyCum, sp.s0, sp.s1)
                    if (seg) {
                        set.bores.moveTo(seg[0].x, seg[0].z)
                        for (let i = 1; i < seg.length; i++) set.bores.lineTo(seg[i].x, seg[i].z)
                    }
                    for (const s of [sp.s0, sp.s1]) set.portals.push(this._atArc(e.points, e.polyCum, s))
                }
            }
        }
        return this._mapGeo = geo
    }

    // FEAT-43: story-mode region edge — the map is where the player reads where the region ends.
    //
    // BUG-103 (owner 2026-11-01, ruling (f), "the honest map"): the edge is the EDGE FADE's line (FEAT-154: the planners'
    // wall at REGION_RADIUS_M − REGION_MARGIN, plus poiEdgeFadeM), read from the same constants main.js _checkEdge uses.
    //
    // FEAT-326 PROTOTYPE (DEC-507, owner 2026-11-27): "the crisp circle is not shown but instead a fog of war enshrouds the
    // edges of the map" — fixed, the whole region visible from the start. A radial gradient (a fill whose opacity is set by
    // distance from the region center) in the sheet's blank margin paper, clear inside rFade − FOG_IN_M and opaque from
    // rFade + FOG_OUT_M, laid over every map layer but the job line, the waypoint and the truck. So nothing out there shows
    // (roads, POIs, labels, the boss road's ground) except what is drawn back over it: the open exit and the camp leg
    // (network entries flagged mapOpen, boss-slide.js buildBossWorld), the camp, and a bar where each closed road meets the
    // fog (its FEAT-154 barricade row). Per-frame layer, not the cached bg: the region is captured after entry.
    _fogR() {
        const reg = this._getRegion()
        return reg && { reg, r: reg.r - REGION_MARGIN + POI_PARAMS.poiEdgeFadeM }
    }

    _drawFog(ctx) {
        const f = this._fogR()
        if (!f) return
        const cx = this._sx(f.reg.x), cy = this._sy(f.reg.z), z = this._zoom
        const g = ctx.createRadialGradient(cx, cy, Math.max(0, f.r - FOG_IN_M) * z, cx, cy, (f.r + FOG_OUT_M) * z)
        for (const [t, a] of [[0, 0], [0.25, 0.16], [0.5, 0.5], [0.75, 0.84], [1, 1]]) g.addColorStop(t, `rgba(${FOG_RGB},${a})`)   // ~smoothstep
        ctx.fillStyle = g
        ctx.fillRect(0, 0, this._cssW, this._cssH)
        // The way out, drawn back over the fog: its surface road in road ink, its bores as _drawTunnels draws them.
        const road = this._road
        if (road?._network) {
            ctx.save()
            this._worldXf(ctx)
            ctx.lineJoin = 'round'; ctx.lineCap = 'round'
            ctx.strokeStyle = ROAD_INK; ctx.lineWidth = ROAD_W / this._zoom
            ctx.stroke(this._mapRoadGeometry().exitSurf)   // PERF-56 GAME-03: memoised world-space path
            ctx.restore()
            ctx.lineJoin = 'round'; ctx.lineCap = 'round'
            this._drawTunnels(ctx, true)
        }
        // DEC-509: a bar across each closed road where it meets the fog, along its barricade row (main.js _barricadeRows).
        // Only rows within FOG_BAR_M of the edge: the boss road's own row stands kilometers out, on a road the map never draws.
        ctx.lineCap = 'round'
        for (const row of this._getBarriers()) {
            if (Math.abs(Math.hypot(row.x - f.reg.x, row.z - f.reg.z) - f.r) > FOG_BAR_M || row.poses.length < 2) continue
            const a = row.poses[0].pos, b = row.poses.at(-1).pos, l = Math.hypot(b.x - a.x, b.z - a.z) || 1
            const ux = (b.x - a.x) / l, uz = (b.z - a.z) / l, sx = this._sx(row.x), sy = this._sy(row.z), h = BARRIER_BAR_PX / 2
            ctx.beginPath(); ctx.moveTo(sx - ux * h, sy - uz * h); ctx.lineTo(sx + ux * h, sy + uz * h)
            ctx.strokeStyle = ROAD_INK; ctx.lineWidth = 6; ctx.stroke()
            ctx.strokeStyle = BARRIER_INK; ctx.lineWidth = 3.5; ctx.stroke()
        }
        // The camp, over the fog (its pictogram and label; nothing else that stands out there is drawn).
        this._drawPois(ctx, q => q.type === 'expeditionCamp' && Math.hypot(q.x - f.reg.x, q.z - f.reg.z) > f.r - FOG_IN_M)
    }

    // Story-mode mission overlay: the planned route + start/end pins. Per-frame layer (NOT the
    // cached bg) so re-rolling a mission repaints without a background rebuild. Endpoints are
    // arbitrary points on an edge, not nodes (DESIGN.md "Where missions and POIs live") — the pins
    // land mid-road on purpose.
    /**
     * FEAT-211: the player's waypoint. Its line is the job line's ink at half its weight, DASHED, so the two never read
     * as one (and the job's is drawn over it); it shows only while the GPS guides to the waypoint. The pin is a map
     * pin in the same blue (a shape no POI and no job pin uses), lettered like the job pins.
     */
    _drawWaypoint(ctx) {
        const w = this._getWaypoint()
        if (!w) return
        if (w.poly?.length > 1) {
            ctx.lineJoin = 'round'; ctx.lineCap = 'round'
            ctx.beginPath()
            ctx.moveTo(this._sx(w.poly[0].x), this._sy(w.poly[0].z))
            for (let i = 1; i < w.poly.length; i++) ctx.lineTo(this._sx(w.poly[i].x), this._sy(w.poly[i].z))
            ctx.strokeStyle = 'rgba(244,241,230,0.95)'; ctx.lineWidth = 5; ctx.stroke()
            ctx.setLineDash([7, 6])
            ctx.strokeStyle = ROUTE_BLUE; ctx.lineWidth = 2.5; ctx.stroke()
            ctx.setLineDash([]); ctx.lineCap = 'butt'
        }
        const sx = this._sx(w.x), sy = this._sy(w.z), R = 7, H = 20   // the pin's head radius, and its tip below the head
        ctx.beginPath()
        ctx.moveTo(sx, sy)                                              // the tip sits ON the point
        ctx.arc(sx, sy - H + R, R, Math.PI * 0.8, Math.PI * 0.2)       // round head over it
        ctx.closePath()
        ctx.fillStyle = ROUTE_BLUE; ctx.fill()
        ctx.strokeStyle = '#101010'; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke()
        ctx.beginPath(); ctx.arc(sx, sy - H + R, 2.5, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(244,241,230,0.95)'; ctx.fill()
        ctx.font = `600 11px ${MAP_LABEL_FONT}`
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.strokeStyle = 'rgba(242,239,228,0.92)'; ctx.lineWidth = 3.5
        ctx.strokeText('Waypoint', sx, sy - H - 9)
        ctx.fillStyle = MAP_TEXT_POI
        ctx.fillText('Waypoint', sx, sy - H - 9)
        ctx.textAlign = 'left'
    }

    _drawMission(ctx) {
        // FEAT-67: a hovered offer's route TEMPORARILY REPLACES the drawn one (mid-mission too) —
        // only one route is ever on the sheet. It goes back the moment the cursor leaves the POI.
        const hv = this._hoverView
        const m = hv?.poly?.length > 1 ? { poly: hv.poly, start: hv.start, end: hv.end } : this._getMission()
        if (!m) return
        if (m.poly && m.poly.length > 1) {
            // ROYAL BLUE over a paper-colored halo (owner, 2026-09-27: the pale blue was hard to
            // read against the black road). The halo is what separates the line from the road it
            // runs along; the deeper blue is what makes it read as the route and not as water.
            ctx.lineJoin = 'round'; ctx.lineCap = 'round'
            ctx.beginPath()
            ctx.moveTo(this._sx(m.poly[0].x), this._sy(m.poly[0].z))
            for (let i = 1; i < m.poly.length; i++) ctx.lineTo(this._sx(m.poly[i].x), this._sy(m.poly[i].z))
            // BUG-208: 0.95 hid the camp casing (6 px under a 7 px halo); 0.5 lets the yellow tint through the halo.
            ctx.strokeStyle = 'rgba(244,241,230,0.5)'
            ctx.lineWidth = 7
            ctx.stroke()
            ctx.strokeStyle = ROUTE_BLUE
            ctx.lineWidth = 4
            ctx.stroke()
            ctx.lineCap = 'butt'
        }
        const pin = (p, fill, label) => {
            if (!p) return
            const sx = this._sx(p.x), sy = this._sy(p.z)
            ctx.beginPath(); ctx.arc(sx, sy, 7, 0, Math.PI * 2)
            ctx.fillStyle = fill; ctx.fill()
            ctx.strokeStyle = '#101010'; ctx.lineWidth = 2; ctx.stroke()
            ctx.font = `600 11px ${MAP_LABEL_FONT}`
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
            // Light halo then black text — the paper-sheet lettering treatment (see _drawPois).
            ctx.strokeStyle = 'rgba(242,239,228,0.92)'; ctx.lineWidth = 3.5; ctx.lineJoin = 'round'
            ctx.strokeText(label, sx, sy - 15)
            ctx.fillStyle = MAP_TEXT_POI
            ctx.fillText(label, sx, sy - 15)
            ctx.textAlign = 'left'
        }
        // FEAT-102: a fetch starts and ends at the giver, so it shows the pickup and the way home
        // instead of two pins on top of each other.
        if (m.pickup) {
            pin(m.pickup, '#5ab6ff', 'Pickup')
            pin(m.end, '#ffcf3c', 'Return')
        } else if (m.stops) {
            // FEAT-89: a multi-drop numbers its stops in tour order; the last one is the drop.
            pin(m.start, '#5ad06a', 'Start')
            m.stops.forEach((p, i) => pin(p, '#5ab6ff', `Stop ${i + 1}`))
            pin(m.end, '#ffcf3c', `Stop ${m.stops.length + 1}`)
        } else {
            pin(m.start, '#5ad06a', 'Start')
            pin(m.end, '#ffcf3c', 'Drop')
        }
    }

    // FEAT-45: dispersed-camping zones, rendered the way a BLM/forest-service map renders them —
    // as a colored CASING along the roads inside the zone, never as a filled blob. That is not a
    // stylistic choice: camping is tethered to `campRoadEdgeM` of the road edge (camp.js), so the
    // stretch of road IS the affordance. A filled disc would promise a square kilometer of legal
    // ground the player can't actually use, which is exactly the wrong read.
    //
    // Drawn as world FURNITURE (with the region ring and the POIs) rather than into the cached
    // background: zones are built at story-mode entry, by which time the bg may already be baked.
    // Because the roads are already in that baked bitmap, the casing is laid down WIDE and the road
    // stroke is then re-drawn narrow on top of it — same visual result as an under-stroke, without
    // needing the bg rebuilt. A zone IS a run of road (FEAT-299): camp.js hands its polylines
    // (`lines`, already minus the bores — you cannot camp inside a tunnel, so the casing that
    // advertises where camping is legal has no business running through one, and re-stroking a bore
    // as solid road would hide it). One Path2D, memoized on the zones array: camp.js replaces the list
    // (never mutates it) whenever it changes.
    _drawCampZones(ctx) {
        const zones = this._getCampZones()
        if (!zones || !zones.length) return
        let runs = this._campRunsMemo?.zones === zones ? this._campRunsMemo.runs : null
        if (!runs) {
            runs = new Path2D()
            for (const q of zones) for (const l of q.lines ?? []) {
                runs.moveTo(l[0].x, l[0].z)
                for (let i = 1; i < l.length; i++) runs.lineTo(l[i].x, l[i].z)
            }
            this._campRunsMemo = { zones, runs }
        }

        // PERF-38: one world-space Path2D (memoized above), stroked through the view transform — it was
        // re-projected vertex by vertex every frame (~3 ms a frame with the map open).
        ctx.save()
        this._worldXf(ctx)
        ctx.lineJoin = 'round'
        ctx.lineCap = 'round'
        ctx.strokeStyle = CAMP_CASING; ctx.lineWidth = CAMP_CASING_W / this._zoom; ctx.stroke(runs)   // the casing — ~2.5x the road
        ctx.strokeStyle = ROAD_INK;    ctx.lineWidth = ROAD_W / this._zoom;        ctx.stroke(runs)   // the road back on top (matches _drawRoads)
        ctx.restore()
    }

    // Draw one 24-box glyph from data/map-icons.js centered on (sx, sy), filled in whatever
    // fillStyle is already set and outlined near-black. The single place any glyph is rendered, so
    // the POI markers and the paper-route glyph cannot drift apart in weight or outline. Caller sets
    // fillStyle/strokeStyle; `key` is the Path2D cache key (glyphs are static, only positions move,
    // so this is a handful of objects for the life of the map).
    _drawGlyph(ctx, key, d, sx, sy, px = POI_ICON_PX) {
        const S = px / 24                   // the icon table's viewBox is 24 units
        let p = this._iconPaths.get(key)
        if (!p) { p = new Path2D(d); this._iconPaths.set(key, p) }
        ctx.save()
        ctx.translate(sx - px / 2, sy - px / 2)
        ctx.scale(S, S)
        ctx.lineWidth = 1.5 / S             // undo the scale so the outline stays hairline
        ctx.fill(p); ctx.stroke(p)
        ctx.restore()
    }

    // FEAT-210: a mission diamond of half-diagonal r, one equal wedge per color, the first from the
    // top going clockwise — so two families split it left | right. Outlined like a glyph.
    _drawDiamond(ctx, sx, sy, r, colors) {
        const outline = new Path2D(`M${sx} ${sy - r}L${sx + r} ${sy}L${sx} ${sy + r}L${sx - r} ${sy}Z`)
        const n = colors.length, a0 = -Math.PI / 2, step = 2 * Math.PI / n
        ctx.save()
        ctx.clip(outline)
        colors.forEach((c, i) => {
            ctx.beginPath(); ctx.moveTo(sx, sy)
            ctx.arc(sx, sy, 2 * r, a0 + i * step, a0 + (i + 1) * step)
            ctx.closePath(); ctx.fillStyle = c; ctx.fill()
        })
        if (n > 1) {
            ctx.beginPath()
            for (let i = 0; i < n; i++) { ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(a0 + i * step) * 2 * r, sy + Math.sin(a0 + i * step) * 2 * r) }
            ctx.strokeStyle = '#101010'; ctx.lineWidth = 1.2; ctx.stroke()
        }
        ctx.restore()
        ctx.strokeStyle = '#101010'; ctx.lineWidth = 1.5
        ctx.stroke(outline)
    }

    /**
     * FEAT-61: the newspaper customers, drawn ONLY on a paper route (the offer preview included, so the
     * briefing map reads the same as the drive): every one of them is a job then, and each gets the
     * newspaper glyph. Off a route they are not on the map at all (FEAT-210, owner 2026-11-13: the
     * small white diamonds that stood for them read as unclear clutter). Mom is a customer too and
     * gets her roster glyph drawn over the top, which is why this runs before _drawPois.
     */
    _drawCustomers(ctx) {
        const list = this._getCustomers()
        if (!list || !list.length || !this._getRouteState()?.onRoute) return
        ctx.lineWidth = 1.5
        ctx.strokeStyle = '#101010'
        ctx.fillStyle = '#ffffff'
        for (const c of list) this._drawGlyph(ctx, '#news', NEWSPAPER, this._sx(c.x), this._sy(c.z))
    }

    /**
     * FEAT-61: WHICH WAY TO SET OFF, drawn on every mission line the map shows.
     *
     * A paper round routinely passes back through Larry's — customers lie on both sides of him — so
     * the line alone cannot say which end to start from, and the player is left guessing at exactly
     * the moment they are deciding whether to take the job (owner-reported on seed 90).
     *
     * A CHEVRON, 50 m down the route, aimed the way the first GPS chevrons will point — the same
     * glyph in the same role, so the map and the windscreen agree. A solid arrow at the route HEAD
     * was the first attempt and it fought the car marker for the same pixels, since the route starts
     * where the car is parked.
     *
     * ALWAYS, not just on a self-crossing paper offer (owner, 2026-08-15). A drawn line has two ends
     * whatever drew it, so a POI mission earns the same mark, and it stays up while you drive — the
     * in-world chevrons answer the question only once you are already on the road pointing at them.
     * Placement is main.js's `_startArrow`; this method only draws what it is handed.
     */
    _drawStartArrow(ctx) {
        if (this._hoverView?.poly?.length > 1) return   // FEAT-67: its line is not the one on the sheet
        const a = this._getRouteState()?.arrow
        if (!a) return
        const sx = this._sx(a.x), sy = this._sy(a.z)
        const c = Math.cos(a.ang), s2 = Math.sin(a.ang)
        // Local frame: +fwd is down-route, +lat is to its right on screen.
        const pt = (fwd, lat) => [sx + c * fwd - s2 * lat, sy + s2 * fwd + c * lat]
        const L = 9, W = 9
        const [tx, ty] = pt(L, 0), [lx, ly] = pt(-L, -W), [rx, ry] = pt(-L, W)
        ctx.beginPath()
        ctx.moveTo(lx, ly); ctx.lineTo(tx, ty); ctx.lineTo(rx, ry)
        ctx.lineJoin = 'round'; ctx.lineCap = 'round'
        ctx.strokeStyle = '#101010'; ctx.lineWidth = 7      // halo, so it reads over the blue line
        ctx.stroke()
        // The ROUTE's blue, not a warning yellow (owner, 2026-08-15): this marker is a statement
        // about the blue line it sits on, so it belongs to that line rather than competing with it.
        ctx.strokeStyle = ROUTE_BLUE; ctx.lineWidth = 3.5
        ctx.stroke()
        ctx.lineJoin = 'miter'; ctx.lineCap = 'butt'
    }

    // FEAT-46/60: POI markers — the navigate-to-it affordance. Each roster type carries its own
    // glyph, color and label (data/map-icons.js), because "drive to the gas station" is only a
    // plan if the map says which marker that is. Drawn as world FURNITURE (with the region ring,
    // under the mission overlay and the car) rather than into the cached background: POIs are
    // placed at story-mode entry, by which time the background may already have been baked. Empty
    // outside story mode.
    _drawPois(ctx, keep = null) {
        const list = this._getPois()
        if (!list || !list.length) return
        const board = this._getBoard()
        for (const q of list) {
            if (q.hidden || q.noMap || (keep && !keep(q))) continue    // FEAT-102: an absent motorist is not on the map either
            const ico = POI_ICONS[q.type] ?? POI_ICONS.diamond
            const sx = this._sx(q.x), sy = this._sy(q.z)
            const st = board?.status(q.id) ?? null
            // FEAT-210 (owner, 2026-11-13): a DIAMOND means "work here" and is the background of every
            // giver, one segment per family on offer (gray when nothing is); the PICTOGRAM says what
            // the place is and sits on top. A vendor with no work is its pictogram alone.
            let half = POI_ICON_PX / 2   // how far the marker reaches below its center — the label goes under it
            if (st?.source || !ico.path) {
                const r = ico.path ? DIAMOND_BACK_R : DIAMOND_R
                const fams = st?.families ?? []
                this._drawDiamond(ctx, sx, sy, r, !st?.source ? [ico.color]
                    : fams.length ? fams.map(f => FAMILY_COLOR[f] ?? EMPTY_DIAMOND_COLOR) : [EMPTY_DIAMOND_COLOR])
                half = Math.max(half, r)
            }
            if (ico.path) {
                ctx.lineWidth = 1.5
                ctx.strokeStyle = '#101010'
                ctx.fillStyle = ico.color
                this._drawGlyph(ctx, q.type, ico.path, sx, sy)
            }
            // The label is what makes the roster findable; an unlabeled marker is the problem
            // FEAT-60 set out to fix. Diamonds carry none on purpose (see data/map-icons.js).
            if (ico.label) {
                // Quadrangle lettering: black humanist sans, haloed in the PAPER color so it lifts
                // off the contour hatching without being a black-on-black smudge. (The halo used to
                // be near-black under the glyph's own color — that was for the dark canvas.)
                ctx.font = `600 ${document.documentElement.dataset.uiScale === 'big' ? 13 : 11}px ${MAP_LABEL_FONT}`   // FEAT-327: a little larger at Big (owner 2026-11-23)
                ctx.textAlign = 'center'
                ctx.textBaseline = 'top'
                const ly = sy + half + 3
                ctx.strokeStyle = 'rgba(207,226,189,0.9)'
                ctx.lineWidth = 3.5
                ctx.lineJoin = 'round'
                ctx.strokeText(ico.label, sx, ly)
                ctx.fillStyle = MAP_TEXT_POI
                ctx.fillText(ico.label, sx, ly)
                ctx.textAlign = 'left'
                ctx.textBaseline = 'alphabetic'
            }
        }
    }

    /**
     * FEAT-67: the hover card — one offer, as a sentence and then its terms. The view-model is
     * OfferBoard.card(); this only lays it out.
     *
     * FIXED SIZE (owner, 2026-09-27): every card is the same size rather than trimmed to its text —
     * a header row, a three-line sentence block beside the portrait, then pay and terms. A bonus
     * offer gets a second FORM tacked onto the bottom of that card, so "this one carries an item"
     * reads as a shape before a word is read.
     *
     * SIZE: laid out in base units, then scaled by `k` — 1.6× by default (owner: 1× read too small
     * and insubstantial, 2× too big), shrinking only if the sheet is too small to hold it (a low-res
     * screen gets a smaller card rather than one that covers the map).
     *
     * PLACEMENT: docked in whichever CORNER of the sheet its rectangle covers the least of the drawn
     * route (and the hovered POI). One small scan of the route's screen points per corner — cheaper
     * and far less jumpy than chasing the cursor, and it keeps the route readable. Ties keep the
     * previous corner, so the card only moves when it has to.
     */
    _drawOfferCard(ctx) {
        const v = this._hoverView
        if (!v) return
        const s = this._sheet()
        const c = v.card
        // Base units (k = 1).
        // Body 13 → 11 for full names (owner, 2026-09-28): measured over 174 k sentences on 30 seeds, 11 is
        // the largest size at which no sentence needs a fourth line (11.5 overflowed 44).
        const B = { W: 340, PAD: 14, LH: 17, HEAD: 16, FS: 11, FSS: 10.5, BAR: 6, INSET: 4, BONUS: 42, TITLE: 18, DIST: 1.3 }
        const titleH = v.name ? B.TITLE : 0     // FEAT-328: the POI's name, the card's title line
        // FEAT-359 (owner, 2026-12-03): the body is distance (a size larger), the facts, the clocks, the deed, in one ink.
        const bodyRows = c ? (c.dist ? B.DIST : 0) + (c.facts?.length ?? 0) + (c.times?.length ? 1 : 0) + (c.deed ? 1 : 0) + (c.verdict ? 1 : 0) : 0
        const baseH = B.PAD * 2 + B.HEAD + titleH + (c ? 3 * B.LH + 4 + bodyRows * B.LH : 5 * B.LH)
        const baseFull = baseH + B.BONUS
        // FEAT-211 (owner, 2026-11-14): 0.46 of the sheet's width bound the card at k = 1 once the sheet shared the window
        // with the list column; 0.75 gives back the 1.4x it had full screen at the owner's 1045 x 700.
        // BUG-251: and the WHOLE card, every row and an auto shop's shelf form included, fits the sheet's height with its
        // margins (12 base units top and bottom). The shelf grew to 6 slots + 3 always rows (FEAT-168) and the bound
        // above never counted it, so a shop's card ran off the bottom. A tall card is drawn smaller, below k = 1 if it must.
        const rowsBase = (c?.traits ?? []).reduce((n, l) => n + (l.length > 46 ? 2 : 1), 0)   // a trait line over ~46 characters wraps (FEAT-142, below)
        const allBase = baseH + rowsBase * B.LH + (c?.bonus ? B.BONUS : 0) + (v.shelf ? B.PAD * 2 + B.HEAD + v.shelf.length * B.LH : 0)
        const k = Math.min(Math.max(1, Math.min(1.6, (s.w * 0.75) / B.W, (s.h * 0.62) / baseFull)), s.h / (allBase + 24))
        const W = B.W * k, PAD = B.PAD * k, LH = B.LH * k, HEAD = B.HEAD * k
        const PORT = 3 * LH                               // portrait spans the sentence block
        const TX = PAD + B.BAR * k + PORT + 12 * k        // text column, right of the portrait
        const fN = `${B.FS * k}px ${MAP_LABEL_FONT}`, fB = `700 ${B.FS * k}px ${MAP_LABEL_FONT}`
        const fS = `600 ${B.FSS * k}px ${MAP_LABEL_FONT}`
        // FEAT-142: the trait line (name: effects) wraps at its " · " joins when it outruns the card —
        // nothing else on this card wraps, and a full effect list is ~60 characters to the row's ~46.
        const traitRows = []
        if (c?.traits) {
            ctx.font = fN
            const maxW = W - 2 * PAD - B.BAR * k
            for (const line of c.traits) {
                let cur = ''
                for (const part of line.split(' · ')) {
                    const t = cur ? `${cur} · ${part}` : part
                    if (cur && ctx.measureText(t).width > maxW) { traitRows.push(`${cur} ·`); cur = part } else cur = t
                }
                traitRows.push(cur)
            }
        }
        const H = baseH * k + traitRows.length * B.LH * k   // FEAT-142
        const bonusH = (c?.bonus ? B.BONUS * k : 0)
            + (v.shelf ? (B.PAD * 2 + B.HEAD + v.shelf.length * B.LH) * k : 0)   // FEAT-137: an auto shop's shelf form
        const M = 12 * k                                  // margin from the sheet's edge

        // ── placement: the corner that hides the least of the route ──
        const corners = {
            tl: [s.x0 + M, s.y0 + M], tr: [s.x1 - M - W, s.y0 + M],
            bl: [s.x0 + M, s.y1 - M - H - bonusH], br: [s.x1 - M - W, s.y1 - M - H - bonusH],
        }
        const poly = v.poly || []
        const px = this._sx(v.x), py = this._sy(v.z)
        let best = null, bestScore = Infinity
        for (const key of ['tr', 'br', 'tl', 'bl']) {
            const [cx, cy] = corners[key]
            const x1 = cx + W, y1 = cy + H + bonusH
            let score = 0
            for (const p of poly) {
                const sx = this._sx(p.x), sy = this._sy(p.z)
                if (sx >= cx - 8 && sx <= x1 + 8 && sy >= cy - 8 && sy <= y1 + 8) score++
            }
            if (px >= cx - 16 && px <= x1 + 16 && py >= cy - 16 && py <= y1 + 16) score += 1000
            if (score < bestScore || (score === bestScore && key === this._cardCorner)) { bestScore = score; best = key }
        }
        this._cardCorner = best
        const [x, y] = corners[best]

        // ── an auto shop's shelf (FEAT-137), the last form at the bottom: each slot's item and how long
        //    it stays, or an empty slot. You rang them, the way you know about the jobs.
        if (v.shelf) {
            const sh = (B.PAD * 2 + B.HEAD + v.shelf.length * B.LH) * k
            const sy = y + H + (c?.bonus ? B.BONUS * k : 0) - 1.5 * k
            const inL = x + PAD + B.BAR * k
            this._cardFrame(ctx, x, sy, W, sh + 1.5 * k, k, EMPTY_DIAMOND_COLOR)
            ctx.textBaseline = 'top'; ctx.textAlign = 'left'
            ctx.font = fS; ctx.fillStyle = '#6a6458'
            // R-24 (owner, 2026-10-24): "FOR SALE", and when the next item lands — so the player knows
            // whether a look back is worth it, without ever waiting on an empty roll.
            ctx.fillText('FOR SALE', inL, sy + PAD)
            if (v.shelfNext) { ctx.textAlign = 'right'; ctx.fillText(`NEW STOCK IN ${v.shelfNext.toUpperCase()}`, x + W - PAD, sy + PAD); ctx.textAlign = 'left' }
            v.shelf.forEach((e, i) => {
                const ly = sy + PAD + HEAD + i * LH
                ctx.textAlign = 'left'
                ctx.font = e ? fB : fN; ctx.fillStyle = e ? '#1a1a1a' : '#777'
                ctx.fillText(e ? e.name + (e.used ? ', used' : '') : 'empty', inL, ly)
                if (!e) return
                ctx.textAlign = 'right'; ctx.font = fN; ctx.fillStyle = '#555'
                ctx.fillText(e.left, x + W - PAD, ly)
            })
            ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'
        }

        // ── the card body ──
        const accent = c ? (FAMILY_COLOR[c.family] ?? EMPTY_DIAMOND_COLOR) : EMPTY_DIAMOND_COLOR
        this._cardFrame(ctx, x, y, W, H, k, accent)
        ctx.textBaseline = 'top'; ctx.textAlign = 'left'
        const inL = x + PAD + B.BAR * k
        let ty = y + PAD
        // FEAT-328 (owner, 2026-11-24): the POI's name tops its card — the Story family's title: uppercase, bold, spaced,
        // the story blue (UI-STYLE §4). One line; a long name is cut with an ellipsis short of the offer keys' corner.
        if (v.name) {
            ctx.font = `700 ${12 * k}px ${MAP_LABEL_FONT}`; ctx.fillStyle = DEED_INK
            ctx.letterSpacing = `${1 * k}px`
            let t = v.name.toUpperCase()
            const maxT = W - 2 * PAD - B.BAR * k - (v.count > 1 ? 56 * k : 0)
            if (ctx.measureText(t).width > maxT) {
                while (t.length > 1 && ctx.measureText(t + '…').width > maxT) t = t.slice(0, -1)
                t = t.trimEnd() + '…'
            }
            ctx.fillText(t, inL, ty)
            ctx.letterSpacing = '0px'
            ty += B.TITLE * k
        }
        // Header: the family in small caps, the offer counter on the right.
        ctx.font = fS
        ctx.fillStyle = CARD_INK
        let hx = inL
        if (c?.badge) {
            // The job-type badge (OfferBoard jobBadge): the map's mission diamond in the family color,
            // its letters kept inside as the reminder (FEAT-210, owner 2026-11-13; was a letter box).
            const r = (ctx.measureText(c.badge).width + B.FSS * k) / 2 + 3 * k
            const cy = ty + B.FSS * k / 2
            this._drawDiamond(ctx, hx + r, cy, r, [accent])
            ctx.fillStyle = '#1a1a1a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
            ctx.fillText(c.badge, hx + r, cy + 0.5)
            ctx.fillStyle = CARD_INK; ctx.textAlign = 'left'; ctx.textBaseline = 'top'
            hx += 2 * r + 6 * k
        }
        ctx.fillText(c ? (FAMILY_LABEL[c.family] ?? c.family.toUpperCase()) : 'NO WORK', hx, ty)   // R-08: COURIER, not DELIVERY
        if (v.count > 1) {
            // "offer 2 / 3", then the Q and E keys drawn as KEYCAPS — as bare text the counter and
            // the prompt ran together into one string of letters and numbers. The keys sit TUCKED INTO
            // THE TOP-RIGHT CORNER, just inside the inner rule (owner, 2026-09-28): in the header row
            // they crowded the body text below them.
            const cap = B.FSS * k + 6 * k
            const ins = 4 * k + 3 * k                        // inner rule inset + breathing room
            const ktop = y + ins
            // FEAT-211 (owner, 2026-11-14): the arrows (keys and D-pad) flip the map's cards; Q / E are the list's tabs.
            const keys = pad.active ? ['RB', 'LB'] : ['→', '←']   // FEAT-239: the pad's shoulders flip, as at a POI
            const capW = Math.max(cap, ctx.measureText(keys[0]).width + 6 * k)
            let kx = x + W - ins - capW
            for (const key of keys) {
                ctx.strokeStyle = '#6a6458'; ctx.lineWidth = Math.max(1, 0.8 * k)
                ctx.strokeRect(kx + 0.5, ktop + 0.5, capW - 1, cap - 1)
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#4a453c'
                ctx.fillText(key, kx + capW / 2, ktop + cap / 2 + 0.5)
                kx -= capW + 4 * k
            }
            ctx.textBaseline = 'top'
            ctx.textAlign = 'right'; ctx.fillStyle = '#6a6458'
            ctx.fillText(`offer ${v.idx + 1} / ${v.count}`, kx - 10 * k, ty)
            ctx.textAlign = 'left'
        }
        ty += HEAD
        if (!c) {
            ctx.font = fB; ctx.fillStyle = '#1a1a1a'
            ctx.fillText('No work here right now.', inL, ty + LH * 0.5)
            if (v.nextText) {
                ctx.font = fN; ctx.fillStyle = '#555'
                ctx.fillText(`New offer in ${v.nextText}`, inL, ty + LH * 1.7)
            }
            ctx.textBaseline = 'alphabetic'
            return
        }
        if (c.portrait) this._drawPortrait(ctx, c.portrait, inL, ty, PORT)
        const tx0 = x + (c.portrait ? TX : PAD + B.BAR * k)
        const colW = x + W - PAD - tx0
        let sent = this._wrapRuns(ctx, c.sentence, colW, fN, fB)
        if (sent.length > 3) {                              // the block is three lines; never overflow
            sent = sent.slice(0, 3)
            const last = sent[2][sent[2].length - 1]
            last.t = last.t.replace(/\s*\S*$/, '') + '…'
        }
        let ly = ty
        for (const l of sent) { this._drawRuns(ctx, l, tx0, ly, fN, fB, '#1a1a1a'); ly += LH }
        ty += 3 * LH + 4 * k
        // FEAT-359 (owner, 2026-12-03): "the colors make no sense … they should all just be the same" — CARD_INK for every line
        // (was green pay, gray terms, blue deed, amber / red verdict). Distance first and a size up; then the facts, the
        // clocks (R-10, DEC-554: both), the deed (R-09) and FEAT-112's load verdict.
        if (c.dist) { this._drawRuns(ctx, [{ t: c.dist, b: true }], inL, ty - 1 * k, `700 ${B.FS * 1.3 * k}px ${MAP_LABEL_FONT}`, `700 ${B.FS * 1.3 * k}px ${MAP_LABEL_FONT}`, CARD_INK); ty += B.DIST * LH }
        for (const f of c.facts) { this._drawRuns(ctx, [{ t: f }], inL, ty, fN, fB, CARD_INK); ty += LH }
        if (c.times?.length) { this._drawRuns(ctx, [{ t: c.times.join('  ·  ') }], inL, ty, fN, fB, CARD_INK); ty += LH }
        if (c.deed) { this._drawRuns(ctx, [{ t: c.deed, b: true }], inL, ty, fN, fB, CARD_INK); ty += LH }
        // The verdict is a warning, not decoration: it keeps its amber / red (the owner's "all the same" was the deed and line colouring).
        if (c.verdict) { this._drawRuns(ctx, [{ t: c.verdict.text, b: true }], inL, ty, fN, fB,
                                      c.verdict.level === 'overload' ? '#b3261e' : '#a06800'); ty += LH }
        ty -= LH   // the traits' loop below steps before it draws
        // FEAT-142: the giver's traits, bottom-left.
        for (const t of traitRows) { ty += LH; this._drawRuns(ctx, [{ t }], inL, ty, fN, fB, CARD_INK) }

        // ── the OPTIONAL ITEM form, tacked onto the bottom (FEAT-199: taken off the cash, or left) ──
        if (c.bonus) {
            const by = y + H - 1.5 * k
            this._cardFrame(ctx, x, by, W, B.BONUS * k + 1.5 * k, k, '#d4a017')
            ctx.font = fS; ctx.fillStyle = CARD_INK
            ctx.fillText('OPTIONAL ITEM' + (c.bonusTag ? ` · ${c.bonusTag.toUpperCase()}` : ''), inL, by + 9 * k)
            ctx.font = fB; ctx.fillStyle = CARD_INK
            ctx.fillText(c.bonus.replace(/^Optional item:\s*/, ''), inL, by + 23 * k)
        }
        ctx.textBaseline = 'alphabetic'
    }

    /**
     * A card panel: paper fill, a soft drop shadow for weight, a DOUBLE RULE border (a heavy outer
     * line and a hairline inset inside it — the cartouche treatment a printed map puts round its
     * legend), and an accent bar down the left edge inside the rules.
     */
    _cardFrame(ctx, x, y, W, H, k, accent) {
        ctx.save()
        ctx.shadowColor = 'rgba(0,0,0,0.28)'
        ctx.shadowBlur = 10 * k
        ctx.shadowOffsetY = 3 * k
        ctx.fillStyle = 'rgba(244,241,230,0.98)'
        ctx.fillRect(x, y, W, H)
        ctx.restore()
        ctx.strokeStyle = MAP_INK
        ctx.lineWidth = 1.5 * k
        ctx.strokeRect(x, y, W, H)
        const ins = 4 * k
        ctx.lineWidth = Math.max(1, 0.6 * k)
        ctx.strokeRect(x + ins, y + ins, W - 2 * ins, H - 2 * ins)
        ctx.fillStyle = accent
        ctx.fillRect(x + ins + 1, y + ins + 1, 6 * k - 2, H - 2 * ins - 2)
    }

    /** Draw one line of rich runs ({t, b}) left to right. */
    _drawRuns(ctx, runs, x, y, fN, fB, color) {
        let tx = x
        ctx.fillStyle = color
        for (const r of runs) {
            ctx.font = r.b ? fB : fN
            ctx.fillText(r.t, tx, y)
            tx += ctx.measureText(r.t).width
        }
    }

    /** FEAT-67, DEC-832: the giver's portrait on a flat tile; the tile stands alone until the picture has loaded (the map draws every frame). */
    _drawPortrait(ctx, p, x, y, S) {
        const src = portraitUrl(p.name, p.sex)
        if (this._face?.key !== src) {
            this._face = Object.assign(new Image(), { key: src })
            this._face.src = src
        }
        ctx.fillStyle = '#C9BFA6'
        ctx.fillRect(x, y, S, S)
        if (this._face.naturalWidth) ctx.drawImage(this._face, x, y, S, S)
        ctx.strokeStyle = MAP_INK; ctx.lineWidth = 1
        ctx.strokeRect(x + 0.5, y + 0.5, S - 1, S - 1)
    }

    /** Word-wrap rich text runs ({t, b}) to `maxW` px, keeping each word's weight. */
    _wrapRuns(ctx, runs, maxW, fN, fB) {
        const lines = [[]]
        let x = 0
        for (const r of runs) {
            for (const tok of String(r.t).split(/(\s+)/)) {
                if (!tok) continue
                ctx.font = r.b ? fB : fN
                const w = ctx.measureText(tok).width
                const space = /^\s+$/.test(tok)
                if (!space && x > 0 && x + w > maxW) { lines.push([]); x = 0 }
                if (space && x === 0) continue
                const line = lines[lines.length - 1]
                const last = line[line.length - 1]
                if (last && last.b === !!r.b) last.t += tok
                else line.push({ t: tok, b: !!r.b })
                x += w
            }
        }
        return lines
    }

    // (5) Car marker — a triangle at the car's world XZ, pointing along its world-forward XZ. `at` draws the same
    // triangle at a screen point instead ({ x, y, fx, fz }: the edge marker, FEAT-211).
    _drawCar(ctx, at = null) {
        const car = at ?? this._getCar()
        const sx = at ? at.x : this._sx(car.x), sy = at ? at.y : this._sy(car.z)
        let fx = car.fx, fz = car.fz
        const m = Math.hypot(fx, fz) || 1; fx /= m; fz /= m   // forward (screen: x→right, z→down)
        const px = -fz, pz = fx                               // perpendicular
        const L = CAR_ICON_L, Wd = CAR_ICON_L * (5 / 9)       // half-width keeps the original taper
        ctx.fillStyle = '#ff5a3c'
        ctx.strokeStyle = '#1a1a1a'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(sx + fx * L,            sy + fz * L)             // nose
        ctx.lineTo(sx - fx * L + px * Wd,  sy - fz * L + pz * Wd)   // rear-left
        ctx.lineTo(sx - fx * L - px * Wd,  sy - fz * L - pz * Wd)   // rear-right
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
    }

    /**
     * FEAT-211: the truck's edge marker — when the truck is off the sheet (panned or zoomed away), the car's red
     * triangle sits just inside the neatline where the line from the sheet's center to the truck crosses it, and
     * points along that line.
     */
    _drawCarEdge(ctx) {
        const car = this._getCar(), s = this._sheet()
        const sx = this._sx(car.x), sy = this._sy(car.z)
        if (sx >= s.x0 && sx <= s.x1 && sy >= s.y0 && sy <= s.y1) return
        const M = CAR_ICON_L + 6
        const dx = sx - s.cx, dy = sy - s.cy
        const t = Math.min((s.w / 2 - M) / (Math.abs(dx) || 1e-9), (s.h / 2 - M) / (Math.abs(dy) || 1e-9))
        const L = Math.hypot(dx, dy)
        this._drawCar(ctx, { x: s.cx + dx * t, y: s.cy + dy * t, fx: dx / L, fz: dy / L })
    }

    /**
     * The collar: the off-white margin the sheet is buried in, its neatline, the live grid index,
     * and the marginalia (scale bar + contour interval). Drawn LAST and per frame — see the
     * COLLAR_* block for why it is neither in the cached background nor a clip region.
     *
     * The index marks are the point of the whole thing. Ticks sit at true world-grid boundaries
     * and the letters/numbers name the cells BETWEEN them, so the collar slides continuously as
     * you pan — the frame stops reading as a viewport and starts reading as a photograph of a
     * printed map that happens to be centered where you are.
     */
    _drawCollar(ctx) {
        const W = this._cssW, H = this._cssH
        const s = this._sheet()

        // (a) Mask the margin. Painting over the map layer is what keeps the sheet inside its
        //     border without a clip region — anything that bled out is simply covered.
        ctx.fillStyle = COLLAR_CREAM
        ctx.fillRect(0, 0, W, s.y0)
        ctx.fillRect(0, s.y1, W, H - s.y1)
        ctx.fillRect(0, 0, s.x0, H)
        ctx.fillRect(s.x1, 0, W - s.x1, H)

        // (b) Grid geometry. One index cell lands near GRID_CELL_PX at any zoom, so the collar
        //     stays countable from a 60 m view to a 40 km one.
        let cell = GRID_LADDER[GRID_LADDER.length - 1]
        for (const c of GRID_LADDER) if (c * this._zoom >= GRID_CELL_PX) { cell = c; break }

        // Cell labels CYCLE. The world is infinite and procedural, so no finite index can be
        // globally unique — and a view only ever spans a handful of cells, which is the only span
        // over which an index has to disambiguate anything.
        //
        // Both axes cycle on the SAME period of 26. Letters wrapping Z→A reads as an ordinary
        // atlas grid, but the numbers first ran 1–99 and the 99→1 wrap landed in view as a jump
        // from two digits to one — which reads as a glitch, not as a repeating index. Matching the
        // periods makes the vertical wrap look like what it is.
        const colLabel = n => GRID_LETTERS[((n % 26) + 26) % 26]
        const rowLabel = m => String((((m % 26) + 26) % 26) + 1)

        ctx.strokeStyle = MAP_INK      // ticks stay full strength; only the lettering is faint
        ctx.lineWidth = 1
        ctx.fillStyle = MAP_TEXT
        ctx.font = `600 11px ${MAP_LABEL_FONT}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'

        // Columns: ticks on the world-grid lines, letters centered in the cells between them.
        const nA = Math.floor((this._panX - s.cx / this._zoom) / cell)
        const nB = Math.floor((this._panX + (W - s.cx) / this._zoom) / cell)
        for (let n = nA; n <= nB + 1; n++) {
            const px = this._sx(n * cell)
            if (px > s.x0 && px < s.x1) {
                ctx.beginPath()
                ctx.moveTo(px, s.y0); ctx.lineTo(px, s.y0 - COLLAR_TICK)
                ctx.moveTo(px, s.y1); ctx.lineTo(px, s.y1 + COLLAR_TICK)
                ctx.stroke()
            }
            // Label the cell [n, n+1), clamped so a cell running off the edge keeps its letter
            // on screen instead of dropping it the moment the boundary leaves the sheet.
            const mid = Math.min(s.x1 - 9, Math.max(s.x0 + 9, this._sx((n + 0.5) * cell)))
            if (this._sx((n + 1) * cell) > s.x0 + 6 && px < s.x1 - 6) {
                ctx.fillText(colLabel(n), mid, s.y0 - COLLAR_TICK - 8)
                ctx.fillText(colLabel(n), mid, s.y1 + COLLAR_TICK + 8)
            }
        }

        // Rows: same, numbers down the left and right margins.
        const mA = Math.floor((this._panZ - s.cy / this._zoom) / cell)
        const mB = Math.floor((this._panZ + (H - s.cy) / this._zoom) / cell)
        for (let m = mA; m <= mB + 1; m++) {
            const py = this._sy(m * cell)
            if (py > s.y0 && py < s.y1) {
                ctx.beginPath()
                ctx.moveTo(s.x0, py); ctx.lineTo(s.x0 - COLLAR_TICK, py)
                ctx.moveTo(s.x1, py); ctx.lineTo(s.x1 + COLLAR_TICK, py)
                ctx.stroke()
            }
            const mid = Math.min(s.y1 - 9, Math.max(s.y0 + 9, this._sy((m + 0.5) * cell)))
            if (this._sy((m + 1) * cell) > s.y0 + 6 && py < s.y1 - 6) {
                ctx.fillText(rowLabel(m), s.x0 - COLLAR_TICK - 9, mid)
                ctx.fillText(rowLabel(m), s.x1 + COLLAR_TICK + 9, mid)
            }
        }

        // (c) The neatline (heavy rule bounding the sheet) and an outer hairline, the two rules a
        //     printed quad carries. Drawn after the ticks so they butt cleanly into it.
        ctx.strokeStyle = MAP_INK
        ctx.lineWidth = 1.6
        ctx.strokeRect(s.x0 + 0.5, s.y0 + 0.5, s.w - 1, s.h - 1)
        ctx.lineWidth = 1
        ctx.strokeStyle = 'rgba(26,26,26,0.45)'
        ctx.strokeRect(6.5, 6.5, W - 13, H - 13)

        this._drawMarginalia(ctx, s, H)
        ctx.textAlign = 'left'
        ctx.textBaseline = 'alphabetic'
    }

    /** The legend's layout constants and its height (it is as wide as the column it sits in). */
    _legendBox() {
        const fams = new Set(Object.values(FAMILY_COLOR)).size + 1   // colors shared by families, + NO WORK NOW
        const SYM = 34, ROW = 20, SUB = 16, PAD = 8, HEAD = 22
        const rows = ['Mission', null, 'Road',   // no Shop row: a shop is lettered on the sheet (owner, 2026-11-14, feat210-look)
                      'Gravel or dirt', 'Stream', 'Pond', 'Tunnel', 'Camping area']
        const subH = Math.ceil(fams / 2) * SUB
        const ctlH = this._controlRows().length * LEGEND_CTL_ROW + 22   // FEAT-327: the CONTROLS rows under their own rule + title
        // Roamer: 3 px paper, then the double rule (3 px ink, the token's gap, 1 px ink) under the band
        const R = roamerInk(), DR = 3 + 3 + R.gap + 1
        // collapsed (click the green band): the band alone
        return { SYM, ROW, SUB, PAD, HEAD, DR, R, rows, subH, ctlH, H: this._legendOpen ? HEAD + DR + PAD + 7 * ROW + subH + ctlH + PAD : HEAD }
    }

    /**
     * FEAT-211: the legend lives at the foot of the list column, its own small canvas (#map-legend), painted on a
     * resize and never per frame. Over the sheet's bottom-left corner it covered whatever POI sat there.
     */
    _paintLegend() {
        const el = this._legendEl
        if (!el) return
        this._legendPad = pad.active
        const W = el.clientWidth, H = this._legendBox().H
        if (!W) return
        el.style.height = H + 'px'
        // BUG-310: size the backing store to the DEVICE pixels the canvas really covers (rendered rect x the live ratio),
        // never clientWidth x a cached ratio: clientWidth is an integer in unzoomed CSS px, so under the UI-size zoom or a
        // fractional layout the browser resampled the bitmap (blur), and _dpr is unset on the first open (_syncGiver runs before _resize).
        const dpr = window.devicePixelRatio || 1, r = el.getBoundingClientRect()
        const bw = Math.max(1, Math.round(r.width * dpr)), bh = Math.max(1, Math.round(r.height * dpr))
        el.width = bw; el.height = bh
        const c = el.getContext('2d')
        c.setTransform(bw / W, 0, 0, bh / H, 0, 0)
        this._drawLegend(c, 0, 0, W)
    }

    /**
     * FEAT-210: the legend, boxed the way a Forest Service visitor
     * map boxes its own (owner, 2026-11-13: "inspired by forest service map branding" — a real object,
     * so the object sets the look, UI-STYLE §2): the agency's green band with the title in its gold,
     * the map's cream underneath, and each entry drawn with the SAME inks and weights the sheet uses.
     * The mission row lists the family colors under it, families sharing a color on one line — the
     * blue diamond was the one the owner could not place.
     */
    _drawLegend(ctx, x, y, W) {
        const groups = new Map()   // color → its family labels
        for (const [f, c] of Object.entries(FAMILY_COLOR)) groups.set(c, [...(groups.get(c) ?? []), FAMILY_LABEL[f]])
        const fams = [...groups].map(([c, l]) => [c, l.join(' / ')]).concat([[EMPTY_DIAMOND_COLOR, 'NO WORK NOW']])
        const { SYM, ROW, SUB, PAD, HEAD, DR, R, rows, subH, ctlH, H } = this._legendBox()
        const bandInk = R.olive, titleInk = R.white, ink = R.ink
        ctx.fillStyle = R.paper; ctx.fillRect(x, y, W, H)
        ctx.fillStyle = bandInk; ctx.fillRect(x, y, W, HEAD)
        ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, W - 2, H - 2)
        if (this._legendOpen) {   // the double rule
            ctx.fillStyle = ink; ctx.fillRect(x, y + HEAD + 3, W, 3); ctx.fillRect(x, y + HEAD + 6 + R.gap, W, 1)
        }
        ctx.font = `700 12px ${MAP_LABEL_FONT}`; ctx.letterSpacing = '2px'
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
        ctx.fillStyle = titleInk; ctx.fillText('LEGEND', x + PAD, y + HEAD / 2 + 0.5)
        ctx.letterSpacing = '0px'
        ctx.fillStyle = titleInk; ctx.textAlign = 'right'; ctx.fillText(this._legendOpen ? '\u25BE' : '\u25B4', x + W - PAD, y + HEAD / 2 + 0.5)   // FEAT-327: the fold's chevron
        ctx.textAlign = 'left'
        if (!this._legendOpen) { ctx.textBaseline = 'alphabetic'; return }
        let cy = y + HEAD + DR + PAD
        for (const label of rows) {
            if (label === null) {   // the family key, two columns
                ctx.font = `600 10px ${MAP_LABEL_FONT}`
                fams.forEach(([c, l], i) => {
                    const fx = x + PAD + 14 + (i % 2) * ((W - PAD - 14) / 2), fy = cy + Math.floor(i / 2) * SUB + SUB / 2
                    this._drawDiamond(ctx, fx + 5, fy, 5, [c])
                    ctx.fillStyle = MAP_TEXT_POI; ctx.fillText(l, fx + 15, fy + 0.5)
                })
                cy += subH
                continue
            }
            const mx = x + PAD + SYM / 2, my = cy + ROW / 2, l = mx - 13, r = mx + 13
            const line = (ink, w, pts) => {
                ctx.strokeStyle = ink; ctx.lineWidth = w; ctx.lineCap = 'round'
                ctx.beginPath(); pts.forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)); ctx.stroke()
                ctx.lineCap = 'butt'
            }
            if (label === 'Mission') this._drawDiamond(ctx, mx, my, 8, [FAMILY_COLOR.delivery, FAMILY_COLOR.haul])
            else if (label === 'Road') line(ROAD_INK, ROAD_W, [[l, my], [r, my]])
            else if (label === 'Gravel or dirt') { ctx.setLineDash(LOOSE_DASH); line(ROAD_INK, ROAD_W, [[l, my], [r, my]]); ctx.setLineDash([]) }   // FEAT-423
            else if (label === 'Stream') line(WATER_INK, WATER_W, [[l, my + 2], [mx - 4, my - 3], [mx + 4, my + 3], [r, my - 2]])
            else if (label === 'Pond') {
                ctx.beginPath(); ctx.ellipse(mx, my, 12, 6, 0, 0, Math.PI * 2)
                ctx.fillStyle = WATER_FILL; ctx.fill(); ctx.strokeStyle = WATER_INK; ctx.lineWidth = 1; ctx.stroke()
            }
            else if (label === 'Tunnel') {
                line(TUNNEL_INK, TUNNEL_W, [[l, my], [r, my]])
                ctx.lineWidth = PORTAL_W; ctx.strokeStyle = ROAD_INK; ctx.lineCap = 'round'
                ctx.beginPath(); for (const px of [l + 3, r - 3]) { ctx.moveTo(px, my - PORTAL_LEN / 2); ctx.lineTo(px, my + PORTAL_LEN / 2) } ctx.stroke()
                ctx.lineCap = 'butt'
            }
            else if (label === 'Camping area') { line(CAMP_CASING, CAMP_CASING_W, [[l, my], [r, my]]); line(ROAD_INK, ROAD_W, [[l, my], [r, my]]) }
            ctx.font = `600 12px ${MAP_LABEL_FONT}`; ctx.fillStyle = MAP_TEXT_POI
            ctx.fillText(label, x + PAD + SYM + 6, my + 0.5)
            cy += ROW
        }
        // FEAT-327: the controls, under their own small title (the owner's "controls hint in the legend")
        ctx.strokeStyle = R.ink; ctx.beginPath(); ctx.moveTo(x + PAD, cy + 3.5); ctx.lineTo(x + W - PAD, cy + 3.5); ctx.stroke()
        ctx.font = `700 12px ${MAP_LABEL_FONT}`; ctx.letterSpacing = '2px'; ctx.fillStyle = R.ink; ctx.textBaseline = 'middle'
        ctx.fillText('CONTROLS', x + PAD, cy + 14); ctx.letterSpacing = '0px'
        this._drawControlRows(ctx, x + PAD, cy + 22, W)
        ctx.textBaseline = 'alphabetic'
    }

    // Scale bar + contour interval, set in the deep bottom margin (owner, 2026-08-11) where a
    // printed sheet puts them — off the map itself, so neither can sit on top of terrain.
    _drawMarginalia(ctx, s, H) {
        const by = (s.y1 + H) / 2 + 8      // baseline of the marginalia row, below the index letters
        // A "nice" world length near 120 px wide.
        // FEAT-332: nice in the unit it is labeled in (feet below 0.1 mi, miles above), then back to meters for the bar.
        const rawM = 120 / this._zoom
        // FEAT-408: metric labels it in m below 1 km, km above (the same 'small unit / big unit' split)
        const met = isMetric()
        const ft = met ? rawM < 1000 : rawM * FT_PER_M < 0.1 * 5280
        const raw = met ? (ft ? rawM : rawM / 1000) : ft ? rawM * FT_PER_M : rawM / M_PER_MI
        const pow = Math.pow(10, Math.floor(Math.log10(raw)))
        const niceU = (raw / pow >= 5 ? 5 : raw / pow >= 2 ? 2 : 1) * pow
        const niceM = met ? (ft ? niceU : niceU * 1000) : ft ? niceU / FT_PER_M : niceU * M_PER_MI
        const barPx = niceM * this._zoom

        const bx = s.x1 - barPx
        ctx.strokeStyle = MAP_INK; ctx.lineWidth = 1.6
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + barPx, by)
        ctx.moveTo(bx, by - 4); ctx.lineTo(bx, by + 4)
        ctx.moveTo(bx + barPx, by - 4); ctx.lineTo(bx + barPx, by + 4)
        ctx.stroke()
        ctx.fillStyle = MAP_TEXT
        ctx.font = `11px ${MAP_LABEL_FONT}`
        ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'
        ctx.fillText(+niceU.toPrecision(1) + (met ? (ft ? ' m' : ' km') : ft ? ' ft' : ' mi'), bx - 8, by + 4)

        ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
        ctx.fillText(`Contour interval ${met ? Math.round(CONTOUR_IV) + ' m' : Math.round(CONTOUR_IV * FT_PER_M) + ' ft'}`, s.x0, by)
    }

    // FEAT-234 / FEAT-239 (owner, 2026-11-24: "put the controls hint in the legend instead"): the map's controls — pan, zoom,
    // set waypoint, and the pad's card flip and tab — are the legend's CONTROLS rows (_controlRows). Keycaps as the HUD's
    // (park-badge.js keycap): the key's cap on the keyboard, the pad's button when the pad last drove (pad.active); the pad's
    // face buttons and sticks are round.
    _controlRows() {
        if (this._atGiver) {   // BUG-219: the card is up, so WASD, N / Y and the tabs are not the map's: only what answers
            return pad.active ? [['pan', ['L']], ['zoom', ['R']], ['offers', ['LB', 'RB']]]
                : [['pan', ['drag']], ['zoom', ['wheel']], ['offers', ['Q', 'E']]]
        }
        return pad.active
            ? [['pan', ['L']], ['zoom', ['R']], ['waypoint', ['Y']], ['cards', ['LB', 'RB']], ['tab', ['X']]]
            : [['pan', ['WASD']], ['zoom', ['wheel']], ['waypoint', ['N', 'click']]]
    }

    _drawControlRows(ctx, x, y, W) {
        const usePad = pad.active, CAP = 16, GAP = 4
        ctx.font = `12px ${MAP_LABEL_FONT}`
        const capW = c => (usePad && c.length === 1) ? CAP : Math.max(CAP, ctx.measureText(c).width + 8)
        const rows = this._controlRows()
        const capsW = Math.max(...rows.map(([, caps]) => caps.reduce((a, c) => a + capW(c) + GAP, 0)))
        ctx.textBaseline = 'middle'; ctx.lineWidth = 1
        rows.forEach(([label, caps], i) => {
            const by = y + i * LEGEND_CTL_ROW + LEGEND_CTL_ROW / 2
            let cx = x
            for (const c of caps) {
                const cw = capW(c)
                ctx.strokeStyle = '#6a6458'; ctx.fillStyle = '#4a453c'; ctx.textAlign = 'center'
                if (usePad && c.length === 1) { ctx.beginPath(); ctx.arc(cx + cw / 2, by, CAP / 2, 0, Math.PI * 2); ctx.stroke() }
                else ctx.strokeRect(cx + 0.5, by - CAP / 2 + 0.5, cw - 1, CAP - 1)
                ctx.fillText(c, cx + cw / 2, by + 0.5)
                cx += cw + GAP
            }
            ctx.fillStyle = MAP_TEXT_POI; ctx.textAlign = 'left'
            ctx.fillText(label, x + capsW + 6, by + 0.5)
        })
    }
}
