# 3D Asset Convention: format, location, authoring

> **Modelling something? Read [`ART-STYLE.md`](ART-STYLE.md) first.** This file is the *mechanical*
> convention — format, paths, export settings, pivots. ART-STYLE.md is what the asset should look
> like: flat colours, no textures, faceted, detail as geometry. You need both, and the style one
> answers the questions that otherwise get asked every session.

Where hand-authored 3D models live and what format they must be in. Applies to anything modelled
externally (Blender et al.) and loaded at runtime: vehicles today, props once they are sideloaded
as `.glb` (planned).

Verified against `src/vehicle-model.js`, `data/vehicle-models.js`, and `vite.config.js` as of
2026-08-03.

## Save location

    assets/models/<name>.glb

That path is load-bearing in three places — it is not a loose convention:

1. `data/vehicle-models.js` references it as a **relative URL** (`url: 'assets/models/ranger.glb'`),
   fetched at runtime by `GLTFLoader`.
2. `vite.config.js`'s inline copy plugin ships `assets/models/*.glb` into `dist/` at the *same*
   path for the GitHub Pages build. It is **not** an ES import — do not convert it to `?url`
   (CLAUDE.md: that breaks the pure-node gates that read runtime assets by path).
3. `assets/models/CREDITS.md` records attribution. Third-party or licensed models **must** get an
   entry there (most free-model licenses require it); own work doesn't need one.

### Sources live in a sibling `src/`

    assets/models/<name>.glb          shipped model  (committed; matched by the vite copy-glob)
    assets/models/src/<name>.blend    Blender source
    assets/models/src/<name>.py       parametric generator, if the asset has one

`src/` sits *outside* the `assets/models/*.glb` copy-glob, so sources never reach `dist/`. Keeping it
a separate directory also means it can be gitignored wholesale later if the `.blend` files grow —
`.glb` is the only artefact the game needs. `*.blend1` (Blender autosave) is already gitignored.

### Work in progress lives in `wip/<name>/` until it is promoted

Model in `wip/<name>/` at the repo root: generator, `.blend` and exported `.glb` side by side, with
the generator's `OUT_DIR` pointing there. `wip/` is ignored by a line in `.git/info/exclude` — a
local-only ignore, so other sessions never see the files as uncommitted work. It is not under
`assets/` because `.gitignore`'s `!assets/**` re-includes anything there. **Promotion** is the
owner's call: move the `.glb` to `assets/models/`, the `.py` + `.blend` to `assets/models/src/`,
repoint `OUT_DIR`/`OUT_BLEND`, re-export once to prove the paths (it should come out
byte-identical), then commit with the `data/prop-models.js` entry. Delete the `wip/` folder at
promotion. Nothing in `wip/` is backed up, and `git clean -fdx` deletes it.

**Paths come from the script, never a home directory** (2026-11-05). A promoted generator sets
`OUT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))`, so an export from a lane
worktree writes into that worktree, never into main, and the public repo carries no home path.
**Exports run headless** (`blender -b --python-exit-code 1 --python <script>`; never the owner's
GUI Blender): a window override returns `{}` (or just `scene` + `view_layer`) when there is no
window, and an atlas bake renders with `render.render(scene=…)` instead of swapping the window's scene.

**Vehicles are modelled against a reference board, never from memory** (owner, 2026-10-29, after
rejecting a from-memory van). Take 8 photos of one real example (4 orthographic, 4 diagonal), solve
all 8 cameras by bundle adjustment on hand-picked landmarks, and render the generator's model through
each solved camera onto its photo every round. The tools are `assets/models/src/uncle-van-ref/`
(ASSET-32); only `picks.py` and `profile.py`'s calibration are specific to that van. The photos are
third-party, so they are the one part of `wip/` that outlives promotion: they stay in `wip/<name>/ref/`
(overlay rounds in `wip/<name>/out/`) and are never committed.

### A kit of variants is ONE generator and N `.glb` files

