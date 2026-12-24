// src/people-rig.js — FEAT-427: a little life for the people. No skeleton and no animation files: a figure's .glb is one mesh
// built of separate closed solids (assets/models/src/people.py), so it is cut ONCE, at load, into rigid parts that turn about
// their joints (legs · chest · head · two upper arms · two forearms with their hands), and the frame only turns those parts.
//
//   cutFigure(geo, roles)   the parts of one merged figure, as a Group to clone (src/model-service.js), hidden by default
//   new Puppet(inst, name)  one person's motion over a spawned clone: pose() / wave() / lookAt(), then update(t, dt)
//   idleAt(phase, t, out)   the idle, a pure function of the person and the time
//
// Model frame (data/people.js): forward −Z, +X the figure's right, metres. Only main.js drives puppets, near the camera and in
// view; a person farther off is the uncut mesh, one draw call. The gestures are data/people.js GESTURES.

import * as THREE from 'three'
import { GESTURES } from '../data/people.js'

const BLEND_S = 0.3        // s — from one pose to the next
const RAISE_S = 0.45       // s — an arm up for a wave, and down again
export const WAVE_S = 2.2  // s — one wave, the arm's way up and down included
const HAIL_S = 7           // s — somebody hailing the truck waves this often
const SWAY = 0.022         // rad — the weight shift: the whole figure over one foot, the chest a little back the other way
const HEAD_MAX = 0.75      // rad — how far a head turns off the chest

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)

// ── The cut ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The closed solids of a triangle soup: [{ tris: [first vertex…], pts: Map key → Vector3, near: Map key → Set, role, lo, hi }]. */
function solidsOf (pos, roles) {
  const n = pos.count, id = new Int32Array(n), pts = [], seen = new Map()
  for (let i = 0; i < n; i++) {
    const k = ((Math.round(pos.getX(i) * 1e4) + 2e4) * 4e4 + Math.round(pos.getY(i) * 1e4) + 2e4) * 4e4 + Math.round(pos.getZ(i) * 1e4) + 2e4   // to 0.1 mm, within 2 m
    let p = seen.get(k)
    if (p === undefined) { seen.set(k, p = pts.length); pts.push(V().fromBufferAttribute(pos, i)) }
    id[i] = p
  }
  const up = pts.map((_, i) => i), root = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a }
  for (let i = 0; i < n; i += 3) { up[root(id[i + 1])] = root(id[i]); up[root(id[i + 2])] = root(id[i]) }
  const by = new Map()
  for (let i = 0; i < n; i += 3) {
    const r = root(id[i])
    if (!by.has(r)) by.set(r, { tris: [], ids: new Set(), role: roles(i), box: new THREE.Box3() })
    const s = by.get(r)
    s.tris.push(i)
    for (let k = 0; k < 3; k++) { s.ids.add(id[i + k]); s.box.expandByPoint(pts[id[i + k]]) }
  }
  return { id, pts, solids: [...by.values()].map(s => ({ ...s, mid: s.box.getCenter(V()) })) }
}

const mean = (ids, pts) => [...ids].reduce((a, i) => a.add(pts[i]), V()).divideScalar(ids.size ?? ids.length)

/** The rings of a limb (4 rings of 6), from the end farthest from `from`: [Set of point ids] × 4. */
function ringsOf (solid, { id, pts }, from) {
  const ids = [...solid.ids], far = ids.reduce((a, b) => pts[b].distanceTo(from) > pts[a].distanceTo(from) ? b : a)
  const rings = [new Set(ids.sort((a, b) => pts[a].distanceTo(pts[far]) - pts[b].distanceTo(pts[far])).slice(0, 6))]
  const done = new Set(rings[0])
  while (done.size < solid.ids.size) {
    const next = new Set(), last = rings.at(-1)
    for (const t of solid.tris) {
      const tri = [id[t], id[t + 1], id[t + 2]]
      if (tri.some(p => last.has(p))) for (const p of tri) if (!done.has(p)) next.add(p)
    }
    if (!next.size) break
    for (const p of next) done.add(p)
    rings.push(next)
  }
  return rings
}

/** The triangles `tris` of `geo`, about `origin`; `ball`: { r, at } adds the lump that fills an elbow however it bends. */
function part (geo, tris, origin, ball = null) {
  const extra = ball && new THREE.IcosahedronGeometry(ball.r, 0), m = extra?.attributes.position.count ?? 0, n = tris.length * 3 + m, out = new THREE.BufferGeometry()
  for (const name of ['position', 'normal', 'color']) {
    const src = geo.attributes[name], a = new Float32Array(n * 3)
    tris.forEach((t, k) => { for (let i = 0; i < 9; i++) a[k * 9 + i] = src.array[t * 3 + i] })
    for (let i = 0, o = tris.length * 9; i < m * 3; i++) a[o + i] = name === 'color' ? src.array[ball.tri * 3 + i % 3] : extra.attributes[name].array[i] + (name === 'position' ? ball.at.getComponent(i % 3) : 0)
    out.setAttribute(name, new THREE.BufferAttribute(a, 3))
  }
  extra?.dispose()
  return out.translate(-origin.x, -origin.y, -origin.z)
}

