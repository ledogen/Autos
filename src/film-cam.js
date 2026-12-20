/**
 * FEAT-399 (DEC-724): the filming rigs, a dev tool behind the debug panel (backtick -> Filming). Filming mode hides the
 * HUD, takes the camera from the game and runs one of four rigs: chase (offsets), tripod (tracks the truck), orbit, fly
 * (the freecam, now with the pad). Slow-mo / pause scale the accumulator's input in main.js (timeScale); physics stays
 * fixed-step. Record saves a 1080p60 WebM from the canvas. The maths lives in src/film-rigs.js (gated).
 * Pad while filming: sticks fly and look (fly rig), A records, B exits; the rest of the pad is silent.
 * FEAT-391 replay (pose recording, design 1): "Record take" stores the drawn truck's pose every frame (body, wheels, steer,
 * struts, brake/reverse lamps); playing it HOLDS the sim (main.js _heldPause) and re-poses the visuals from the take, so the
 * same drive can be filmed again and again from any rig. Placed cameras are tripods along the route; "Shoot every camera"
 * plays the take once per camera and records each. Not in a take (v1): dust/smoke/spray, debris, knocked props, engine
 * sound. A take downloads / loads as JSON ({v, seed, frames, cams}); test/film-take-cdp.mjs re-films one headless.
 */
import * as THREE from 'three'
import { placeFreecam, exitFreecam } from './camera.js'
import { pad } from './gamepad.js'
import { dampTo, dampAngle, aimAngles, orbitPoint, chaseGoal, flyStep, TAKE_F, takeFrame, takeDuration, sampleTake } from './film-rigs.js'

const REC = { w: 1920, h: 1080, fps: 60, bps: 40e6 }
const MIMES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
const DEAD = 0.12
const dz = v => Math.abs(v) < DEAD ? 0 : v
const _p = new THREE.Vector3(), _cp = new THREE.Vector3(), _e = new THREE.Euler()

