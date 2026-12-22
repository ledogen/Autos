# Autos — Missions

*Working design notes. **Downstream of `DESIGN.md`** — where this document and the bible disagree,
the bible wins. Invariant citations below are `SM-INV-N` per DESIGN.md.
Companions: `opening.md`, `spirits-and-pacts.md`, `items.md`, `IDEAS.md`.*

**Reconciled against DESIGN.md 2026-08-01.** The performance model below (points, continuous payout,
rank, day tier) is folded into the bible as its "Ratification pass 2026-08-01" — **DESIGN.md is
current and wins.** `design-amendments-2026-07-29.md` is a historical provenance record only.

**The main character is Billy (DEC-343).** Where a passage speaks of the person in the story (fired, mom's son, Larry's nephew) it is Billy; "the player" is the person at the controls.

### Status board

| Decided | Open |
|---|---|
| Five scoring axes; four delivery types — courier, haul, freight, fragile (§3, 2026-10-06) | — |
| **Each type ranks on its own axis; the tip is speed; thresholds step by region** (§3, 2026-10-21) | — |
| **The job board: visible, slots, expiry, cancel lock, receiver-handed bonus** (§"The job board", FEAT-67) | — |
| **Larry's reward pool: every reward** (§2, owner 2026-10-31) | — |
| Points not XP; continuous payout; rank as surface | Exact `k` (maintenance cost per par-second) |
| Payout continuous on par ratio, base × par | — |
| The farm is its own POI type, source of produce freight (FEAT-96) | — |
| Restraint is graded, and zero health fails the job (§3, 2026-10-06) | — |
| Fragile deeds and letter follow time, as courier's; damage docks the pay (DEC-822, DEC-823) | — |
| Time trials live in-run | Comparability between players — parked |
| Main missions = **the expedition camp** (R1 boss, 2026-10-19; was the bridge site); a five-line requisition; beat/labor split | — |
| **Log drag demoted** to a free-roam toy / one-off scenario (2026-10-12) | Spawning the log reliably on random roads |
| Clearance is run-layer | — |

---

## What a mission is

Missions are **hand-authored types with procedural dressing**. The world is procedural; the mission
*shapes* are not. A type defines a scoring axis and a failure mode; the dressing supplies who asked,
what for, and where.

Mission-giver speech rides the **chat pane** — sequential cards, no options, dialog received rather
than negotiated. That is the character channel and it is *not* the world-story channel (SM-INV-11).
A giver can tell you the milk's at the store; a giver never tells you why the trees lean.

---

## The scoring axes

Mission types are not flavors of the same activity. They differ in **what is being measured**.

| Axis | Measures | Pays in | Fails when |
|---|---|---|---|
| **Margin** | Time against par | Currency, continuous in the par ratio, base scaled by par | Never hard-fails; bare completion pays ~nothing (SM-INV-4) |
| **Coverage** | How much of a fixed inventory you place before the budget runs out | Currency per unit delivered | Budget expires with stock unplaced |
| **Restraint** | Shock and impulse into the cargo | Flat rate; the cost is time | Cargo is broken |
| **Clearance** | Objects removed from a blocked trail | Region access | Never — progress is world state |
| **Accuracy** | Where the thing you threw landed | Continuous in distance from the target, scaling the per-unit rate | Never hard-fails; a miss is one unit unpaid |
| **Demolition** (FEAT-65, owner 2026-11-01; FEAT-267, DEC-399, DEC-403) | Time against par, like courier and the paper round: a roadside site's targets stand on the shoulder of the route's last km, static until hit, and the job settles only when the last one falls | DEC-403: the base is paid a share per target (base ÷ N to the cent, the remainder on the last) the moment each falls; the speed tip is paid at the settle when the last one falls inside the deadline, on time alone | The deadline (par × 2.25) passes with any target standing: the job ends, the shares already paid stay paid, no tip, no letter, no deed (an abandon keeps them too). Hurried: the rank bar, and the GPS follows the shortest tour through the clusters still standing |

> **[AMENDED 2026-08-14, owner] Accuracy scales the RATE and no longer sets the rank.** It stays a
> fifth axis and stays in this table; what it lost is the letter. The paper route's rank is the par
> ratio now — see §2's scoring block for the amendment and the arithmetic behind it.

**Accuracy is a fifth axis [RATIFIED 2026-08-05].** This table used to say four, and this file says
plainly that *adding a fifth axis is a design act* — so this is that act, made deliberately rather
than smuggled in as dressing on coverage. It earns its place by measuring something no other axis can
see: coverage asks *did you get there*, accuracy asks *how well did you place it*, and the paper route
needs both or throwing is a formality. It rides **with** another axis, never alone — accuracy scales a
per-unit rate, so it has no meaning without units to deliver.

DESIGN.md's own failure-mode list names the risk this table exists to manage: *par-scoring eats the
tone.* If every mission resolves to the same number, this is a time trial with charming skins. The
bible asks for types where par isn't the axis — "arrive with the eggs unbroken, don't spook the
horses." Coverage, restraint, and clearance are the answer to that ask.

Adding a fifth axis is a design act. Adding a fifth *dressing* is a content act.

---

## Performance, points and payout [RATIFIED 2026-08-01]

Two currencies off one drive. **Points buy access. Money buys parts.**

### Progress is a count, not a quantity

**XP is retired** (SM-INV-14 as rewritten 2026-08-01). Region access is bought with **mission
points**:

> **1 point** at rank **B or better** · **½ point** at **C** · **0** at **D**.

Per-region counts are authored — `6 · 6 · 6 · 4 · 3 · 2`, **27 points across six regions** against a
day budget of `4 · 4 · 4 · 3 · 3 · 2` in a **20-day** run (`run-shape.md`). Points are run-layer and
reset on death.

**Difficulty rides mission *length*, not mission count** [RATIFIED 2026-08-02]. Points per day stay
nearly flat (1.5 → 1.0); what changes is what one point costs of a 16-hour day:

| Region | Mission par | A day holds | Feel |
|---|---|---|---|
| 1 | **~5–7 h** | two, comfortably (~8 possible vs 6 required) | chill — room to fail and to wrench |
| 3 | **7–12 h** | two, barely | the day becomes the binding constraint |
| 6 | **~12 h** + 2 h to fishable ground + 2 h to the next job | **one, exactly** | no budget for a service stop or an upgrade |

> ⚠ **Region 3 is the tightest number in the run.** At the long end of its par band a cycle is ~14 h
> and four days buy ~4.6 missions against a requirement of 6 — it only works if the band's short end
> is typical, and a single C (½ point) costs a whole extra cycle. **Tune the par band before touching
> the point count.**

> **Long missions may need checkpoints.** A 12 h par job across a sparse late region has no vocabulary
> here — §3's types are point-to-point with endpoints mid-edge (never node-snapped). **Multi-checkpoint
> missions are a new structure**, not a tuning value, and they gate regions 3–6. No ticket yet.

*Why the change:* an XP quantity that scales per day only forces the requirement to scale with it —
a treadmill that nets to nothing while hiding the number that actually matters. A count makes the
real design question visible: **missions per day per region.** The half-point for a C is the one
concession to weaker players, and it exists so a run of scrappy drives still advances rather than
stranding (SM-INV-7).

> **The one hard constraint survives the rename: progress must never increase with time taken.**
> Any formulation where slow driving earns more reopens gate-farming.

### Payout is continuous

```
par    = referenceTime × PAR_SLACK        PAR_SLACK 1.15 — the standard; PAR_REF is the physics
ratio  = elapsed / par                    ratio 1.0 IS the C/D boundary
payout = parBase × dayTier × clamp((1.15 − ratio) / 0.30, 0, cap)     break-even 0.85 · k 0.0255
```

- **`parBase = k × par`** — the base scales with the road. This is load-bearing: it is what keeps
  *same driving quality, more road, more money* true, and it is why payout could not simply be the
  rank letter. A discrete rank would flatten a twelve-minute haul onto a sixty-second errand and
  hand the player back the tiny-job farming loop that absolute-seconds payout was chosen to close.
- **The line** *(re-anchored 2026-08-16; anchors moved with the bands 2026-09-07)*: **1.0 at ratio
  0.85** (the B/C boundary) · **0.5 at par** · **0 at 1.15**. Linear between, floored at zero.
  *(Was: 0 at 1.2 · 1.0 at par · 2.0 at 0.8 — which encoded par-as-the-expected-drive.)*