/**
 * Cut one merged figure (non-indexed position / normal / color). `role(i)` is the material name of the triangle at vertex i.
 * Returns a Group 'rig', or null for a figure whose solids are not the generator's. Its parts are named; `userData.joints`
 * holds what the poses need, as plain arrays (a clone copies it).
 */
export function cutFigure (geo, role, material) {
  const S = solidsOf(geo.attributes.position, role), { solids, pts } = S, w = (s) => s.box.max.x - s.box.min.x
  const middle = solids.filter(s => s.ids.size >= 60 && s.box.min.x * s.box.max.x < 0)
  const skull = middle.filter(s => /Skin$/.test(s.role)).sort((a, b) => b.mid.y - a.mid.y)[0]
  const neck = solids.find(s => s.ids.size === 12 && s.tris.length === 12 && /Skin$/.test(s.role))
  if (!skull || !neck) return null
  const chest = middle.filter(s => s !== skull && !/Hair|Hat|Skirt/.test(s.role) && s.mid.y < skull.box.min.y).sort((a, b) => b.mid.y - a.mid.y)[0]
  const sleeves = solids.filter(s => s.ids.size === 24 && s.tris.length === 44 && s.box.min.y > 0.05 && !/Hair/.test(s.role)).sort((a, b) => b.mid.x - a.mid.x)
  if (!chest || sleeves.length !== 2) return null

  const of = new Map([[skull, 'head'], [neck, 'chest'], [chest, 'chest']])
  const arms = sleeves.map((sleeve, k) => {
    const near = V(k ? chest.box.min.x : chest.box.max.x, chest.box.max.y, chest.mid.z)   // the shoulder, roughly
    const bare = solids.filter(s => s.ids.size === 24 && s.tris.length === 36 && /Skin$/.test(s.role)).find(s => s.box.intersectsBox(sleeve.box) && Math.sign(s.mid.x) === (k ? -1 : 1))
    const up = ringsOf(sleeve, S, near), low = bare ? ringsOf(bare, S, near) : up, e = bare ? 2 : 1
    const shoulder = mean(up[2], pts), elbow = mean(low[e], pts), wrist = mean(low[0], pts)
    const fore = new Set(low.slice(0, e + 1).flatMap(r => [...r])), isFore = (t) => [0, 1, 2].every(i => fore.has(S.id[t + i]))
    of.set(sleeve, 'arm'); if (bare) of.set(bare, 'arm')
    const limb = [...(bare?.tris ?? []), ...sleeve.tris]
    const r = Math.min(...[...low[e]].map(p => pts[p].distanceTo(elbow)))
    return { shoulder, elbow, wrist, upper: limb.filter(t => !isFore(t)), fore: limb.filter(isFore), ball: { r, at: elbow, tri: (bare ?? sleeve).tris[0] } }
  })
  // Each hand (a mitten and a thumb) goes with the nearer wrist.
  const isHand = (s) => /Skin$/.test(s.role) && ((s.ids.size === 16 && s.tris.length === 28) || (s.ids.size === 8 && s.tris.length === 12))
  for (const s of solids) {
    if (of.has(s) || !isHand(s)) continue
    const d = arms.map(a => s.mid.distanceTo(a.wrist)), k = d[0] < d[1] ? 0 : 1
    if (d[k] < 0.2) { of.set(s, 'arm'); arms[k].fore.push(...s.tris) }
  }
  const chin = skull.box.min.y
  for (const s of solids) {
    if (of.has(s)) continue
    const legs = s.mid.y < chest.box.min.y || (/Pants|Shoes|Skirt/.test(s.role) && s.ids.size < 40 && s.mid.y < chest.mid.y && s.mid.y < chin - 0.35)
      || (s.ids.size === 30 && s.tris.length === 56) || (s.ids.size === 18 && s.tris.length <= 32 && w(s) > 0.09)
    of.set(s, s.mid.y > chin || (/Hair|Ribbon/.test(s.role) && s.mid.y > chin - 0.2) ? 'head' : legs ? 'legs' : 'chest')
  }
  const trisOf = (name) => solids.filter(s => of.get(s) === name).flatMap(s => s.tris)

  const hip = V(chest.mid.x, chest.box.min.y + 0.03, (chest.box.min.z + chest.box.max.z) / 2), pivot = V(neck.mid.x, chin, neck.mid.z)
  const rig = new THREE.Group()
  rig.name = 'rig'
  const add = (name, parent, tris, at, from, ball) => {
    const g = new THREE.Group(), m = new THREE.Mesh(part(geo, tris, at, ball), material)
    g.name = name; g.position.copy(at).sub(from); g.add(m); parent.add(g)
    return g
  }
  add('legs', rig, trisOf('legs'), V(), V())
  const c = add('chest', rig, trisOf('chest'), hip, V())
  add('head', c, trisOf('head'), pivot, hip)
  arms.forEach((a, k) => add(`fore${k}`, add(`arm${k}`, c, a.upper, a.shoulder, hip, a.ball), a.fore, a.elbow, a.shoulder))
  const front = chest.tris.reduce((z, t) => Math.min(z, ...[0, 1, 2].map(i => pts[S.id[t + i]]).filter(p => p.y > hip.y + 0.2 && p.y < hip.y + 0.4).map(p => p.z)), hip.z)
  rig.userData.joints = {
    arms: arms.map(a => [a.shoulder, a.elbow, a.wrist].map(p => p.toArray())), front, eye: chin + 0.12,
    // Of the middle of the feet: a seated person's hips are at the ground or a chair, so they shift no weight.
    seated: hip.y < 0.7,
  }
  return rig
}

