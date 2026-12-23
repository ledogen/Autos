// test/boss-deck-smooth.mjs — FEAT-326 gate: a boss slide site's deck is as smooth as the road next to it.
// Owner's drive 2026-11-28 (seed 563656175): "The road is really wobbly right where the first rock slide appears."
// The site's straight had been the raw ground less the dig sample by sample (its grade swinging up to 13 % between
// neighboring 4 m samples), and the routed piece met it with a grade break (21 % against −4 %) that the junction blend
// bent 1.3 m down into the deck. Now the deck is siteDeck's straight line and each piece meets it on its grade.
// The story region of the owner's seed as story mode builds it, then buildBossWorld. Per site, on the surface the struts
// ride (analyticHeight, center line and both wheel tracks 0.74 m out, every 0.5 m), the grade over a 2 m chord against
// the next 2 m chord: its rms over the site's straight (bar 4 m at each join) must be at most MARGIN × the median rms of
// the boss road's own routed pieces beside it (30..150 m out from each site's ends).
// main (before the fix): sites 1.5–3.4 % against ~1.0 % beside them (1.5–3.4×); fixed: 0.5–1.4 % (≤ 1.4×).
// Run: node test/boss-deck-smooth.mjs [--seed=563656175]
const { hitWorld } = await import('./lib/rockslide-hit.mjs')
const { buildBossWorld } = await import('../src/boss-slide.js')
const { runAt } = await import('../src/rockslide.js')
const { parseWorldSeed } = await import('../src/seed.js')
const { spawnDecision } = await import('./lib/spawn-decision.mjs')
const { validateArea, discArea } = await import('../src/world-validate.js')
const { REGION_MARGIN } = await import('../src/mission.js')
const { REGION_RADIUS_M, REGION_WARM_RADIUS_M } = await import('../src/story.js')

const MARGIN = 1.5
const SEED = parseWorldSeed(process.argv.find(a => a.startsWith('--seed='))?.split('=')[1] ?? '563656175')
const C = spawnDecision(SEED, (await import('../data/ranger.js')).RANGER_PARAMS)
const { w, heightAt } = await hitWorld(SEED, { center: { x: C.x, z: C.z }, radius: REGION_WARM_RADIUS_M })
const rep = validateArea(w.road, C, discArea(REGION_RADIUS_M, REGION_MARGIN), w.P)
w.pois.build(C, REGION_RADIUS_M, rep.mainNodes)
const isWet = (x, z) => { const h = w.water.streamChannelAt(x, z); return !!(h?.inChannel || h?.inBank) || w.water.isRoadNoGo(x, z) }
const bw = buildBossWorld({ road: w.road, pois: w.pois, center: C, R: REGION_RADIUS_M, nodes: rep.mainNodes, rawH: (x, z) => w.terr.rawHeightWorld(x, z), heightAt, isWet })

let fail = 0
const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); if (!c) fail = 1 }
// rms [%] of the 2 m chord grade's change, center and both wheel tracks, along run `e` from s0 to s1
const T = 0.74, DS = 0.5
function roughness (e, s0, s1) {
  const tracks = [[], [], []]
  for (let s = s0; s <= s1; s += DS) {
    const q = runAt(e.points, e.polyCum, s)
    for (const [i, o] of [0, T, -T].entries()) tracks[i].push(heightAt(q.x - q.tz * o, q.z + q.tx * o))
  }
  let ss = 0, n = 0
  for (const h of tracks) for (let i = 4; i + 4 < h.length; i++) { const d = 100 * ((h[i + 4] - h[i]) - (h[i] - h[i - 4])) / 2; ss += d * d; n++ }
  return Math.sqrt(ss / n)
}

console.log(`§ boss sites on ${SEED}: the deck's grade change over 2 m against the routed road beside it`)
ok(bw?.boss?.sites?.length === 5, `the boss road routes with five sites (${bw?.boss?.sites?.length ?? 0})`)
const ents = bw.boss.entries, side = []
for (const st of bw.boss.sites) {
  const k = ents.indexOf(st.e)
  for (const e of [ents[k - 1], ents[k + 1]]) if (e && e.polyCum.at(-1) > 300) side.push(roughness(e, 30, 150), roughness(e, e.polyCum.at(-1) - 150, e.polyCum.at(-1) - 30))
}
side.sort((a, b) => a - b)
const ref = side[Math.floor(side.length / 2)]
console.log(`  beside the sites: median ${ref.toFixed(2)} % over ${side.length} windows`)
for (const [i, st] of bw.boss.sites.entries()) {
  const r = roughness(st.e, 4, st.e.polyCum.at(-1) - 4), q = runAt(st.e.points, st.e.polyCum, st.s)
  ok(r <= MARGIN * ref, `site ${i} (${q.x.toFixed(0)}, ${q.z.toFixed(0)}): ${r.toFixed(2)} % (${(r / ref).toFixed(2)}×, at most ${MARGIN}×)`)
}
process.exit(fail)
