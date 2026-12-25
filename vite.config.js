// vite.config.js — AUTOS build (PERF-04 / PERF-20.5).
//
// Replaces the retired CDN importmap: `npm run dev` serves src/main.js on :8000 (dev port kept so
// test/screenshot.mjs + test/profile.mjs `--port` default and `?prof=1&seed=` query strings keep
// working); `npm run build` bundles to dist/ for the GitHub Actions Pages deploy.
//
// three + simplex-noise resolve from node_modules (byte-identical to the old importmap pin).
// All three Workers are real module workers, spawned as
// `new Worker(new URL('./<entry>.js', import.meta.url), {type:'module'})`, which Vite detects and
// bundles as their own chunks in dev and build: the terrain worker (src/terrain-worker.js), the
// network worker (src/road-network-worker.js) and its nested route pool (src/road-route-worker.js).
import { defineConfig } from 'vite'
import { copyFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

// Runtime assets fetched by URL (NOT ES imports), so the bundler never sees them — they must be
// copied into dist verbatim at their existing paths so the runtime fetch/loader URLs keep resolving:
//   assets/models/CREDITS.md          ← license attribution shipped beside the models
//   assets/models/*.glb               ← ENUMERATED, not listed (see below)
// The Vite dev server already serves project-root files, so these 200 in dev with no plugin; this
// plugin only fixes the BUILD (vite build ships imports + publicDir, and these are neither). We do
// NOT move them under public/ — that would change the fetch URLs and break the pure-node gates that
// read data/*.js directly.
//
// BUG: the .glb list used to be hand-maintained here and silently drifted — every model added after
// FEAT-60 (test-rock, test-barrel, the drums, winnebago, tent, broken-car, barrel-plastic) was
// missing from it, so those loads 404'd in the DEPLOYED build only and rendered as model-service.js's
// pink-cube fallback. Dev never caught it (the dev server serves the whole project root). The
// directory is now the manifest: dropping a .glb in assets/models/ is all "adding a vehicle is
// data-only" (CLAUDE.md) ever claimed it should take. test/dist-assets.mjs gates it.
const RUNTIME_ASSETS = [
  'assets/models/CREDITS.md',
]

// INFRA-03: the Box3D determinism harness, shipped so it can be run on a machine that has no repo
// and no node — open <pages-url>/test/box3d-determinism.html and read the hash off the page. The
// machine-vs-machine axis is the one FEAT-48 Phase 0 left untested, and the BROWSER hash is the
// one that matters: the game runs Box3D in a browser, and node-vs-browser is already proven
// identical (test/box3d-determinism.expected). Paths are repo-relative on purpose — the page
// imports './box3d-determinism.mjs', which imports '../vendor/box3d/dist/box3d.mjs', which fetches
// box3d.wasm from its own directory. Mirroring the tree keeps all three resolving with no edits.
// A standalone page, unlinked from the game: delete these four lines to unship it.
const DIAGNOSTIC_ASSETS = [
  'test/box3d-determinism.html',
  'test/box3d-determinism.mjs',
  'vendor/box3d/dist/box3d.mjs',
  'vendor/box3d/dist/box3d.wasm',
  // FEAT-125: gamepad input dashboard — open <pages-url>/test/pad-test.html on any machine with a pad.
  'test/pad-test.html',
]

function copyRuntimeAssets () {
  let root = process.cwd(), out = 'dist'
  return {
    name: 'autos-copy-runtime-assets',
    configResolved (cfg) { root = cfg.root; out = cfg.build.outDir },   // the outDir asked for: `--outDir x` used to get the code in x and these files in dist
    closeBundle () {
      const outDir = resolve(root, out)
      const glbs = readdirSync(resolve(root, 'assets/models'))
        .filter((f) => f.endsWith('.glb'))
        .map((f) => `assets/models/${f}`)
      // FEAT-122: inventory thumbnails, fetched by URL from inventory-screen.js — same rule.
      const thumbs = readdirSync(resolve(root, 'assets/items'))
        .filter((f) => f.endsWith('.png'))
        .map((f) => `assets/items/${f}`)
      // DEC-832: the speakers' portraits, fetched by URL (src/portraits.js) — same rule.
      const faces = readdirSync(resolve(root, 'assets/portraits')).map((f) => `assets/portraits/${f}`)
      // FEAT-120: the baked engine loops + manifest + muffler IR, fetched by URL from engine-audio.js.
      // FEAT-344: every recorded-take folder ships too; only assets/audio/src/ (raw takes, references, tools) never does.
      const audioDirs = readdirSync(resolve(root, 'assets/audio'), { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'src')
      const engineAudio = audioDirs.flatMap((d) => readdirSync(resolve(root, 'assets/audio', d.name)).map((f) => `assets/audio/${d.name}/${f}`))
      for (const rel of [...RUNTIME_ASSETS, ...DIAGNOSTIC_ASSETS, ...glbs, ...thumbs, ...faces, ...engineAudio]) {
        const dest = resolve(outDir, rel)
        mkdirSync(dirname(dest), { recursive: true })
        copyFileSync(resolve(root, rel), dest)
      }
    },
  }
}

const LOCAL_HOSTS = (() => {   // INFRA-23 (DEC-754)
  if (process.env.VITE_ALLOWED_HOSTS) return process.env.VITE_ALLOWED_HOSTS.split(',').filter(Boolean)
  try { return JSON.parse(readFileSync(new URL('./.planning/local.json', import.meta.url), 'utf8')).allowedHosts ?? [] } catch { return [] }
})()

export default defineConfig({
  define: { __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC') },   // src/version.js (MAIN-05)
  base: './',                       // GitHub Pages subpath-safe (relative asset URLs)
  // allowedHosts: Vite refuses a Host header it does not know. The extra machines allowed come from VITE_ALLOWED_HOSTS=a,b
  // or `allowedHosts` in the git-ignored .planning/local.json (INFRA-23: host names never enter the public repo).
  server: { port: 8000, allowedHosts: LOCAL_HOSTS },  // keep harness --port default + query-string passthrough
  // The dependency pre-bundle cache lives in THIS checkout, not node_modules/.vite. Every lane worktree's
  // node_modules is a symlink to main's, so the default put all of them on one cache: a server in another
  // worktree (a different root, so a different config hash) re-bundled it under the running ones, which
  // then served three.js from two bundle runs at once — two copies of three, two material-id counters,
  // and a tire that drew in the amber lens's colour because both had id 35 (owner, 2026-11-02).
  cacheDir: '.vite',
  // es2022 so the top-level `await` in src/main.js's boot sequence survives the build (default es2020
  // rejects TLA). TLA needs Chrome 89+/Safari 15+/Firefox 89+ — well inside the WebGL2 baseline the
  // sim already requires.
  build: { outDir: 'dist', target: 'es2022' },
  plugins: [copyRuntimeAssets()],
})