When a ticket asks for "a kit" — three drums, seven road signs — the shape is **one `.py`, one
`.blend`, and a separate `.glb` per variant**, not one model containing all of them.
`assets/models/src/steel-drum.py` is the reference and `road-signs.py` follows it:

- the generator holds a `VARIANTS` list, one entry per output;
- `build()` lays them out side by side — that combined scene is what the `.blend` is saved as, and
  it is the source view you open to compare them;
- `export()` rebuilds each variant **alone in a fresh scene** and writes `<name>.glb`;
- each gets its own `data/prop-models.js` entry.

The reason is the runtime, not tidiness. The registry is one URL per key and `spawnModel()` clones
a whole template, so a multi-object `.glb` would bring every variant into memory to place one of
them, and would need loader code to pick a child — it stops being a data-only asset drop. Owner
ruling 2026-08-24: *"obviously I'm not going to want to bring them all in at the same time, we just
want to spawn one."*

The one thing to watch is **shared textures**: seven files cannot share one image, so either give
each variant its own small bake (the road signs: one 512×512 face each, 188 kB for all seven) or
keep the kit untextured. Duplicating one large atlas into N files is the trap — three.js cannot
dedupe an image across separate `.glb` loads, so it lands in VRAM N times.


## Format: glTF 2.0 Binary (`.glb`), textures embedded

The loader is a bare `new GLTFLoader()` (`src/vehicle-model.js`) — no `DRACOLoader`, no
`KTX2Loader` attached. Consequences:

- **`.glb`, not `.gltf`.** Separate `.gltf + .bin + textures` means extra round-trips per model
  (PERF-19 spent real effort killing exactly that kind of load waterfall); embedded-JSON `.gltf`
  base64-bloats the payload.
- **No Draco mesh compression. No KTX2/basis textures.** Either one fails to parse without a
  decoder wired up first. If a model ever gets big enough to want Draco, that is a loader change
  plus a decoder asset — a deliberate task, not an export checkbox.
- Textures packed inside the `.glb`, **≤2K**, and no larger than the asset's on-screen size earns.
  The 60fps mid-range-laptop budget is the constraint.

**Power-of-two is NOT required** (checked 2026-08-03). An earlier draft of this document asserted it;
that was inherited game-asset lore, not a constraint this project has. Three.js r184 removed the
WebGL1 path in r163, so `WebGLRenderer` always gets a WebGL2 context, where NPOT textures support
mipmaps and `RepeatWrapping` exactly like PoT ones. Under WebGL1 they could not — an NPOT texture with
repeat wrap rendered black — which is where the rule comes from. The project already relies on this:
`src/props/prop-impostor.js` allocates the impostor atlas at `ceil(√n)·256 × ceil(n/cols)·256`
(1024×768 at 11 variants) with `generateMipmaps: true` and `LinearMipmapLinearFilter`, and it ships.

Two reasons to still *prefer* round dimensions, neither load-bearing: a power-of-two halves to a clean
mip chain (551 → 275 → 137 truncates at each odd level, nudging texel centres off-grid and softening
minified text), and block-compressed formats need 4-pixel alignment — relevant only if KTX2 is ever
wired up, which the loader section above rules out. **Prefer dimensions divisible by 4; don't re-bake
a working texture just to reach a power of two.**

## Blender export settings

| Setting | Value | Why |
|---|---|---|
| Format | **glTF Binary (.glb)** | single file, textures packed |
| Compression (Draco) | **off** | no decoder attached |
| +Y up | on (default) | matches Three.js |
| Apply Modifiers | on | modifiers don't survive export |
| Materials | Principled BSDF only | procedural node trees don't survive — bake to image textures first |

Apply transforms in Blender before exporting.

### Which Blender axis becomes the project's forward (derive it, don't guess)

The `+Y up` conversion maps Blender `(x, y, z)` to glTF `(x, z, -y)`. So:

| Blender | glTF | means |
|---|---|---|
| `+Y` | **`-Z`** | the project's FORWARD — model the front facing Blender **+Y** |
| `-Y` | `+Z` | rearward |
| `+X` | `+X` | unchanged (the conversion is a proper rotation, determinant +1 — nothing mirrors) |

