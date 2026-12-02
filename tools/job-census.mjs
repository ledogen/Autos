// INFRA-22: JOB CENSUS — what a player is OFFERED, not what they take. Pure node (no browser, no Vite).
//   node tools/job-census.mjs [--n=20] [--days=5] [--seeds=3,9,...] [--json=out.json]
// Builds the real region-1 roster (src/poi.js POI_ROSTER, same ids/tags as test/offer-census.mjs), makes an
// OfferBoard per seed, steps it through D game days from the hour a run opens, and counts every DISTINCT offer
// that is ever live (offer id = poi + slot + k). Nothing is ever taken, so every slot keeps cycling on its own
// expiry. Default seeds are random and PRINTED: pass them back with --seeds= to repeat a run.
// Not modelled: where the player is, what they take, par/deadlines, reach (a destination wish counts 1/n at
// each of the n POIs that fit; no roads), the planner's re-roll of duplicate siblings (planDistinct), run state
// (money, rank, tutorial, tow/sleep), the requisition lines (camp only).
import { writeFileSync } from 'node:fs'
import { OfferBoard, REWARD_LIST } from '../src/offer-board.js'
import { POI_ROSTER } from '../src/poi.js'
import { SOURCES, THINGS, NOT_A_DESTINATION, REWARD_CATS } from '../data/offers.js'

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d
const N = +arg('n', 20), DAYS = +arg('days', 5), T0 = 6, STEP = 0.25
const seeds = arg('seeds') ? arg('seeds').split(',').map(Number) : Array.from({ length: N }, () => 1 + Math.floor(Math.random() * 1e6))
const jsonOut = arg('json')

let n = 0
const pois = POI_ROSTER.flatMap(r => Array.from({ length: r.count }, () => {
    n += 2
    return { id: `poi:${n - 1}|${n}`, type: r.type, tags: [r.type, ...(r.tags ?? [])] }
}))
const typeOf = new Map(pois.map(q => [q.id, q.type]))
const perWorld = {}
for (const q of pois) perWorld[q.type] = (perWorld[q.type] ?? 0) + 1
const types = Object.keys(perWorld)

// dims: name -> key -> { total, perSeed: number[] }
const dims = {}
// Two views. DISTINCT counts each offer once (a 2 h takeout offer cycles ~12x a day, so the food vendor
// dominates). LIVE weights each offer by the time it sits on the board (what a player arriving at a random
// moment finds). Dimension names for the live view start with 'live '.
let live = false
const add = (dim, key, si, w = 1) => {
    if (live) dim = 'live ' + dim
    const d = (dims[dim] ??= {})
    const e = (d[key] ??= { total: 0, perSeed: new Array(seeds.length).fill(0) })
    e.total += w; e.perSeed[si] += w
}
const totalPerSeed = new Array(seeds.length).fill(0), liveTotal = new Array(seeds.length).fill(0)
const thingFamily = new Map(THINGS.map(t => [t.id, t.family]))

seeds.forEach((seed, si) => {
    const b = new OfferBoard({ seed, pois, nowH: T0 })
    const seen = new Set()
    const count = (o, id, wt) => {
        const sp = b.spec(o), gt = typeOf.get(id)
        const thing = sp.thingId + (sp.shape === 'fetch' ? ' (fetch)' : '')
        if (live) liveTotal[si] += wt; else totalPerSeed[si]++
        add('family', sp.family, si, wt)
        add('thing', thing, si, wt)
        add('giver', gt, si, wt)
        add('family x giver', `${sp.family} @ ${gt}`, si, wt)
        add('thing x giver', `${thing} @ ${gt}`, si, wt)
        add('reward item', sp.bonus?.rewardId ?? '(no bonus)', si, wt)
        if (sp.family === 'papers') return add('destination', '(paper route)', si, wt)
        const w = b.destWish(o, pois, new Set())
        if (w.kind !== 'poi' || !w.pois.length) return add('destination', w.kind === 'poi' ? '(wished POI, none fit)' : '(roadside)', si, wt)
        const each = Math.min(1, (w.stops ?? 1) / w.pois.length)
        for (const q of w.pois) add('destination', q.type, si, each * wt)
    }
    for (let t = T0; t <= T0 + DAYS * 24; t += STEP) {
        for (const id of b.sources()) for (const o of b.offers(id, t)) {
            live = true; count(o, id, STEP); live = false
            if (!seen.has(o.id)) { seen.add(o.id); count(o, id, 1) }
        }
    }
})

