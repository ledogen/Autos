/**
 * FEAT-399 (DEC-724): the filming rigs, a dev tool behind the debug panel (backtick -> Filming). Filming mode hides the
 * HUD, takes the camera from the game and runs one of four rigs: chase (offsets), tripod (tracks the truck), orbit, fly
 * (the freecam, now with the pad). Slow-mo / pause scale the accumulator's input in main.js (timeScale); physics stays
 * fixed-step. Record saves a 1080p60 WebM from the canvas. The maths lives in src/film-rigs.js (gated).
 * Pad while filming: sticks fly and look (fly rig), A records, B exits; the rest of the pad is silent.
 */
import * as THREE from 'three'
import { placeFreecam, exitFreecam } from './camera.js'
import { pad } from './gamepad.js'
import { dampTo, dampAngle, aimAngles, orbitPoint, chaseGoal, flyStep } from './film-rigs.js'

const REC = { w: 1920, h: 1080, fps: 60, bps: 40e6 }
const MIMES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
const DEAD = 0.12
const dz = v => Math.abs(v) < DEAD ? 0 : v
const _p = new THREE.Vector3(), _cp = new THREE.Vector3(), _e = new THREE.Euler()

export function createFilmCam ({ camera, canvas, setRecordSize }) {
  const f = {
    on: false, rig: 'chase', fov: 60, weight: 0.15, scale: 1, paused: false, flySpeed: 20,
    chase: { dist: 7, height: 2.5, side: 0 }, orbit: { radius: 9, height: 2.5, degPerS: 20 },
    tripod: { x: 0, y: 0, z: 0, set: false, yaw: 0, pitch: 0 },
    recording: false, status: 'idle', lastBytes: 0, lastBlob: null,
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
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `autos-film-${Date.now()}.webm`; a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 10000); res(blob)
      } })
      rec.start(1000); f._rec = rec; f.recording = true; f.status = `recording ${REC.w}x${REC.h}@${REC.fps}`
      return null
    }
    f.recording = false; f._rec.stop(); return _rec
  }

  /** Once a frame, after updateCamera and while the truck is at its render pose. */
  f.update = (vs, dt) => {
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