The trap is that **"facing you in Blender's Front view" is `-Y`**, which is the natural thing to
type and is backwards. `road-signs.py` states the same derivation; `mailbox.py` shipped it wrong
through three rounds of screenshots before a numeric check caught it, because a model facing the
wrong way looks completely correct from every angle — you are simply looking at the other side of
it. **Prove facing with a ray cast or a coordinate print, never from a render.**

A rotation about Blender `+X` by angle *t* exports as a rotation about glTF `+X` by the same *t*
with the same sign (`M·Rx(t)·M⁻¹ = Rx(t)`), so an animated child node's axis and sign carry over
unchanged. That is worth knowing before you hand three.js a `rotation.x` — `mailbox.glb`'s flag and
`ranger.glb`'s steering wheel both depend on it.

## Conventions the vehicle loader depends on

`src/vehicle-model.js` is generic — adding a vehicle is data-only (drop the `.glb`, add a
`VEHICLE_MODELS` entry, point `createVehicleModel` at it) — but only if the model honours these:

- **Forward is −Z.** Model the nose pointing −Z, or correct with `yaw` in the spec.
- **Material names are the API.** Paint, tail lamps, and reverse lens are found by *substring match*
  on material name (`spec.paint` / `spec.tail` / `spec.reverse.material`). Give them stable,
  distinctive names — `Material.001` is not addressable, and renaming on re-export silently drops
  the recolor/lighting hookup.
- **Wheels stay separate objects — or state that there are none.** The loader strips the model's own
  wheels (detected as child nodes much smaller than the body, deliberately *not* by name so
  re-exports keep working) so the procedural wheels — which spin, steer, and show suspension travel —
  show through. A single merged node keeps its static, non-animating wheels.
  A model authored **without wheels at all** (the right answer, since the procedural set is the only
  set that moves) must say so with **`ownWheels: false`** in its spec — ASSET-34 added this. The
  heuristic cannot infer it: a wheel-less model is one big node, which is indistinguishable from a
  merged model with its wheels baked in, so without the flag the procedural wheels never appear.
- **Anything small that must SURVIVE has to be a CHILD of the body node, not a root sibling.** That
  strip pass hides root children much smaller than the body, so a steering wheel, a glass object or
  a mirror left at the scene root is silently deleted at load. `ranger.glb` parents its glass and its
  steering wheel to the body for exactly this reason.
- **Fine-alignment numbers come from the generator, not from the eye.** The loader centres the
  model's bounding box on the CG and plants `box.min` on the ground, so `shiftRear` / `shiftDown`
  exist to undo both. `assets/models/src/ranger.py` prints the exact pair; copy them across.
- **Scale is automatic.** `targetLength` rescales the longest horizontal axis; real-world units are
  convenient but not required. `bodyScale` / `shiftRear` / `shiftDown` are the fine-alignment knobs.

Full field reference for a spec: the header comment in `data/vehicle-models.js`.

## Untextured assets: flat colours + runtime recolour

Not every asset needs a texture. A low-poly POI can be **flat material colours with no UVs at all**
— `trailer-home-a` is the reference for this class. It costs no texture memory, needs no bake step,
and makes recolouring free.

- **One material per colour**, and the material *name is the runtime API* — same substring-match
  convention the vehicle loader uses for paint. Give recolourable surfaces stable, distinctive names
  (`TrailerBody`, `TrailerAccent`); renaming on re-export silently drops the hookup.
- Recolouring is then one `material.color.set()` per material. No texture multiply, no tint shader,
  no white-albedo trick.
- **Say in the ticket which materials are recolourable and which are fixed.** A model with seven
  materials where only two may be driven is not self-documenting.
- The cost is **draw calls: one per material.** Fine for a POI placed a handful of times; not fine
  for anything scatter-density, which wants one shared material and the instancing path.
### Curated recolour pools (owner ruling 2026-08-21)