// ── The motion ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A person's own place in every cycle, 0..1, from their name. */
export function phaseOf (name) {
  let h = 2166136261
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32
}

/** The idle of the person at `phase` at time `t` (s): breath and weight shift −1..1, head yaw and nod in rad. Pure. */
export function idleAt (phase, t, out = {}) {
  const c = (period, k) => Math.sin(2 * Math.PI * (t / period + phase * k))
  const s = c(9 + 3 * phase, 5)
  out.breath = c(3.6 + 0.8 * phase, 1)
  out.shift = s * (1.5 - 0.5 * s * s)   // stands on one foot, then goes over to the other
  out.yaw = 0.18 * c(13 + 4 * phase, 3) + 0.10 * c(7.3, 7)
  out.nod = 0.025 * c(5.7, 11)
  return out
}

/** The middle joint of a limb from the origin to `c` (pulled in if out of reach), bent toward `pole`: people.py `ik`. */
function elbowTo (c, l1, l2, pole) {
  const L = Math.min(c.length(), (l1 + l2) * 0.998), d = c.clone().normalize(), k = (l1 * l1 - l2 * l2 + L * L) / (2 * L)
  const side = pole.clone().addScaledVector(d, -pole.dot(d)).normalize()
  return { elbow: d.clone().multiplyScalar(k).addScaledVector(side, Math.sqrt(Math.max(0, l1 * l1 - k * k))), wrist: d.multiplyScalar(L) }
}

/** Every gesture as part turns for one figure: { name: [upper, fore, upper, fore] }, right arm first; a null arm keeps its own. */
function gestureTurns (joints) {
  const out = {}
  for (const [name, g] of Object.entries(GESTURES)) {
    out[name] = ['right', 'left'].flatMap((side, k) => {
      const spec = g[side]
      if (!spec) return [new THREE.Quaternion(), new THREE.Quaternion()]
      const [s, e, w] = joints.arms[k].map(p => V(...p)), m = k ? -1 : 1, up0 = e.clone().sub(s), low0 = w.clone().sub(e)
      const at = V(spec.at[0] * m, spec.at[1], spec.at[2])
      if (spec.chest) at.z += joints.front - s.z   // measured off this figure's own front
      const { elbow, wrist } = elbowTo(at, up0.length(), low0.length(), V(spec.pole[0] * m, spec.pole[1], spec.pole[2]))
      const upper = new THREE.Quaternion().setFromUnitVectors(up0.normalize(), elbow.clone().normalize())
      const want = wrist.sub(elbow).normalize().applyQuaternion(upper.clone().invert())
      const fore = new THREE.Quaternion().setFromUnitVectors(low0.normalize(), want)
      if (spec.twist) fore.multiply(new THREE.Quaternion().setFromAxisAngle(low0, spec.twist * m))   // the palm, about the forearm
      return [upper, fore]
    })
  }
  return out
}
const _turns = new WeakMap()   // a figure's geometry (its clones share it) → gestureTurns

const ease = (k) => k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k)
const PARTS = ['arm0', 'fore0', 'arm1', 'fore1']
const _q = new THREE.Quaternion(), _idle = {}, FRONT = V(0, 0, 1)

