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
- **arve**: "Mom's tutorial card about checking on your truck never mentions the inventory screen, even though she tells you to fit the spare, which has to be done through the inventory screen."
- **w0qu**: "The fit the spare button in vehicle condition is too easy to miss. Hence my earlier comment about mom's card."
- **uoy3**: "The tutorial needs to guide you to what buttons to select when you're patching the tire at the service center."
- **26bc**: "The three figures staring at you in the service shop in the dark with the one overhead light is legit a horror scene. Let's move them to more natural positions and there's no reason that there'd be three people there at 1am when you end up there after getting towed so maybe just reduce to one NPC or put the others out of sight of the camera."
- **klqs**: "Instead of saying slowing down is the best way to prevent crashing, mom should say it more naturally like it's dark out there. Take your time and make sure you get home safe."
- **q2uv**: "We need to print the dialogue skip button somewhere on the card. It's probably fine and automatic if A can skip cards, since that's naturally what I press, but for manual transmission, since A is reserved, we should say 'Press B to advance card' or 'Press B to skip'."
- **kbfq**: "Plus plus speed did not read nearly as clearly as I expected it to. I think the pay range and then to the right it says plus speed tip would be better."
- **8gzq**: "You can't RV to handbrake in the pause menu, so when you pause and it says park to save an exit, you actually have to close the menu to do that."
- **pfqa**: "Fragile should say plus speed tip minus damage in line with the cost as I previously mentioned"

## Tracker
- [x] Tutorial, first arrival at the gas station: only the pumps' halo is lit; the shop spot's halo is hidden until it is the goal (uc7d)
- [x] The woman standing in the gas station lot moves somewhere she reads as a bystander (2rrn)
- [x] Pad focus moves to the nearest control in the direction the stick points, on every menu; the shop's back goes to checkout, not to the X (1u8l)
- [x] Dialogue cards show how to advance them (5jvz)
- [x] The first rank hint says what a rank is before it says S (draft wording from the owner's line) (rrs0)
- [x] ~~Debug mode in the tutorial: find why it does not open (DEC-045 hides it behind a debug mode, it does not remove it) (fll8)~~ WITHDRAWN: the lock is DEC-045 working as ruled; the owner, 12-24: "Fair enough, keep it, just add the quality mode setting to the settings screen". Quality is a row on the settings screen (7573f9b16).
- [x] Mom sets Larry's pack down within pick-up reach of a truck parked anywhere in the box (4a99)
- [x] The accepted stamp goes on the job card at the bottom left and never stays up after the map closes (gdht)
- [x] If the player tries to abandon Mom's job right after she explains how, Mom says "No, not this one, honey." and the job stays (ngc1)
- [x] The job box names the destination: "Larry's House, 0.5 miles", not "0.5 miles to go" (a7j2)
- [x] After the pack is delivered the objective reads "Park at Larry's", since the player does not yet know about the next job (dl35)
- [x] Larry's map lesson cannot be lost by closing the map early: what he had left to say is kept and said (m4ab)
- [x] During Katie's campsite talk the camp buttons work when the player does what she says, and her cards can be advanced; no dead end with greyed buttons (fazv)
- [x] Mom's card about checking the truck says where the spare is fitted (the inventory screen), since she tells you to fit it (arve)
- [x] The "fit the spare" button in the truck's condition screen is made hard to miss, and ringed while her card asks for it (w0qu)
- [x] At the service center the tutorial rings the buttons to press to patch the tire, in order (uoy3)
- [x] The service shop at night: one person in a natural spot, not three figures facing the camera under one light (26bc)
- [x] Mom's line about slowing down becomes yours: "It's dark out there. Take your time and make sure you get home safe." (klqs)
- [x] The dialogue card prints the button that advances it; A advances where A is free, and with a manual gearbox, where A is taken, the card says B (q2uv)
- [x] The offer's pay line reads as the pay range with "+ speed tip" to its right, in place of "++ speed" (kbfq)
- [x] The handbrake can be set from the pause menu on the pad, so "park to save and exit" does not send you back out of the menu (8gzq)
- [x] A fragile job's pay line reads as the pay range, then "+ speed tip − damage" to its right (pfqa)

## Log
- 2026-12-24: minted from the inbox; the notes sat unread for up to 40 minutes because the ping watcher was not re-armed.
- 2026-12-24: every row is BUILT on `loop/playtest-fixes` (lane N1: b0df154da, e875d85a6; merged at f26a65356). Gates green on subsets (61 story, UI and people gates; road, terrain and water gates not run). NOT seen in a browser; the two rewritten smoke steps (flat, damage screen) untested. The rows close when the branch lands on main (DEC-834).