Recolouring is **not** a free-for-all tint. A model that wants variety declares a short,
hand-picked list of colours it is *allowed* to be, in a `palette` field on its
`data/prop-models.js` entry, and spawners choose an index. The look stays art-directed while the
world stops looking cloned. `gnome.glb` is the reference: `GnomeCoat` may be cobalt, bottle green
or burgundy; hat, beard, skin, leather and buckle are fixed.

```js
palette: { GnomeCoat: [[0.030, 0.085, 0.340], [0.022, 0.147, 0.040], [0.163, 0.009, 0.013]] }
```

The rules, all enforced by `test/model-palette.mjs`:

- **Linear RGB**, the same numbers as the `.glb`'s `baseColorFactor` — not sRGB (ART-STYLE rule 5).
- **Index 0 must equal the authored colour.** Variant 0 reuses the `.glb`'s own material rather
  than a clone, so if the two drift the default depends on whether a spawner passed `0` or passed
  nothing.
- **Every array the same length.** The variant index is *one number for the whole model*, so two
  materials listed together recolour in lockstep — that is the feature, it lets you define a
  coordinated outfit instead of rolling independent dice per material.
- **Keys match by substring** on material name, the same convention as the vehicle loader's
  `spec.paint`. Renaming a material on re-export silently drops the hookup.

Spawn with `spawnModel(key, { variant: n })`. `n` is any integer, taken modulo the palette length,
so callers pass a raw hash and never track the count. **The caller owns determinism** — derive it
from the seed the way `src/poi.js` derives `modelKey`, never `Math.random()`.

> **The trap this is built around.** `Object3D.clone()` copies the scene graph but *shares
> geometry and materials by reference* — which is exactly why spawning is cheap. Calling
> `.color.set()` on a spawned model's material therefore recolours **every** instance in the world,
> including ones already placed. Per-spawn recolour must swap the material *object*, never mutate
> the shared one. `src/model-service.js` builds each pool colour once at load, so a hundred gnomes
> cost three coat materials rather than a hundred.

- Objects with colour-only materials need no UVs — but they will if the project ever atlases.

## Known limits

- **Props are not wired for GLB *yet*.** The prop system is procedural instanced geometry today,
  and sideloading pure `.glb` props is planned — so the format and save location above are the
  target for prop models too. Until that loading path exists, a modelled prop needs code, not just
  a file drop.
- **No git-LFS, no asset pipeline.** `.glb` is binary, so every re-export stores a full new blob in
  history rather than a diff. Fine for a handful of models; heavy iteration on one mesh will grow
  the repo. Prefer iterating outside the repo and committing at milestones.

## Asset roles

(Moved from CLAUDE.md, 2026-12-17.)

Assets come in five roles, stated in the ticket under its title: **POI models** (ASSET-09..21)
anchor a zone; **lawn furniture** (ASSET-01..08) is scattered *with* a POI so it inherits that
POI's provenance (on bare ground it reads as litter, not habitation); **camp gear** (ASSET-23..26)
renders at the player's campsite under items.md's visible-kit rule, sharing one anchor convention
and fitting the 6 m camp pad; **cargo** (ASSET-27..30) is visible load, real mass, never a scoring
axis; **road furniture** (ASSET-22, ASSET-31) repeats along the network, placed from road geometry.
**An asset ticket closes when the `.glb` ships** (owner, 2026-08-24). Getting it into the world is
a separate, consolidated ticket *per role* — FEAT-71 POI-satellite placement (lawn furniture AND
yard clutter: one zone solver, different pools) · FEAT-66 camp gear slots · FEAT-72 road furniture
· FEAT-74 POI pools — so the tracker shows the one system that is actually missing rather than a
row of finished models held open behind it.
Do not re-open an asset ticket because nothing places its model, and do not re-tag an asset into
an existing pool to make it appear.
Most of `.planning/story-mode/items.md` is **2D art, not models** — only camp gear, bed/dragged
cargo, and the beacon (a shader) have a world presence.