export function createFilmCam ({ camera, canvas, setRecordSize, seed = () => '' }) {
  const f = {
    on: false, rig: 'chase', fov: 60, weight: 0.15, scale: 1, paused: false, flySpeed: 20,
    chase: { dist: 7, height: 2.5, side: 0 }, orbit: { radius: 9, height: 2.5, degPerS: 20 },
    tripod: { x: 0, y: 0, z: 0, set: false, yaw: 0, pitch: 0 },
    recording: false, status: 'idle', lastBytes: 0, lastBlob: null,
    // FEAT-391: the take, the placed cameras and the replay playhead
    frames: [], takeSeed: '', takeRec: false, replayOn: false, loop: true, playT: 0, cams: [], camIndex: -1, takeStatus: 'no take',
  }
  const fly = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0 }
  let _fresh = true, _orbitAng = 0, _hudWas = false, _aWas = false, _bWas = false, _rec = null

  const _sync = () => { pad.filming = !f.on ? null : f.rig === 'fly' ? 'fly' : 'drive' }
  function _seedFly () {
    _e.setFromQuaternion(camera.quaternion, 'YXZ')
    Object.assign(fly, { x: camera.position.x, y: camera.position.y, z: camera.position.z, yaw: _e.y, pitch: _e.x, vx: 0, vy: 0, vz: 0 })
    placeFreecam(fly.x, fly.y, fly.z, fly.yaw, fly.pitch)
  }
  /** Tripod: freeze the camera where it is now (fly there first). */
  f.placeTripod = () => { Object.assign(f.tripod, { x: camera.position.x, y: camera.position.y, z: camera.position.z, set: true }); _fresh = true }
  f.setRig = r => {
    if (f.rig === 'fly' && r !== 'fly') exitFreecam()
    f.rig = r; _fresh = true
    if (r === 'fly' && f.on) _seedFly()
    if (r === 'tripod' && !f.tripod.set) f.placeTripod()
    _sync()
  }
  f.setOn = v => {
    if (v === f.on) return
    f.on = v
    if (!v) f.setReplay(false)
    if (v) { _hudWas = document.body.classList.contains('ui-hidden'); document.body.classList.add('ui-hidden', 'filming'); f.setRig(f.rig) }
    else {
      if (f.recording) f.toggleRecord()
      if (f.rig === 'fly') exitFreecam()
      document.body.classList.remove('filming'); if (!_hudWas) document.body.classList.remove('ui-hidden')
      camera.fov = 60; camera.updateProjectionMatrix()
    }
    _sync()
  }
  /** The accumulator's input scale (main.js): 1 outside filming, 0 paused. */
  f.timeScale = () => f.on ? (f.paused ? 0 : f.scale) : 1

  /** Start / stop recording; stop resolves the saved Blob (also kept in f.lastBlob and downloaded). */
  f.toggleRecord = () => {
    if (!f.recording) {
      const mimeType = MIMES.find(m => MediaRecorder.isTypeSupported(m))
      setRecordSize(true)
      const chunks = []
      const rec = new MediaRecorder(canvas.captureStream(REC.fps), { mimeType, videoBitsPerSecond: REC.bps })
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      _rec = new Promise(res => { rec.onstop = () => {
        setRecordSize(false)
        const blob = new Blob(chunks, { type: mimeType }); f.lastBlob = blob; f.lastBytes = blob.size; f.status = `saved ${(blob.size / 1e6).toFixed(1)} MB`
        _save(blob, `autos-film-${f.camIndex >= 0 && f.rig === 'tripod' ? `cam${f.camIndex + 1}-` : ''}${Date.now()}.webm`); res(blob)
      } })
      rec.start(1000); f._rec = rec; f.recording = true; f.status = `recording ${REC.w}x${REC.h}@${REC.fps}`
      return null
    }
    f.recording = false; f._rec.stop(); return _rec
  }

  // ── FEAT-391: takes ──
  const _say = () => { f.takeStatus = `take ${takeDuration(f.frames).toFixed(1)} s, ${f.cams.length} camera${f.cams.length === 1 ? '' : 's'}` +
    (f.camIndex >= 0 ? `, viewing ${f.camIndex + 1}` : '') + (f.takeSeed && f.takeSeed !== String(seed()) ? ` (WORLD IS NOT THE TAKE'S SEED ${f.takeSeed})` : '') }
  let _t0 = 0, _lastT = -Infinity, _onEnd = null
  const _ghost = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), velocity: new THREE.Vector3(),
    wheelPhase: [0, 0, 0, 0], wheelSteerAngles: [0, 0, 0, 0], strutComp: [0, 0, 0, 0], brake: 0 }
  const SWAP = ['wheelPhase', 'wheelSteerAngles', 'strutComp', 'brake', 'velocity'], _live = {}
  let _swapped = false
  /** Record take start / stop. Recording keeps the placed cameras; a new take replaces the old one. */
  f.toggleTake = () => {
    if (f.takeRec) { f.takeRec = false; _say(); return }
    f.setReplay(false); f.frames = []; f.takeSeed = String(seed()); _t0 = NaN; _lastT = -Infinity; f.takeRec = true; f.takeStatus = 'recording take'
  }
  /** Replay mode on / off: on holds the sim and poses the truck from the take (filming mode comes on with it). */
  f.setReplay = v => {
    v = !!v && f.frames.length >= TAKE_F * 2
    if (v && f.takeRec) f.toggleTake()
    f.replayOn = v
    if (v) f.setOn(true)
    else if (_onEnd) { const r = _onEnd; _onEnd = null; r() }   // a shoot in progress ends with the replay
  }
  f.restart = () => { f.playT = 0; f.setReplay(true) }
  Object.defineProperty(f, 'scrub', { get: () => f.playT / (takeDuration(f.frames) || 1), set: v => { f.playT = v * takeDuration(f.frames) } })
  /** main.js, once a frame before the meshes sync: advance the playhead, swap the take's wheel / lamp fields into vs. */
  f.playFrame = (dt, vs) => {
    if (!f.replayOn) return null
    const d = takeDuration(f.frames)
    f.playT += dt * (f.paused ? 0 : f.scale)
    if (f.playT >= d) {
      if (_onEnd) { f.playT = d; const r = _onEnd; _onEnd = null; r() } else f.playT = f.loop ? f.playT % d : d
    }
    sampleTake(f.frames, f.playT, _ghost)
    for (const k of SWAP) { _live[k] = vs[k]; vs[k] = _ghost[k] }
    _swapped = true
    return _ghost
  }
  /** main.js, before it restores the physics pose: hand vs its own fields back. */
  f.swapOut = vs => { if (_swapped) { for (const k of SWAP) vs[k] = _live[k]; _swapped = false } }

  /** Placed cameras: a tripod where the camera is now, at the current FOV. */
  f.addCam = () => { f.cams.push({ x: camera.position.x, y: camera.position.y, z: camera.position.z, fov: camera.fov }); f.camIndex = f.cams.length - 1; _say() }
  /** Look through placed camera i (tripod rig, its FOV). */
  f.useCam = i => {
    const c = f.cams[i]; if (!c) return
    f.camIndex = i; f.setOn(true); Object.assign(f.tripod, { x: c.x, y: c.y, z: c.z, set: true }); f.fov = c.fov; f.setRig('tripod'); _fresh = true; _say()
  }
  f.nextCam = () => f.useCam(f.cams.length ? (f.camIndex + 1) % f.cams.length : -1)
  f.deleteCam = () => { if (f.camIndex < 0) return; f.cams.splice(f.camIndex, 1); f.camIndex = Math.min(f.camIndex, f.cams.length - 1); _say() }
  /** Play the take once from the start through camera i, recording it; resolves the WebM Blob. */
  f.shoot = async i => {
    f.useCam(i); f.paused = false; f.playT = 0; f.setReplay(true)
    if (!f.replayOn) return null
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))   // the first posed frame is drawn before the recorder starts
    f.toggleRecord()
    await new Promise(r => { _onEnd = r })
    return f.recording ? f.toggleRecord() : null   // filming mode turned off mid-shoot already stopped (and saved) it
  }
  /** Every placed camera in turn: one WebM each (downloaded). Stopping the replay stops the run. */
  f.shootAll = async () => { for (let i = 0; i < f.cams.length; i++) if (!(await f.shoot(i)) || !f.replayOn) break }

  const _save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000) }
  f.takeJSON = () => ({ v: 1, seed: f.takeSeed, frames: f.frames, cams: f.cams })
  f.downloadTake = () => _save(new Blob([JSON.stringify(f.takeJSON())], { type: 'application/json' }), `autos-take-${Date.now()}.json`)
  /** Load a take object ({v, seed, frames, cams}); false if it is not one. */
  f.loadTake = o => {
    if (!o || !Array.isArray(o.frames) || o.frames.length % TAKE_F || !o.frames.length) { f.takeStatus = 'not a take file'; return false }
    f.setReplay(false); if (f.takeRec) f.takeRec = false
    f.frames = o.frames; f.takeSeed = String(o.seed ?? ''); f.cams = Array.isArray(o.cams) ? o.cams : []; f.camIndex = -1; f.playT = 0; _say()
    return true
  }
  f.uploadTake = () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json'
    inp.onchange = async () => { try { f.loadTake(JSON.parse(await inp.files[0].text())) } catch { f.takeStatus = 'not a take file' } }
    inp.click()
  }

  /** Once a frame, after updateCamera and while the truck is at its render pose; t = the drawn pose's sim time. */
  f.update = (vs, dt, drawnT = 0) => {
    if (f.takeRec && !f.replayOn && drawnT > _lastT) {   // a held sim draws the same pose again: no new frame
      if (Number.isNaN(_t0)) _t0 = drawnT
      f.frames.push(...takeFrame(vs, drawnT - _t0)); _lastT = drawnT
      if (f.frames.length % (TAKE_F * 30) === 0) f.takeStatus = `recording take ${(drawnT - _t0).toFixed(1)} s`
    }
    if (!f.on) return
    const gp = navigator.getGamepads().find(g => g && g.mapping === 'standard')
    const a = !!gp?.buttons[0]?.pressed, b = !!gp?.buttons[1]?.pressed
    if (a && !_aWas) f.toggleRecord()
    const exit = b && !_bWas
    _aWas = a; _bWas = b
    if (exit) { f.setOn(false); return }
    if (camera.fov !== f.fov) { camera.fov = f.fov; camera.updateProjectionMatrix() }
    const t = { x: vs.position.x, y: vs.position.y + 1, z: vs.position.z }
    if (f.rig === 'fly') {
      const ax = i => dz(gp?.axes[i] ?? 0)
      flyStep(fly, { fwd: -ax(1), right: ax(0), up: (gp?.buttons[7]?.value ?? 0) - (gp?.buttons[6]?.value ?? 0), yawRate: -ax(2) * 1.5, pitchRate: -ax(3) * 1.2 }, f.flySpeed, f.weight, dt)
      placeFreecam(fly.x, fly.y, fly.z, fly.yaw, fly.pitch)
      camera.position.set(fly.x, fly.y, fly.z); camera.quaternion.setFromEuler(_e.set(fly.pitch, fly.yaw, 0, 'YXZ'))
    } else if (f.rig === 'tripod') {
      const g = aimAngles(f.tripod, t)
      if (_fresh) { f.tripod.yaw = g.yaw; f.tripod.pitch = g.pitch; _fresh = false }
      f.tripod.yaw = dampAngle(f.tripod.yaw, g.yaw, f.weight, dt); f.tripod.pitch = dampTo(f.tripod.pitch, g.pitch, f.weight, dt)
      camera.position.set(f.tripod.x, f.tripod.y, f.tripod.z); camera.quaternion.setFromEuler(_e.set(f.tripod.pitch, f.tripod.yaw, 0, 'YXZ'))
    } else if (f.rig === 'orbit') {
      _orbitAng += f.orbit.degPerS * Math.PI / 180 * dt
      const o = orbitPoint(t, f.orbit.radius, f.orbit.height, _orbitAng)
      camera.position.set(o.x, o.y, o.z); camera.lookAt(t.x, t.y, t.z)
    } else {   // chase
      _p.set(0, 0, -1).applyQuaternion(vs.quaternion)
      const g = chaseGoal(t, _p.x, _p.z, f.chase)
      if (_fresh) { _cp.copy(camera.position); _fresh = false }
      _cp.set(dampTo(_cp.x, g.x, f.weight, dt), dampTo(_cp.y, g.y, f.weight, dt), dampTo(_cp.z, g.z, f.weight, dt))
      camera.position.copy(_cp); camera.lookAt(t.x, t.y, t.z)
    }
  }
  return f
}