- **The anchor** *(re-anchored 2026-08-16)*: *a day driven entirely at the **B/C boundary** is
  break-even.* **Par itself loses money** — a bare pass pays half a day's maintenance. The owner's
  framing: B/C meets the growing cost of maintenance so you can keep going, but it does not pay for
  upgrades; you need to be hitting B's for that. This still resolves Q4 as an identity rather than a
  tuning target, and still reduces the economy to one number — `k` (0.30 → 0.24 → **0.024** after the 2026-08-17 ×0.1 currency rescale, re-derived as
  `k × breakEven` so a break-even day is worth the same dollars as before; **0.0255** since the
  2026-09-07 band re-cut carried break-even to 0.85 under that same rule).
- **`dayTier`** is a step function of run day, **locked at mission accept**, rising as the run ages so
  payouts keep pace with escalating maintenance (Q9A). See DESIGN.md "The performance model" for why
  the rising tier does not double-count with the tightening rank thresholds.
- **Payout floors at zero.** A bad run earns nothing; it never charges you. The day and the wear are
  the loss.

### Rank is the surface

The player never sees par. They see **a letter and a number.** Ranks are **D · C · B · A · S**
(already implemented — `gradeRun()` in `src/par.js`), coloured **red · orange · yellow · white ·
blue**, with **C containing par** *(re-anchored 2026-08-16 — was B)* so that par means the slowest
drive that is still a pass, and every letter above it is something you actually earned. Thresholds
**S 0.77 · A 0.81 · B 0.87 · C 1.00** *(B widened 0.85 → 0.87 on 2026-10-01, owner: A tight, B wider, C wider; re-cut 2026-09-07 for router-v2 roads — was S 0.72 · A 0.76 ·
B 0.80)*, with C pinned at 1.0 on every day of the run — the difficulty ramp squeezes S/A/B and never
the pass line itself.

Rank is **display only** — a legible skin over the continuous payout, not a set of bins — and
**result-card only, never live**, because a live rank is a countdown by proxy (SM-INV-3).

**Rank is computed per axis**, so the letter means something on every mission type: margin grades on
time vs par, restraint on accumulated shock, coverage on fraction placed, freight on delivery plus
truck condition, clearance pass/fail. That uniformity is what lets bonus objectives work everywhere.

### Bonus objectives — the one legal pre-drive target

A giver may offer **"a little extra if you finish with an A"**, gating an **item** whose identity is
not stated up front — a spare tire, a cooking kit. Legal because it names a *standard* without naming
a *time* (SM-INV-3), and it is the only place a rank boundary carries mechanical weight rather than
cosmetic. The reward is an item, never cash and never persistent (SM-INV-8).

*Open: does a bonus objective also raise the mission's point value, or only its loot? Loot-only is the
recommendation — points are a measure of competence, not of the offer you happened to be given.*

