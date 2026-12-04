// data/audio.js — tunable numbers for sounds that follow the drive (owner-ear values, [DEFAULT] until listened to).

// BUG-304: the reverse gear whine. gain = REV_LEVEL x peak x smoothstep(|axle torque| / torqueRefNm) x smoothstep(|speed| / speedRefMps).
// Zero at rest and with no torque; engine braking loads the gears too, so the torque is read by magnitude.
export const REVERSE_WHINE = {
  peak: 0.25,          // [-] share of the old peak (1.0): 0.25 = -12 dB (owner: "way too loud")
  torqueRefNm: 600,    // [N m] rear-axle torque at which the torque term reaches 1 (wheel torque, both rears summed)
  speedRefMps: 6,      // [m/s] speed at which the speed term reaches 1 (about 13 mph)
}

// FEAT-360: birds against speed. Factor 1 up to fadeStartMph, linear to 0 at fadeEndMph; fade-in is held holdS real
// seconds after the speed last dropped below fadeEndMph.
export const BIRDS_FADE = {
  fadeStartMph: 10,
  fadeEndMph: 20,
  holdS: 5,
}

// BUG-305: gain of the recorded pump-motor bed (spin-up, loop, wind-down) while the pump interface is open. Was 0.6; -6 dB = 0.3.
export const PUMP_MOTOR_LEVEL = 0.3
