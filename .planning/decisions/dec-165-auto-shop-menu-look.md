---
id: DEC-165
status: standing
decided: 2026-11-14
area: ui
governs: FEAT-212, BUG-355, src/service-screen.js, auto shop, My Items, Shop tab
supersedes:
---
# DEC-165: The auto shop menu — My Items stays under Shop in the Maintenance tree's design; empty shelf slots stay out

**Ruling.** "3. Update shop design to match what you did on the maintenance tab. 5. yup keep out." My Items (sell,
split / combine, repair inventory parts) stays under the Shop tab, drawn as rows of the Maintenance tree. Empty shelf
slots are left out of the Shop list. Calls 1, 2 and 4 of the same card stand as built: the cold air intake's clean and the
tire-only / wheel-only corner swaps stay hidden until they exist; the transmission keeps its Repair; a cart over budget
blocks checkout, never adding.

**Amended 2026-12-24.** Checkout is blocked the same way when what the cart leaves the player holding has no slot: the owner, "it should only let you check out if there's enough room for items otherwise it should say no room in inventory or something like that" (DEC-970, his words in full there).

**Amended 2026-12-24.** The card's header (the place's name, the wallet and the clock, the tabs) always stays in view; only the list under it scrolls, on every tab, and in a storefront's shop too. The owner, 2026-12-24: "When you're scrolling the auto shop maintenance list, the header should always stay visible. It's too easy to lose track of your wallet. Additionally, you can't even scroll all the way back up to see the wallet once it's scrolled down anyway." (BUG-355)

**Why.** The owner's answer on the FEAT-212 look card, 2026-11-14 (calls 1, 2, 4 drew no objection).

**Replaces.** My Items' old panel layout (a selected row with a boxed panel of actions); the "An empty shelf." rows.

**Source.** tracker `owed/feat212-look.answer.json`, 2026-11-14, the owner's note.