**Interaction with the night-owl spirit.** *(Spirits are deferred — see amendment §4. Retained
because the interaction is instructive.)* A spirit paying more for missions run while sleepy,
conditioned on the dangerous state (SM-INV-9), compounds against a par-scaled payout base: the largest
single payday in the game becomes **a long haul driven tired**. *(The 2026-08-01 day tier makes this
sharper still — accepting at 1 a.m. buys tomorrow's rate, so the economy already seduces the player
into the Night Owl's territory without him.)* The seduction becomes a specific,
nameable temptation rather than a percentage.

**Note on SM-INV-2 — settled.** The run-duration par ramp is **RETIRED**, and `parGeometric` /
`parEffective` have collapsed into a single **par**. The tightening the clause was reaching for now
lives in the **rank thresholds** (they move with run day; par does not), and the rising side of the
economy lives in the **payout day tier**. There is one par, derived from road geometry, scaling with
nothing.

---

## Catalog

### 1. Point-to-point errand — **margin**

The canonical type. Someone needs a thing taken somewhere. Mom needs milk.

Governed by SM-INV-2 (par never scales with the car), SM-INV-3 (par is never a rendered countdown),
SM-INV-4 (payout is margin; bare completion pays ~nothing).

*Open (bible Q6):* this type has no bail cost. Nothing stops the player accepting every job and
abandoning the ones going badly. Unresolved in the bible; not resolved here.

### 2. The paper route — **coverage**

> **[AMENDED 2026-10-21, owner] Any N customers, against a deadline.** Every customer is deliverable;
> the player serves any N (4, 9, … — any unlocked size, their choice). The plotter picks the shortest
> route through N from the start and the **deadline** is that route's par × 1.5; the GPS draws it.
> The route **ends at the Nth delivery** (past N was rejected: a tight cluster would be an abusable
> daily payout). Letters on time — par is C/D, the deadline is the end of D. Pay keeps the fare, the
> time tip and accuracy money. Unfinished at the deadline: the round expires, banked accuracy money
> stays, no fare, letter or rung. A finished round at **B or better** earns the next rung. No bonus
> item until Larry has a reward pool (open — the owner wants him to give something no other POI does,
> perhaps spirit-related). **Never "bell" — always "deadline".** The coverage-ratio text below
> (`parEff`, per-tier customers, the perfect-round ladder) is superseded where it disagrees.
> Provenance: `design-amendments-2026-10-21-mission-recut.md` §7; FEAT-141.
>
> **[AMENDED 2026-11-17, owner — DEC-398, FEAT-266] A route is its planned houses.** A region places 11
> customers (the top rung's count); every rung's N come from them, and the round is the N the plotter picks.
> Only those N count: a paper on any other porch scores nothing. Only those N are drawn (rings, map,
> turn arrows). The GPS follows the shortest tour from the truck through the ones still owed, so it matches
> the route on Larry's card at the start and turns back to a missed house exactly when that is shorter.

The first real mission type. Given by the uncle (see `opening.md`).

**Shape:** a fixed stack of papers, a wide fan of delivery POIs, and roughly half a day to place as
many as possible. Payout per paper delivered.

- **Genre heritage** — the classic driving-game onboarding, descendant of *Paperboy*.
- **Teaches quietly** — reading the map, planning a route, hitting precise targets, working a budget.
- **Low stakes** — a missed throw costs a tip, not a mission failure. A tutorial that isn't one.
- **Freedom contrast** — actual movement, after a job that was neither.

**It is the income floor** [RATIFIED 2026-08-05]. The day job does not survive the opening beat — Billy
is fired from the burger joint and can never earn there again (`opening.md`), so the route is
the *only* thing playing this role. It must therefore be reliably available and reliably poor: the
floor under *bare completion pays nothing*, guaranteeing a run can't dead-end into zero while paying
badly enough that leaning on it always reads as an admission of a bad day. Tuning consequence: the
route's payout can never be balanced purely as an onboarding mission — it is also the economy's
backstop, and FEAT-53's k-curve has to hold both jobs at once.

> **Amended 2026-09-26 (owner, FEAT-67).** The route is no longer "reliably available": on the
> mission board Larry is one slot that recycles 12–24 h after each round (you can't paper the same
> customer twice in a day). **The income floor is the board itself** — there are always more live
> offers than the player can finish before one recycles; food-vendor gigs are the bottom rung.

**NO TIME LIMIT; THE FARE HAS A FLOOR** [OWNER RULING 2026-09-29 — supersedes the deadline
section below and "The bell IS par" further down].
> **[AMENDED 2026-10-15, FEAT-113]** The round now has a **delivery deadline** like every job —
> par × 2 from accept (papers +100 %, not yet ruled). Everything below about par, the fare and its
> floor stands inside it; past it the round expires unpaid (spot money already banked stays). The route has no deadline: it ends on the last
porch, the empty truck, or a cancel from the pause menu (FEAT-67). **Par stays exactly where it
is** — the letter is still the par ratio and the drive is still paid up the shared margin line, so
driving faster still pays more. What changed is the bottom — and it changed **game-wide, in the
margin line itself** (DESIGN.md SM-INV-4 amendment 2026-09-29/30): completion alone pays **half
the job's max** (`baseFrac` 0.5), the **guaranteed base pay** every offer card quotes, so a job
failed on time still settles its base; the clock earns the other half as a tip (whole at S, half
at par). For the round that means the fare never drops below the
base, priced against par × coverage like the fare itself. Result cards state **Base pay** and
**Tip** (what the clock paid above the base) in the offer card's own words; the paper card adds
its **Accuracy bonus** (the per-throw money) as a third row. SM-INV-3 is unaffected — the route simply stopped being a timed flavor; the running HUD shows
elapsed time counting up, the same read-out a POI job has, never a countdown, and the offer card
no longer shows a duration. Same ruling: in story mode papers only fly while a route is running —
after the round settles the throw and its accuracy read-out are off (free roam keeps the practice
throw).

**A DROP POINT IS A PORCH OR A MAILBOX** [OWNER RULING 2026-09-30]. A paper doesn't have to land on
a porch: a **rural mailbox** (ASSET-22), or a **cluster of mailboxes** once one is modelled, can be
the customer's drop point instead. The customer pool is already tag-driven — `POIs.customers()` is
just `tagged('newsCustomer')` — so a mailbox joins the route by carrying that tag; nothing in the
route planner type-matches houses. Owner clarifications, same day:
- **Same target as any customer.** A rural mailbox can sit back from the road like a porch, so it
  takes the normal POI target radius and accuracy scoring — no mailbox-specific tuning.
- **A cluster is visual juice, one paper.** An occasional cluster of mailboxes is one drop point
  receiving one paper — not several customers at one halt — so par prices it as one stop like any
  other customer.
- **A mailbox is a drop point only when tagged.** Mailboxes will also be used as lawn furniture
  (FEAT-71, scattered with a POI); those are scenery and never their own delivery point. Only a
  mailbox carrying `newsCustomer` receives a paper.

~~**The route has a deadline**~~ [RATIFIED 2026-08-05, FEAT-61; **SUPERSEDED 2026-09-29**, above]. *Struck: "The budget is a day-fraction,
not a clock. The route ends when the light goes… this doesn't need the SM-INV-3 timer allowance — it
isn't a timer, it's an inventory and a sunset."* It is a timer, and it should be: papers have to land
before people have their morning coffee. That is the one deadline in this game the player already
understands without being taught, and a route with only a sunset behind it has no shape in the hour
you actually drive it.

- **Derived from par, shown as a clock.** `deadline = par(tour) × PAPER_TOLERANCE`. This is legal
  under SM-INV-3's timer-flavor allowance, and the *diegetic* framing is what qualifies it — the
  player reads "before the coffee", not "1.2 × par".
- **The inventory cap survives.** The paper stack is still the second, harder budget.
- **The bell is soft, by construction.** Under flat-rate-per-delivery (below) running out of time
  costs only the papers you hadn't thrown yet. Nothing already earned is clawed back — which is what
  an income floor requires.

**Scoring: flat rate per delivery, scaled by accuracy** [RATIFIED 2026-08-05, FEAT-61] — with the
rank moved onto the clock [AMENDED 2026-08-14, owner].

    q(d)    = 1 − (1 − ACC_FLOOR) × (d / TARGET_R)   inside the circle, else not a delivery
    spot    = FLAT × q(dᵢ)                           banked AS EACH PAPER LANDS
    payout  = FLAT × n × expedite(ratio)             settled at the bell, PURE FUNCTION OF TIME
    rank    = gradeRun(ratio ÷ coverage)             the par ratio, par scaled by the job you did

**ACCURACY PAYS, THE CLOCK GRADES [AMENDED 2026-08-14, owner].** The rank used to be
`coverage × meanAccuracy`. It is now the par ratio, and accuracy is confined to what it is actually
good at — the money for the paper in front of you. This is a simplification with a shape behind it:
*slow and careful* and *fast and ragged* should pay about the same, so the two ways to drive the
route become a real choice instead of one dominating. Accuracy is still the fifth axis in the table
above; what changed is that it scales the per-unit rate **only**, which is what that table already
said it did.

**PAID ON THE SPOT [AMENDED 2026-08-15, owner].** Accuracy money is banked the instant each paper
lands, not at the bell, so the end-of-route payout is a *pure function of time* and accuracy is
decoupled from it completely — not because it stopped paying, but because it was already paid. The
totals do not move; what moved is when. It is also what lets the throw read-out quote real money.

~~**$0 SITS AT THE BELL, not at par [AMENDED 2026-08-15, owner].** The bonus ramps from the deadline
down to `expediteFull`, so the settlement reaches zero exactly where the route ends.~~
**[RETIRED 2026-08-17.]** Nothing settles at zero any more: the bell IS par, par is the slowest
PASSING drive, and a pass pays. This was the owner-reported flaw that prompted the reshape below —
"where I went wrong was making the time payout a road to zero at par".

~~The arithmetic that pins the bonus~~ **[RETIRED 2026-08-17 — the expediency bonus is gone.]**
The round used to price its own time money as a flat rate plus a bonus that saturated at
`expediteFull`, and `bonusMax` was solved from the equivalence "a rim-scraper blasting the round
earns what a methodical driver earns at par".

**THE RESHAPE [RATIFIED 2026-08-17, owner]: the fare is the margin line; the tips are the
difference.**

```
time  =  payoutFor(parEff, elapsed/parEff, payTier)   — the SAME function a POI job uses
tips  =  paperTip (0.30) × k × par × payTier, per customer, scaled by throw accuracy
```

*Why.* The old model had **two time-payout curves with different ceilings**. The route's bonus
saturated at ratio 0.70 while the margin line keeps climbing, so a paper round paid best relative to
a POI job when you drove **slowly**, and inverted below ratio ~0.66 — the opposite of a reward.
Worse, `bonusMax` was being asked to satisfy two incompatible equations at once: **0.70** to hold the
accuracy/speed equivalence, **1.50** to hold a flat premium over the margin line. One constant, two
requirements. Sharing the margin line deletes the conflict instead of trading it off.

*The framing.* You are paid for the drive like any other job, and every customer tips you on top for
making the delivery and for how well you placed it. Not realistic; it does not need to be. The
premium is therefore biggest at par (where the fare is smallest) and tapers as you drive faster — a
fixed gratuity on a growing fare — measured **1.60× at par · 1.30× at break-even · 1.20× at 0.60**,
and it never inverts.

*What it costs.* **The 2026-08-14 accuracy/speed equivalence is retired.** The fare rewards pace
without a ceiling, so speed still out-earns accuracy — a ragged blast at ratio 0.70 pays ~1.7× a
perfect round at par. Accuracy is a tip, deliberately; `paperTip` is the single dial for how much it
is worth. Raised **0.20 → 0.30 [owner, 2026-08-17]**, which moves the accuracy swing on a
break-even round from ~13% to ~19% of the total.

*And SM-INV-4 is no longer bent.* The original ruling was that this mission must price itself and
never call `payoutFor` — that is **reversed**. The margin line IS the invariant, and the route now
uses it verbatim instead of running a parallel curve beside it. The income floor moved to the tips,
which are banked per throw and survive a half-finished round; the fare is priced against
`parEff = par × coverage`, so serving half the round pays for half the road rather than nothing.

**Par is a C** [REVERSED 2026-08-16, owner — this reverses the 2026-08-14 confirmation struck through
above]. The reading withdrawn on 2026-08-14 is, in effect, reinstated — not because that call was
wrong for its time, but because par itself changed meaning game-wide (DESIGN.md SM-INV-3,
"Ratification pass 2026-08-16"). Par is the **C/D boundary** everywhere: driving the route the way
par assumes is a **C** — you passed, you keep your throw money, you earned nothing for the clock —
and dawdling past it is a **D**. The owner's instruction was explicitly that this apply game-wide
rather than leave the paper route on a second convention, since a paper route's B has to mean what a
POI job's B means for the letter to be worth anything at all.

~~**The bell IS par**~~ [2026-08-16; **SUPERSEDED 2026-09-29** — no time limit, fare floored at
half of Base pay; see the top of this section]. `tolerance` 1.0, so the visible countdown is par exactly: run it
out and you have, by definition, failed the standard. Consequence the owner accepted explicitly: a
route finished exactly at par settles **no time money**, keeping only the per-throw spot earnings.
This is the one mission type allowed a visible clock — SM-INV-3 permits an authored, diegetic timer
and forbids only par-as-countdown on the default mission — and hanging it on par is what makes the
number honest rather than arbitrary.

**Par prices the STOPS, and nothing else** [FIXED 2026-08-14, FEAT-61]. `par.js` pins the reference
driver's speed to **zero** at every customer — a true halt, the one place the `vMin` floor does not
apply — and **charges no dwell**. Owner ruling: a paper goes out of the window on the move, and no
player is going to sit at a porch for four seconds, so what a delivery actually costs is coming to
rest and pulling away again. That cost is then derived from the truck's own brake and accel figures
by the same forward/backward passes that price every corner, rather than from a constant somebody
picked. Measured: **~3.0–4.6 s per stop**, rising with how fast the road either side of the porch
would otherwise have been, which is the right shape — a delivery on a fast straight costs more than
one in a hairpin.

Before this the oracle priced a fifteen-porch round as one uninterrupted blast — 73 km/h average,
with 2 of ~1150 profile samples below 3 m/s, and those two were the first and the last — which is
why point-to-point missions felt right while this one was unbeatable and the expediency bonus was
unreachable by construction. A porch the route passes twice is charged once.

A dead-centre throw is worth a whole paper, the worst throw that still counts is worth 0.30 of one,
and **partial routes pay for what they delivered** — one of nine is a D that still puts money in the
wallet. The *expediency* bonus is the only place time enters the payout, and it requires a completed
route: you cannot finish early without finishing. `FLAT` is anchored to par so the floor survives the
20-day cost ramp rather than decaying into irrelevance.

**Route selection** improves as the player proves themselves, granted by the uncle rather than a
skill bar. See `opening.md`.

*Open:* this is a **second progression axis** alongside points → region unlock. Worth deciding
deliberately rather than inheriting, and probably shouldn't generalize past the uncle.

### 3. The three delivery types [RATIFIED 2026-07-29]

Delivery is not one mission with variants. It's three, separated by **what the cargo does to the
truck and what the truck does to the cargo**.

| | mass | scored on | payout shape | the fear |
|---|---|---|---|---|
| **3a. Point-to-point** | light | time vs par | continuous in the par ratio, base ∝ par | crashing; earning nothing |
| **3b. Fragile** | light to medium | shock / impulse events | flat rate; slowness is the cost | grandma's vase |
| **3c. Freight** | **heavy** | delivery, plus what it cost you | flat rate by mass × distance | the truck |

> **[AMENDED 2026-09-29, owner] Three types → two classes, split by where the item rides.** The
> player can see *where the thing is* before accepting; they cannot see a scoring axis. So:
>
> | Class | Name | Rides | Scored on | Shapes | Ticket |
> |---|---|---|---|---|---|
> | **Small item** | **Courier** | in the cab | time vs par — §3a as written | point-to-point · multi-drop · fetch (out-and-back) | FEAT-89 |
> | **Large item** | **Haul** | in the bed, as a **rigid body** | aboard at arrival, roughness, mass | one leg | FEAT-88 |
>
> **§3b and §3c fold into the large-item class.** The cargo is a real body in an open bed well;
> "shock into the cargo" is read off the body's own contacts, not off suspension telemetry, and
> **bouncing out is the floor-at-zero case** of the 2026-08-17 graded ruling. Mass is a continuum
> inside the class — a light crate is §3b's restraint, a full drum is §3c's freight — and §3c's
> flat-rate-by-mass pricing survives as the rule for that end. §3b's paved-detour argument and
> §3c's "the load is the reason you drive carefully" both hold unchanged; what changed is that
> they are one mission, not two. **Retired:** the telemetry-based fragile signal; freight as a
> separate type. §3b/§3c below are kept as the reasoning behind the large-item class.

> **[AMENDED 2026-10-06, owner] Fragile and freight come back — as STRAPPED bed cargo.** This
> partly reverses the 2026-09-29 amendment above. Haul stays as it is (a loose load, FEAT-88). Two
> more types join it, and both start from normal POIs:
>
> | Type | Rides | Pay | Ticket |
> |---|---|---|---|
> | **Courier** | in the cab | Base + tip | FEAT-89 |
> | **Haul** | in the bed, loose | (Base + tip) × share still aboard | FEAT-88 |
> | **Freight** | in the bed, **strapped**, durable | Base + tip; base and par both grow with mass | FEAT-96 |
> | **Fragile** | in the bed, **strapped**, shock-sensitive | (Base + tip) × cargo health | FEAT-97 |
>
> - **Strapped** means welded to the chassis: the load can't move, and its mass still loads the
>   truck. So §3c's "mass does the work" holds for both, and a piano is heavy *and* fragile.
> - **Fragile's signal is the force on the strap** divided by the load's mass, which is the
>   acceleration the item feels. Each hit is priced on its peak, square-law, above a per-item
>   floor, so it is steep and superlinear with a floor at zero as the 2026-08-17 ruling asked. A
>   sound plays on each damaging hit, and no number appears on the HUD. **At zero health the job
>   fails on the spot.**
> - **Freight is a margin job again.** §3c's flat rate by mass × distance is retired. Mass now
>   lengthens the par, and pay rides par, so heavier freight pays more and the tip stays reachable.
> - **"Clean up cargo" replaces "abandon job"** on a strapped job. It removes the load and costs
>   one hour on the day clock.
>
> §3b and §3c below are live again as each type's reasoning, except where this block overrides
> them: §3b's suspension-telemetry signal and §3c's flat-rate pricing.

> **[AMENDED 2026-10-22, owner] Freight is posted, not picked.** The poster sets the load; there is
> no freight picker or stock. The kg tier below is **internal**: it picks the bonus item and is never
> shown. Freight is binary, delivered or not: the card reads *"Bonus: X — on delivery"*, and no letter
> appears on the strip or the result card. Pay is unchanged. Haul is untouched. Overrides the 10-21
> block's freight picker, freight letter and kg gate. Same-day owner answers: deeds read the internal
> letter; every load stays **as-built** (FEAT-140 cancelled, overriding "Freight is units" below); a
> light load carries no item, and freight's future is purpose-designed **heavy** loads. Still open:
> Wholesale on freight. Provenance: `design-amendments-2026-10-21-mission-recut.md` §2b.

> **[AMENDED 2026-10-21, owner] Every type ranks on its own axis; the tip is speed.** Provenance:
> `design-amendments-2026-10-21-mission-recut.md`. Supersedes the "What each type rewards" table in the 10-14 block below, haul's
> "no speed tip" (10-16), and freight's "what earns the item is OPEN".
>
> | Type | Letter (the bonus gate) | Tip | Base | Ticket |
> |---|---|---|---|---|
> | **Courier** | time vs par | speed | guaranteed | unchanged |
> | **Haul** | **pieces delivered**, absolute counts per cargo; R1 S = a brimming stock bed (measured; owner expects 22–26 bundles) | speed × amount delivered | per piece delivered | FEAT-138 |
> | **Freight** | **kg delivered**; R1 S 712 / A 570 / B 428 / C 285 kg (provisional, owner play-tests) | speed × amount delivered | per kg delivered | FEAT-138 |
> | **Fragile** | time vs par (DEC-822; was remaining health) | speed | guaranteed, then base + tip docked 10 % per condition line (DEC-823) | FEAT-138 |
> | **Papers** | time; route ends at N; deadline = par × 1.5 (§2) | speed + accuracy money | the fare | FEAT-141 |
> | One-piece fetch (FEAT-132) | time | speed | guaranteed | FEAT-138 |
>
> - **Stock and the picker** (FEAT-114, re-scoped): the giver has a limited stock, often below S;
>   the player loads 1 … min(stock, hard limit). The card quotes a rate; the bonus gate prints as a
>   count or kg and only rolls when the stock can meet it. The yard rate bonus retires.
> - **Freight is units** (FEAT-140): divisible cargo is a unit + a count, stacked visibly; indivisible
>   loads keep their mass and are the honest small jobs. Light freight gets a roster pass.
> - **Thresholds step by region, never by day** (DESIGN.md SM-INV-2): the stock truck tops out around
>   B/A in a region; that region's upgrades reach S.
> - **The HUD strip** shows each type's rank axis (FEAT-139); fragile adds a combined-g bar with its
>   damage and destruction marks. Reverses "no HUD number" (10-06). **2026-10-23 (amendment §9b):** haul,
>   freight and fragile show no letter anywhere; the card and the HUD name the item's threshold instead.
> - **Giver traits** (FEAT-142), 0–2 per offer: Impatient / Patient, Collector / Easygoing,
>   Generous / Stingy, Big tipper, Wholesale, Off the books, The right thing to do.
> - **Good deeds** follow `pointsFor(letter)` on every type; the share and health bands retire.
> - Freight's bonus **pool** (below) stands; **what earns it** is now the kg letter.

> **[AMENDED 2026-10-14, owner] Scoring, load verdicts, deadlines.** Provenance:
> `design-amendments-2026-10-14.md`. A planning pass; each piece is a ticket.
>
> **What each type rewards:**
>
> | Type | The tip and the bonus item reward | Ticket |
> |---|---|---|
> | **Courier** | time against par | shipped (FEAT-89) |
> | **Fragile** | **cargo condition**, for both the tip and the bonus item; the base is guaranteed (owner, 2026-10-15) | FEAT-97 |
> | **Haul** | **pieces delivered, as a count** (owner, 2026-10-16): pay = pieces delivered × the yard's rate, **no speed tip**; the bonus item is a delivered-count target stated on the offer, and the target sets the item's rarity | FEAT-114 |
> | **Freight** | a generous clock (thresholds × 1.15) and heavy loads that pay well; it tips at half. The speed lane is courier. The item is **OPEN** | FEAT-96 |
>
> **Haul, ruled 2026-10-16.** A share (8 of 8 = 15 of 15) paid a car's risk-free load the same as a
> truck's risky one, so haul scores the **count that arrives**. A car (≤ 8 pieces, can't lose any)
> can only chase targets of 8 or under and gets them reliably — lesser items. A truck chasing a 12
> target loads 14–15 for margin, toward its soft limit, and has to keep them aboard. Speed leaves haul
> entirely (the decoupling from courier); the job's deadline (FEAT-113) is its only clock. **Good deeds
> follow the count target too** (owner, 2026-10-16), not the share — a car's safe load earns no free deed. Hauling in
> a car is safe, low-yield work by design: a car career's driving skill is courier. *Option B, not
> ruled:* the item on throughput across the yard's rate-bonus window ("move 30 before it closes").
>
> **Freight's bonus-item POOL, ruled 2026-10-16 (owner).** Freight is **the trucker role**: it rewards
> the slow-but-sturdy build.
>
> - **Pool:** bubble wrap, furniture pad, heavy-duty pad (the fragile protection items, included on
>   purpose to encourage cross-specialisation); rubber bed mat and bedliner; **standard-duty** springs,
>   tires and dampers (fitted parts installed at a service station, not the spare tire); heavy-duty
>   anti-roll bars; extended bed, flatbed, stake bed, roof rack; heavy-duty radiator.
> - **Super-rare tier:** heavy-duty springs, dampers and tires.
> - Tiers for the rest are not yet set. **What earns** the item is still open (recommendation on
>   record: arriving without a heavy hit to the truck, the mass picks the pool).
> - Today `REWARDS` pools by **source POI**, not by mission family; a family pool is a new axis. The
>   owner wants **a separate conversation on mission rewards in general**: the major categories, and
>   how much they overlap and cross-pick. Build no freight pool before it.
>
> - **One mission at a time, reaffirmed.** Carrying several contracts and packing the bed is
>   rejected: it wants a dense network and turns the game into menu work. A bigger bed lets you take
>   the biggest jobs, never more of them.
> - **Load verdicts — fits, warning, overload** (FEAT-112), from the current truck configuration, by
>   size or weight. Overload cannot be accepted; a warning can, at your own risk. Bed upgrades change
>   the verdicts through their own functions (FEAT-115). The board is the same for every vehicle.
> - **Every job has a delivery deadline** (FEAT-113): ~~lax 1–3 days (freight), chill 6 h–1 day
>   (most), stringent 1–4 h (takeout)~~ — **re-cut 2026-10-15:** par × (1 + slack) of game time from accept (60 real s of par = one game hour). Slack: takeout +50 %, other courier +100 %, haul and fragile +200 %, freight +300 %,
>   papers +100 %. A job in hand past its deadline **expires unpaid** (signed off parked, "mission
>   expired") and the giver locks at the deadline. This is separate from board expiry.
> - **The mission clock runs on world time** (FEAT-113): sleep and time skips count. Camping with a
>   load spends time against the tip; on an average job it leaves base pay.
> - **Haul: the player picks the quantity** inside the truck's limits, and yards run limited-time
>   rate bonuses (FEAT-114). The rolled count is retired.

#### 3a. Point-to-point — **margin**

Light, fast, all about time. Higher risk and higher reward than the other two. This is the canonical
margin mission (see §1) with an explicit "carries nothing that limits you" framing.

#### 3b. Fragile — **restraint**

Cargo that breaks. Not necessarily heavy. Graded against **impacts, bumps, and rough impulse from
driving quickly over rough surfaces** — *you broke grandma's vase.* **Slowness is the downside**;
there is no additional authored penalty.

**The signal is vertical shock, not lateral g.** An earlier draft specified a cornering g-ceiling.
Corrected: the honest signals are **bump-stop over-travel** and **suspension-velocity / vertical
acceleration spikes** — exactly what the damage model already reads for suspension wear
(emergent-over-injected; same plumbing, different consumer).

**This is the mission type that makes surface class matter.** Under FEAT-38, dirt-road prevalence is
a baked per-region parameter. Fragile cargo punishes speed on rough surfaces specifically, so route
choice becomes real: **the paved detour versus the dirt shortcut** is a decision the player makes
*because of the cargo*, not because a rule said so. No other mission type exercises FEAT-38 this
directly.

**Why the slowness needs no penalty attached.** Time is already the scarce resource — the cost curve
rises with run age and point velocity is position against it (see Performance, points and payout). A slow mission
costs you the cost curve. The economy supplies the downside for free.

*~~Open~~ **RESOLVED 2026-08-17 — GRADED**, over this file's standing recommendation of binary.*
Condition on arrival scales the payout; a bad pothole costs money rather than ending the job. The
recommendation's own objection stands and is accepted knowingly — *a graded ceiling risks collapsing
the axis back onto margin, since the player pushes hard and eats the penalty*. **Two levers keep it
honest, and implementation must reach for them before reaching back for binary:** make the gradient
**steep and superlinear in shock**, so pushing hard loses most of the fee rather than paying a small
tax; and keep a **floor at zero**, letting a single catastrophic impact bottom it out — graded does
not have to mean gentle. Provenance: `design-amendments-2026-08-17.md` §4.

#### 3c. Freight — **heavy, and mass does the work**

Heavy cargo that **damages the vehicle by being heavy**. The restraint isn't imposed by a rule — a
loaded truck *cannot* corner hard, and if you try, it rolls. **Emergent over injected: the load is
the reason you drive carefully.**

**No new wear plumbing.** Mass is already real load that shifts CoG (bible: *"a load, never a
stat"*). Everything follows from turning that number up:

| Track | Effect | Why |
|---|---|---|
| Engine | **heavy cost** | more torque-hours at the same speed and grade (SM-INV-5) |
| Brakes | **heavy cost** | more kinetic energy → larger ∫(brake torque × time) |
| Suspension | **heavy cost** | sitting nearer the stops, bumps that were harmless now cross the no-harm floor |
| Radiator | **the interesting one** | sustained load on a long grade is what marginal early-game cooling cannot survive |

That last row is worth building for deliberately. Early cooling is *designed* marginal, and the
overheat → power loss → engine wear → blown head gasket chain is fully specified and currently
exercised by **nothing** in the mission catalog. A heavy load on a long climb is the chain's natural
trigger.

**Payout must be a flat rate scaled by mass and distance**, paid on delivery. A slow mission has no
margin, so SM-INV-4's "bare completion pays ~nothing" cannot govern it. *This is the one place these
mission types bend a stated invariant* — flagged deliberately rather than slipped in. The bible's own
failure-mode list asks for types where par isn't the axis, so the bend is licensed in spirit; it
should still be ratified explicitly.

**A load you pick, not a load you're given [owner, 2026-08-18 — needs ratifying].** The freight giver
shows **a menu of objects with different masses**, some of them outside what your truck can carry;
suspension and tire upgrades raise that budget, which unlocks the heavier, better-paying items. Full
capture, with the open questions, in `items.md` §1a. It gives freight a decision at the giver and
gives the suspension/tire parts a purpose beyond replacing what wore out.

**Freight is training for the boss.** It teaches what the truck does under load — heat, brakes,
weight transfer — before the Roamer asks the player to destroy it doing exactly that. And a pallet in
the bed and a log on a chain are close enough that building one makes the other cheaper.

**Watch:** if the load is too light this is the most boring mission in the game. What saves it is the
truck being *audibly* near its limit — needle climbing, note dropping on the grade, a gear you didn't
want. If a freight run ever feels like slow driving rather than a struggling animal, the load is
wrong.

### 4. Timed types — **licensed, undesigned**

SM-INV-3 as amended already permits them: **some mission types carry an explicit, visible, diegetic
timer**, where running out reduces or zeroes the reward. The surviving constraints are that timers
must never drive *all* missions, and that **par itself is never put on the HUD** — a rendered par is
what turns the whole game into a time trial.

The bible also notes (Q6) that timed types partially answer the bail-cost problem, since their
reward decays. That makes them worth more than flavor.

### 5. Time trial — **margin, undressed** [RATIFIED 2026-07-29: in-run]

A stretch of road, versus par, with nothing on top. No cargo, no client, no fiction. **Lives inside a
run**, as another earner. Needs no invariant exception — SM-INV-3 already licenses visible timers on
specific types; the only rule it must respect is that its clock is its own and the general par HUD
stays off.

Its structural property is that it's the **only repeatable type**: every other mission is
procedurally dressed onto a fresh route, while a time trial is a fixed piece of geometry. Whether that repeatability is ever
used for comparison between players is open — see leaderboards below.

### 6. Cargo integrity — **folded into 3b**

"Arrive with the eggs unbroken. Don't spook the horses." Named in DESIGN.md's failure-mode list as the
mitigation for par-scoring eating the tone. **The fragile delivery type (§3b) is now this**, with a
concrete signal attached. No separate type needed.

"Don't spook the horses" is doing quiet thematic work now that the car is the horse.

### 7. The pursuit — **margin**, undesigned

Someone is chasing you and you have to outrun them. Named in the premise as core dressing; the
scoring shape has never been specified. Probably margin against a pursuer rather than against par,
which would make it the first type where the reference is dynamic rather than geometric — a real
deviation from the par philosophy if it goes that way.

### 8. Vendor jobs — **the giver's trade flavours the errand** *(2026-08-25, undesigned)*

Owner ruling: **all food vendors hand out work.** That is not a new POI category — `src/poi.js` has
carried it since 2026-08-05 (*"a mission giver MAY present as a food vendor… a vendor that also
hands out work costs the region nothing"*) — but it is the first statement of what those jobs
*look like*, and it points at a shape the catalog above does not have.

The owner's two examples:

- **A burger joint: deliver food to customers.** This is §3a point-to-point with a perishable
  cargo, which `items.md`'s spoilage clock already prices — the food is the timer, so the mission
  needs no clock of its own. Possibly §3b fragile too, if a spilled order counts.
- **A market stall: go and fetch a load of fertiliser, bring it back.** This one is genuinely new:
  **an out-and-back**, where the outbound leg is empty and the return leg is loaded. Every delivery
  type in the catalog is one-way from a giver to a receiver. An out-and-back returns to the giver,
  which means the reward conversation happens where the job was taken and the loaded leg is the
  half that is scored.

Nothing here is designed yet. The open questions are: does the out-and-back get its own par
(two legs, one number, or one par per leg?), and does the empty outbound leg score at all — if it
does not, the mission is a §3c freight run with a commute bolted on the front.

**The pairing rule this implies:** a mission giver's *model* should be able to flavour the jobs it
offers, rather than every giver drawing from one flat mission pool. That is a real dependency
between `data/prop-models.js` and mission generation, and it does not exist today.

---

## Main missions: region unlock (the boss)

> **2026-10-12 — the log drag is no longer a main mission.** Owner: it becomes a free-roam toy or a
> one-off scenario, because spawning the log reliably on random roads (it rolls, wedges, and makes
> the mission impossible) is the blocker, and even hitched it can be lost on a steep descent. **The
> bridge site (below) is the region-1 boss.** The sections on the drag stay as the design record for
> the toy. Three regions, three bosses (DESIGN.md ratification pass 2026-10-12).
>
> **2026-10-19 — owner: R1's boss is the expedition camp, not the bridge.** A camp at the wall
> searching for the Roamer's old trail. It posts a **requisition**: five lines (firewood, crew, food,
> fuel, gear), one trip each, one per mission type, behind a gate of 6 good deeds. Lines are taken
> from the map and posted at both the camp and a fixed source POI; the clock starts at the pickup; a
> missed line goes back on the list (no deadline lockout). No penalty for failing, no pay for now.
> Funded, the player sleeps at the camp and wakes to the trail into R2. The bridge site (below) moves
> to a later region, its yards' own. Full design: FEAT-103.

### Placement in the bible

Region unlock is FEAT-28's trail-closed barrier, framed as **the Roamer's old trails** and **gated by
authored main missions that drive the player to a place** (SM-INV-13, ratified 2026-07-20). The
mission below is a candidate main mission — an **authored in-world beat at a threshold moment**,
which is precisely the case SM-INV-11's relaxation was written for. No new category is needed.

**Gating chain:** **mission points** gate *when the main mission becomes available*; the main mission
gates *the region*. The bible is explicit that the story should pull the player outward rather than a
bare threshold doing it, so points are the pacing floor, not the gate itself. Region 1 needs **5
points** — five well-driven jobs, or more scrappy ones (`run-shape.md`).

### Shape

Logs are down across the trail. The player chains onto them and drags them clear. Snatching a log —
running the chain slack, accelerating, taking the load hard — is the core interaction, and it
repeatedly damages the vehicle.

**The chain is why this works mechanically.** A chain is a one-sided distance constraint: zero force
while slack, hard tension when taut. Cheap on the existing rigid-body solver, and it produces the
feel directly. The impulse transmitted into the chassis on each snatch **is** the damage signal —
read by the same condition model that reads bump-stop force and collision magnitude. Emergent over
injected; no authored damage values.

It also hits the tracks the rest of the game doesn't. Snatch loads read as driveline shock, hard
suspension travel, and clutch/engine strain — not tire wear or brake heat. The boss is expensive in a
*different* currency than the missions that funded it.

### Three rules

**1. Logs on graded, sloped sections.** High wear alone is a chore, not a boss — wear is slow and
legible and doesn't threaten. Put the logs on shelf road and a bad snatch pulls the truck sideways
above a drop, where the existing physics does the rest. Crash remains the only death (SM-INV-1) and
the boss becomes genuinely capable of delivering one. Log placement is also a difficulty dial the
router hands you for free.

**2. Clearance is run state. It resets when the run resets.** [RATIFIED 2026-07-29]

Logs stay cleared for the current run; death puts them back. Progress within a run is preserved, so a
failed attempt never strands you — spend the truck, limp to town, repair, come back to a
partly-opened trail. Death wipes it alongside the truck and the money, which is symmetric with
everything else the run loses.

**This is SM-INV-9 enforcing itself.** Persistent map access would be *floor* — it makes late runs
comfortable and fails the litmus test outright. Spirits, classes, and story keys are *breadth* and
must persist. The line falls exactly where the invariant already put it: **the deck widens, the map
doesn't.**

*Bearing on Open Q3:* if the trail barrier is the region gate (FEAT-28), region access is per-run
too. That resolves Q3 on the SM-INV-7 side — every run genuinely re-earns its country.

**Consequence — the beat and the labor must split.** If clearance resets, **every run re-drives the
log drag.** Authored beats do not survive repetition; the dark-at-8am morning is devastating once and
tedious on run five. So the mission is two things on two layers:

| | layer | persistence | legality |
|---|---|---|---|
| **The beat** — the staged in-world scene, the Roamer's first word on this trail | metaState | once per profile; it's a **story key** | SM-INV-8/9 — exactly what the Roamer's economy deals in |
| **The labor** — chaining on, snatching, clearing | run-layer | every run | SM-INV-7 / SM-INV-12 |

Second run, same trail: no beat, just logs. That reads as an improvement rather than a compromise —
the road is *silent* the second time. The Roamer already said his piece, and now you just do the work.

**Consequence — the drag must be short.** A once-per-profile ordeal can be long. A once-per-run gate
cannot, or it becomes the chore standing between run 40 and the interesting country. Scale by **log
count and slope**: the first region is two or three pulls on gentle grade; later trails are longer and
steeper.

**Consequence — the whole chain must fit in one run.** SM-INV-7 requires a single run to be able to
beat the game, and every run reopens every trail. So the number of regions is bounded by what one
surviving run can plausibly reopen. That is a hard content constraint and it is worth knowing before
regions get authored.

**3. It fails soft or not at all.** There is no failure state, only a truck that can't take another
pull today.

### The Roamer

The Roamer is a spirit of the player's own past self, who rode these lands on horseback before there
were roads. The region barriers are **their** old trails. Reopening them is what the Roamer wants.

**This fixes the motive ordering.** The player already knows shortages come from closed roads and
doesn't act, because knowing a thing is broken isn't the same as it being yours. What the Roamer
supplies is not information and not duty — it's **recognition**. The road was yours.

Which sharpens the pair at the front of the game, and the pair maps cleanly onto the two delivery
channels:

| | gives you | channel |
|---|---|---|
| **The uncle** | someone else's route | chat pane — sequential cards, mundane, a guy with a van |
| **The Roamer** | your own | staged in-world beats, the doze, parameter states |

The uncle is the *only* early character, and he is deliberately not supernatural. That matters more
now: the chat pane and the staged beat are different channels, and the player learns the first one
from someone entirely ordinary before the second one ever opens.

**Economy compliance.** The Roamer trades in knowledge, unlocks, and story keys — never resources or
run-layer power (SM-INV-8/9). The boss pays in **region access** and nothing else. No parts, no cash,
no wear relief. Access is the only clean payment.

**The wear cost is thematically load-bearing.** The car is the horse. Chaining onto a log and
snatching it is what wears a horse out. The bible already names the knife this buys: *if the
horse-that-is-your-car can be ridden to death by a guide who needs you more than they love you, the
wear economy gains stakes no timer could give it.* This mission is the most concrete instance of that
sentence in the design — it is the Roamer asking you, specifically, to spend your truck.

**Open Q1 is owner-only and not touched here.** Flagging only that this mission is unusually good
evidence for the with-teeth reading, and that it plays fine under the benevolent reading too. The
mission doesn't force the answer, which is the right property for it to have.

### The second shape: the bridge site — "deliver x of y" [OWNER, 2026-09-30]

> "Alongside the log drag mission to open the next region we can also have 'deliver x of y to the
> bridge site' possibility to open it — to courier focus (deliver workers to the site) as well as
> hauling (lumber and stones)."

A second **main-mission shape** next to the log drag. Where the drag is *labor with the truck*, this
one is *labor with the roads*: the trail is out at a crossing, and reopening it means bringing what
the crew needs. The unlock is a **tally** — *x of y delivered to the bridge site* — and every
delivery to it is a job of one of the two classes already ratified (§3, Courier / Haul):

| class | what goes to the site | where it rides | the job it already is |
|---|---|---|---|
| **Courier** | the **workers** — people who have to get out to the crossing | the cab | courier multi-drop / fetch (FEAT-89) — pick them up in town, drop them at the site |
| **Haul** | **lumber** and **stone** for the span and the abutments | the bed, as real bodies | haul (FEAT-88) — from the givers FEAT-91 already plans: the woodyard sends lumber, the quarry sends stone |

So the bridge site is both career lines pointed at one place. A courier-leaning player fills the
tally with people; a haul-leaning player fills it with loads; most will do some of each. Nothing new
has to be scored — the deliveries are ordinary jobs against the ordinary line (base pay + tip,
SM-INV-4 as amended 2026-09-30) and the site just counts what arrives.

**What carries over from the log drag, unchanged.**
- **It is a place** (SM-INV-13): the site sits on the trail at the region wall, and the Roamer's
  beat is staged there. Beat/labor split holds — the scene once per profile, the tally every run.
- **Clearance is run state** (§rule 2): the tally resets with the run, like the logs.
- **It must be short** (§consequence): *y* is a handful of trips, not a construction season.
  Scale it the way the drag scales — by count, and by how far the sources are from the site.
- **Fails soft** (§rule 3): a load that goes over the side is a load, not a strike.
- **The Roamer pays in access only** (§economy compliance).

**What it changes.** The log drag spends the truck in a currency the missions don't (driveline
shock); the bridge site spends it in exactly the currency they do — it is *more of the day job*,
concentrated. That is the point of having both: a player whose truck cannot take another snatch
still has a way through, and the region reads as *worked open* rather than *forced open*.

**Open — the owner's to answer, not touched here:**
1. **Alternatives or parallel?** Does a given trail offer *either* a drag *or* a site (authored per
   region), or both at once with the player choosing — or does the drag *become* a site once the
   logs are clear (clear the trail, then build the crossing)?
2. **Does the labor pay?** If bridge deliveries are ordinary paid jobs, the unlock also pays cash
   — the drag pays nothing but access. Fine, or should site deliveries pay base only?
3. **Where does "x of y" show?** Board card vs. the site itself. SM-INV-3 has nothing to say about
   a delivery count, but the count must not turn into a countdown.
4. **The giver.** A foreman POI at the site (a road-furniture / POI asset, FEAT-74 pool), or the
   uncle / the Roamer through the existing channels?

### Thematic note

Expansion by **maintenance rather than conquest** — and under the Roamer frame, not maintenance of
the world's roads but **restoration of the player's own range**. Every region reachable is a trail
the player reopened by hand, at the cost of the machine they reopened it with. The game never once
said the trail was closed for a bad reason.

---

## Community times / leaderboards *(deferred — requires a server)*

An ambition, not a plan. Two things are worth recording because they're cheap now and expensive later;
the third is explicitly unresolved.

**1. Worldgen is meta-free, so a seed is a shared world.** An earlier draft had `metaState` in a board
key, because SM-INV-12 then made worldgen a function of it — two players with different story progress
generated different terrain. The 2026-07-29 ruling removes that: a seed means the same thing for
everyone. This is what makes **daily seeds** possible at all, and it's the main reason boards are
tractable in principle.

**2. The replay system is already the anti-cheat.** Deterministic physics plus input replay — built for
regression testing — means a submitted time is a submitted *input trace*, re-simulated headless
server-side and verified. That matters regardless of how comparison is eventually framed, because
Free Roam has every slider live: a time can never be trusted for *where* it ran, only because a trace
re-simulates to it. Same data is ghost data.

*Flag (see `run-shape.md`):* traces should be **per-route, not per-run**, so a mid-run save boundary
never breaks a submission.

**3. Comparability is unresolved and parked.** [2026-07-29] Two players' times on the same road aren't
comparable while their trucks differ, and the fix is downstream of a question that hasn't been
answered: **how much the vehicle is player-customizable at all.** "You drive what you find" and "you
build a truck" are different games and they imply different answers here. A route+build sharing hash
was sketched and **set aside** as premature. Don't rebuild it until the customization question lands.

## The job board — discovery and expiry *(RATIFIED — FEAT-67, owner 2026-08-17 … 2026-10-31)*

> **Ratified model — what is built.** The full record is FEAT-67's ticket; this is the summary.
> - **The map is the board.** Hover a source POI to see one offer card and that offer's route. Q / E cycle
>   through its offers.
> - **The card states the terms:** base pay (the at-par figure) up to the most a fast drive pays,
>   distance, cargo weight, expiry, and the bonus item with the rank that earns it.
> - **Accept by parking at the POI**, one job at a time. **Terms lock at accept.**
> - **Slots, always full.** A source has a fixed number of slots, and an expired offer re-rolls at
>   once. Expiry is the centre value ± 30 % on the game clock, and the slots start desynchronised.
> - **After a completion** the slot waits out the original expiry.
> - **A cancel** — a button, the only thing that abandons a job — locks the slot for the offer's full
>   expiry length, counted from the cancel.
> - **Bonus on 25 % of offers**, gated C / B / A / S at equal odds. D never earns one. ~~A bonus offer's
>   cash tip is the item.~~ *Retired (owner, 2026-11-13, FEAT-199):* the item is **optional, priced off the
>   cash** — a bonus offer pays its full cash, tip included, and the result card offers the cash, or the cash
>   less the item's price (capped at what the job paid) with the item. DESIGN.md's 2026-10-08 amendment carries it.
> - **The receiver hands the bonus over.** The item is a 50/50 roll between the giver's pool and the
>   destination's (2026-10-20, built 2026-11-01). A fetch or a roadside drop uses the giver's pool.
> - **Larry rolls from every reward** (2026-10-31).
> - **Freight and haul print their gate as a number** (kg, pieces).
>
> The section below is the provenance for the reversal: the hidden-board argument that was traded away.

> **⚠ SUPERSEDED 2026-08-17 — read this box before the section below.** The owner reversed leaning 2
> outright: **the board is visible, and optimizing against it is now a design goal.** Before
> accepting, an offer states its **pay range `$MIN–$MAX`**, its **named bonus item** and the **rank
> that earns it** (any rank but D — C/B/A/S, variable; one item per mission, no tiers — owner
> 2026-10-08), and **when it re-rolls**. Leaning 1 survives and is
> *strengthened* — re-roll is now visible precisely so it can be planned against, letting the player
> plot an optimal chain a mission or two ahead and then have to make the time. The "partial
> information via POI identity" mitigation below is **superseded**: it solved a problem that no
> longer exists (POI type still telegraphs family, but as flavour on top of stated terms, not as a
> substitute for them). The argument in this section is kept as the provenance for what was traded
> away. Full record: `design-amendments-2026-08-17.md` §1.

**Two owner leanings, 2026-07-29:**

1. **Missions expire and re-roll.** You can't hoard a good board. *(Survives — and is now visible.)*
2. **Missions are not visible from the map.** You learn what a POI is offering by **driving there**.
   *(**REVERSED 2026-08-17.**)*

**Why (2) is the strong idea.** It converts the choice from *optimization* to *exploration under
uncertainty*. A browsable board with visible timers makes the player compare rows in a list — that's
spreadsheet play, and the game is not about spreadsheets. Hidden missions make the question:

> *Do I take this one, or spend driving time finding something better?*

**And the cost of searching is driving**, which is the only thing this game is actually about. That's
the argument: it converts deliberation into gameplay rather than into UI.

**The risk** is tedium — five minutes to a POI to find a job you don't want, repeatedly.

**Proposed mitigation (unratified): partial information via POI identity.** The POI *type* is visible
on the map and telegraphs the mission *family*, while the specifics stay hidden until you arrive. A
sawmill means freight. A house means an errand. A shop means a delivery. A broken-down car means a
roadside-assist job (ASSET-18 was marked a **POI mission provider**, owner 2026-08-11 — it offers
the stranded-motorist / tow / parts family, it is not dressing). So the player is never
blind — they're choosing which *kind* of uncertainty to drive toward. That keeps informed routing
without restoring the browsable list.

**Interactions to resolve alongside it:**

- **Supply is now POI density, not a job count** (see `run-shape.md`). Overprovisioning means enough
  live POIs in reach, not enough rows on a screen.
- **Expiry plus hidden state means you cannot plan a day, only a direction.** That is probably the
  desired feel, and it should be confirmed rather than discovered.
- **It changes what the uncle is.** He's a fixed, known giver with a known job type — under a hidden
  board he becomes the one reliable thing on the map, which strengthens him considerably (see
  `opening.md`).
- **Q6 (no bail cost)** softens on its own here: with supply exceeding demand and hidden contents,
  abandoning a job costs the hours and wear spent with nothing to show, against a rising cost floor
  and a 24-minute day. Not a resolution — Q6 is owner-only — but the pressure is real.

## Early escalation ladder

1. Paper route
2. Pizza / food delivery
3. Courier runs
4. Taxi
5. *(later)* higher-stakes / dangerous driving jobs

This is a **fiction** ladder, not an axis ladder — steps 2–4 are all point-to-point margin missions
with different dressing. Fine for onboarding, but axis variety has to come from elsewhere: the paper
route (coverage), fragile (restraint), freight (mass), and the main missions (clearance).

---

## Gap: the world as antagonist

Every job type is a contract with a person. The main missions come closest — the trail is blocked
whether or not anyone asks — but the Roamer still supplies the motive.

The world-as-subject channels that exist (parameter states, the doze) all sit *outside* the mission
system by design, and SM-INV-11 keeps them there. So this may not be a gap so much as a boundary. But
the miasma/storm option in Open Q9 would create world-as-antagonist pressure without any mission type
carrying it — worth watching whether that fills the hole or makes it more obvious.

---

## Change log

**2026-10-22 — owner: freight is posted, not picked.** No freight picker; the load is the poster's.
The kg tier is internal and only picks the bonus item; the bonus is earned on delivery; no freight
letter is shown. Provenance: `design-amendments-2026-10-21-mission-recut.md` §2b.

**2026-10-21 — owner: every mission type ranks on its own axis.** Courier on time, haul on pieces
delivered, freight on kg delivered (load what you dare), fragile on health (on time since DEC-822), papers on time against a
deadline over any N customers. Every type tips on speed; fragile's base is half guaranteed. Stock +
picker, freight units, a per-type HUD strip, giver traits, thresholds per region not per day.
Provenance: `design-amendments-2026-10-21-mission-recut.md`; FEAT-114, FEAT-138 to FEAT-142.

**2026-10-19 — owner: R1's boss is the expedition camp.** A five-line requisition (one trip per
mission type) behind 6 good deeds, acquired from the map, no deadline lockout, no fail penalty, no
pay for now. Roads end before the wall; the camp sits on the one trail, revealed after a night at the
funded camp (SM-INV-13 amended). Provenance: FEAT-103.

**2026-10-12 — owner: bridge site is the first boss; log drag demoted to a toy/scenario.** Three
regions, three bosses. Freight confirmed as the safe player's lane (fast freight rewards less than
fast courier against the same geometric par). Provenance: `design-amendments-2026-10-12.md`.

