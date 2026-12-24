---
id: FEAT-424
type: feature
status: open
severity: major
opened: 2026-12-24
source: owner, tracker inbox 2026-12-24, 7 notes from his own play session on the Windows PC
relates: FEAT-400, PERF-60, BUG-341
---
lane: unplaced

# FEAT-424: the owner's playtest notes of 12-24: tutorial and menus

## Next steps
One lane builds every row on `loop/playtest-fixes`; built and green closes it (DEC-810).

## Summary
Notes the owner wrote while playing the tutorial and free roam on 12-24. Each row is his words, then what is built.

## Description
- **uc7d**: "Tutorial when you arrive at the gas station for the first time only the halo around the pumps should be lit we should hide the one for the shop parking spot"
- **2rrn**: "For a second I thought the lady standing awkwardly at the gas station parking lot was supposed to be my mom. Maybe we just relocate her slightly."
- **1u8l**: "Back button to the checkout button for the bag of peanuts tut mission. In general, the menu selection should always just go in the direction across the screen that you point the stick. Instead of going from back to the X, it should go from back to checkout. That makes way more sense intuitively."
- **5jvz**: "The dialogue cards in game don't have a prompt like "press anything to continue" so it's not immediately obvious how you advance the dialogue and continue the game."
- **rrs0**: "You start out an s and an s gets you the whole tip doesn't read very naturally. What the hell is an S? Maybe something like, you'll get your score in the form of a rank. S rank is the best. That's what you want."
- **fll8**: "Debug mode doesn't work in the tutorial."
- **4a99**: "Mom drops Larry's pack kind of insultingly far from you And since it's to the side you have to like pull forward and then turn and pull backward again awkwardly Just make her drop it close enough that you can almost definitely pick it up from anywhere in the box If a player is like parked halfway out of the box, okay that's on them"
- **gdht**: "The accepted mission stamp should go on the mission information card in the bottom left. I just took mom's mission to Larry and the accepted stamp appeared in the middle of the screen because it appeared on the map and then the map disappeared from underneath it."
- **ngc1**: "Right after mom says how to abandon a job. If the player tries to abandon the job, have mom pop up and say, 'No, not this one, honey.'"
- **a7j2**: "It should say Larry's House, 0.5 miles instead of 0.5 miles to go with no destination right?"
- **dl35**: "After delivering the pack to Larry's, the bottom left objective should be 'Park at Larry's'. You don't know that you're taking the pack yet."
- **m4ab**: "Larry was giving me the map tutorial lecture and I closed it too early and totally lost anything he was about to say. Specifically, I closed it at the switch between shopping and missions mode."
- **fazv**: "If you open the camping menu and pick a camp when Katie is giving you the talk about how to pick a campsite, you just get stuck in the dialog box and have to wait. Katie's card's out, you can't even skip them with B. It's doubly unintuitive because the make camp and break camp buttons are grayed out while she's talking So you're just like what do I do? It's probably not a good idea to have the buttons grayed out if the player does exactly what the npc Says to do when they do it"

## Tracker
- [ ] Tutorial, first arrival at the gas station: only the pumps' halo is lit; the shop spot's halo is hidden until it is the goal (uc7d)
- [ ] The woman standing in the gas station lot moves somewhere she reads as a bystander (2rrn)
- [ ] Pad focus moves to the nearest control in the direction the stick points, on every menu; the shop's back goes to checkout, not to the X (1u8l)
- [ ] Dialogue cards show how to advance them (5jvz)
- [ ] The first rank hint says what a rank is before it says S (draft wording from the owner's line) (rrs0)
- [ ] Debug mode in the tutorial: find why it does not open (DEC-045 hides it behind a debug mode, it does not remove it) (fll8)
- [ ] Mom sets Larry's pack down within pick-up reach of a truck parked anywhere in the box (4a99)
- [ ] The accepted stamp goes on the job card at the bottom left and never stays up after the map closes (gdht)
- [ ] If the player tries to abandon Mom's job right after she explains how, Mom says "No, not this one, honey." and the job stays (ngc1)
- [ ] The job box names the destination: "Larry's House, 0.5 miles", not "0.5 miles to go" (a7j2)
- [ ] After the pack is delivered the objective reads "Park at Larry's", since the player does not yet know about the next job (dl35)
- [ ] Larry's map lesson cannot be lost by closing the map early: what he had left to say is kept and said (m4ab)
- [ ] During Katie's campsite talk the camp buttons work when the player does what she says, and her cards can be advanced; no dead end with greyed buttons (fazv)

## Log
- 2026-12-24: minted from the inbox; the notes sat unread for up to 40 minutes because the ping watcher was not re-armed.
