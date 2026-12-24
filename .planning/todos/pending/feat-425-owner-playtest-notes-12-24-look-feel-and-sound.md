---
id: FEAT-425
type: feature
status: open
severity: major
opened: 2026-12-24
source: owner, tracker inbox 2026-12-24, 4 notes from his own play session on the Windows PC
relates: FEAT-400, PERF-60, BUG-341
---
lane: unplaced

# FEAT-425: the owner's playtest notes of 12-24: look, feel and sound

## Next steps
One lane builds every row on `loop/playtest-fixes`; built and green closes it (DEC-810).

## Summary
Notes the owner wrote while playing the tutorial and free roam on 12-24. Each row is his words, then what is built.

## Description
- **pl57**: "When you're driving into a tunnel, the dithering effect that takes place at the edge of the draw distance should be filled in dark so that you don't see the bright sky behind the center of the dark tunnel."
- **1v0b**: "Let's add a little bit of inertia to the cockpit camera so your head doesn't jerk around as much and it gives you a better sense of speed. While you're in there add a tiny little drift in head position for g-force so you get a tiny little translation if you go around a corner and it gets a little further the longer you're going. Then it takes a brief second for your head to drift back Review your own effect and make sure what you settle on feels natural as far as the levels"
- **h2n4**: "The tires are still a little too vocal. They shouldn't make noise until higher slip velocities."
- **7zcz**: "I feel like we're missing the split side window on the truck. Basically I'm saying the b-pillar is way too huge. Was there not a second window behind the current side windows? Like a narrow vertical strip split window thing?"
- **14w6**: "I think the throttle assist is a little too proactive. We should allow a little bit more slip."
- **5974**: "Let me just see what gear I'm in even if the truck is off. It's annoying to restart the truck when you're in fifth gear or something because you can't even know what to shift to unless you're holding the clutch when you start it, so it actually starts so you can see the gear you're in."
- **0w7n**: "The dashboard glows too much in the dark. I think only essentially the white and red parts of the gauges as well as the needles should glow in the dark. And of course the warning lights."
- **9ltp**: "Maybe we want to raise the friction on gravel roads a little bit. They shouldn't feel more slippery than dirt. It feels almost like ice out there, especially if you have really worn out old tires."
- **v9yy**: "Can we radius the shoulder of the gravel roads so it blends into the shoulder better? I don't like how it has raised square edges like the asphalt road. Also, I think we need to work on that texture a little bit for the gravel roads. Reusing something similar to the bump mapped gravel like driveway or fill cut texture would probably look better than what we have now. I don't mind the tire ruts though"
- **9hfp**: "We should probably take into account the bumpiness of old asphalt roads for par times for fragile missions especially if you have no springs the bumpiness of an old asphalt road the waviness could definitely start damaging your cargo if you're traveling quickly enough i think we should soften fragile delivery times accordingly"
- **yil8**: "I'm not a fan of how your camera orbits differently when you're lining up a throw for Larry's delivery mission. It didn't always used to be this way. In fact, I feel like the camera is just different for Larry's mission in general. Even if you're not actively throwing."

## Tracker
- [ ] Tunnel: the dithered fade at the draw distance fills dark inside a bore, so no bright sky shows down the tunnel (pl57)
- [x] Cockpit camera: a little inertia, and a small head drift under g that grows through a long corner and settles back in about a second (1v0b)
- [x] Tire noise starts at a higher slip velocity (h2n4)
- [ ] The truck's side glass: check the model against the reference board for the rear quarter window; the B-pillar reads too wide (7zcz)
- [x] Throttle assist allows a little more slip before it steps in (14w6)
- [x] The gear shows with the truck switched off (5974)
- [ ] In the dark only the gauges' white and red markings, the needles and the warning lights glow; the rest of the dashboard does not (0w7n)
- [ ] Gravel roads grip a little more: never more slippery than dirt, and not like ice on worn tires (9ltp)
- [ ] Gravel roads get a rounded shoulder that blends into the verge (no raised square edge like asphalt) and a better surface texture, like the bump-mapped driveway or cut-and-fill gravel; the tire ruts stay (v9yy)
- [ ] Fragile par times soften on old, wavy asphalt, since a truck with tired springs cannot carry fragile cargo over it quickly (9hfp)
- [x] The chase camera no longer rides up over the roof for a throw: the 12-23 aim lift is taken back out (yil8)

## Log
- 2026-12-24: minted from the inbox; the notes sat unread for up to 40 minutes because the ping watcher was not re-armed.
- 2026-12-24: built and merged on `loop/playtest-fixes` (lane N2): tire sound (DEC-860), cockpit head (DEC-861, judged from numbers only), gear readout (DEC-862), throttle assist 0.35 to 0.42 slip (DEC-863); the throw camera's aim lift taken back out (f26a65356). Held for a browser look: tunnel fill, dashboard glow (DEC-864). Side glass: the owner deleted the door line himself on 09-29 ("just get rid of the door seam entirely"); a recessed groove is built for him to see, not merged. Gravel grip, shoulder, texture and fragile par: lane GV.