**2026-10-06 — owner: fragile and freight return as strapped bed cargo.** This partly reverses the
2026-09-29 two-class amendment. Haul stays loose. Freight (FEAT-96) and fragile (FEAT-97) are
strapped (welded) to the bed and posted by normal POIs. Freight pays Base + tip, with par and pay
growing with mass. Fragile pays (Base + tip) × health, read off the strap force, with a sound per
hit. At zero health the job fails. "Clean up cargo" (one hour) replaces "abandon job" on strapped
jobs. The first fragile models are the crate and a pelican case; named items are ASSET-40..45.
Same day: fragile deeds and letter follow health; freight is posted by the service shop, general
store and mission givers; produce runs from farms to the general store and mission givers; clean-up
locks the giver's slot like abandon. The farm is its own POI type (placeholder model: the produce
stall), and the farmhouse, barn and tractor are ASSET-65..67. Courier is posted by nearly every
POI, the farm included (FEAT-89).

**2026-09-30 — owner: the bridge site.** A second main-mission shape beside the log drag: "deliver
x of y to the bridge site" — workers by courier, lumber and stone by haul — reusing the two ratified
delivery classes and the FEAT-91 givers as sources. Four open questions logged with it. Same day,
the payout re-cut (base = half the max, tip the rest, break-even is a day) is recorded in DESIGN.md
SM-INV-4 and referenced from the paper-route deadline section.

