---
id: DEC-583
status: standing
decided: 2026-12-01
area: ui
governs: FEAT-337, FEAT-353, FEAT-436, src/camera.js, src/camera-boom.js, src/head-cam.js, src/settings.js, chase camera, cockpit camera, cockpit view, reverse flip, orbit, re-centre, recenter, camera
supersedes: DEC-575
---

# DEC-583: Redesign the orbit camera simply: always facing the truck, lag kept, re-centre time and speed, reverse flip as a checkbox

**Ruling.** The owner, on card `feat337-orbit-sliders`, 2026-12-01, choice "Something is wrong":

"Orbit strength doesn't really feel like it does anything. regarding #3: I like the re-center time control. I just wish the strength slider was how quickly the camera reorients itself pointing straight. Also I don't know what's up with the center of rotation bug but I pretty much just want 1. the camera to always be facing the truck. 2. I do like that it lags behind further when you're driving quickly though. I'd like to keep that too. It might be time to just redesign the camera orbit system as simply as possible but meet those constraints. then keep the camera recernter time control but increase max to 5s to the right of which it changes to infinity (no recenter) and fix the recenter strength control to be the speed at which the view rotates to meet the heading when the timer goes off.
then add a checkbox for camera flip when reversing functionality. Don't forget about the terrain collision checks.
Winning trucks are properly saved"

**Amended 2026-12-24** (owner, playing in the cockpit view on a gamepad): "When you're reversing cockpit camera, the camera should
flip around and look backwards. Right now it snaps back forwards even if you're reversing, which makes it really hard to look where
you're going." So the checkbox covers the cockpit view as well as the chase: one setting, one rule for when it starts (faster than
1.8 m/s backward) and ends (0.5 m/s forward). The agent's numbers (DEC-810): the head turns 158 degrees over the right shoulder
and leans 20 cm to the middle of the cab, 95 % of the way in 0.75 s; a look steered by stick or mouse is kept, and when let go
returns to the back while reversing. The hood view does not turn.

**Why.** The blend slider of DEC-575 had no felt effect, and the fast swing-back exposed an orbit centre that trails the truck. The owner wants two plain controls (how long to wait, how fast to turn) on a camera that always looks at the truck.

**Replaces.** DEC-575's "orbit re-centre strength" as a blend between the old swing and FEAT-337's ease. Its re-centre time slider stays, with a new range.

**Source.** Owner's note of 2026-12-24 (FEAT-436). Owed card `feat337-orbit-sliders`, answered 2026-12-01. The last sentence closes the winning-truck check on FEAT-205.