const T = totalPerSeed.reduce((a, b) => a + b, 0)
const mean = a => a.reduce((x, y) => x + y, 0) / a.length
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))) }
const rows = (dim) => Object.entries(dims[dim] ?? {}).map(([key, e]) => {
    const tot = dim.startsWith('live ') ? liveTotal : totalPerSeed
    const sh = e.perSeed.map((c, i) => c / tot[i] * 100)
    return { key, total: +e.total.toFixed(1), perWorld: +(e.total / seeds.length).toFixed(2), share: e.total / tot.reduce((a, b) => a + b, 0) * 100,
             min: Math.min(...sh), max: Math.max(...sh), sd: sd(sh), absent: e.perSeed.filter(c => c === 0).length }
}).sort((a, b) => b.share - a.share)
const f = (x, w = 6, d = 2) => x.toFixed(d).padStart(w)
const print = (dim) => {
    console.log(`\n== by ${dim}  (share of all offers; per-seed min..max, sd; worlds where it never appears)`)
    for (const r of rows(dim)) console.log(`  ${r.key.padEnd(46)} ${f(r.share)} %  ${f(r.perWorld, 6, 1)}/world  ${f(r.min, 5)}..${f(r.max, 5)}  sd ${f(r.sd, 4)}  absent ${r.absent}/${seeds.length}`)
}

console.log(`job census: ${seeds.length} seeds [${seeds.join(',')}], ${DAYS} days from hour ${T0}, step ${STEP} h, ${(T / seeds.length).toFixed(1)} distinct offers per world; "live" tables weigh by hours on the board (per-world column = offer-hours)`)
for (const d of ['family', 'giver', 'family x giver', 'thing', 'destination', 'reward item']) { print(d); print('live ' + d) }
console.log('\n(thing x giver rows are in the JSON; the 40 commonest, time on the board, follow)')
for (const r of rows('live thing x giver').slice(0, 40)) console.log(`  ${r.key.padEnd(46)} ${f(r.share)} %`)

// POI types
console.log('\n== per POI type: count per world, share of offers posted, destination weight per world, never-post / never-receive')
const gv = Object.fromEntries(rows('live giver').map(r => [r.key, r]))
const dst = Object.fromEntries(rows('live destination').map(r => [r.key, r]))
const poiRows = types.map(t => ({
    type: t, perWorld: perWorld[t], canPost: !!SOURCES[t], postShare: gv[t]?.share ?? 0, postsPerWorld: gv[t]?.perWorld ?? 0,
    endsPerWorld: dst[t]?.perWorld ?? 0, destOK: !NOT_A_DESTINATION.has(t),
}))
for (const r of poiRows) console.log(`  ${r.type.padEnd(18)} x${r.perWorld}  posts ${r.canPost ? f(r.postShare, 5, 1) + ' % (' + f(r.postsPerWorld, 5, 1) + '/world)' : '  never (no SOURCES row)       '}  receives ${r.destOK ? f(r.endsPerWorld, 5, 1) + '/world' : 'never (NOT_A_DESTINATION)'}`)
const dead = poiRows.filter(r => !(r.canPost && r.postShare > 0) && !(r.destOK && r.endsPerWorld > 0))
console.log(`  dead ends (post nothing AND receive nothing): ${dead.map(r => r.type).join(', ') || 'none'}`)