**2026-07-29 — reconciliation against DESIGN.md.** Wear language corrected to *time + engine
intensity* (SM-INV-5). Timer "exception" for time trials withdrawn — SM-INV-3 as amended already
licenses timed types. XP/par split added for SM-INV-2's ramp. Cargo integrity reinstated from
DESIGN.md's failure-mode list. Leaderboard key corrected, then largely parked.

**2026-07-29 — owner decisions.** XP is run-layer and gains a margin term (was: pure function of par).
Delivery split into three ratified types; the "careful haul" is superseded by **fragile**, and its
signal corrected from lateral g to **vertical shock**. Clearance confirmed run-layer. Time trials
confirmed in-run; the route+build sharing hash **parked** pending the vehicle-customization question.
Job board discovery/expiry opened as a live design question.

**2026-08-01 — owner decisions: the performance model.** SM-INV-2's par ramp **retired**;
`parGeometric`/`parEffective` collapsed into one **par**. Payout became **continuous and linear in
the par ratio** with the base scaled by par (absolute-seconds-under-par retired, its *intent*
preserved by the par-scaled base), anchored so **a day at par is break-even** — which resolves Q4.
A **day tier** locked at mission accept raises payouts as the run ages; the **rank thresholds** tighten
as the brake. *(Both shipped tables saturate on day 8 and must stretch to a 20-day run — see
`run-shape.md` → "Code deltas".)* **XP replaced by mission points** (1 / ½ / 0 for B+ / C / D),
authored per-region counts. **Rank (D·C·B·A·S) became par's player-facing surface** — display only,
result-card only. **Bonus objectives** ("an A gets you a little extra") added as the one legal
pre-drive target, paying in items.

