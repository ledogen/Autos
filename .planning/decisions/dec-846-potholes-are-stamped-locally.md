---
id: DEC-846
status: standing
decided: 2026-12-23
area: roads
governs: FEAT-106, FEAT-423, src/road.js, src/road-surface.js, src/road-quality.js, potholes, road mesh, DEC-838
supersedes:
---

# DEC-846: Potholes are stamped in locally; the road mesh is not refined everywhere

**Ruling.** Owner, chat 2026-12-23, asked whether to double the road mesh's density everywhere (1 m rows) so that fine bumps show: "I don't know if road mesh density increase globally is the right call. I understand that potholes would require a higher density. But I was expecting that to just be stamped in locally. So essentially, depending on the road condition, potholes are applied after the road is built. Their frequency determined by the condition level of that particular stretch of road. If possible, I think it would be smarter to locally refine the road mesh. And essentially stamp them in at discrete locations. This also gives us control over whether it's a slurry coat that chipped off type of pothole or a soft spot under the asphalt that sunk in kind of pothole, i.e. white and shallow or small and deeper. Push back if you feel like this is not the right approach. I'm a little concerned that the two meter, sorry I'm a little concerned that the one meter global refinement would hurt performance."

So: no global refinement of the road mesh. Potholes are placed after the road is built, at discrete spots, their frequency set by that stretch's condition, and the mesh is refined only around each one. Two kinds: wide and shallow (the top coat chipped off) and small and deeper (a soft spot that sank). ("white" in the quote is speech-to-text for "wide".) The orchestrator agreed and did not push back.

**Why.** The owner's words above: cost, and control over the kind of pothole.

**Replaces.** The orchestrator's recommendation of 1 m rows everywhere (`wip/audit/rs0-road-surfaces.md`, slice 5).

**Source.** Owner, chat 2026-12-23.