// WHY, from the tables alone. A giver picks a FAMILY evenly, then a thing evenly inside it (offer-board.js
// _rollSpec), so a thing's chance at a giver = 1 / (families that giver has) / (things it has in that family).
// A thing nobody in the roster can post, or whose `to` tags match no roster POI, can never appear.
const tagsInRoster = new Set(pois.flatMap(q => q.tags))
const chances = THINGS.map(t => {
    const posters = types.filter(ty => SOURCES[ty] && (t.pools.includes(ty) || t.fetchBy?.includes(ty)) && SOURCES[ty].families.includes(t.family))
    const at = posters.map(ty => {
        const own = THINGS.filter(x => SOURCES[ty].families.includes(x.family) && (x.pools.includes(ty) || x.fetchBy?.includes(ty)))
        const fams = new Set(own.map(x => x.family)).size
        return { giver: ty, p: 1 / fams / own.filter(x => x.family === t.family).length }
    })
    const noDest = t.to && !t.to.includes('roadside') && !t.to.some(x => tagsInRoster.has(x))
    return { id: t.id, family: t.family, posters: at, canNeverAppear: !at.length || noDest,
             why: !at.length ? 'no roster giver can post it (pools/fetchBy/families)' : noDest ? `destination tags ${t.to.join('/')} match no roster POI` : '' }
})
console.log('\n== the rule behind each thing: its chance WITHIN each giver that can post it (1 / families / things in family)')
for (const c of chances.sort((a, b) => Math.max(0, ...a.posters.map(x => x.p)) - Math.max(0, ...b.posters.map(x => x.p))))
    console.log(`  ${c.id.padEnd(18)} ${c.family.padEnd(10)} ${c.canNeverAppear ? 'CAN NEVER APPEAR: ' + c.why : c.posters.map(x => `${x.giver} ${(x.p * 100).toFixed(1)}%`).join(', ')}`)
const never = chances.filter(c => c.canNeverAppear)
const seenThing = new Set(Object.keys(dims.thing).map(k => k.replace(' (fetch)', '')))
const unseen = THINGS.filter(t => !seenThing.has(t.id)).map(t => t.id)
console.log(`  things that can never appear by the tables: ${never.map(c => c.id).join(', ') || 'none'}; never rolled in this sample: ${unseen.join(', ') || 'none'}`)
const unseenRewards = REWARD_LIST.filter(w => !dims['reward item'][w.id]).map(w => w.id)
const givers = (w) => Object.entries(REWARD_CATS).filter(([ty, c]) => perWorld[ty] && [...(c.cats ?? []), ...(c.rare ?? [])].includes(w.cat)).map(([ty, c]) => `${ty}${c.rare?.includes(w.cat) ? '(rare pull)' : ''}`)
console.log('\n== reward items: which givers can hand each out (an item no roster giver lists can never appear)')
const rewardRows = REWARD_LIST.map(w => ({ id: w.id, cat: w.cat, gates: w.gates, minDay: w.minDay ?? 0, givers: givers(w), seen: !!dims['reward item'][w.id],
    share: (rows('reward item').find(r => r.key === w.id)?.share ?? 0) }))
for (const r of rewardRows.filter(r => !r.givers.length || r.share < 0.5)) console.log(`  ${r.id.padEnd(18)} ${String(r.cat).padEnd(12)} gates ${String(r.gates).padEnd(8)} ${r.minDay ? 'minDay ' + r.minDay + ' ' : ''}share ${f(r.share, 5)} %  givers: ${r.givers.join(', ') || 'NONE (can never appear)'}`)

if (jsonOut) {
    const out = { seeds, days: DAYS, offersPerWorld: T / seeds.length, rosterCounts: perWorld }
    for (const d of Object.keys(dims)) out[d] = rows(d)
    out.poiTypes = poiRows; out.deadEnds = dead.map(r => r.type); out.thingChances = chances; out.rewards = rewardRows
    writeFileSync(jsonOut, JSON.stringify(out, null, 1))
    console.log(`\nwrote ${jsonOut}`)
}
