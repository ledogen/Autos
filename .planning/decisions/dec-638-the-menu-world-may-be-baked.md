---
id: DEC-638
status: standing
decided: 2026-12-04
area: world
governs: FEAT-365, src/stage.js, data/menu-places.js, menu scene, menu world, bake, cache, cold generation
supersedes:
---

# DEC-638: The menu world may be baked

**Ruling.** The owner, chat, 2026-12-04, asked whether "pre-bake" and "cached" for the menu scene conflict with DEC-057 (every world generated cold):

"This ruling existed to make sure players never got the same world repeatedly. You don't play the menu world so it's fine. It's maybe even worth caching the tutorial world if the file size is small (for a steam game it's a one time download, too) but just do the menu for now."

On the cost to Random of a pinned menu world: "we could also bake just the title screen meshes and textures or something since it doesn't really need to be scrutinized or driven but that seems like a lot of building, too"

**Why.** Nobody plays the menu world, so a stored copy cannot give a player a repeated or stale world to drive.

**Replaces.** It amends DEC-057 for the menu scene only. Played worlds are still generated cold and saves still carry no world data. A baked tutorial world is an idea he raised, not ordered ("just do the menu for now"). Which form the menu takes (the real world built at a pinned seed, or baked meshes) is not settled here.

**Source.** Chat, 2026-12-04.
