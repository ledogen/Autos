// One seed's story region, built the way main.js builds it (spawnDecision → validateArea → PoiSystem.build
// over mainNodes, region-pieces.mjs's build), with its POI PAD HEADROOM: per roster slot, placed on its own
// pad kind / fell back to a lay-by / not placed; per pad kind, usable pads (the pool minus BUG-128's off-wall
// pads), needed (the roster's counts) and LEFT once the roster took its picks and every pad clashing with one.
// Shared by test/poi-pad-census.mjs (the census) and test/poi-headroom.mjs (the gate). Routes a full region:
// ~35 s of CPU a seed.
import * as THREE from 'three'
import { RoadSystem } from '../../src/road.js'
import { RANGER_PARAMS as P } from '../../data/ranger.js'
import { PROP_MODELS } from '../../data/prop-models.js'
import { parseWorldSeed } from '../../src/seed.js'
import { WaterSystem } from '../../src/water.js'
import { PoiSystem, POI_ROSTER, POI_PARAMS } from '../../src/poi.js'
import { validateArea, discArea } from '../../src/world-validate.js'
import { REGION_MARGIN } from '../../src/mission.js'
import { REGION_RADIUS_M, REGION_WARM_RADIUS_M } from '../../src/story.js'
import { buildBossWorld } from '../../src/boss-slide.js'
import { makeTerrainHeadless } from './terrain-headless.mjs'
import { spawnDecision } from './spawn-decision.mjs'
import { wirePondNoGo } from './pond-no-go.mjs'

const PP = { ...POI_PARAMS, ...P }
const kindOf = (slot) => (slot.model && PROP_MODELS[slot.model]?.pad) || 'std'
const multi = new Set(POI_ROSTER.filter((a, i) => POI_ROSTER.findIndex((b) => b.type === a.type) !== i).map((a) => a.type))
const label = (slot) => multi.has(slot.type) ? `${slot.type}/${slot.model ?? slot.modelPool}` : slot.type

// INFRA-19: the pinned seeds the story-region gates (poi-headroom, poi-driveway, camp-reach) share. The first two are the
// census's thinnest pad margins (farm 3 left, lay-by 15 left), the third camp-reach's drawn seed. Test seed 6 is not one.
export const STORY_SEEDS = ['2468999461', '2669965563', '4194356868']

// test/story-region-gates.mjs calls shareRegions(): after it, every gate gets the SAME region per seed, built once.
// Off by default: a gate run alone builds its own regions as before.
let _shared = null
export function shareRegions () { _shared ??= new Map() }

// The road half: spawn, warm stream, validateArea (what camp-reach reads). Shared when shareRegions() was called.
// The ONE copy of the story-region road build (QUAL-40 TEST-02): gates call this instead of re-typing it, so none
// forgets wirePondNoGo (BUG-111). `radius` overrides the warm radius (never shared).
export function buildRoadRegion (s, { radius } = {}) {
    const share = !radius
    if (share && _shared?.has(s)) return _shared.get(s)
    const seed = parseWorldSeed(s)
    const sp = spawnDecision(seed, P)
    const C = { x: sp.x, z: sp.z }
    const road = new RoadSystem(seed, P)
    wirePondNoGo(road, seed, P)
    road.setRadius(radius ?? REGION_WARM_RADIUS_M)
    road.update(new THREE.Vector3(C.x, 0, C.z))
    const rep = validateArea(road, C, discArea(REGION_RADIUS_M, REGION_MARGIN), P)
    const out = { seed, C, road, rep }
    if (share) _shared?.set(s, out)
    return out
}

// The POI half builds on the road half; its result is memoized too (the POI build does not touch the network).
const _poi = new Map()
export function buildStoryRegion (s) {
    if (_shared && _poi.has(s)) return _poi.get(s)
    const { seed, C, road, rep } = buildRoadRegion(s)
    const terrain = makeTerrainHeadless(seed, P, road)
    const water = new WaterSystem(seed, P, (x, z) => terrain.rawHeightWorld(x, z))
    const poi = new PoiSystem({ getRoad: () => road, getWater: () => water, getTerrain: () => terrain,
                                getSeed: () => seed, getParams: () => P })
    // BUG-128's off-wall set is local to build(): catch it on its way into the roster (an instance
    // property shadowing the method, so nothing outside this one system sees the wrap).
    let offWall = null
    const assign = poi._assignRoster
    poi._assignRoster = function (...a) { offWall = a[5]; return assign.apply(this, a) }
    const out = poi.build(C, REGION_RADIUS_M, rep.mainNodes)
    const r = { seed: s, C, road, rep, poi, out, ...padHeadroom(poi, out, offWall) }
    if (_shared) _poi.set(s, r)
    return r
}

/** The boss world on a built region (main.js _bossRoads: the trim, the open exit, the camp leg, the boss road). It changes the
 *  region's roads for good, so never on a shared one. */
export function addBossWorld ({ C, road, poi }) {
    const water = poi._d.getWater(), terr = poi._d.getTerrain()
    return buildBossWorld({ road, pois: poi, center: C, R: REGION_RADIUS_M, rawH: (x, z) => terr.rawHeightWorld(x, z), heightAt: (x, z) => terr.analyticHeight(x, z),
        isWet: (x, z) => { const h = water.streamChannelAt(x, z); return !!(h?.inChannel || h?.inBank) || !!water.isRoadNoGo(x, z) } })
}

function padHeadroom (poi, out, offWall) {
    // Attribute each placed POI to its slot: by type, and for a type with two slots by the model it wears
    // (the farm's barn slot wears barn or its fallback barnBroadside).
    const slots = POI_ROSTER.map((slot) => ({ slot: label(slot), kind: kindOf(slot), count: slot.count, own: 0, fallback: 0,
                                              model: slot.model, fallbackModel: slot.fallbackModel, type: slot.type }))
    for (const q of out) {
        if (q.type === 'expeditionCamp') continue
        const cand = slots.filter((r) => r.type === q.type)
        const r = cand.length === 1 ? cand[0] : cand.find((r) => r.model === q.modelKey || r.fallbackModel === q.modelKey)
        if ((q.padKind ?? 'std') === r.kind) r.own++; else r.fallback++
    }
    const usable = poi.pool().filter((q) => !offWall?.has(q))
    const kinds = {}
    for (const k of new Set(slots.map((r) => r.kind))) {
        const mine = usable.filter((q) => (q.padKind ?? 'std') === k)
        kinds[k] = {
            usable: mine.length,
            needed: slots.filter((r) => r.kind === k).reduce((n, r) => n + r.count, 0),
            left: mine.filter((q) => !out.includes(q) && !out.some((o) => o.edge === q.edge && Math.abs(o.s - q.s) < PP.poiPadSpacing)).length,
        }
    }
    return {
        slots: slots.map(({ slot, kind, count, own, fallback }) => ({ slot, kind, count, own, fallback, missing: count - own - fallback })),
        kinds,
    }
}