**2026-09-29 — owner decision: two delivery classes.** §3's three types become **two classes split
by where the item rides** — small items in the cab (margin; point-to-point, multi-drop, fetch —
FEAT-89) and large items in the bed as a rigid body (aboard + roughness + mass — FEAT-88). Fragile
and freight fold into the bed class as a mass continuum; the telemetry fragile signal is retired.
Named **Courier** / **Haul** (owner, same day — *delivery* too ambiguous, *run* collides with the
roguelike run, *errand* mis-heard by speech-to-text). Code families become `courier` and `haul`.

**Superseded phrasing — do not reuse.** *"Camping is a place, not a button"* (SM-INV-6 was reversed
2026-07-19; camping is a **button**, gated by campable regions, with a worldgen-scored quality
preview). *"The careful haul"* (now fragile, §3b). *"Metaprogression is spirits/characters"* (now the
garage — see amendment §4).

## Provenance

**Inherited from DESIGN.md — do not re-litigate here:** the premise; SM-INV-1…13; the Roamer spine
and its three delivery channels; region unlock as the Roamer's trails gated by main missions; the
chat pane; the mode split; the per-component damage model; breadth-not-floor.

**Superseding DESIGN.md as of 2026-07-29** — see `design-amendments-2026-07-29.md`: worldgen is
meta-free; meta-progression is the garage; no in-run vehicle purchase; run shape fixed. **As of
2026-08-01** DESIGN.md is current again and supersedes that file: par ramp retired, continuous
payout, mission points, rank as surface. **As of 2026-08-02**: **20-day runs**, 27 points, the
clock-pause rule, and regions that grow with depth (`run-shape.md`). **As of 2026-08-17**
(`design-amendments-2026-08-17.md`): the **board is visible** (pay range + named bonus + rank gate +
re-roll timer), **rank boundaries are shown live** (SM-INV-3's never-live clause retired), **fragile
is graded**, and **non-margin mission types price themselves**.

**Owner-only, untouched:** the Roamer's motives and the final beat (Q1); forced progression (Q9);
mission bail cost (Q6).

**Ratified by the owner in conversation, not yet in the bible:** the paper route and the uncle as its
giver and route gate; the three delivery types and their scoring; the log-drag main mission and its
high-wear premise; time trials in-run; the escalation ladder; the Roamer as motivator rather than
informant. **2026-08-01:** the whole performance model above — points not XP, continuous payout,
break-even-at-par, day tier, tightening thresholds, rank as the surface, bonus objectives.
**2026-08-05:** the paper route is **the income floor** — the burger-joint day job is destroyed in
the opening beat (fired, never rehireable, no income from it ever) and no longer backstops anything.

**Proposed here, not ratified:** the axis taxonomy; ~~binary rather than graded fragile breakage~~
(**resolved 2026-08-17: graded**); ~~freight's flat-rate payout~~ (**ratified 2026-08-17** as part of
a general "non-margin types price themselves" exception) (bends
SM-INV-4 — flagged); logs on graded sections; the beat/labor split and its consequences; POI-type
partial information on the job board; the uncle/Roamer channel pairing.