export class Puppet {
  /** `inst`: a spawned figure (src/model-service.js) once its model is in; `name` seeds its phase. `template`: the shared rig's joints. */
  constructor (inst, name) {
    this.root = inst
    this.rig = inst.getObjectByName('rig') ?? null
    this.whole = inst.getObjectByName('whole') ?? null
    this.phase = phaseOf(name)
    if (!this.rig) return
    const j = this.joints = this.rig.userData.joints, key = this.rig.children[0].children[0].geometry   // one geometry per model, shared by its clones
    if (!_turns.has(key)) _turns.set(key, gestureTurns(j))
    this.turns = _turns.get(key)
    this.chest = this.rig.getObjectByName('chest'); this.head = this.rig.getObjectByName('head')
    this.skin = this.chest.children[0]   // the chest's own mesh: the breath swells it, not the head and arms on it
    this.limbs = PARTS.map(n => this.rig.getObjectByName(n))
    this.now = PARTS.map(() => new THREE.Quaternion())    // the pose without the idle on top
    this.from = PARTS.map(() => new THREE.Quaternion())
    this.gesture = this.base = 'neutral'
    this.k = 1; this.blend = BLEND_S
    this.waveT = -1; this.hailing = false
    this.look = 0; this.lookTo = null   // rad off the front, or null: look about
  }

  /** Near and in view: the cut figure moves. Else the whole mesh stands in for it, still. */
  show (near) { if (this.rig && this.rig.visible !== near) { this.rig.visible = near; this.whole.visible = !near } }

  /** The pose under any wave: a data/people.js GESTURES name, or null for the one the model stands in. */
  pose (name) { this.base = name && this.turns?.[name] ? name : 'neutral' }

  /** Wave once (a wave already going on is let finish). */
  wave () { if (this.waveT < 0) this.waveT = 0 }

  /** Mid-wave or mid-blend: whoever stops updating them now leaves an arm in the air. */
  get busy () { return this.waveT >= 0 || this.k < 1 }

  /** Come into view already waving: a person who hails is the arm-up model from far off. */
  armUp () {
    for (let n = 0; n < 4; n++) this.from[n].copy(this.now[n].copy(this.turns.wave[n]))
    this.gesture = 'wave'; this.k = 1; this.waveT = RAISE_S
  }

  /** Head toward a point off the figure's front by `yaw` rad (+ = its left), or null to look about. Out of a head's reach it does not try. */
  lookAt (yaw) { this.lookTo = yaw === null || Math.abs(yaw) > 1.9 ? null : THREE.MathUtils.clamp(yaw, -HEAD_MAX, HEAD_MAX) }

  /** One frame: `t` s on any steady clock, `dt` s since the last. Turns what exists; allocates nothing. */
  update (t, dt) {
    if (!this.rig) return
    const i = idleAt(this.phase, t, _idle), seated = this.joints.seated
    if (this.waveT < 0 && this.hailing && (t + this.phase * HAIL_S) % HAIL_S < 0.5) this.waveT = 0
    const waving = this.waveT >= 0 && this.waveT < WAVE_S - RAISE_S, want = waving ? 'wave' : this.base
    if (want !== this.gesture) {
      this.blend = want === 'wave' || this.gesture === 'wave' ? RAISE_S : BLEND_S
      this.gesture = want; this.k = 0
      for (let n = 0; n < 4; n++) this.from[n].copy(this.now[n])
    }
    this.k = Math.min(1, this.k + dt / this.blend)
    const to = this.turns[this.gesture], e = ease(this.k)
    for (let n = 0; n < 4; n++) this.limbs[n].quaternion.copy(this.now[n].slerpQuaternions(this.from[n], to[n], e))
    if (this.waveT >= 0) {   // the hand goes side to side about the elbow, full only while the arm is up
      const up = ease(Math.min(this.waveT, WAVE_S - this.waveT) / RAISE_S)
      this.limbs[1].quaternion.premultiply(_q.setFromAxisAngle(this.swing ??= V(0, 0, 1).applyQuaternion(this.turns.wave[0].clone().invert()), 0.4 * up * Math.sin(this.waveT * 11)))
      if ((this.waveT += dt) >= WAVE_S) this.waveT = -1
    }
    // The idle, laid on top, so nothing adds up over a long run.
    const sway = seated ? 0 : SWAY * i.shift
    this.rig.rotation.z = sway
    this.chest.rotation.set(0.006 * i.breath, 0, -1.5 * sway)
    this.skin.scale.set(1 + 0.006 * i.breath, 1, 1 + 0.03 * i.breath)
    for (let n = 0; n < 4; n += 2) this.limbs[n].quaternion.premultiply(_q.setFromAxisAngle(FRONT, (n ? -1 : 1) * 0.012 * (1 + i.breath)))
    const aim = this.lookTo ?? i.yaw
    this.look += (aim - this.look) * (1 - Math.exp(-dt / 0.25))
    this.head.rotation.set(i.nod, this.look, 0.5 * sway)
  }
}
