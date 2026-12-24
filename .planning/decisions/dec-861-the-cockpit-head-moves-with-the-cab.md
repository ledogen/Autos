---
id: DEC-861
status: standing
decided: 2026-12-24
area: ui
governs: FEAT-425, src/head-cam.js, src/camera.js, cockpit camera, cockpit view, head motion, first person
supersedes:
---

# DEC-861: The cockpit view's head has inertia and drifts with the g

**Ruling.** Owner, tracker inbox note 1v0b, 2026-12-24: "Let's add a little bit of inertia to the cockpit camera so your head
doesn't jerk around as much and it gives you a better sense of speed. While you're in there add a tiny little drift in head
position for g-force so you get a tiny little translation if you go around a corner and it gets a little further the longer
you're going. Then it takes a brief second for your head to drift back Review your own effect and make sure what you settle on
feels natural as far as the levels".

The agent's numbers (DEC-810): the head is a critically damped mass at 2.8 Hz (3.2 cm of lean per held g), a neck that gives
another 2.5 cm per g on a 3 s time constant and lets go on 0.6 s, and a view that follows the cab's pitch and roll 90 ms behind.
Soft limits: 6 cm sideways, 3.5 cm up, 5 cm forward, 2 cm back, 3.4 degrees. Cockpit only; the hood and chase views do not move.

**Why.** The owner's words. The head is modelled as a real mass moved only by the cab's measured acceleration.

**Replaces.** Nothing: the cockpit eye was bolted to the cab.

**Source.** Owner, inbox note 1v0b on FEAT-425.
