---
id: DEC-575
status: superseded
decided: 2026-12-01
area: ui
governs: FEAT-337, FEAT-205, src/main.js, follow camera, orbit re-centre, settings, winning truck
supersedes:
---
# DEC-575: Orbit re-centre gets time and strength sliders; winning trucks are numbered

**Ruling.** The owner, on card `landed-1129-look`: "When you look backwards while moving forwards and then release the right stick, the center of orbit lags behind the truck. I think this issue was always present but less significant because the view would not snap back as quickly. That being said, just put an orbit re-center time slider in settings. And then an orbit re-center strength slider and set it to the old timer and strength. The slider should extend to what you built here and the player should be able to blend anywhere between them.put checking the new camera behavior on its own card." And on the winning truck row: "Works great, I'm not sure if this is how it works already but it should just save each subsequent truck as winning truck 1, 2, 3, 4, and so on. We can add in functionality to let people rename their winning trucks later." And: "Everything else is good to merge. I drove a firewood mission, it went totally fine."

**Why.** The 0.25 s snap-back of FEAT-337 exposes an orbit centre that lags the truck. The owner prefers the old feel as the default with the new one reachable.

**Replaces.** FEAT-337's fixed 0.25 s ease-back as the default: the default returns to the old time and strength.

**Source.** Owner, owed card `landed-1129-look`, 2026-12-01.
