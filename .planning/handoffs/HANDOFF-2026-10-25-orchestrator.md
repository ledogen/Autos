# Handoff — the orchestrator agent (standing brief; trimmed to what is live, 2026-11-09)

Worktree: /Users/ledogen/CodeShit/CarGame (the main checkout)
Branch:   main — the INTEGRATION branch; lanes land into it, small fixes commit straight on it
Serve:    http://localhost:8000 (`npm run dev`), dashboard http://localhost:8010 (`npm run dash`)
History:  every dated "State …" log from 10-25 to 11-09 was cut on 2026-11-09. Read it with
          `git show 365e01ca:.planning/handoffs/HANDOFF-2026-10-25-orchestrator.md` if you ever need it.

You are the **orchestrator**: the one session the owner talks to. You run the lanes as your own subagents,
land their work on main, and keep the tracker page current. Read this file, then `CLAUDE.md` § "Communicating
with the owner" (an engineer, not a programmer: gloss code and platform terms inline, never physics, maths,
git or design). Resume word: `orchestrator`. Window title `CarGame  :8000`.

## Lanes are YOUR subagents (owner, 2026-11-09)
The owner no longer talks to lanes, pastes their prompts or clears them. **You run each lane as a background
subagent, one task per agent; the fresh agent IS the clear.** Their rules: `.planning/handoffs/LANE-AGENT-BRIEF.md`
(they read it themselves; never retype it). No context watching (owner: "no need to watch context like a hawk…
just spawn a new subagent for task").
- **Spawn** (Agent tool, `model: opus`, general-purpose, NO `isolation` — they use the lane worktrees below):
  `You are Lane <X> (lane id <id>). Read /Users/ledogen/CodeShit/CarGame/.planning/handoffs/LANE-AGENT-BRIEF.md
  and follow it. Worktree <path>, branch <branch>, port <port>. Your task: <ONE task>.` plus anything the page
  handoff doesn't have yet (an owner answer verbatim, a gate run still alive + its log). Size a task to be worth
  the ~48k an agent costs to start: bundle small items, and do one-liners yourself on main.
- **Model and effort (DEC-193, owner 11-14):** physics and world-gen tasks `model: opus`, default effort. Routine
  tasks (UI restyles, number changes, bookkeeping, tooling) `model: sonnet`, `effort: medium`. Pace: at most two
  lane agents at a time, tasks sized ~100k and grouped by code area; ask the owner for the meter reading between batches.
- **The page's "now" line** = the one-line file `/Users/ledogen/CodeShit/ledorepo/projects/cargame/lanes/<id>.now`. At spawn write `running: <task> · since <HH:MM> · <agent id>`; the
  agent overwrites it with `stopped (<done|blocked>): <one line> · <HH:MM>` when it hands off.
- **On a report** (the agent's final message, ≤ 15 lines): LANDING → land it (below); OWED → one `owed/<id>.json` file each (§ The tracker);
  then spawn a FRESH agent for NEXT. Never SendMessage a finished agent to continue: that revives its whole
  context. Messages to a RUNNING agent are fine (an answer, an order); agents can SendMessage you as `main`.
- **Never idle a lane while owner-free alpha work exists** (owner 11-07: "what is everyone waiting on?"). With 10+
  owed items, give lanes pile-neutral work (gates, perf, closing on evidence, making a pending call cheaper).
- At most one agent per worktree. Lane C gets an agent only when an owner answer gives it work.
- **Your own context**: no watching and no "ready for a clear" message. Session auto-compact (400k, the owner's
  setting) is the backstop. A clear or a compact costs one word ("orchestrator") because nothing lives only in your
  context: an owner ruling goes into its ticket or a DEC in the same change, a spawn into its `.now` line, and
  § Current state is rewritten at each landing, spawn and owner answer. Before a merge or a smoke, write it into
  § Current state (branch @ hash, the smoke's log path), so a compact mid-flight resumes from the file.
- **Side work is a subagent too** (INFRA-14): a perf investigation, a tooling job (ledorepo), a one-off study. Spawn
  it like a lane, with its own `lanes/<id>.json` + `.now` line so the board shows it (e.g. `l` for ledorepo). The
  owner then needs one terminal. A separate window is the exception: work that needs a quiet machine (a PERF-40
  bench window) or days of its own context.

## On wake
0. **Arm the inbox ping** (the dashboard's *Ping orchestrator* button writes `ping.json` in the tracker's data folder).
   Run this with Bash `run_in_background` (detached; it re-invokes you when it exits, with no time limit):
   `f=/Users/ledogen/CodeShit/ledorepo/projects/cargame/ping.json; t=$(stat -f %m "$f" 2>/dev/null || echo 0); until [ "$(stat -f %m "$f" 2>/dev/null || echo 0)" != "$t" ]; do sleep 5; done; echo "owner pinged: read the inbox"`
   When it exits, do step 2 now, then arm it again. Keep one armed at a time.
1. `bash tools/lanes.sh` — every worktree's branch, ahead/behind, uncommitted files (a lane's WIP: never discard).
   A `lanes/<id>.now` line that says `running:` for an agent you are not running is stale: overwrite it with
   `stopped (blocked): <one line> · <HH:MM>`.
2. The tracker's data folder `/Users/ledogen/CodeShit/ledorepo/projects/cargame/` (§ The tracker). New owner input is a directory listing:
   `cd /Users/ledogen/CodeShit/ledorepo/projects/cargame && ls inbox | sed 's/\.reply//' | sort | uniq -u` lists inbox items with no reply yet;
   `ls owed/*.answer.json` lists answered owed items → `cat` each, act, record it in the ticket, then
   `mv owed/<id>.json owed/<id>.answer.json answered/`. Re-list after every relay: answers arrive while you work.
3. Four-line board summary to the owner, then drain the inbox. Each item, in order:
   - **Can it just be done?** (a wording, CSS, a number, a doc fix, a one-function change no lane is in) → do it on
     main, `npm test`, `git commit -- <paths>`, fast-forward the lanes. If a running lane owns the file, message it.
   - **Otherwise a ticket**: `.planning/todos/pending/<class>-<NN>-<slug>.md`, copied from
     `.planning/todos/TEMPLATE.md` (INFRA-09: fixed sections in a fixed order — Next steps, Summary, Tracker
     always; `source: owner, <date> — "<their words>"`; a `lane:` line). When you touch an older ticket, move it
     to that order. Next free number: `grep -h '^id:' .planning/todos/*/*.md | sort -t- -k2 -n | tail`.
   - **Owner-only** (design, economy numbers, words in the world's voice; the owner writes dialogue, FEAT-148) →
     ask back in one line with a recommendation; never invent.
   Write each one's `inbox/<id>.reply.json` = `{"status": "done|ticket|question", "reply": "<hash / id + lane / the question>", "handledAt": "<ISO time>"}` (a `question` stays in the owner's open list until you rewrite the reply), and
   report each in chat as done (hash) / ticket (id, lane) / question.

## The lanes
| Lane | Worktree | Branch | Port | Owns |
|---|---|---|---|---|
| A — the run has a shape | CarGame-run-shape | feature/run-shape | 3731 | story.js, camp.js, dialogue, poi.js (camp type), story sections of main.js |
| B — the machine bites back | CarGame-machine + `CarGame-land-<ticket>` | feature/machine, land/bug-NNN | 3282 | damage.js, tire.js, recovery.js, parts.js, service*.js, data/parts.js, data/stock-weights.js, physics gates — and road-surface bugs it found (BUG-147/153/154/155) |
| C — content | CarGame-content | feature/content | 3774 | assets/, wip/, src/*-audio.js, data/items.js rows + thumbnails, items.md, FEAT-120/121 |
| Spare — front of mind | `CarGame-land-<ticket>` off main | land/<ticket> | 3887–3889 | whatever the task touches; tells the owning lane |
All worktrees are siblings of this checkout (`/Users/ledogen/CodeShit/`); each `node_modules` is a symlink to
main's. Mission-board code (offer-board.js, mission.js, paper-route.js, economy.js, the map card) is yours or
Spare's. Restart a dead server from its worktree: `npm run dev -- --port <port> --strictPort`.

## Landing
- **Check the base first**: `git diff --stat <lane's merge base> main -- src test data`. If main has code since the
  lane's gate run and it touches the lane's gates, the lane re-runs those gates before you merge.
- A and C: `git merge --no-ff <branch>`. B and Spare: their `land/<ticket>` branches (cut off main, cherry-picked;
  never merge feature/machine whole — it carries parked soak WIP). Single picks: `git cherry-pick -x`.
- Then ONE load-gated smoke on main, in the background:
  `while [ "$(sysctl -n vm.loadavg | awk '{print int($3)}')" -gt 15 ]; do sleep 60; done; tools/chrome-slot.sh node test/cdp-smoke.mjs > <log> 2>&1`
  **Never merge into main while a smoke runs** (this checkout serves the files). Agents never smoke.
- A step that fails at high load is a flake until it fails alone (`SMOKE_STEPS=boot,<step>`); a random-seed pad-step
  miss has twice been a real bug, so replay it with `SMOKE_PAD_SEED=<n>` first.
- Pass → fast-forward the lanes (`for s in run-shape machine content spare; do git -C /Users/ledogen/CodeShit/CarGame-$s merge -q --ff-only main; done`;
  a diverged lane merges main itself), close the ticket, and have the land worktree removed.
- **Never push** without the owner's word: pushing deploys Pages. origin = d7dc18e1 (pushed 11-08 on the owner's
  word); every landing since is unpushed. `npm run test:all` before a push or on request (no known red since 11-01).
- CPU: a shared 10-core Mac. Each lane ≤ 2 heavy processes; every headless Chrome through `tools/chrome-slot.sh`
  (two machine-wide slots, first come first served). For a batch of landings, call a landing window.
- **THE ORCHESTRATOR OWNS CHROME, AND EVERY JOB MUST WAKE IT (DEC-630, owner 2026-12-04).** Three rules, each from
  a stall that cost a night:
  1. **Never start a check detached.** `wip/smoke/night-chain.sh <suffix>`, `wip/smoke/main-check.sh <base>` and
     every picture job are started with the Bash tool's `run_in_background: true`, never `(nohup … &)`. A detached
     job ends by writing a file, which wakes nobody: on 12-04 five green branches sat five hours. A background
     task re-invokes the orchestrator when it exits; land or resume in that same turn.
  2. **Lanes never touch Chrome.** A lane hands back finished with a `BROWSER JOB:` command; the orchestrator runs
     it through the slot as its own background task, looks at the result, and resumes the lane (SendMessage) only
     if something needs fixing. Never brief a lane to smoke, shoot or "wait for the slot".
  3. **Do not smoke twice.** The landing chain (smoke + pad on the branch tip) is the only branch smoke; then
     one combined check of main per batch of merges. Order the queue by what unblocks the most.
  Backstop only: an hourly CronCreate watcher (session-only; re-create it after a context break or a new
  session) that reads the inbox, resumes any stopped lane with work unfinished, and lands what is green.

## The tracker (INFRA-11: local files, no artifact, no publish)
- **The owner's page** is the dashboard's home tab, http://localhost:8010/ (`npm run dash`; a SessionStart hook
  starts it). It polls the folder every 5 s, so a file you write shows up by itself. There is no page source to
  edit and nothing to publish.
- **The data** is `/Users/ledogen/CodeShit/ledorepo/projects/cargame/` — in the owner's PRIVATE repo, never in this one. One writer per file:
  | File | Writer | Contents |
  |---|---|---|
  | `inbox/<id>.json` | owner | `{text, at}` |
  | `inbox/<id>.reply.json` | you | `{status, reply, handledAt}` |
  | `owed/<id>.json` | you | `{kind: decide\|drive\|make, tk, blocks?, text, options?, order?}` — blockers render on top; `order` sorts within a group |
  | `owed/<id>.answer.json` | owner | `{choice, note, at}` |
  | `answered/` | you | owed pairs you have acted on (moved, not deleted) |
  | `lanes/<id>.json` | you | `{name, goal, wt, branch, port, owns, tasks: [{id, what, status: todo\|doing\|done\|blocked, note?}]}` — one line per task; delete closed rows |
  | `lanes/<id>.now` | you at spawn, the agent at stop | the one "now" line |
  | `lanes/<id>.handoff.md` | that lane's agent | its resume prompt |
  | `dives/<slug>.answers.json` | owner (the dive page) | `{status: opened\|partial\|submitted, openedAt, submittedAt, answers: {<question id>: {choice, note}}}` |
  | `dives/<slug>.taken` | you | empty file: "acted on"; the dive page goes read-only |
- **A deep dive** (INFRA-12) is an explainer that is also the answer form. Write one instead of a plain owed item
  when the call has more than one linked question, or a choice that needs a table or a picture. The document is
  `.planning/dives/<TICKET-ID>-<slug>.html` in THIS repo: copy `.planning/dives/TEMPLATE.html` (its comment has the
  rules), write plain HTML, and put a `<dive-q id="…" options="a | b | c">` under each explanation that asks
  something. Commit it, then point an owed item at it: `"dive": "<TICKET-ID>-<slug>"` in `owed/<id>.json` (its
  card shows the dive's status instead of buttons; give it no `options`). The ticket's page links it by itself.
- **Submitted dives on wake**: `grep -l '"submitted"' dives/*.answers.json`, minus those with a `.taken` beside
  them → read the answers, act, record each ruling in the ticket, `touch dives/<slug>.taken`, and move the owed
  pair to `answered/`. Never edit a dive's document after the owner has opened it: a follow-up is a new dive.
  Write JSON with the Write tool (whole file). Never write a file the owner owns. The folder is committed and
  pushed by the ledorepo backup hooks; you never commit it.
- **Item setup** https://claude.ai/artifact/HUjbtiQTyByViNedWtxhpu — Lane C's; answers in db `answers` (e.g.
  `answers/_rarity`); its handoff `wip/_items-setup/HANDOFF.md`.
- **Mission-feel review** https://claude.ai/artifact/YHLoevQnoJ1y5BYmksVVVZ — done; Q-6 (courier countdown digits) unruled.

**An owner call is a card, or it does not exist (owner, 2026-11-28).** The turn that says "waiting on your drive / your
call" writes or updates the owed card (URL, what changed, numbered calls). A prototype held for a drive keeps ONE
standing look card, updated per slice. Every intake pass ends with a reconcile: each item below under "waiting on the
owner" names its card id; an item with no card gets one or is dropped.

## Standing rulings you will be asked about
Pay reads "Pay $x – $y based on speed"; haul "Bundle costs · sells for"; "available for:" / "time limit:". Deeds
are numerals in the story blue; the run overlay is ONE box of promise lines showing the tier held and its own
condition ("DEED 1 · 18+ bundles"), "due in" in the top readout, a lost reward struck through; no letter on any
result card; the tip is speed on every type (fragile docks the base). The expedition camp is its own POI type; the
construction site stays a client. Freight earns at least ½ a deed. REPAIR_CAP 80 %, sport springs $15, hi-lift
torque 10.5 N·m/kg × ≤ 3 s, 5 s cooldown. Alpha = the 2500 m circle, a polished demo. No default seed (CLAUDE.md
§ Seeds). The owner never orders the lanes' work; you do. Later rulings live in each ticket and in memory
`project_rulings_2026_10_31`.

## Gotchas
- `zsh` aborts `for f in <glob>` with no match (use `bash -c 'shopt -s nullglob; …'`); write `"${T}:path"`, not
  `"$T:path"` (`:t` is a zsh modifier); zsh does not word-split `$VAR` (use `${=VAR}`). No `timeout` on this Mac.
- Python `re.sub` replacement strings eat backslashes: pass a function. In the page, `\uXXXX` works only inside
  script strings; the HTML lists need real characters.
- `git commit -- <paths>` always. The window title follows a worktree via
  `bash ~/.claude/skills/window-title/scripts/title.sh <path>`.
- Owner rules: n = 1 is not a calibration signal; a visual regression → revert first; fix the root, not the symptom.

## Current state (2026-11-24 23:00; rewrite, don't append)

### 11-29 04:00 — newest block, wins

- **UPDATE 11-29 22:05.** FEAT-342 stages 0-6 BUILT on `land/feat-342-roamer-ui` @ ea5e773f (12 selected gates green; trouble cards and pump forced through the DOM, not played). NO AGENT RUNNING. `npm run test:all` running detached in CarGame-feat342 (log `wip/feat-342/testall-1129.log`, pid in `testall.pid`). Owner drive card `feat342-roamer-ui-drive` (:3893) lists the six behaviour changes and two agent choices (tape starts at cell edge; tent 'ready' = parked). On 'good': merge, smoke main (cdp-smoke + pad-e2e were edited BLIND: expect a fixing pass), then stage 7 on canvas picks 11-13. Leftover: `#job-block` is an empty div outside Roamer.
- **UPDATE 11-29 21:45.** FEAT-342 stage 3 DONE @ adf68f28 (job block, scrollers via `tapeX`, hold-B list, details sheet; 65/65 fast affected gates; heavy world/physics gates SKIPPED; cdp-smoke + pad-e2e edited BLIND). Seen by me in screenshots: energy/hunger tag broken (tapes short, hunger clipped), abandon row unstyled. Behaviour changes to tell the owner: heartbeat sound file deleted; rank row no longer closes in D; a B tap pre-selects Job details (was inventory); PARK stencil hidden. ONE AGENT RUNNING: s = stage-3 fixes + stages 4-6, Sonnet. THEN (orchestrator): `npm run test:all` on the branch detached, owner drive on :3893, merge, smoke main (the blind smoke edits will need a pass).
- **UPDATE 11-29 21:25.** FEAT-342 stages 0-2 DONE on `land/feat-342-roamer-ui` @ d8007881 (+ a docs commit): body.roamer, tokens, UI-STYLE §8, job cards. Only 7 named gates run green; the full affected set NOT proven (60 gates, killed at 15 min). Seen by eye: one freight card + hover. Agent's own calls to tell the owner: giver portrait removed from job cards; paper card keeps its Deed row. ONE AGENT RUNNING: s = stage 3 (HUD, hold-B menu, scrollers, details sheet, three card touch-ups), Sonnet. Then stages 4-6, then the full affected gates, then the owner's drive on :3893. Never smoke the branch; smoke main after the merge.
- **UPDATE 11-29 21:10.** Clouds agent DONE: `land/feat-335-clouds` @ f22035f3 (17/17 affected gates, no smoke on the branch), jitter = depth precision, fixed with an own depth range; haze fade Normal 6000 / High 7500 / Ultra 9000. Card `feat335-clouds-look2` (:3891). On 'good': merge, smoke main. ONE AGENT RUNNING: s (FEAT-342 stages 0-2).
- **UPDATE 11-29 20:55 (REAL clock; the 'UPDATE 11-29 21:00 … 11-30 00:50' stamps above this line's siblings were written about 3 h fast, their order is right).** The ping watcher was NOT armed after the compact: re-armed (step 0 below; re-arm after every compact and every time it fires). Missed since 16:18: `feat335-clouds-look` = Not right (z-fighting/jitter, fog closer on Normal) → agent c2 RUNNING (Opus, CarGame-clouds, :3891). Inbox: tip per rank band → FEAT-343 + card `feat343-tip-by-rank-band` (reverses SM-INV-4, waits). TWO AGENTS RUNNING: s (FEAT-342 stages 0-2) and c2 (clouds). Next ids: DEC-561 · FEAT-344.
- **UPDATE 11-30 00:50.** FEAT-342 build APPROVED (DEC-560; five calls taken as recommended, the owner said only "approved"). Lane s agent RUNNING stages 0-2 (scope class, style guide + tokens, job cards) in CarGame-feat342, branch `land/feat-342-roamer-ui`, port 3893; mock copies in its `wip/feat-342/mocks/`. On its report: check, then a FRESH agent for stage 3 (HUD + hold-B menu + scrollers), then 4-6. Stage 7/8 wait on canvas picks 11-13 (card `feat342-ui-references`). Nothing lands on main before the owner's drive. Next ids: DEC-561 · FEAT-343.
- **UPDATE 11-30 00:30.** FEAT-342: DEC-559 (rank scroller colours, S blue). BUILD PLAN is in the ticket (section 'Build plan'), awaiting the owner's sign-off + five conflict calls on owed card `feat342-build-calls`. Scope grew: map sidebar (mock board MapSide on the canvas, picks 11-13 open), map itself a maybe. Do not start the build before the sign-off; then one lane on a `land/feat-342-*` branch, stage by stage. Next ids: DEC-560 · FEAT-343.
- **UPDATE 11-29 23:50.** FEAT-342 canvas FULLY DECIDED: DEC-557 (abandon = lowest hold-B row, no B+up), DEC-558 (scroller colour ramp olive/mustard/orange/red behind the state words), trouble card signed off. The owner hand-edits board files too: re-read the BOARD file, not only the index, before publishing. NEXT: plan the build (plan mode, owner sign-off): Roamer section of UI-STYLE.md, then job cards, HUD + hold-B menu, trouble cards, tent sign, pump face. Check which of Z,X,C,V,B is free. Next ids: DEC-559 · FEAT-343.
- **UPDATE 11-29 23:20.** DEC-556: energy/hunger scrollers coloured; job-details row only in the open hold-B menu; job card = long Accept + narrower Back with a round B glyph. Canvas redrawn. Left: 9 trouble card sign-off, 10 scroller colours sign-off; then plan the build (UI-STYLE.md for Roamer first). Next ids: DEC-557 · FEAT-343.
- **UPDATE 11-29 23:00.** DEC-555 (canvas comment): rank timer / hunger / energy = one creeping scroller under a top arrow; red band for trouble cards; pay and deed plain ink; details key = first free of Z,X,C,V,B. Canvas: Hud3 redrawn with scrollers, Cards without colour squares, new board Trouble. Left: 7 HUD sign-off, 8 'B back' hint, 9 trouble card sign-off. Next ids: DEC-556 · FEAT-343.
- **UPDATE 11-29 22:40.** DEC-554: job card keeps both time rows; pad cursor starts on Accept, D-pad up walks the expandable items, detail after a short pause; pages; no Decline button. Cards board redrawn. Decisions left on the orange note: 3 red band, 4 keyboard key, 5 pay/deed colour, 6 hover mark, 7 HUD sign-off, 8 'B back' hint. Next ids: DEC-555 · FEAT-343.
- **UPDATE 11-29 22:20.** Canvas trimmed at the owner's word to two boards: Hud3 (the decided HUD) and Cards (six job cards; hoverables now dotted underline + a + box, pay/deed ink with a colour square). The removed boards' sources stay in the session scratchpad `roamer-ui/project/` (lost on reboot; the rulings are DEC-546..553). The orange note carries a numbered list of 7 decisions left. Two comment threads open on Cards.
- **UPDATE 11-29 22:00.** DEC-553 (from canvas comments): side menu = symbol row in the job block (permutation C), job details from the first row of the hold-B list, click / one key on mouse and keyboard. Canvas board Hud3 = the current HUD (driving, B held, details open); Hud and Hud2 are history. OPEN: one or two time rows on the job card, hover on a pad, red band for trouble, the keyboard key for details. One comment thread open (job card). Next: when the owner closes those, plan the build (rewrite UI-STYLE.md for Roamer, then screens). Next ids: DEC-554 · FEAT-343.
- **UPDATE 11-29 21:40.** DEC-552: Roamer HUD = job block bottom left; wallet, time, energy, hunger always visible; room for a minimap top left (not built, place reserved). Canvas board Hud3 draws it with the two side-menu options left (A folded tab, C symbol row in the job block) and the details sheet. OPEN: side menu A or C, the details button, one or two time rows on the job card, hover on a pad, red band for trouble. Next ids: DEC-553 · FEAT-343.
- **UPDATE 11-29 21:00.** DEC-551: ink tent on a paper chip, pump per proposal, accents = double rule + rubber stamp, olive everywhere. Owner removed HUD layouts 1 and 3 (2 and 4 remain). Canvas also has Cards (one job card per mission type, hover expands) and Hud2 row D (job details on demand). The owner edits the canvas by hand: ALWAYS re-read `project/canvas.json` and any board from the artifact before publishing. OPEN: side menu A/B/C, the details button, one or two time rows, hover on a pad, red band for trouble. Two comment threads open on the canvas. Next ids: DEC-552 · FEAT-343.
- **UPDATE 11-29 20:15.** DEC-550: green #556B1C (dry-hills olive), palette, one green band, JetBrains Mono set by USGS rules. Owner on HUD: likes layout 4 best, does not hate 2, wants the hold-B side menu reconciled with the style. Canvas now also has Hud2 (side menu A folded tab / B above the travel tag / C one legend box, each driving + B held), Objects (tent sign, pump face), Accents. OPEN on the canvas: HUD layout + side menu, tent, pump, accents, red band for trouble. Next ids: DEC-551 · FEAT-343.
- **UPDATE 11-29 19:30.** Lane s DONE (no commits; materials in CarGame-feat342/wip/feat-342/: screenshots, `research.md`, `hud-inventory.md`, `old-dive/` mock-ups for tent, pump, lettering, accents, 5th HUD layout). NO AGENTS RUNNING. Canvas boards now: Main (5 greens, rec live oak #3F6B22), Hud (4 layouts over real day + night shots at true Small size, Tweaks switch for Big), Offer (today vs proposed), Palette (Set A). Still to put on the canvas: tent sign, pump face, lettering, accents. Canvas source copy: scratchpad only, re-read from the artifact before editing. Agent's passing note, not investigated: the PARK stencil covers the Tab/V keycap letters while driving.
- **UPDATE 11-29 17:30.** FEAT-342 moved to a DESIGN CANVAS at the owner's word: https://claude.ai/artifact/JpDVyzxcvHzWcJr9esVWhp (Design type; source files in the artifact, edit by reading `project/<file>` then publishing with the same url; boards so far `Main.dc.html` = four greens, `Hud.dc.html` = four HUD layouts). DEC-549: HUD = paper labels, layout open. Agent s was redirected: NO dive page; it hands back screenshots + `research.md` + `hud-inventory.md` in CarGame-feat342/wip/feat-342/, which go onto the canvas (upload screenshots as assets). Next ids: DEC-550 · FEAT-343.
- **UPDATE 11-29 17:00.** FEAT-342 narrowed by the owner in chat: DEC-546 (USFS brochure style), DEC-547 (Roamer storyline only; AUTOS menu/pause/settings are the engine's), DEC-548 (cream paper cards, real objects stay). **AGENT RUNNING: s (Opus) = the FEAT-342 picture sheet, a deep dive `.planning/dives/FEAT-342-roamer-brochure-style.html` on `land/feat-342-style-sheet` (CarGame-feat342, Vite 3893).** On hand-back: land the dive on main, point card `feat342-ui-references` at it. Next ids: DEC-549 · FEAT-343.
- **UPDATE 11-29 16:20 (main = this commit, NOT pushed).** FEAT-287 closed on the owner's "Good: land it" (DEC-545). Charge blast + fuse are in the Sounds tab, played from the prototype worktree through the tracker's new `/wt/<worktree>/src/` route (FEAT-120 rows, status wip). New: FEAT-342 unify the UI on the map style; card `feat342-ui-references` asks the owner for references and three keep/replace calls on DEC-063; nothing is built before it. No agents running. Next ids: DEC-546 · BUG-286 · FEAT-343 · PERF-57 · ASSET-95 · INFRA-19.
- **UPDATE 11-29 07:30 (wins over everything below):** main = 95adb793 + this commit, :8002 rebuilt at 95adb793, smoke
  43 steps + pad-e2e green, NOT pushed. BUG-273 LANDED and closed (portal curvature held at 0.04 /m in
  `_recoverFromHold`; 7 runs moved, all at portals). The ONLY red on main is road-clearance = BUG-274's two named pairs.
  BUG-274 is the owner's pick, card `bug274-hugging-roads-reach`: narrow candidate C4 on `land/bug-274-narrow`
  (CarGame-bug274n @ 9ffef0ae; 15 runs move, seed 3 fixed, seed 6 pair stays red; needs its measurement tally
  stripped, a network-thread cost check and full gates before landing) vs broad C2+C3 on `land/bug-274-hugging-legs`
  (CarGame-bug274 @ f919b790; 88 runs, a place loses its road). Sheet: CarGame-bug274n/wip/bug-274/sheet/contact3.jpg.
  BUG-285 night stall: NOT reproduced in 12 sessions (cool machine; the originals were on a hot one), left open; bench
  now records the program count. NO AGENTS RUNNING. Everything else waits on cards: `landed-1129-look`,
  `feat326-boss-slice15-drive`, `feat338-assists-drive`, `feat335-clouds-look`, `feat340-tire-strength-after-fix`,
  `bug274-hugging-roads-reach`, `givers-lines`, `tutorial-test-drives`. Unmeasured, cheap if asked: boss ram success
  rate with vs without the BUG-281 fix (`boss-slide-proof --ram=3.5,-3.5 --variants=3`). Next ids: DEC-545 · BUG-286.

- **UPDATE 11-29 morning (wins over the lines below):** main = 3bf02a31 + this commit, :8002 rebuilt there, smoke 43
  steps + pad-e2e green. BUG-258 rounded ridges LANDED (DEC-538..544, BUG-277 opened, BUG-275 closed; the barricade
  reset now returns on the row's own road; known reds vertical-curvature = BUG-273 and road-clearance = BUG-274 only);
  it is item 11 on `landed-1129-look`. Boss prototype head 000d4415: + the load (ASSET-94 expedition-load.glb, 300 kg
  welded, items 11-12 on its card); boss-slide-proof's 30 km/h rams are report-only per DEC-523 (one heap in five lets
  a ram through on both owner seeds, already so before BUG-281; ram RATE vs the tire fix not measured; proof flags
  --site --ram --variants --opt exist). fingerprint-world identical for the deck change. Clouds built, held for a look:
  CarGame-clouds `land/feat-335-clouds` @ 9f1d3c8a on :3891, card `feat335-clouds-look` (19/19 gates; merge main before
  landing). AGENT RUNNING: BUG-285 night stall (bench, quiet Mac). Queue after it: BUG-273, BUG-274 (road, one at a
  time), FEAT-340 after its card. Next ids: DEC-545 · BUG-286.

- **Main = 0b9a2b1e + this commit, NOT pushed (origin/main = 281e71a1; "dont push" stands).** :8002 rebuilt at
  0b9a2b1e. Landed 11-29 (two rounds; gates green, cdp-smoke 43 steps, pad-e2e ALL OK): PERF-56 map occluder + bench
  fixes, BUG-279, BUG-281 (gate bug281-rubble-pop-lab, BOSS sizes inlined until boss-slide.js lands), batch-1128
  (BUG-278, BUG-280, BUG-283, FEAT-337), FEAT-205 row button, BUG-284, BUG-282, FEAT-339 (placeholder words; one line
  on the tutorial card), FEAT-336 (pick-mode cursor only; no restyle), INFRA-18 (Items tab "Giver lines"). The smoke's
  tire-pick check and pad-e2e's orbit check were re-pointed at the owner's new rules (FEAT-336, FEAT-337). All these
  tickets stay open until card `landed-1129-look` (items 1-10) is answered.
- **Boss prototype** CarGame-rockcost `proto/feat-326-boss` :3889, main merged in at 8ff181e5 (no later main): slice 15
  + FEAT-341 charge juice (scorch stamp NOT built, owner to say) + straight site decks (gate boss-deck-smooth; 110/110
  affected gates green; fingerprint-world and `boss-slide-proof --boss` not run). Owner call on the card: deck cut up
  to 3.9 m vs DEC-507 "dig up to 3 m". Standing card `feat326-boss-slice15-drive` (items 1-10).
- **AGENT RUNNING (1):** a = boss load (Opus; ASSET-94 tarp + crates, 300 kg, DEC-532) in CarGame-rockcost.
- **Held for a drive:** FEAT-338 both assists, CarGame-feat338 `land/feat-338-steering-assist` @ c586a909, served on
  :3892 (DEC-537; 64/64 gates, fingerprint identical with both off; its pad-e2e edit not run). Card
  `feat338-assists-drive`. Merge main before landing.
- **Cards open:** `landed-1129-look` · `feat326-boss-slice15-drive` · `feat338-assists-drive` ·
  `feat340-tire-strength-after-fix` (does DEC-531 stand now the pops were a bug; FEAT-340 waits on it) ·
  `tutorial-test-drives` · `givers-lines` (rewritten: Items tab) · `feat120-clips` ·
  `feat120-straps` · `feat167-descs` · `feat247-vibration-feel`. CHECK `owed/*.answer.json` EVERY pass.
- **Queue:** BUG-285 (major, night stall; needs a quiet Mac for the bench's freeze probe) · BUG-258 rulings on
  `land/bug-258b-ridge-round` (:3890; records from DEC-538) · FEAT-335 clouds (CarGame-clouds) · FEAT-340 after its card.
- Next ids: DEC-538 · BUG-277 (reserved) · BUG-286 · FEAT-342 · PERF-57 · ASSET-95 · INFRA-19.
- Worktrees safe to remove once their cards close: CarGame-perf56, -perf56-ref, -bug279, -batch1128, -bug281,
  -bug281-land, -bug284, -bug282, -feat339, -feat336, -infra18.

### 11-28 night — superseded by the block above

- **11-28 19:15. AGENTS RUNNING (2):** c = PERF-56 (Opus, CarGame-perf56 `land/perf-56-thermal`, ref CarGame-perf56-ref
  @ 1b4cfd7c; owner's top priority, the Mac stays quiet for its bench) · a = boss slice 15 (Opus, CarGame-rockcost
  `proto/feat-326-boss`, :3889; DEC-527..533: clock from par, HUD, prep card, camp shelf, barrier reset, run-log boss
  events; runs nothing heavy while the bench runs).
- **TO LAND when the bench is off the machine:** BUG-279 `land/bug-279-cargo-freeze` @ 71ba35e3 (CarGame-bug279; 49/49
  affected gates, new gate cargo-park; riders carried when the engine cuts the chassis step short). Merge, smoke,
  pad-e2e, rebuild :8002 (which also still lacks FEAT-205's row button ff7dae53).
- **Intake 19:30:** owner answered 7 cards (acted on ~2 h late: CHECK `owed/*.answer.json` EVERY pass). Closed BUG-239,
  BUG-260, FEAT-233, FEAT-334 (DEC-535), INFRA-16, INFRA-17; the old item setup artifact is deleted (`wip/_items-setup/`
  still on disk). Minted BUG-282 (chase cam pumps under lag), BUG-283 (particles on the run-end freeze), BUG-284 (major:
  multi-stop jobs never re-plan; owner "fix it for all jobs"). FEAT-338's reference is BeamNG.drive (research can start).
  DEC-536: every win offers end run / keep playing (full tank), the endless row is removed; sent to the slice-15 agent.
  Next ids: DEC-537 · BUG-285 · FEAT-342.
- **Queue after that:** boss slice 16 (smooth slide sites, the load ASSET-94 + 300 kg DEC-532, FEAT-341 charge juice) ·
  BUG-281 tire pops at walking speed, then FEAT-340 tire strength (DEC-531) · BUG-258 rulings (below; its records now
  start at DEC-534) · clouds · a Sonnet agent for BUG-278, BUG-280, FEAT-337, FEAT-336, FEAT-339.
- Intake done 11-28: BUG-278..281, FEAT-336..341, PERF-56, ASSET-94. Owner drove the boss twice 11-28 evening; his
  words are in the FEAT-326 ticket log. Still open on the boss: placeholder lines, the gate after "keep playing", empty
  grade rows on the win card (no card: ask at the slice-15 look card).
- Main = 770f7f27 + this commit, NOT pushed (origin/main = 281e71a1). :8002 rebuilt. Landed 11-28: saturated terrain
  and prop colours, BUG-276 (route houses left standing in free roam), DEC-525 (sign threshold 15 km/h), BUG-263 closed.
- **Boss (FEAT-326):** `proto/feat-326-boss` @ 639fc39f on :3889, slices 8-14 done (prep card, cut-off party
  ASSET-93, reaching it wins). Smoke 43 steps + pad-e2e green. Waits on card `feat326-boss-drive` (8 numbered calls).
  Main is not merged into it.
- **Rounded ridges (BUG-258):** `land/bug-258b-ridge-round` in CarGame-bug258b on :3890. Owner answered
  `bug258-tutorial-seed-pick` (2557780911, DEC-526 on the branch) and `bug258-three-limits` ("wall reset = 10 m inside
  the wall; all else approved"). TO DO (agent was stopped minutes in; read the branch log first):
  bank-steps cap 7 to 10, sliver cap 40 to 45, the wall reset rule, re-point connector-bend-bumps + open BUG-277,
  records from DEC-534, land with BUG-273 / BUG-274 as named single-site known reds.
- **Clouds (FEAT-335):** agent stopped minutes in; worktree CarGame-clouds may exist, port :3891 planned.
- **Waiting on the owner, by card:** `feat338-steering-assist-reference` · `feat334-free-roam-signs-pick` · `bug271-job-legs-pick` ·
  `infra16-items-tab-look` · older cards in owed/. My own chore, no card: `items/_lines.json` vs card `givers-lines`.
- **Next ids: DEC-534 · BUG-277 (reserved, bank reversals) · BUG-282 · FEAT-342 · PERF-57 · ASSET-95 · INFRA-18.**

### 11-28 late — superseded by the block above

- **Main = b711fa0a, local. origin/main = 281e71a1. "dont push" (owner 11-24) stands.** :8002 is rebuilt at this head.
- **Landed since the block below:** FEAT-333 (per-corner wheel mass/inertia), FEAT-302 (gravel driveways), FEAT-331
  (off-road springs + shocks), BUG-271 (map line and "to go" follow a job re-plan), BUG-272 (slide director reads the
  truck's lane at the truck's own station; found in the boss prototype, free roam had it too). DEC-506..524 written.
- **Next ids: DEC-525 · BUG-272 is used → BUG-273 · FEAT-335 · INFRA-18.**
- **Boss (FEAT-326), the priority (owner: "prioritize the boss work"):** `CarGame-rockcost` `proto/feat-326-boss`
  on :3889, slices 4–9 done (routing, camp, clock 06:30, fog map, rescue so 49/49 census seeds get a boss road;
  `test/boss-census.mjs`). **Slice 10 agent running** (leg grade step at the exit join, two unbroken straights, two
  barricade faults, unroutable seed → next seed). After it: the cut-off party model (asset ticket NOT minted: two
  beat-up heavy-duty 2WD work trucks + tents) and the preparation card (hook `_bossTake`). Owner has driven slices
  5–7; 8–9 are undriven.
- **Open owner calls on the boss:** nightfall 20:18 vs 21:18 · backpacks at the camp vs DEC-503 · placeholder lines ·
  fog band/zoom defaults · whether 18 charges felt right · the longest road leaves only 28 min of slack at par.
- **Waiting on the owner:** card `bug258-tutorial-seed-pick` (then: merge main into `land/bug-258b-ridge-round`,
  re-verify the pick with driveways in, pin it, a DEC superseding DEC-402, the other 10 reds) · card `landed-1127` ·
  FEAT-334 (signs in free roam) yes/no · was the "job box freight" job in the BUG-271 report a fetch with legs? (fetch
  `_legRoutes` carry no `poly`, so StrayGuide never re-plans them: mint a ticket if yes).
- **Uncarded defaults the owner has not seen:** driveway set-back and parking strip, FEAT-333 κ = 0.8, FEAT-331
  numbers. Still owed: a look card for INFRA-16/17, `items/_lines.json` vs card `givers-lines`.

### 11-28 — superseded by the block above
- Main = this commit, NOT pushed (origin/main = 281e71a1). Landed since the 11-27 block: FEAT-333 tire mass/inertia per corner, FEAT-302 gravel driveways (smoke `wip/smoke/smoke-1128b.log`, 43 steps). :8002 rebuilt.
- **Running (2 agents):** (1) FEAT-326 slice 7, fog map + barriers on closed exits, PROTOTYPE `CarGame-rockcost` `proto/feat-326-boss` :3889 (slices 4–6 done: routing, joins, camp + mission + leg slides, clock/fail/bed/shelf; left: cut-off party model (asset ticket not minted), preparation card; owner has not yet driven slices 5–6). (2) FEAT-331 off-road spring + damper, `CarGame-feat331` `land/feat-331-offroad-suspension`.
- **Waiting on the owner:** card `bug258-tutorial-seed-pick` (BUG-258 B2, `CarGame-bug258b` @ 143d3fbe, 10 other reds listed in lanes/a.handoff.md; the picked seed must be RE-VERIFIED with driveways in: merge main first); card `landed-1127`; boss decisions (nightfall 20:18 vs 21:18, packs at the camp vs DEC-503, start hour 06:59 on seed 2780614362).
- A browser smoke under machine load 9+ fails falsely (seen 11-28 on FEAT-333): rerun before judging.
- Next ids: **DEC-524 · BUG-271 · FEAT-335 · INFRA-18**.
- Still owed by me: a look card for INFRA-16/17; `items/_lines.json` vs card `givers-lines`; delete the old setup artifact after the owner's look.

### 11-27 23:10 — newest block, wins
- Main = 57dc9e06 + this commit, NOT pushed (origin/main = 281e71a1). Landed tonight as `land/batch-1127`: FEAT-72 signs round 2 (DEC-512, DEC-520), FEAT-116 pads (DEC-514, DEC-522), FEAT-330 taller all-terrain tire (DEC-506, DEC-521), FEAT-332 miles (DEC-519), BUG-270. Gates 103/103, smoke `wip/smoke/smoke-1127.log` 43 steps, pad-e2e green. :8002 rebuilt. FEAT-72 stays open (Tier 2 faces, free roam = FEAT-334).
- **Running (2 agents):** (1) FEAT-326 slice 5 (camp pad + interaction, deed gate + barrier, taking the mission, live slides on the leg), PROTOTYPE, `CarGame-rockcost` `proto/feat-326-boss` :3889; spec = ticket "Architecture v2" + DEC-507..511, DEC-523. Later slices: fog map, exit barriers, camp shelf + bed, start-hour timeskip + 22:00 fail, cut-off party model (asset ticket not minted), preparation card. (2) BUG-258 toward B2 + tutorial seed search (DEC-513), `CarGame-bug258b`.
- **Queue as slots free:** FEAT-333 tire mass/inertia per corner (Opus, DEC-521) · FEAT-331 off-road spring + damper (DEC-518) · after the ridge agent: FEAT-302 driveway landing prep (DEC-517).
- **Owner cards open:** `landed-1127` (drives + three miles questions + sign density). Older: see owed/.
- Worktrees safe to remove (merged): CarGame-batch, -feat72 (:3898), -feat330 (:3899), -feat116, -bug270, -feat332.
- Next ids: **DEC-524 · BUG-271 · FEAT-335 · INFRA-18**.
- Still owed by me: a look card for INFRA-16/17; `items/_lines.json` vs card `givers-lines`; delete the old setup artifact after the owner's look.

### 11-29 21:00 — dashboard changes (from a side session; read before acting, then fold into the block below)
- **Dashboard restyled** (B3 clean dark: sidebar, Lanes answer sheet, inbox collapsed by default): merged on main at 1a6ce09d. Same data contract and same files. Owed answers still save on click.
- **File & ping** (4146f8c8): the Lanes intake has *File note* (quiet) and *File & ping*, which files the note and then writes `ping.json` = `{at}` in the tracker data folder (an empty box only pings). **Arm the watcher now** (On wake step 0) and re-arm it after every ping you handle. That makes you the one agent the owner works through. The owner pinged at 20:51 with nothing armed: every inbox note already has a reply, so nothing was missed.
- The :8010 server was restarted from main (detached `npm run dash`). Nothing pushed.

### 11-27 16:50 — newest block, wins
- Main = 59200729 + this commit, NOT pushed (origin/main = 281e71a1; push only at the owner's command). :8002 rebuilt with the power mod figures (DEC-515, one-value changes, parts check only).
- **Running (2 agents):** (1) FEAT-326 slice 4, routing + drivable boss, PROTOTYPE, `CarGame-rockcost` `proto/feat-326-boss` :3889 — spec = the ticket's "Architecture v2" + DEC-507..511. It owns road/terrain code. (2) FEAT-72 signs round 2 (DEC-512), `CarGame-feat72` `land/feat-72-road-signs` :3898.
- **Waiting on the owner's drive:** FEAT-330 taller all-terrain tire, `CarGame-feat330` `land/feat-330-at-tire-size` @ 2a3744ca :3899, card `feat330-at-tire-size`; 96/96 gates, fingerprint identical, not smoked.
- **Queue, in order, as lanes free (one at a time on road/terrain):** FEAT-116 pad apply (DEC-514; Sonnet; branch `land/feat-116-cargo-protection`, merge main first) · BUG-270 + FEAT-332 (Sonnet) · FEAT-331 off-road spring/damper (DEC-518) · AFTER the boss agent: BUG-258 toward B2 + a new tutorial-seed search the owner approves (DEC-513; `CarGame-bug258b`, B2 = 070b2836) · FEAT-302 driveway landing prep (DEC-517; its tutorial-seed question rides the new seed pick) · tickets to mint at signs landing: free roam has no signs.
- Dropped and deleted: FEAT-224 (DEC-516), its worktree, both branches, :3895.
- Next ids: **DEC-520 · BUG-271 · FEAT-333 · INFRA-18**.
- Still owed by me: a look card for INFRA-16/17; `items/_lines.json` vs card `givers-lines`; delete the old setup artifact after the owner's look.

**NIGHT OF 11-24/25. The owner is asleep.** His words at 22:55: "file arc · check in every hour and make sure nothing silently stalls · rb is fine · dont push · lift the hold". Hourly cron eae1bcac (minute :17, this session only). NO PUSH. The older bullets below this block are history from 11-24; where they disagree with this block, this block wins.

- **11-26 22:10 — main = BUG-269 (stream bed floor, src/water.js) + BUG-268 (gate only) landed; smoke `wip/smoke/smoke-1126b.log` 43 steps green, pad OK, :8002 rebuilt. NOT pushed (origin = 281e71a1).** **NO AGENT RUNNING.** The unlanded branches (`land/feat-72-road-signs`, `land/bug-258b-ridge-round`, `land/feat-116-cargo-protection`, the prototypes) need `git merge main` before their next step (water changed). Everything queued waits on one of the eight open cards; BUG-267's contract question joins the ridges answer. Card-independent work left: none ratified that I know of: at the next check-in look for a FEAT-121 backlog row (feedback_no_idle_lanes) before reporting idle.
- **11-26 20:15 — FEAT-302 rework 3 built on the prototype** (`proto/feat-302-pad-driveway` @ 55edcd30, CarGame-feat302, :3897 UP for the owner): gravel driveway (cut-bench texture) = mesh + collider, parallel driveway for trailer homes, meets lots; 131/132 gates, the red is `tutorial-seed` (burger joint moves 28 m: pinned to old pads, same question as the ridges' tutorial re-pick). Card `feat302-driveway-3`. **AGENTS RUNNING (2, started 20:20): c = BUG-268 slide replay (Opus, `land/bug-268-slide-replay`, CarGame-bug268) · a = BUG-269 stream bed floor (Opus, `land/bug-269-stream-bed`, CarGame-bug269; stops short of landing if the tutorial seed moves). Everything else in the queue waits on a card** (eight open from today: feat72-road-signs, bug258-ridges-tutorial-seed, feat302-driveway-3, feat116-pad-apply, feat189-power-mods, feat224-ssao, feat326-boss-route, landed-1126). Per feedback_no_idle_lanes: next pick a ratified backlog row (FEAT-121) or a card-independent bug (BUG-268 slide replay determinism, BUG-269 stream bed floor: both real, both off the cards) rather than idle.
- **11-26 18:25 — main = 8ea33e72 + this commit (docs only since the BUG-239 smoke; NOT pushed, origin = 281e71a1).** Boss route pick built on the prototype (`proto/feat-326-boss` @ 641eb070, :3889): card `feat326-boss-route` (4 questions; 2 of 6 regions have no site on the stand-in road; 68/72 drive-arounds held). BUG-267/268/269 minted and merged; BUG-267 is NOT a lost-state bug: `planTour` re-plans with one stop fewer over `maxRouteM` 15500 m, a bare `planTourJob` has no cap (2 of 40 seeds on main): which contract is right is an owner call → put it on a card when the ridges card is answered (the gate only goes red on the rounded terrain). 12 merged worktrees removed. **AGENT RUNNING: p (Opus) = FEAT-302 driveway rework 3 on the prototype (CarGame-feat302, port 3897), heavy road/POI gates: nothing else on road/terrain.** Then BUG-261 waits for the BUG-258 pick. SEVEN CARDS OPEN from today: feat72-road-signs, bug258-ridges-tutorial-seed, feat116-pad-apply, feat189-power-mods, feat224-ssao, feat326-boss-route, landed-1126. Next ids: DEC-506 · BUG-270 · FEAT-330 · INFRA-18.
- **11-26 17:35 — BUG-258 (B): card `bug258-ridges-tutorial-seed` out.** `land/bug-258b-ridge-round` @ 3d340073 = variant B1 (router's coarse field unrounded; B2 = commit 070b2836): 11/162 red, tutorial-seed 4 of 9 checks (Larry's house moves 660 m). NOT landable until the owner picks (re-pick tutorial seed / keep seed with a new ruling / hold). Rounding lowers crests ~1.44 m per octave (p99 1.6 m), roads up to −2.6 %: the card corrects the ±0.2 % the owner ruled on. After a "land" pick: 9 other reds to fix/re-pin (list in `lanes/a.handoff.md`). REAL DEFECTS it exposed that exist on main too, TICKETS TO MINT: planTourJob (sliced) vs planTour diverge (16.06 vs 12.96 km, seed 6 on B1; `multi-drop-tour` NaN likely same family); rockslide replay not deterministic in an engine that already ran slides; stream-carve keeps a point's pre-smoothing height (bed 1.08 m vs floor 1.5 m). **AGENT RUNNING: b (Opus) = FEAT-326 boss route pick on the prototype (CarGame-rockcost; merges main first).**
- **11-26 16:20 — BUG-258 (B) is NOT ready: `land/bug-258b-ridge-round` @ 070b2836, 144/162 gates, 16 red incl. `tutorial-seed`** (rounding at 4 m reshuffles every world: 50 fingerprint sections differ, roads −0.7..−1.8 %; the tutorial seed's shop/joint/legs move; DEC-344/402: re-pick is the OWNER'S call). Lead: that branch rounds the ROUTER's coarse field too (the prototype did not, and measured ±0.2 %). **AGENT RUNNING: a (Opus) = build the router-field-unrounded variant, compare both, classify the reds, draft `wip/bug-258/card-tutorial-seed.json` only if the tutorial seed is still red.** Nothing else on road/terrain meanwhile.
- **11-26 15:15 — FEAT-224 SSAO MEASURED, card `feat224-ssao` out** (High 60 → 49 fps at half res, GPU pinned; Normal holds 60 at +44 % GPU cycles; small visual gain; agent recommends drop; prototype stays on `proto/feat-224-ssao` @ e5f1c6bc until the owner picks). **ONE AGENT RUNNING: a = BUG-258 (B) ridge rounding landing prep (Opus, new worktree CarGame-bug258b, branch `land/bug-258b-ridge-round`; heavy terrain gates, so nothing else on road/terrain).** When it reports green: merge, smoke + pad, rebuild :8002, look card. Then the boss route pick (Opus, CarGame-rockcost).
- **11-26 13:20 — main = BUG-239 + DEC-504 bookkeeping landed (smoke `wip/smoke/smoke-1126a.log` 43 steps green, pad OK, :8002 rebuilt; NOT pushed, origin = 281e71a1).** **ONE AGENT RUNNING: c = FEAT-224 SSAO bench (Opus, ~60 min): START NOTHING HEAVY (no gates, smoke, build) until it reports.** Cards posted today, all unanswered: `feat72-road-signs` (signs done on `land/feat-72-road-signs` @ 06a446c6, 133/133 green, fingerprint identical; lands on the owner's pick, then smoke; tickets to mint then: Tier 2 faces + plaques, lone bends/hairpins, sign sight line vs trees, free roam has no signs), `feat116-pad-apply` (FEAT-116 data layer on `land/feat-116-cargo-protection` @ 1eeb7e98, NOT landed: a pad does nothing until the card is answered), `feat189-power-mods` (seven trial mods are on main; which numbers win), `landed-1126` (BUG-239 by ear). AFTER THE BENCH: BUG-258 (B) ridges landing (Opus), then the boss route pick (Opus). Next ids: DEC-506 · BUG-267 · FEAT-330 · INFRA-18.
- **11-26 11:55 — ALL HOLDS LIFTED (owner: "You have unlimited internet and power, lift all holds and continue.").** No new answers or notes. macOS is re-indexing after the update (background load ~7), so the FEAT-224 AO bench still WAITS for a quiet machine (check `uptime` < 3 with no agent gates running; then one Opus agent, command in `lanes/c.handoff.md`; nothing heavy beside it). **AGENTS RUNNING (2):** s = finish the road signs (Opus, CarGame-feat72, merges main first) · c = BUG-239 no sound on a keyboard-only entry (Sonnet, `land/bug-239-audio-keyboard` in CarGame-bug239, port 3893). Next in line: BUG-258 (B) ridges landing (Opus, after the signs land: both change what the sign gate counts), FEAT-116 cargo protection (Sonnet), FEAT-189 power mods vs the six already on main, the boss route pick, the DEC-504 bookkeeping in FEAT-121 / MILESTONES.md.
- **11-25 18:05 — PUSHED at the owner's command: origin/main = 281e71a1** (the arc trial merged, DEC-505: "merge what was previously the 8005 branch to main and push that. i liked the balance of my last playthrough the best"). Smoke `wip/smoke/smoke-1125j.log` 42 steps zero errors, pad ALL OK; :8002 rebuilt from it. Only the 14 touched tests + the smoke ran, not the full affected gates. `test/offer-board.mjs`'s LSD check now samples 800 worlds (the reward got rare with the packs + power mods in its pools). The trial branch ALREADY HAS six power mods as rewards (intake, exhaust, flywheel, cams, chip, induction): check FEAT-189 against it before building anything.
- **Local main = 2056b3a3 (NOT pushed): + INFRA-16 / INFRA-17 merged** (tools/ and docs only). The item setup page's 170 docs were exported (scratchpad `items-export/answers/`) and imported: `~/CodeShit/ledorepo/projects/cargame/items/` has 124 answer docs, 119 marked taken (+ the four packs, taken by hand: DEC-503); 46 old thumbnail rounds dropped. UNREAD there: `_lines.json` (giver lines, 11-21) — check it against the owed card `givers-lines` before marking it taken. Tracker restarted. STILL TO DO: the owner looks at the Items tab, THEN delete the artifact https://claude.ai/artifact/HUjbtiQTyByViNedWtxhpu (Artifact delete; he confirms) and `wip/_items-setup/`; a look card for INFRA-16/17 is owed. Not ported: the giver-lines section; question cards are their own list, not merged into the FEAT-121 cards.
- **FEAT-224 AO bench ON HOLD at the owner's word** ("maybe hold the ao until later. i have to sleep the laptop in 30m for 30m"): needs ~60 quiet AWAKE minutes; command in `lanes/c.handoff.md`. NO AGENT IS RUNNING. Do not start a long job that a sleep would cut.
- **11-25 17:30 — RESUMED after the macOS update (owner: "ok we're back. resume tests and token crunching").** This block wins over everything below.
  - Servers restarted: Tailscale was stopped after the reboot (`tailscale up` fixed it); :8002 and :8005 are `python3 -m http.server PORT --bind 100.111.133.99` in each checkout's `wip/play-build/`; :3889 (CarGame-rockcost) and :3895 (CarGame-feat224) are `npx vite --port N --strictPort --host`; the tracker was restarted so it also binds the Tailscale address.
  - **Main = 78819fbe + docs, NOT pushed, :8002 rebuilt from it.** Since the last smoke (3c9d463f): only the packs shelf change (DEC-503: Rucksack always, Duffel + Frame pack rare rolls, Frame pack $35) and the map's widest view 6000 m. Their own tests pass (inventory, shop-stock, offer-board); NO full gates or smoke run on them (owner: no gates for a value change) — they ride the next landing's smoke.
  - Filed and acted: all eleven answers of 16:34 are in `answered/`. Closed: BUG-241, BUG-259, BUG-262, BUG-264, BUG-265, FEAT-328, FEAT-329, FEAT-182, BUG-266 (declined). Records: DEC-502 (ridges (B) 4 m, keep the grain), DEC-503 (packs; supersedes DEC-500), DEC-504 (items alpha scope).
  - (SUPERSEDED by the 18:05 lines above: no agent is running.) c = FEAT-224 screen-space AO cost measurement (Opus, CarGame-feat224 `proto/feat-224-ssao`, :3895; its bench needs a QUIET machine, so NO heavy job starts until it reports) → `wip/feat-224/card-ssao.json`. u = INFRA-16 + INFRA-17 (Sonnet, `land/infra-16-items-tab` in CarGame-infra16, test port 8011, light work only). After u lands: the orchestrator exports the item setup artifact's `answers` collection (ArtifactData), runs `tools/items-import.mjs`, spot-checks, restarts :8010, then deletes the artifact (owner: "delete once checked") and `wip/_items-setup/`.
  - **QUEUE, in order, as lanes free up (two agents at a time, one on road.js / terrain):**
    1. s: FINISH the road signs (Opus; `land/feat-72-road-signs` @ 664397c3 in CarGame-feat72; NEXT list in `lanes/s.handoff.md`: sheet, full gate, run-all, fingerprint, tickets, card). Heavy: starts when the AO bench is done.
    2. BUG-258 (B) landing (Opus): branch off main, `ridgeRoundM` 4 as the data default (data/ranger.js) + the route-worker init line, cherry-picked from proto/bug-258-jagged-edges @ 6cd8b038 WITHOUT the `coarseOctaveOffset` knob; gates, fingerprint, tutorial seed re-check (DEC-344), smoke, a drive card.
    3. BUG-239 (Sonnet): no sound at all on a keyboard-only entry (the audio context is never resumed).
    4. FEAT-116 cargo protection (Sonnet): Bubble wrap, Furniture pad, Heavy-duty pad (DEC-504).
    5. FEAT-189 power mods (Sonnet): build, or ONE card saying exactly what is needed from the owner (his words).
    6. FEAT-326 boss route pick (Opus, proto/feat-326-boss).
    7. Bookkeeping still owed: FEAT-121 rows + MILESTONES.md to DEC-504 (post-alpha items, chain cut, FEAT-115 light bar struck).
    8. Then: FEAT-302 rework 3 (DEC-498), BUG-261.
- **11-25 ~16:20 — THE OWNER IS AWAKE AND IN CHAT; the hourly cron is deleted. MAIN IS GREEN at 3c9d463f + docs** with BUG-259 slice 3 and BUG-262 (smoke `wip/smoke/smoke-1125h.log` 42 steps zero errors, pad ALL OK); :8002 rebuilt; the :3890 and :3894 dev servers are stopped (worktrees CarGame-bug259, CarGame-bug262 can be removed).
- **FEAT-224: the owner drove the baked vertex AO and declined it** ("ok im not a fan. lets try a real screen space pass and measure the performance impact"). c agent RUNNING (Opus): a GTAO-style composer prototype on `proto/feat-224-ssao` in CarGame-feat224, live on the existing :3895 dev server, with a full cost measurement → `wip/feat-224/card-ssao.json`. Owner rule restated in chat: NO gate runs for a one-value change.
- **11-25 ~15:45 — THE OWNER IS ANSWERING CARDS (no chat message yet, so the hourly cron stays; the Mac slept 05:44 → 15:35).** `bug259-slice3-look` = 'Land it all: the darker tunnels are right' and `bug262-merge-look` = 'Land it with BUG-259 slice 3' → BOTH MERGED on main (3c9d463f), ONE smoke RUNNING for both (`wip/smoke/smoke-1125h.log`, `pad-1125h.log`; `1125g` was stopped early to batch them). No merge into main until it ends. When green: rebuild :8002, tick BUG-259 / BUG-262 boxes, stop the :3890 and :3894 dev servers, remove their worktrees.
- **AGENT RUNNING (1):** s agent, FEAT-72 road signs Tier 1 from DEC-501 (Opus, `land/feat-72-road-signs` in CarGame-feat72, port 3899; started ~15:45). After it on road.js: FEAT-302 rework 3 → BUG-261.
- **Check-in 05:44:** idle by design: no agent or job running, load 1, no new answers or inbox notes, both lanes waiting on owner cards. All drive servers answer (:8002 and :8005 listen on the Tailscale address only, so test them as http://m4air:PORT, not localhost; :3889, :3890, :3894, :3895, :8010 up).
- **BUG-266 MEASURED (05:05), card `bug266-straight-ridges-pick` (one decision with `bug258-ridges-b-pick`):** the shared-zero peaks are real (h(0,0) = 281.25 m in 200/200 seeds) but they are NOT the main cause of straight ridges: the noise itself runs a crest straight for ~400 m near each lattice vertex, 79 % of straight crests at 0/45/90/135°. Knob `coarseOctaveOffset` (off by default, on proto/bug-258-jagged-edges @ 6cd8b038) removes the peaks and the grid grain, NOT the straightness (29 % stays; only (B) halves it). Its world shift on 60 regions is larger than (B)'s: streams −14 %, ponds +33 %, tunnels −13 %, spawn moves in 60/60, and the pinned tutorial seed changes (DEC-344). Sheet `CarGame-bug258/wip/bug-266/sheet.jpg`. BOTH LANES ARE NOW FREE and nothing ratified is buildable: every next job waits on an owner card (slice 3 → BUG-262 → the road build queue; items; INFRA-16). Do not start new work until an answer arrives.
- **Check-in 04:44:** nothing stalled (the BUG-266 agent wrote its census files within the last 15 min and is taking its sheet screenshots; load 3). No new answers or inbox notes. Nothing to land; main green and unchanged since dd53d33f + docs.
- **BUG-258 (B) MEASURED (04:10), card `bug258-ridges-b-pick`:** sky sheet `CarGame-bug258/wip/bug-258/sheet-sky.jpg` (off / 4 m / 6 m; the sawtooth skyline is gone at 4 m). Paired on 80 regions at 4 m: streams +4.7 %, stream length +8 %, crossings +10 %, ponds −10 %, roads ±0.2 %, tunnels −3 %; so NOT +30 %. Agent recommends 4 m. On a pick: a land branch with `ridgeRoundM` 4 as the data default + the route-worker init line, gates, fingerprint.
- **AGENT RUNNING (1):** s agent, BUG-266 measurement only (Opus, same worktree CarGame-bug258, port 3898; started 04:12): the (B) agent found the coarse noise layers share their zeros, giving a full-height straight ridge through the origin in 146 of 200 seeds. This agent checks that claim independently, prototypes a per-octave offset behind an off-by-default knob, and measures it paired on ≥ 60 regions, alone and with (B). Returns `wip/bug-266/card.json` → owed card. The older AGENT RUNNING line below is superseded.
- **Check-in 03:44:** nothing stalled (the BUG-258 (B) agent has its sky sheet written and is running the paired stream census, two processes; load 5). No new answers or inbox notes. Nothing to land: main is green, four built branches are held on the owner's cards (slice 3, BUG-262, FEAT-224, the boss prototype). No second agent started: the c lane has no ratified work and the road build jobs wait on the tunnel landings.
- **BUG-262 BUILT, HELD (03:20):** `land/bug-262-shallow-x-underground` @ e9744d38 (CarGame-bug262, ON TOP of slice 3 e345fd63; dev server :3894 serves both). Overlap join now works in bores and on node-sharing pairs that cross; the portal moves out so an underground junction is ≥ 10 m from it. 24 seeds: underground legs < 12° 2 → 0, near-parallel X 4 → 0, hull pads 5 → 3; 107/107 gates. It ALSO changes above-ground crossings (seed 3780529195), which the owner said to ask about first, so card `bug262-merge-look` (order 1) offers 'underground only'. Lands with or after slice 3; then smoke.
- **AGENT RUNNING (1):** s agent, BUG-258 (B) measurement only (Opus, `proto/bug-258-jagged-edges` in CarGame-bug258, port 3898; started 03:22): the ridge-against-sky sheet the owner asked for + a paired stream census on ≥ 60 regions ('does it boost stream formation 30%?'). Returns `wip/bug-258/card-b.json` → owed card. Road.js build jobs (FEAT-72 signs, FEAT-302 rework 3, BUG-261) WAIT until slice 3 + BUG-262 land: two unlanded road.js branches are already stacked.
- **Items backlog survey (03:00): NOTHING buildable without an owner call.** FEAT-330 was not minted (id still free), worktree removed. Card `items-backlog-unblock` asks: GPS price, shovel prices + uneven-ground figures, chain carried or supplied, go for FEAT-116 cargo protection. About 20 live items name 'roadside find' as a source and no such system exists (asked on `feat182-packs-look`). The c lane is FREE with no ratified work; do not re-run this survey until one of those cards is answered.
- **Check-in 02:44:** nothing stalled (BUG-262 agent committed 02:29, its gate log written 02:43; load 1.7). No new answers or inbox notes. The c lane's queue was empty, so per the no-idle-lanes rule a Sonnet agent now surveys FEAT-121 for a fully ruled, unbuilt item and builds ONE as FEAT-330 (`land/feat-330-backlog-item` in CarGame-feat330, port 3897); it builds nothing if no item qualifies without a new owner call.
- **FEAT-224 ambient occlusion BUILT, HELD for the owner's look:** `land/feat-224-ao` @ e166f85a (CarGame-feat224, dev server :3895 left up). Baked vertex AO, no post pass; truck all tiers, props High+. GPU cycles and main-thread instructions unchanged; 169 gates green. UNMEASURED: the 60-100 ms per-prop-model bake on first load (a possible streaming hitch): measure in a drive before landing props. Card `feat224-ao-look`. The c lane is free and its Sonnet queue is EMPTY (INFRA-16 waits on `infra16-plan`); next free-lane work must come from the ratified backlog (FEAT-121 rows) at the next check-in.
- **:8005 arc build smoked (02:10), every step green but NOT in one clean run:** run 1 failed `cook` on a stale figure (the smoke expected 10 h, the trial's cooked groceries hold 12; assertion fixed on proto/arc-trial); run 2 passed 39 steps then failed `skipMenus` once ('the sim stopped stepping' on a random tutorial world); `skipMenus` alone PASSED (9 cases), `newRun` + `pad` alone PASSED. Same shape as main's one-off `campCard` flake tonight: two single smoke flakes in one night, worth a ticket if a third shows. :8005 serves the same build as before.
- **Check-in 01:44:** nothing stalled (BUG-262 agent 4 min in, on its base census; load 1). No new answers or inbox notes. Started the owed smoke of the merged :8005 arc build (`CarGame-arc/wip/smoke/smoke-arc-1125.log`). FEAT-224 (ambient occlusion, needs a GPU cost measurement) starts after that smoke, when the machine is quiet.
- **BUG-259 slice 3 BUILT, HELD for the owner's look (orchestrator's call):** `land/bug-259-tunnel-x` @ e345fd63 (CarGame-bug259, dev server :3890 left up for the drive). Ground over asphalt 622 → 0 samples, flicker band 178 → 0, 109/109 gates, deck 0.000 m. Held because its sun gate makes every tunnel clearly darker by day (sheet `CarGame-bug259/wip/bug-259/sheet-3.jpg`). Card `bug259-slice3-look` (order 1): land all / lighter / surface fixes only. On 'land': merge, smoke (shaders changed in 4 materials), rebuild :8002.
- **AGENT RUNNING (1):** s agent, BUG-262 shallow crossing underground (Opus, `land/bug-262-shallow-x-underground` in CarGame-bug262, BASED ON the slice-3 branch, port 3894; started 01:40). It can land only after slice 3 does. The c lane is free (FEAT-224 wants a quiet machine; INFRA-16 waits on card `infra16-plan`). The older AGENTS RUNNING line below is superseded.
- **MAIN IS GREEN at dd53d33f (01:34):** smoke `wip/smoke/smoke-1125f.log` 42 steps zero errors, pad `pad-1125b.log` ALL OK; :8002 rebuilt. On it since 0476fa73: BUG-241, FEAT-182 packs (DEC-500), BUG-264, FEAT-328, FEAT-329. Cards: `feat182-packs-look`, `bug241-map-clock-drive`, `landed-1125b-look`. Four smokes failed first, none from game code: the BUG-263 `shopprice` smoke step jumped the clock four days (broke vendor's $4 dinner, then the save's board replay, then read the wrong difficulty's price row) and is REMOVED (test/service.mjs keeps the pin); one `campCard` failure ('no camping here' read false) passed in isolation and in four later runs = a flake to watch. The lines below about unmerged `land/batch-1125` / `land/ui-small-1125` and the earlier green are superseded.
- **Check-in 00:44:** nothing stalled (batch gate log written 00:43; slice 3 agent committed 00:44 and is on its gates). Found a SUBMITTED dive nobody took: FEAT-279 signs, 11-20. Recorded as DEC-501, marked taken; the signs build (FEAT-72 from DEC-501, Tier 1 first, Opus) joins the road queue after BUG-262. No new card answers, no inbox notes.
- **MAIN IS GREEN at 0476fa73 + docs** (BUG-259 slices 1-2, BUG-265, BUG-258 (A)): smoke `wip/smoke/smoke-1125a.log` 42 steps zero errors, pad `pad-1125a.log` ALL OK; :8002 rebuilt 00:18. Look card `landed-1125-look`.
- **BATCH `land/batch-1125` (CarGame-batch) = main + BUG-241 (61653eb8) + FEAT-182 packs (f2abe5a5, DEC-500) + the BUG-263 test pin (0c87c130).** Its full affected gates are RUNNING in the background, log `CarGame-batch/wip/gates-batch.log`. When green AND no smoke is running: merge `land/batch-1125` into main, `node --check`, smoke + pad-e2e, rebuild :8002, then cards: a look card for the packs that also asks the open question (the page's "rare roadside find" has no system in code: build one or drop it?), a drive card for BUG-241.
- **Boss slice 2 DONE:** proto/feat-326-boss @ 76d2f72d (CarGame-rockcost, :3889 up), 8 static rocks a side out to ±24 m, 48 of 48 drive-arounds held, proof + 16 gates green; drive card `feat326-boss-slice2-drive` owed (order 1); DEC-499 (RB tap throws). Next for the boss: the route pick (a slide needs a hillside or a drop beside it).
- **AGENTS RUNNING (2):** s agent, BUG-259 slice 3 (Opus, `land/bug-259-tunnel-x` in CarGame-bug259, started 00:00) . The c lane is free: INFRA-16's plan is in its ticket and on card `infra16-plan`; FEAT-224 waits for a quiet machine.
- **`land/ui-small-1125` (CarGame-uismall) @ d39d9f61 is READY:** BUG-264 campfire light (0.685 → 0.485 m) + FEAT-328 POI name on the map card + FEAT-329 min zoom span 4800 → 5000 m (only +4 %: the orchestrator's brief capped it at the region circle; cost flat at 0.2 ms a frame; the look card must say the next step is ~6000 m if routes still do not fit). Sheets `CarGame-uismall/wip/bug-264/sheet.jpg`, `wip/feat-328/sheet.jpg`. Only browser gates select. Merge it into main TOGETHER with `land/batch-1125` once the batch gates are green, then one smoke.
- **BUG-263 NOT REPRODUCED:** shelf, cart and subtotal all scale on day 5 on main and on the arc build; card `bug263-shop-price-facts` owed (a saved-and-resumed run is the path not checked). Its test pin `land/bug-263-shop-price` @ 0c87c130 (test/service.mjs + a new smoke step `shopprice`) is to be merged with the NEXT batch, never while a smoke runs (it edits cdp-smoke.mjs).
- **Answers filed 23:44:** `landed-1124-look` "All good" (FEAT-327 closed) · `feat305-tutorial-r5-play` "Good: land it" (already on main; its four questions unanswered) · `run-review` removed at the owner's word · packs: "use my numbers where possible".
- **QUEUE, road.js jobs, ONE at a time, Opus (after slice 3):** BUG-262 (DEC-495) → the BUG-258 follow-up measurement (edges AGAINST THE SKY sheet; stream census for fix (B): "does it boost stream formation 30%?"; no src change) → FEAT-302 rework 3 (DEC-498, CarGame-feat302) → BUG-261.
- **QUEUE, small fixes, Sonnet, one beside the road job:** INFRA-16 (plan first, the plan is an owed card) → FEAT-224 (needs a quiet machine).
- **ARC TRIAL** (proto/arc-trial in CarGame-arc, :8005): main merged in at c699e388, then the owner's run changes (see the FEAT-325 ticket log on that branch). The merged build has NOT been smoked: run `tools/chrome-slot.sh node test/cdp-smoke.mjs` in CarGame-arc when the machine has room, and fix what it shows on that branch. Card `feat325-arc-trial-play` filed.
- **Owed cards now:** `landed-1124-look`, `bug260-reroute-drive`, `bug239-starter-fade-facts`, plus the older ones. Next free ids: DEC-502 · BUG-267 · FEAT-330 · INFRA-18.

- **Main is green at d3a3a692 + docs** (smoke 7: 42 steps, zero console errors, `wip/smoke/smoke-1124g.log`; pad-e2e ALL OK, `wip/smoke/pad-1124g.log`). Play build :8002 rebuilt from it at 06:02. origin/main is still 63217458 (11-18): NOTHING pushed.
- **Landed overnight** (newest first): BUG-259 slice 1 (d3a3a692, DEC-494, gate `tunnel-x-junction`: no earthwork over an underground junction, no terrain through the X, recovery grade 48 % → 24 %, chamber tunnel-dark) · BUG-260 GPS re-plan off route (3a1cf7db) · BUG-234 X junctions · FEAT-299 camping areas (DEC-493) · FEAT-326 rock rest-cost · FEAT-327 Big UI notes (DEC-492) · FEAT-318 · the numbers batch (DEC-485..490) · DEC-484, DEC-491.
- **ARC TRIAL (proto/arc-trial in CarGame-arc, :8005 rebuilt 11-24 night) — the owner played run autos-run-3996330376 (broke on day 5 after a flip) and ruled in chat; all applied on that branch ONLY and logged in the FEAT-325 ticket there:** shop always stocks the Standard tire instead of the Old one, plus stock pads and shoes, plus the Rucksack ($20) · tire labour $3 loose / $1 mounted or corner swap (HUB 0.5, BEAD 1) · Standard tire $8 · tire slip wear × 0.75 (durTire 25680) · air filter $2.50, oil change $4 · heated beans 5 h at $1.25, cooked groceries 12 h at $2.95 (prices moved to keep DEC-407) · worn springs/shocks alerts w15..w18 (words [DEFAULT], NOT driven in a browser). These contradict DEC-408 and narrow FEAT-216 for the trial; records are written only if the trial's numbers are kept. New: BUG-263 (shop shows the day-1 part price), card `feat182-packs-figures`.
- **Intake 22:30, tickets minted from the inbox (all replied):** BUG-264 campfire light above the pot · BUG-265 (major) RB on the result card closes it · FEAT-328 POI name on its map card · FEAT-329 map zooms out a little further · INFRA-16 merge the item setup page into the tracker's Items tab. Routine lanes (Sonnet), BUG-265 first. **FEAT-182 packs:** the owner filled the item setup page; figures are in the ticket (§ Owner's figures); the Rucksack's price and shelf conflict with DEC-487 and tonight's chat, asked in chat; build (Sonnet) once answered, with a decision record. Next free ids: DEC-502 · BUG-267 · FEAT-330 · INFRA-18.
- **HEAVY-TESTING HOLD (owner, 19:32: "hold any heavy testing i wish to play the 8005 build").** Both agents were messaged to kill their gate / proof runs and pause; no gate, smoke, census or browser job starts until the owner says the play session is over. Light work (docs, cards, code edits) is fine.
- **BUG-258 (A) is BUILT, gates PENDING (paused by the hold):** `land/bug-258-bank-cliff` @ 4c48e68b in CarGame-bug258a. New gate `junction-bank-cliff` fails on main 3/3 (45 / 61 / 46 cliffs, worst 6.41 m) and passes on the branch (0 cliffs, deck 0.000 m). When the hold lifts, in CarGame-bug258a: `node test/fingerprint-world.mjs --out=/tmp/fp-b.json --compare=<a fresh main fingerprint>` then `node test/run-all.mjs --serial --changed=src/road.js,test/junction-bank-cliff.mjs,test/gates.mjs,test/bug258-crease-census.mjs > wip/bug258a-runall.log` (105 gates, 1.5–2 h serial); then `node --check`, merge, smoke + pad-e2e, rebuild :8002. The other steps it saw (up to 9 m, 30–40 m off the road) are BUG-261's.
- **FEAT-326 boss slice 2 is BUILT, UNMEASURED (paused by the hold):** proto/feat-326-boss @ 18fadd9f in CarGame-rockcost (main merged in), live on :3889. Three static shoulder rocks a side (3.0 × 1.5 × 1.95 m vs the largest loose rock 2.4 × 1.2 × 1.56 m), pile poured on the 10 m asphalt with a 2.5 m fill (a guess), `BOSS.cooldownS` 3 s with a readiness line, RB tap throws. RB CLASH for the card: RB is already the handbrake / park tap (Professor) or the side menu (Ventura Highway); a hold past 200 ms still does that, a quick tap during the boss no longer parks. When the hold lifts, in CarGame-rockcost: `node test/boss-slide-proof.mjs --reps=1 --sites=4 > wip/feat-326/block-after.log` and `node test/run-all.mjs --serial --changed=src/boss-slide.js,src/main.js,src/debug.js,test/boss-slide-proof.mjs > wip/feat-326/gates2.log`; put the after-numbers into `wip/feat-326/card-2.json`, then write it as the owed drive card.
- **`bug259-slice2-weld-pick` FILED from chat (owner 19:50: "for bug259 take the answers from the conversation we just had"):** DEC-495 + slice 3. Owner 19:55: "sure land it now (after i lift the hold)". FIRST job when the hold lifts: merge `land/bug-259-tunnel-x` @ the slice-2 head (gates 102/102 green; the branch also carries the slice-3 ticket note), `node --check`, gate `--only=tunnel-x-junction`, smoke + pad-e2e, rebuild :8002, look card.
- **Intake 19:32, filed:** `bug241-clock-map-pick` → option 1, DEC-497 (map open while stopped under 5 km/h holds the clock); small build queued (a `clockHeld` input + a gate in test/park-brake.mjs) · `bug259-slice1-look` → "Good" · `feat302-driveway-rework-pick` → "Change", DEC-498 (inherit the ground texture or gravel; driveway is a physics surface; allowed through the story-poi check; meets the POI parking lot; lone trailer home gets a parallel level driveway with sloped ends); rework 3 queued, ticket Next steps updated. Next free ids: DEC-499 · BUG-264 · FEAT-328.
- **HOLD LIFTED (owner, 19:15: "go").** Answers taken at 19:17 and filed: `bug258-jagged-pick` ("Build (A) only … put it on main"; "the sheet is useless i need to see the jagged edge against sky"; "2 new streams appearing in 6 spots is worrying (does it boost stream formation 30%?)") and `feat326-boss-proto-drive` (DEC-496).
- **RUNNING (2):** p agent, BUG-258 fix (A) the junction bank cliff, for landing: `land/bug-258-bank-cliff` in `/Users/ledogen/CodeShit/CarGame-bug258a` (Opus). On its report: `node --check`, merge, its gate, smoke + pad-e2e, rebuild :8002 · c agent, FEAT-326 boss slice 2 (static shoulder rocks, the pile blocks the road, 3 s throw delay, RB throws): `proto/feat-326-boss` in CarGame-rockcost, dev server :3889 stays up, PROTOTYPE, never lands; comes back with a drive card draft `wip/feat-326/card-2.json`.
- **QUEUED, in order (road.js, so one at a time):** BUG-259 slice 3 (owner 19:30: "a lot of the road surface inside the tunnels is covered by ground texure / there is z fighting. make an effort to clean that up too"; on `land/bug-259-tunnel-x` on top of slice 2, ticket updated ON THAT BRANCH; Opus; census tunnels on random seeds, no seed was given) → BUG-262 (the owner's "go" was for it; Opus; start when BUG-258 (A) has landed) → the BUG-258 follow-up measurement the owner asked for: a sheet of the jagged edge AGAINST THE SKY (silhouette views) and a stream census for fix (B) on ~50 random seeds answering "does it boost stream formation 30 %?" (no src change) → BUG-261. Not road.js, can run beside one of those: FEAT-302 rework 3 (Opus, CarGame-feat302; it does touch road carve code, check before pairing) · BUG-241 build (Sonnet).
- **BUG-259 slice 2 is BUILT, NOT LANDED:** `land/bug-259-tunnel-x` @ c5a9a748 in `/Users/ledogen/CodeShit/CarGame-bug259` (5 commits ahead of main). Pad paved to the legs' asphalt (reach past a lane edge 1.57 / 7.29 / 4.37 m → 0.00), gravel shoulder round the chamber, tubes meet on the bisecting miter plane (`tubeMiterPlane`), gate `tunnel-x-junction` checks 7-9. It conflicts with DEC-068 at the 3° crossing (seed 2280440363 near (19, −42)): 0 of 4 legs welded, main had 2 of 4. Card `bug259-slice2-weld-pick` asks. Its full affected gate set is GREEN, 102 of 102 (log `CarGame-bug259/wip/bug-259/gates-s2-full.log`, finished 18:53 after the machine slept through the day). To land after the pick: `node --check`, merge, smoke + pad-e2e, rebuild :8002. Unminted: a ticket for sunlight reaching inside bores (seam line at 1960791808, lit wall at 2280440363, both also on main).
- **BUG-262 minted with DEC-495 (owner, 11-24 evening, in chat):** a crossing under the 12° near-parallel limit merges into one road, underground too; an underground junction sits at least 10 m from a portal. The 3° X on seed 2280440363 is the case. Queued for an Opus lane once the hold lifts; it is the root fix behind card `bug259-slice2-weld-pick`. Also answered and NOT yet acted on (hold): `feat326-boss-proto-drive` — "def too easy to drive around the slides."
- **Lane p is empty.** The one owner-free task left is FEAT-224 (ambient-occlusion cost study, FEAT-223 is closed): a GPU measurement that needs a quiet machine.
- **New cards owed tonight** (all written): `bug259-slice2-weld-pick` · `feat302-driveway-rework-pick` (marking colour + may a driveway mouth raise the shoulder: the story-poi gate's ratified rule fails at 6 of 24 770 probes, gate untouched; proto/feat-302-pad-driveway @ 052cf2ed in CarGame-feat302, does not land) · `bug258-jagged-pick` (the owner's site is natural knife ridges, not earthworks; fixes A/B/C; proto/bug-258-jagged-edges @ 39952246 in CarGame-bug258, prototypes behind params that are off) · `bug241-clock-map-pick` (a rule question: only the latched brake holds the clock, the map does not) · `bug239-starter-fade-facts` (not reproduced headless; needs the owner's input path; probe scripts in main's wip/bug-239/) · `bug259-slice1-look` · `bug260-reroute-drive` · `landed-1124-look`.
- **Still owed from before:** `feat326-boss-proto-drive` (proto/feat-326-boss @ 74a8e2c3 in CarGame-rockcost, dev server :3889 left up; FEAT-326 slice 2 waits on it) · `feat325-arc-trial-play` (:8005) · the ~11 older cards.
- **Queued behind owner picks:** BUG-258's build (fix (A), the junction bank cliff, is in every option but "leave it") → then BUG-261 (ground steps at carve handovers; same `_carveCrossSection`) · FEAT-302's landing build · BUG-241's small build · BUG-239's fix.
- **Tracker audit (04:28, read-only agent, 156 tickets):** most "built on land/X, awaiting landing" Next-steps lines are stale, the branches are merged. Closed on evidence: FEAT-284, BUG-198, BUG-199, FEAT-261, FEAT-275, FEAT-278. About 45 more are on main and open only for an owner look/drive box; they close as their cards are answered. QUAL-36 still owes the missions.md type table. Truly unmerged: FEAT-180 rounds 4/5 (land/feat180-next, land/feat-180, land/feat180-dusk; card `feat180-r5-look`); land/feat-212 + land/feat-212b look like docs copies, check before deleting.
- **Lesson:** a lane's gates do not read main.js or the smoke's expectations; `node --check` every changed file before merging, and a ruling that changes a default needs its smoke/pad-e2e assertion updated in the same change.
- **Next free ids:** DEC-502 · BUG-267 · FEAT-330 · INFRA-18.


**Main** (head: `git log -1`; this section was written at 1be0b280 + this docs commit). origin/main is still 63217458 (11-18): NOTHING pushed since. Play build :8002 = main.

**Landed on main 11-22..24** (newest first): 1be0b280 seed link prefills the seed box (DEC-483) · e29b4135 BUG-257 run log in free roam · c80df6c5 PERF-55 bench `--quality=` / `--window=` + the preset cost ticket · 40fd8a1f run-log reader stitch fix · 3cfd64bf BUG-256 smoke opening flake · 3431dedb notes-1122 (BUG-255 shop scroll, DEC-482 air filter halved) · 1e6251d8 run-log reader grades fragile/haul on their own axis. Earlier (11-20..22) is in `git log`.

**THE ARC TRIAL (the owner's active thread; read both tickets first).**
- The owner wants a run in three parts: maintenance days → upgrade days → boss. The current flow is named **"the 5-mission expedition camp"** and stays untouched on main. The redesign's working label is "arc trial"; the owner names it later.
- **FEAT-325, the first trial build**: branch `proto/arc-trial` in `/Users/ledogen/CodeShit/CarGame-arc` (head 0cdfff99), served at **http://m4air:8005** (`python3 -m http.server 8005 --bind 100.111.133.99 --directory wip/play-build`, cwd CarGame-arc; rebuild = `npm run build && rsync -a --delete dist/ wip/play-build/` there). Gates, smoke and pad green at 408198fe; the DEC-483 cherry-pick on top was not re-smoked. Four Old tires 40–60 %, shocks/springs 30–50 % with doubled life, I4 start at −10 % (188 N·m), V6 always in the shop at $60, tires $6/$10/$15/$15, seven power mods (sliders in the debug panel), instant duct tape and zip ties. The ending is still the 5-mission camp. It contradicts DEC-408, DEC-441, DEC-302 on the branch on purpose: write superseding records ONLY if the owner adopts the trial. Never land it on main without the owner's word. All new part names/descriptions are placeholders awaiting the owner's wording.
- **Waiting on the owner:** card `feat325-arc-trial-play` (order 1): play :8005, send the run log. The log sizes the boss clock and the mod prices (n=1 is a sizing guide, not a calibration).
- **FEAT-326, the blasting-run boss**: DESIGN ONLY, settled over nine question rounds, all in the ticket with the owner's quotes. One pass-or-fail mission: reach a cut-off party past five rock slides on a constant-par road stretch, 12 charges, blast and thread the gap before nightfall, retriable, off the road 25 m for 5 s or a reset fails the attempt, rubble deleted on completion, a preparation card (truck + food) first. New oblong stackable rocks in ~7 sizes; the round rocks stay for the live slide. The owner cleared DEC-425 ("we can change or remove dec-425"): the change that builds the boss writes the superseding record. Prototype first, then the owner drives it.
- **Running:** the rigid-body ceiling research (worktree `/Users/ledogen/CodeShit/CarGame-rb`, branch `scratch/feat-326-rigid-body-ceiling`, measurement only, no `src/` change). Its report lands in a `## Research` section of the ticket ON THAT BRANCH; bring that docs section to main, relay the recommended rock count, then brief the boss prototype lane (Opus). If the agent is gone after a clear, read the branch: its harness and findings are committed there.

**PERF-55 (answered the owner's "why does High lag on the M4 Air"):** resolution, not shadows. At the owner's full-screen canvas High renders 3420 × 2214 and pins the GPU (45 fps, 14 W, heavy thermal pressure in 2 min); Normal is 60 fps at under half the GPU. 76 % of High − Normal is resolution, 0.4 % shadows. Card `perf55-high-res-pick`: cap High at 1400 lines (recommended) / 1600 / native. No preset number changes without the owner. `pmset -g therm` reads nothing on Apple silicon; the bench reads thermal pressure through notifyutil.

**On branches, not landed:** `land/smoke-fake-audio` @ aadc2879 (trial inconclusive) · `proto/feat-302-pad-driveway` @ 0ce5dbd7 (tutorial-seed gate red; card `feat302-pad-sizes-pick`) · `proto/bug-64-walls` (docs; card `bug64-walls-pick`) · `land/bug-234-x-junction` @ eca35cd3 (card `bug234-built-drive`, dev server :3282 kept for it) · `proto/feat-299-camp-run` @ 5158a851 · `land/wave2-1120` @ 84183427 · `scratch/perf-55-levers` (never lands). Merged and removable once the owner answers `worktree-cleanup-pick`: 13+ worktrees, plus CarGame-bug257, CarGame-perf55, CarGame-seedlink.

**Servers running (11-24):** 8000, 8001 (main dev), 8002 (play build), 8005 (arc trial), 8010 (dashboard), 3282 (BUG-234 drive). Every other lane server was stopped at the owner's word on 11-24; start one only when a card needs it.

**Waiting on the owner** (`ls owed`): feat325-arc-trial-play, perf55-high-res-pick, bug257-runlog-look (open: should the debug switch log free roam at all; DEC-481 is silent), feat302-pad-sizes-pick, bug64-walls-pick, worktree-cleanup-pick, bug234-built-drive, feat299-camp-run-pick, feat318-poi-regions-look, perf54-map-backdrop-rate, bug208-camp-highlight-pick, the look/confirm cards. Also open in chat: whether worn tires/dampers/springs should alert; balance tweaks wait for more run logs (FEAT-69 holds two logs of the owner's run and the point that gear has no pull, which the arc trial answers).

**Bench rule:** always `--fake-audio`. Compare GPU by active cycles, never watts. To reproduce the owner's screen use `--window=1710,1194`.

**Next free ids** (verify by grep): DEC-484 · BUG-258 · FEAT-327 · PERF-56 · ASSET-93 · QUAL-37 · INFRA-16.

**Lessons:** a full browser smoke takes ~19 min here: never cap one under 25 min. A lane that leaves a detached smoke behind has broken its brief; wait on the pid, do not start a second. `?seed=` pins the world and (DEC-483) prefills the seed box; it never starts a run. A stitched run log needs `tools/run-log-summary.mjs` given both files. Merge in separate small commands. In zsh `for x in $var` does not split. A `git merge --no-commit` then an edit leaves that edit unstaged: `git add` it. Finished subagents can be closed with TaskStop when they still show as held open.
## UPDATE 11-29 23:20: FEAT-342 full suite on the branch
- `npm run test:all` on `land/feat-342-roamer-ui` @ ea5e773f: 212/213 green. The one red is `road-clearance`, the known BUG-274 red (DEC-544); main fails it identically (checked). cdp-smoke and pad-e2e not run (after the merge, on main; both edited blind).
- Dev server :3893 restarted with `--host` (the lane agent's was bound to localhost, so m4air:3893 was dead for the owner). Log `wip/feat-342/dev-3893.log`.
- Waiting on the owner: `feat342-roamer-ui-drive`, canvas picks 11-13.

## UPDATE 11-30 10:35: owner drove FEAT-342, wants a canvas workshop
- `feat342-roamer-ui-drive` answered with a note only (copy in tracker `answered/feat342-roamer-ui-drive.answer.1130.json`; points in FEAT-342's log). NOT a "land it". Branch stays off main.
- Running: Sonnet agent capturing every current Roamer screen into `CarGame-feat342/wip/feat-342/current/` (+ manifest.json). NEXT: upload the shots to the design canvas as new boards ("The game today"), re-reading canvas.json first; then replace the drive card with a workshop card.
- Running: two read-only Opus audits (owner asked): `wip/audit/src-audit.md`, `wip/audit/gates-audit.md`. Report the ranked tops when they finish. (3 agents at once: the audits are grep-level, the owner asked for both and then put the Roamer UI first.)
- BUG-286 minted from the inbox (props inside the truck at spawn/tow/teleports); not started.
- Next ids: DEC-561 · FEAT-344 · BUG-287 · PERF-57 · ASSET-95 · INFRA-19.

## UPDATE 11-30 11:00: both audits in, carded
- Reports in `wip/audit/` (src-audit.md, road-terrain.md, physics-props.md, gates-audit.md). Cards `audit-src-picks`, `audit-gates-picks`. No tickets minted until answered.
- CORRECTION: the 11-29 full suite's 4233 s wall / 32154 gate-s were inflated by ~52 min of clamshell sleep (lid closed on battery; caffeinate does not prevent that). Real: ~1113 s wall, ~7190 gate-s. The 212/213 result stands. Per-gate seconds in that log are not usable.
- Lesson for briefs: a colour constant in day.js / economy.js / offer-board.js selects 51-92 gates (drive-ai-manual 780 s is the floor); tell UI lane agents to expect that or run `--only`.

## UPDATE 11-30 11:40: owner ruled on both audits
- Records DEC-561 (road instruments stay) · DEC-562 (furniture = freight, tag removed) · DEC-563 (dev tooling ships until the beta cut) · DEC-564 (gate descriptions one line) · DEC-565 (gate runs may use 8 processes; supersedes DEC-096).
- Tickets INFRA-19 (gate savings), QUAL-37 (src clean-ups), PERF-57 (bench the suspected waste). Cards `audit-src-picks` / `audit-gates-picks` moved to answered.
- RUNNING: (1) Sonnet capture of the current Roamer UI → canvas (owner's FIRST priority); (2) Opus read-only audit part 2 → `wip/audit/src-audit-2.md`; (3) Opus INFRA-19 on `land/infra-19-gate-savings`, worktree CarGame-infra19 (will run a full suite).
- QUEUE, serial: QUAL-37 after INFRA-19 lands; PERF-57 on a quiet machine after that; main.js split (no ticket yet) after FEAT-342 lands.
- Landing: owner said "clean up" / "implement" → INFRA-19 and QUAL-37 land on main when green, then cdp-smoke on main. FEAT-342 merges after INFRA-19 (colour tables move; values conflict is trivial).
- Next ids: DEC-566 · FEAT-344 · BUG-287 · PERF-58 · QUAL-38 · INFRA-20 · ASSET-95.

## UPDATE 11-30 13:30: INFRA-19 merged; Roamer screenshots on the canvas
- main = 8e11b4b6 (merge of `land/infra-19-gate-savings`) + docs. NOT pushed. cdp-smoke + pad-e2e running on main: `wip/smoke/smoke-1130a.log`, `pad-1130a.log`; READ THEM. New files: src/ui-colors.js, day-params.js, demolition-count.js, requisition.js, test/road-battery-gates.mjs. Full suite now reads 205/206 with the combined road gate red (only road-clearance inside it, BUG-274).
- FEAT-342 merge after INFRA-19: put the branch's colour VALUES into src/ui-colors.js, take the deletions in day.js/economy.js; offer-board.js lines moved to requisition.js (agent's moved-lines list is in lanes/i19.handoff.md in the tracker).
- Canvas: 72 screenshots uploaded as assets; boards Now1..Now5 at y 7300+, note `worknote` (W1-W8), title `t8`. Generator inputs: `CarGame/wip/canvas-now/` (images), agent output `CarGame-feat342/wip/feat-342/current/` (+manifest.json). Card `feat342-workshop` replaces the drive card.
- Audit part 2 in (`wip/audit/src-audit-2.md`); its items are in QUAL-37. Cards open from today: `feat342-workshop`, `qual37-road-fallbacks`, `audit2-picks`, `infra19-seed-set`.
- NEXT: read the smoke; then start QUAL-37 (Opus) on the new main; PERF-57 after it on a quiet machine. Check W7 (rank scroller not showing on a started courier job) with the FEAT-342 fix round.

## UPDATE 11-30 15:30: QUAL-37 merged; Roamer workshop round one ruled, round two on the canvas
- main = f437ddc1 (merge `land/qual-37-clean-ups`) + docs; smoke `wip/smoke/smoke-1130b.log` 43 steps green, pad OK. NOT pushed. QUAL-37 stays open for the road fallbacks (card `qual37-road-fallbacks`) and the FEAT-342-dependent items.
- DEC-566 (map picks 11a/12a/13 a+d, double rule gap halved), DEC-567 (workshop round one).
- RUNNING: Sonnet on `land/feat-342-roamer-ui` (CarGame-feat342, :3893 --host): merges main in, then builds the ruled items + map sidebar; shots to `wip/feat-342/round2/`. NOT to build: symbol row shape, fragile bars, diagnostics colours, night.
- Canvas: boards R2Menu / R2Bars / R2Diag / R2Night at x 4700, y 7300+, note `r2note` (P1-P7); generator `scratchpad/r2gen.py` (session scratchpad). Card `feat342-workshop` rewritten for P1-P7.
- Owner asked for criticism of night darkening: my recommendation on the note is no night mode now, drive a real night first.
- QUEUE: PERF-57 bench (quiet machine, after the FEAT-342 agent). Open cards from today: feat342-workshop, qual37-road-fallbacks, audit2-picks, infra19-seed-set.

## UPDATE 11-30 16:10: FEAT-342 round one built
- `land/feat-342-roamer-ui` now contains main (merge cce4b2ab) + DEC-566/567 items + map sidebar; shots `CarGame-feat342/wip/feat-342/round2/`. Affected gates green; vite build not re-run after the last edits; cdp-smoke line 2614 edited blind. Unverified: pad on the new rows, a real late rank scroller.
- Waiting on the owner: P1-P7 (card `feat342-workshop`), paper-route staging wording. No agent running. NEXT: PERF-57 bench can start (machine quiet).

## UPDATE 11-30 17:10: Roamer round two decided and building
- DEC-568 (side column one symbol wide, hold above B, keyboard hold-B + hover list, tow truck, fragile readout A, diagnostics colours A, no night mode). Owner chat: red band stays on real trouble cards; out-of-time job keeps olive band. ONLY open pick: key letter under the symbol vs corner tag (card `feat342-workshop`; building "under").
- Canvas: stale boards Now1..5 and R2Night removed at the owner's word; `NowB.dc.html` = 19 fresh shots of the round-one build (from `CarGame-feat342/wip/feat-342/round2/`, staged in `CarGame/wip/canvas-now2/`). Old screenshot assets left in the artifact's store, unreferenced.
- RUNNING: (1) Sonnet round-two build on `land/feat-342-roamer-ui`, ends with a FULL recapture into `wip/feat-342/current2/` (+manifest): when it reports, upload and replace NowB with the full set, then the owner drives :3893; on his "good" merge to main + cdp-smoke + pad-e2e (expect fixes: B/C keys, selectors). (2) Opus PERF-57 bench, told to hold benches while Chrome jobs run and may hand back early.
- Mock generator for round two: session scratchpad `r2gen.py` (copied by the build agent into the branch's `wip/feat-342/mocks/`).
- 11-30 17:20: key placement picked (under the symbol; ticket log). Card `feat342-workshop` moved to answered. Carry onto the next DRIVE card: the paper route's staging line wording ("…to start" vs "…to start the route"), Job details on C, and the items never verified (pad on the new rows, a real late rank scroller, Big UI).
- 11-30 17:40: PERF-57 measured, ticket merged (docs only). Audio skip-if-unchanged −1.1 % drive / −1.7 % park mainMi (branch `perf/57-audio` @ 72e742fc), card `perf57-audio-skip`. Alloc and HUD suspects: not worth it. Owed if anyone cares: the suspect-2 bench (command in lanes/p57.handoff.md), quiet machine only. Trial worktrees CarGame-perf57-* still exist.
- 11-30 17:45: OWNER: "you can just wait until round 2 is built and give me a clean canvas of only that state". So when the round-two build reports: wipe the canvas to ONLY screenshots of that build (remove the mock boards Hud3/Cards/Trouble/MapSide/R2*/NowB and the old notes; keep one short note; local copies of every board are in scratchpad roamer-ui/project and the branch's wip/feat-342/mocks), then post the drive card.
- 11-30 18:30: round two BUILT (branch @ 38dab40e), canvas now ONLY its screenshots (boards BDrive/BCards/BMap/BCrops; assets staged in `wip/canvas-now3/`; old boards deleted from the artifact, local copies in the session scratchpad + branch `wip/feat-342/mocks/`). Card `feat342-round2-drive` (order 1): on "good" merge to main, then cdp-smoke + pad-e2e on main. Open inside it: a Job details key (C clashes), paper-route wording. No agent running.
- 11-30 19:00: owner drove round two and gave round THREE (DEC-570; note DEC-569 is another lane's sound record). RUNNING: Sonnet build on the branch, full retake into `wip/feat-342/current3/`. When it reports: replace the canvas boards with current3 (same script shape as the BDrive/BCards/BMap/BCrops publish), repost the drive card (old one moved to answered), answer his question about the green border on vehicle diagnostics. Next ids: DEC-571.
- 11-30 19:10: sound session cargame-66 owns the Sounds tab cleanup in tools/dashboard (owner asked it; cleared with me). It minted DEC-569, DEC-571, FEAT-344, FEAT-345. Next ids: DEC-572 · FEAT-346.

## UPDATE 11-30 17:35 PST: seven owed answers taken
- MERGED to main (not pushed): `perf/57-audio` (54379091) and `land/feat-335-clouds` (b77b99fb). Smoke of main running → `wip/smoke/smoke-1130c.log`; if red, fix or revert before anything else lands. Clouds worktree CarGame-clouds (:3891) and the four CarGame-perf57-* worktrees can go once the smoke is green.
- RUNNING (2 agents): round three Roamer (branch feat342) · Sonnet `land/econ-1130` in CarGame-econ: FEAT-343 tip steps (DEC-572, supersedes DEC-004) + audit-2 picks (retired pay comments, rarity colours into the palette).
- QUEUED, start as agents free up, one each: (1) Opus: clouds' flat bottoms (owner: flip the models if vertically symmetrical, else model the bottoms; FEAT-335 stays open for it); (2) Opus: QUAL-37 road fallbacks REPORT FIRST (point gates at the game's values, show which gates move, delete nothing); (3) Sonnet: INFRA-19 seed set parts A and B (C no, D leave); (4) FEAT-340 tire table stands, tune numbers vs fixed physics (owner: keep as ruled); (5) BUG-286.
- Minted FEAT-346 (post alpha engine start/stop sounds). Next ids: DEC-573 · FEAT-347.
- 11-30 20:10 PST: round three built (feat342 @ a049fd5f), canvas republished from `current3` (staged `wip/canvas-now4/`, idx.json maps short names), card `feat342-round3-drive`. MAIN SMOKE after the audio+clouds merges: audio-clock-guard was red (its floor of 20 events/frame assumed repeated writes; fixed in the gate, floor 5); pad-e2e had 5 FAILs under load (two agents were running): rerun alone → `wip/smoke/pad-1130d.log`. If it is still red, bisect audio vs clouds merge and revert the culprit. cdp-smoke itself: check `smoke-1130c.log`.
- 11-30 21:00 PST: MAIN GREEN after the audio + clouds merges: cdp-smoke 43 steps, pad-e2e ALL OK (`wip/smoke/smoke-1130e.log`, `pad-1130e.log`); the earlier reds were two Chrome jobs run at once (never run pad-e2e beside cdp-smoke) plus the audio gate's floor (fixed). Clouds + perf57 worktrees may be removed. `land/econ-1130` (CarGame-econ): tip steps + audit-2 picks built; agent finishing the par.js import fix and the full affected run; then merge + smoke. D band now pays its mid tip to its end (owner told).
- 11-30 21:30 PST: cloud undersides fixed on `land/feat-335-clouds` @ 6d5f2f0b (src/clouds.js only, on top of main); card `feat335-clouds-bottoms`; on "good" merge + cdp-smoke then pad-e2e, ONE AT A TIME. Started Opus: QUAL-37 road fallbacks report (worktree CarGame-roadfb).
- 11-30 22:40 PST: `land/econ-1130` MERGED (28517cef): tip steps (DEC-572) + audit-2 picks. pad-e2e ALL OK; cdp-smoke PASS 43 steps on the rerun (`smoke-1130g.log`). First run failed step campCard ("outside the camping areas at speed the card is not 'no camping here'") with step ceilings stretched ×2.5 by load (a full gate suite was running): a load FLAKE, seen once; if it recurs on a quiet machine mint a bug. Worktree CarGame-econ can go. Started Opus on BUG-286 (worktree CarGame-bug286). INFRA-19 seed set waits for the road-fallbacks agent (same gate files).
- 11-30 23:30 PST: BUG-286 built on `fix/bug-286-clear-landing` @ 7e9f9fe1 (CarGame-bug286): moves the SEAT, keeps the props (differs from the owner's "clear the spawn area": card `bug286-landing-drive` asks). Its heavy gates log: session scratchpad `heavy.log` (last line `DONE rc=`); check before landing. Minted BUG-287 (signs in parking strips). Next ids: BUG-288.
- 12-01 00:10 PST: QUAL-37 road fallbacks REPORT done: branch `qual/37-road-fallbacks` (CarGame-roadfb, 524e172e): `test/lib/road-headless.mjs` TEST_PARAMS = snapshotRoadParams(RANGER_PARAMS); 205/206 both sides, no gate flipped, coverage per run dropped ~2-7x; unexplained fixed 12.000 m worst radius. Card `qual37-road-fallbacks-next`. INFRA-19 seed set (A, B) still queued behind it (same gate files); do it after the owner's pick, on top of that branch if he keeps it. No agents running.

### 12-01 02:00 PST: QUIET HOLD (owner playing on main); tonight's queue
- **Owner's order: keep the machine quiet until he reports and "opens the floodgates".** No gates, builds, benches, headless Chrome or agents until then. Read-only intake of the tracker is fine.
- Lesson: an agent's screenshot captures ran a second copy of the game while the owner played and heated the Mac. Ask before any Chrome capture when he may be playing.
- **Queue for after the release, in order:**
  1. FEAT-342 round four (DEC-573), branch `land/feat-342-roamer-ui`, built but NOT verified: run the 13 affected gates + `vite build`; find why both shop shots in `wip/canvas-now6/` carry a "GIVE UP" dialog (capture slip, or the new B-back opening it); reshoot; canvas; new owed card with the three questions (camp card position, Esc closing Job details, map button on paper-route offers).
     Also in item 1 (DEC-574): on the side menu's abandon confirm, a tap of B backs out and never confirms; the confirm control is shown as a glyph on the abandon button itself.
  2. **Power bench, owner's task for tonight:** `node test/playtest-bench.mjs --b=<checkout at the commit before b77b99fb> --reps=2 --fake-audio --record`, quiet machine. Question: what do the clouds (FEAT-335, never benched) cost in GPU active cycles. Last record 11-21 (a7a241e8): drive main 188 ms/s, CPU 0.83 W, GPU 2.7 W.
  3. Vehicle diagnostics: two styles for the owner to pick (DEC-573), after item 1.
  4. Owner's tracker answers, loaded during the hold.
  6. Lane C: FEAT-344 (sample player + recorded takes), then FEAT-345 (round-two code), one Sonnet agent each, fresh worktree off main.
  5. FEAT-347: scenario from the auto shop south to the owner's capture (seed 3536081374); Opus agent, headless route extraction.
- **Owner observation 12-01, NO call yet ("wait for more data"):** "Feels like I can get through maintenance by day three and start looking at upgrades. Maybe we should raise the number of good deeds again." Run log `wip/run-logs/autos-run-3536081374-2026-12-01T09-30-42-125Z.jsonl`: 3 jobs and 3 of 6 deeds by day 2 15:15; income $61.64 over two days; day-2 maintenance $55.96 (4 standard tires, oil, front springs + dampers to 80 %); left worn: rear dampers 32 %, rear springs 45 %, air filter 34 %. One run is not a calibration signal. Collect more logs before any card.
- BUG-288 minted from the same log (service cart logs fits twice).

### 12-01 02:40 PST: OWNER'S WORD TO LAND FIVE BRANCHES TONIGHT
- Owner, chat: "lets merge the ui, the blasting run the teleport guard, the clouds and the road fallbacks to main tonight ... The only way I'm going to get used to the new UI is with a lot of testing so it might as well just be on main". That is his word for `land/feat-342-roamer-ui`, `proto/feat-326-boss`, `fix/bug-286-clear-landing`, `land/feat-335-clouds`, `qual/37-road-fallbacks`.
- Integration branch `land/night-1201`, worktree `/Users/ledogen/CodeShit/CarGame-night`. Four merged (two doc conflicts and one comment conflict resolved by the orchestrator). The boss merge has 10 code conflict hunks (corridor-router, main, poi, road, cdp-smoke, gates.mjs): an Opus agent is resolving by reading only.
- The owner plays a STATIC build: `wip/play-build`, served by Python on :8002, built 2026-11-29 14:35 UTC. Merging into main does not disturb it. After the landing, rebuild it (find how it was made: `vite build` output copied there) so he actually plays the new main.
- Still under the quiet hold: full gates on `land/night-1201`, round-four checks (GIVE UP dialog, DEC-574), then merge into main, cdp-smoke then pad-e2e (never together), rebuild the play build. Then the power bench.

### 12-01 02:35 PST: HOLD LIFTED ("lift all holds intake and crush it out")
- Intake done: five owed answers recorded (DEC-575 orbit re-centre sliders + numbered winning trucks; DEC-576 BUG-274 narrow fix, perf check first; DEC-577 the landing). Cards moved to answered/. Inbox: BUG-289 (six lunches), INFRA-20 (tracker expand arrow + favourites, favourite BUG-278), all three notes replied.
- `land/night-1201` @ 301f803e holds all five branches + DEC-574 (B cancels the abandon confirm; A / second J / Enter confirms, glyph on the button). World fingerprint vs main: ALL IDENTICAL (`wip/night/fp-night.log`). The GIVE UP dialog in the round-four shop shots was the capture script's own Escape, not the B code (by reading).
- RUNNING: full gates on night (`wip/night/gates-night.log`); agents: INFRA-20 (worktree CarGame-infra20), BUG-289 (worktree CarGame-bug289, off night).
- THEN: merge night into main → cdp-smoke → pad-e2e (serial) → rebuild `wip/play-build` → power bench (quiet machine, nothing else running) → agents: FEAT-342 reshoot + canvas + diagnostics two styles + boss camp buttons Roamer style; DEC-575 camera sliders (own card); BUG-274 narrow perf check then land; QUAL-37 coverage + 12 m floor + delete fallbacks, then INFRA-19 seed set; FEAT-347 scenario; lane C FEAT-344 → FEAT-345; BUG-288; BUG-287.

### 12-01 02:50 PST: MAIN HOLDS THE NIGHT TRAIN (not pushed); bench running
- main @ 18c4fb5a: merge c0d1e973 (night-1201: FEAT-342 UI rounds 2-4 + DEC-574, FEAT-326 boss, BUG-286, FEAT-335 undersides, QUAL-37 road gates on game values, BUG-289) + INFRA-20 tracker (7adaed26, live tracker restarted) + 18c4fb5a (hold hint selector; smoke lunch check).
- Gates on night: 208/209, the one red = road-clearance (known). Fingerprint vs old main: ALL IDENTICAL. pad-e2e ALL OK (`wip/smoke/pad-1201b.log`).
- **cdp-smoke RED on main, one step:** `uiscale`: "Big offer 1280x720: leaves the screen: mission-panel 206,-26,1074,684" (the Roamer offer card is 710 px tall at Big UI on a 720 px screen). Everything before it passes (`wip/smoke/smoke-1201b.log`). Fix next (UI agent), then rerun cdp-smoke, then rebuild `wip/play-build`.
- RUNNING: power bench A = main, B = 54379091 (before clouds; worktree CarGame-perf57-base), C = 0d60ffdd (main before tonight; worktree CarGame-bench-c), `--seeds=1 --reps=2 --fake-audio`, out `wip/night/bench-abc`, log `wip/night/bench-abc.log`. About 45 min. NOTHING heavy may run until it ends.
- Branch waiting: `land/dec-575-orbit-sliders` (worktree CarGame-dec575, off night; gates NOT run). Card `feat337-orbit-sliders` posted.
- Owner answers 12-01: tracker layout good; round four all good (camp card stays bottom centre, Esc closes Job details, map button on paper-route offers stays); BUG-288 is log-only.
- AFTER THE BENCH: UI agent (Big offer card fix, reshoot round four, canvas, two diagnostics styles, boss camp buttons in Roamer style, shop text hint for mismatched suspension is NOT asked for); dec-575 gates + land; BUG-274 narrow perf check; QUAL-37 coverage/12 m floor/delete fallbacks then INFRA-19; FEAT-347; lane C FEAT-344 → 345; BUG-288; BUG-287; remove merged worktrees.

### 12-01 03:30 PST: POWER BENCH DONE (6 of 6 sessions valid, thermal level 0 throughout)
- `wip/night/bench-abc.log`. Seed 1768572700 only, 2 reps each, Normal, 2045 × 1200 px. A = main 18c4fb5a, B = 54379091 (before clouds), C = 0d60ffdd (before tonight).
- Drive: main thread 1788 / 1728 / 1731 Minstr/s (A/B/C) → tonight's landing +3.3 %, clouds ~0. GPU 784 / 761 / 790 Mcyc/s → clouds +29 (+3.8 %), tonight within noise. 60 fps, p99 19 ms in all.
- Park: GPU 709 / 678 / 705 → clouds +27 (+4 %). Map: GPU 310 / 287 / 304.
- Verdict: nothing landed since 11-29 costs more than ~4 %. The owner's heat on 12-01 was a second game instance (an agent's screenshot captures) plus background load, not main. NOT recorded to history.jsonl (one seed; history rows are three seeds).
- Running: UI agent (worktree CarGame-ui5, branch land/feat-342-r5: Big offer card fix, boss buttons Roamer, reshoot to wip/canvas-now7); dec-575 affected gates (`wip/night/gates-dec575.log`).

### 12-01 06:30 PST: main green end to end, play build rebuilt
- Main head bb147801 (NOT pushed; "dont push" stands). Full suite 208/209 (known red road-clearance, seed 6 pair), cdp-smoke 43 steps green, pad-e2e ALL OK (`wip/night/gates-1201b.log`, `wip/smoke/smoke-1201m.log`, `pad-1201e.log`).
- Landed since the 03:30 entry: ui5 (Big offer card, boss prep colours), DEC-575 orbit sliders + numbered winning trucks, BUG-274 narrow fix (+3 % network build, worst window +7 %), QUAL-37 part 2 (gate coverage on seeds 6/777/42, 29 road fallbacks deleted, fingerprint identical), FEAT-344 recorded takes (`src/sample-audio.js`, `assets/audio/`), plus eight stale cdp-smoke expectations rewritten for Roamer (DEC-570/573/574).
- Play build: `npm run build && rsync -a --delete dist/ wip/play-build/` from the main checkout; served on :8002. Rebuilt at bb147801.
- Lesson: read a branch's FINISHED gate log before merging (FEAT-344's had audio-clock-guard red: a leftover `ensureStarter()` call; fixed bb147801). A lone `SMOKE_STEPS=boot,story,papers` fails on any commit (pad state from earlier steps): not a signal.
- Owed, new: `feat347-scenario-pick` (branch land/feat-347-scenario, data only, lands on his word), `bug290-router-ignores-min-radius` (router hard-codes rMin 12; setting says 15).
- Next: diagnostics two styles (DEC-573) → canvas + card; FEAT-345; INFRA-19 seed set; BUG-288; BUG-287; FEAT-340; lower canvas boards reshoot; worktree clean-up.
- 12-01 07:20 PST: FEAT-345 (sound round two) merged 0e5e4b38; cdp-smoke + pad-e2e green; play build rebuilt. Owed new: `feat342-diagnostics-style` (branch land/feat-342-diag, canvas board BDiag). Lane C next: offline renders for the FEAT-120 cards, reverse whine after the owner's ear; job-site bed uses nearest POI of any type (wrong when another POI is closer).
- 12-01 08:40 PST: BUG-288 (run log once at checkout) and BUG-287 (signs out of parking spots; landing-clear lost its report-seed raw check) merged, main e247d910 + docs; smoke + pad green; play build rebuilt. Next: INFRA-19 seed set, FEAT-340 tire tables, lower canvas boards reshoot, worktree clean-up; owed picks open: diagnostics style, FEAT-347 scenario, BUG-290.
- 12-01 09:30 PST: INFRA-19 A+B merged (test-only): story-region-gates runner on pinned STORY_SEEDS, three more gates folded into road-battery; suite is now 204 gates, expected verdict 203/204 (road-battery-gates red = road-clearance seed 6 pair), wall 875 s.
- 12-01 11:00 PST: FEAT-340 tire strength by family (DEC-531) merged e2930851; 55 affected gates, smoke, pad green; play build rebuilt. Ticket stays open for the owed card `feat340-hd-tire-strength` (load-range E factors; rim pinch on a rock = rock impact) and the owner drive.

- **12-01 ~10:15 PST, worktree clean-up.** Removed 46 merged, clean worktrees (branches kept). Left alone: the four lane worktrees and `CarGame-perf`; five with a dev server running (`feat342`, `feat338`, `clouds`, `bug258b`, `rockcost` + its nested `wip/base`); `CarGame-arc` (serves a play build); the two awaiting owner picks (`feat347`, `diag`); and unmerged or dirty leftovers nobody has ruled on (`run-shape` 17 untracked scratch files, `audio-trial`, `bug64`, `bug67`, `bug258`, `bug274`, `bug281`, `perf53-noaa`, `perf57-2`, `f180-preview`, `land-feat180-dusk`, `land-feat180-next`). Do not remove those without the owner.

- **12-01 ~12:30 PST.** On main: BUG-291 (expedition camp reachable with a job held, DEC-051; new smoke step `campJob`, smoke is now 44 steps) and the FEAT-345 bed fix (`PoiSystem.nearest(x, z, r, type)`; new gate `poi-nearest-type`). Stream poll measured: not the hitch. Smoke + pad green on main. QUAL-38 minted (main.js split plan, 8 steps); step 1 on `qual/38-step-1-tri-contact`. FEAT-345 ticket re-ticked against code: rank-missed sound is NOT built (silent), reverse whine prototype only. `story-poi` stays on seed 6 on purpose. New owed cards: `bug291-boss-run-with-a-job`, `qual38-split-depth`. Owner 12-01: not playing, Chrome captures allowed for now. Next ids: FEAT-348, BUG-292, QUAL-39, DEC-578.

- **12-01 ~14:30 PST.** On main (de7c1509): QUAL-38 steps 1 and 2 (`_triContacts` into `world-contacts.js`, card builders into new `src/job-card.js`; `_payRows` and `_runEndWhy` stayed in main.js; gates `tri-contact`, `job-card`) and the rank-missed take (plays in `_updateRankTimer` when the band gets worse; by ear only). Landing proof: smoke 44 steps + pad-e2e on the stack tip, whose src equals main; affected gates on main 27/27. Design canvas version 1796153954-0e2b: the four lower boards reshot on main (`wip/canvas-now8/`, map in scratchpad `reshoot-map.json`), four REAL tags corrected to FORCED. Next: QUAL-38 step 3 (dialogue DOM), step 4 (freeze guard). Suite is now 209 gates.

- **12-01 ~13:45 PST.** QUAL-38 steps 1 to 7 are all on main (main.js 12,575 → 11,771; new files `job-card.js`, `dialogue-view.js`, `gen-hold.js`, `run-hud.js`, `scenario-view.js`; gates `tri-contact`, `job-card`, `gen-hold`). Split STOPPED pending card `qual38-split-depth`. In flight: `qual/37-fallbacks-3` (physics/audio fallbacks, worktree CarGame-q37c), `infra/21-smoke-failure-snapshot` (CarGame-infra21), `land/feat-348-ratified-item-rows` (CarGame-feat348, from FEAT-121 buildable rows). Lesson: never put the pattern you pgrep for in your own waiting command (`pgrep -f run-all` matched itself, a smoke never started); use the bracket form `[r]un-all`. A lid close mid-smoke gives a CDP timeout at the next step: re-run before believing it.

- **12-01 ~15:10 PST.** On main: INFRA-21 (a failed smoke step leaves `wip/smoke/fail-<step>-<time>/` with a PNG and state.json; `SMOKE_FORCE_FAIL=<step>` tests it), FEAT-348 (gate pins only; its rows already shipped), the FEAT-121 backlog table re-checked against code, and QUAL-37 part 3 (47 disagreeing physics/audio fallbacks deleted; probe over 72 gates found 0 reads; 6 tire.js ones kept on purpose; tools `test/fallback-scan.mjs`, `test/fallback-probe.mjs`). Each smoked on its branch tip (44 steps + pad) before merging. In flight: `land/feat-189-last-three-mods` (worktree CarGame-feat189, stacked on the fallbacks branch): open headers, race exhaust, race ECU from the 11-08 table under DEC-515. LOST 12-01: `git worktree remove` deleted the git-ignored `wip/` of 46 merged worktrees (memory: feedback_worktree_remove_deletes_wip); copy wip out before removing any more. Small drifts not fixed: tent missing from the general-store shelf (`data/shop-stock.js` has only its price), FEAT-230 still open though its items ship.

- **12-01 ~16:00 PST.** On main (324d783e): FEAT-189 last three power mods (headers, race exhaust, race ECU; all ten exist; smoke 44 steps + pad on the branch tip, 70/70 affected gates on main). New owed cards: `feat189-redline-heat-noise`, `feat121-tent-shelf` (16 open). A lane agent reported the permission system DENIED `git merge main` into its branch; not done for it. Dirt grip multipliers wait on FEAT-38 dirt roads, which is beta (DEC-041): not alpha work.

- **12-01 ~19:15 PST.** BUG-202 Ultra/High GPU A/B measured (e540791e; output in wip/bug-202-ab/): fix costs +2.6 % GPU cycles driving on Ultra, 60 fps both, High in noise. Card `bug202-far-ground-gpu` (keep and close, or atlas). Card `feat120-straps` answered "done" and filed (takes already ship). 16 cards open. CLAUDE.md bench floor corrected to 2.5 km (the bench changed 11-12). Mac was on battery, 28 % at 19:10.

- **12-01 ~19:40 PST.** All 25 open bug tickets reconciled against main (b995282a): NO built-but-unlanded fix exists; 13 wait only on an owner drive (card `bug-drives-1201`); BUG-258 closed. Truly open: 219 (owner), 267 (owner), 290 (card), 169 (Windows), 285 (not reproduced; its wip/bug-285 logs were lost in the 12-01 worktree clean-up), 92, and three headless-buildable: 243 (service pad step census), 277 (bank-reversal census), 261 (carve handover steps, unblocked now BUG-258 is in). 17 cards open.

- **12-01 ~19:25 PST.** Mains power back (owner). Cards `bug219-map-tabs-with-offer`, `bug267-paper-round-cap` posted; BUG-92 added to `bug-drives-1201` (19 cards open). Lane running: BUG-243 on `land/bug-243-service-pad` (worktree CarGame-bug243). Next, one at a time: BUG-277, BUG-261.

- **12-01 ~20:10 PST.** Measurement lanes, no src change, both merged: BUG-243 (card `bug243-auto-shop-bay-entry`, script test/bug243-bay-entry.mjs) and BUG-277 (card `bug277-bank-slew-rounding`, script test/bank-reversal-census.mjs: the bump is the slew clamp's slope jump, recommended cure a 16 m rounding in `_computeCamberArrays`). BUG-292 minted (off-centre deck steps at centre-line vertices). 21 cards open. Next lane: BUG-261. Next ids: BUG-293.

- **12-01 ~20:45 PST.** BUG-261 re-measured on main (merged, no src change; script test/bug261-step-census.mjs; logs in CarGame-bug261/wip/bug-261/): 78 steps/world, 43 are the designed portal mound face, 11 bore funnel, 17 hairpin centre, 0 leg-to-junction handovers. Next: prototype funnel fixes N1 and N2 on the branch behind parameters and shoot before/after pictures of the five sites for an owner card (not landed without his pick).

- **12-01 ~22:40 PST.** Owner in chat on the B menu: DEC-578 (inventory + eating while driving; FEAT-350 building on `land/feat-350-inventory-moving`, worktree CarGame-feat350), DEC-579 (two-direction list, Close in the middle), DEC-581 (cursor stops on greyed rows), DEC-582 (third layout "do not be late", shoulder shifts; there is no DEC-580). Queue, serial, same files: FEAT-350 → FEAT-351 → FEAT-352. FEAT-349 = the study + card `feat349-b-menu-scheme` (largely overtaken by these rulings: reword after the builds). BUG-293 tow overlap still open. Reverse whine landed (a89fa8a0), play build rebuilt. BUG-261 prototypes + pictures agent still running. Next ids: FEAT-353, BUG-294, DEC-583.

## State at 2026-12-02 01:05 (owner asleep; hourly ticks until about 16:40; nothing pushed)

Records since the last section: DEC-583..601 (orbit camera, whine in the automatic, assists round two, diagnostics, map at a giver,
Camp and Tow rows always present, and the 12-02 card answers). Tool on main: `tools/save-from-log.mjs`.

Finished branches waiting for ONE clean cdp-smoke + pad-e2e each (the detached chain `wip/smoke/night-chain.sh` writes a line per
result to `wip/smoke/night-1202.txt`; land in this order, merge --no-ff, verify the src diff is empty, rebuild the play build and
copy `wip/save-restore/restore-save.html` back into `wip/play-build/`):
- `land/feat-345-whine-auto` (CarGame-whine2) · `land/feat-350-inventory-moving` (CarGame-feat350) ·
  `land/feat-353-orbit-camera` (CarGame-feat353, owner said land it, defaults 1 s / 90 deg/s, served :3894) ·
  `land/feat-338-steering-assist` (CarGame-feat338, owner approved both, served :3892) ·
  `land/bug-219-map-offers-no-lists` (CarGame-bug219) · `land/answers-1202` (CarGame-answers1202: BUG-267, BUG-290 docs,
  tent shelf, HD tire, FEAT-347 route; two cards open on it).
- `land/bug-277-bank-rounding` (CarGame-bug277c, tip 120ed8b1): its 153 gates run as two halves, logs in the scratchpad `b277/`;
  read both final RUN-ALL lines, then smoke, then land. Owner drive: an S-bend in the outer lane.
- `land/bug-261-carve-handover` (prototype N1/N2 behind params, default off): waits for card `bug261-bore-funnel-fix`.

Agents running: FEAT-351 two-direction list + placement proposal (step-1 branch `land/feat-351-step1` can land alone; DEC-588 in it) ·
FEAT-342 final Style B (`land/feat-342-diag`) · FEAT-189 power mods round two (`land/feat-189-power-mods-2`) ·
BUG-295/296 menus (`land/menus-1202`).
Next for free lanes: BUG-243 option C (Opus; start once BUG-277 is landed, same terrain code) · FEAT-352 third pad layout (after
FEAT-351 lands, same files) · BUG-294 sound levels · QUAL-39 American spellings (after the UI branches land) · INFRA-22 job census ·
BUG-261 option H hairpin centres (after the funnel card).

Lessons tonight: smokes fail at random steps when the load average is above about 6 (five failures, five different steps): never
judge a branch from a loaded run. Background shell tasks of this session were killed once with exit 144: long jobs run detached
(nohup). An agent's port can be taken: check what a port SERVES, not only that it answers. A lane agent must not write decision
records (duplicate ids); the scribe does.

## State at 2026-12-02 05:05 (owner asleep; nothing pushed)

On main tonight: BUG-219 map at a giver · reverse whine in the automatic · FEAT-350 inventory while driving · FEAT-353 orbit camera
(1 s / 90 deg/s) · BUG-295/296 menus · answers-1202 (tent, HD tire, BUG-267 test, BUG-290 docs, FEAT-347 route) · BUG-294 start/stop
levels · tools: save-from-log, job-census, chrome-slot fairness fix. Combined check of main PASSED at b7132109 (gates, smoke 45 steps,
pad); a second combined check for the three later merges is running (`wip/smoke/main-check.sh`, result in `wip/smoke/night-1202.txt`).
REBUILD THE PLAY BUILD only after it passes (and copy `wip/save-restore/restore-save.html` back).

Waiting: `land/feat-338-steering-assist` conflicts with main; its agent is merging main in, then it needs a fresh smoke ·
`land/feat-351-step1` (CarGame-feat351-before) smoke passed, pad running: land when green · `land/bug-277-bank-rounding`
(CarGame-bug277c, tip 497397ee) smoke still queued · `land/feat-342-diag` final Style B agent still running ·
`land/feat-189-power-mods-2` built, waits on four cards · `land/feat-351-side-menu` step 2 waits on card feat351-menu-above-job-card ·
`land/bug-261-carve-handover` waits on card bug261-bore-funnel-fix.
Next for free lanes: BUG-243 option C (after BUG-277 lands) · FEAT-352 third pad layout (after FEAT-351 step 1 lands) · QUAL-39 spellings
(after the UI branches land) · FEAT-354 waits on its card.

Why the Chrome queue starved: `tools/chrome-slot.sh` polls every 5 s and a chain's next job re-took the slot at once. Fixed on main
(9ac929a4: a newcomer sleeps 6 s first). Existing worktrees still carry the old script. A command that killed my own queued checks was
denied by the permission system: do not retry it.

## State at 2026-12-02 08:35 (owner asleep; nothing pushed)

Landed since 05:05: FEAT-338 assists · BUG-277 bank rounding · FEAT-351 step 1 · FEAT-342 diagnostics Style B · FEAT-352 third pad
layout · BUG-292 census branch (test only; BUG-292 CLOSED as a measurement fault, the census sampled chords, not the real centre
line). Main combined check PASSED at 83ce8063 (gates 19 green, smoke 46 steps on the second try, pad ALL OK). Play build = 83ce8063.
Waiting on cards: `land/bug-243-bay-entry` (CarGame-bug243c, 81b836d5, smoke + pad passed; card bug243-pad-earthwork-limit) ·
`land/bug-297-toasts-over-windows` (435e0be5, not smoked; card bug297-toasts-behind-windows) · FEAT-189, FEAT-351 step 2, BUG-261 as
before. New cards: feat352-layout-buttons, feat352-rb-while-aiming, road-grade-breaks-look-or-leave.
Running: BUG-298 (15 cm deck drop near a junction apron). Held: QUAL-39 spellings (collides with the card-held UI branches).
Next free ids: DEC-602, FEAT-355, BUG-299, INFRA-23, QUAL-40.

## State at 2026-12-02 11:25 (owner asleep; nothing pushed)

Landed since 08:35: BUG-298 census fix (test only, CLOSED as a census artifact) · QUAL-39 player-visible + debug panel spellings ·
BUG-293 tow card beside its row. Main combined check PASSED at f77b277e (smoke 47 steps, pad ALL OK); play build = f77b277e.
Scribe brought the night's tickets up to date; closed BUG-295, FEAT-338, FEAT-353.
Running: BUG-274 seed-6 clearance pair (Opus, CarGame-bug274b, param default off, owner picks if worlds change) · BUG-92 ABS rumble +
BUG-267 remainder (Sonnet, CarGame-bug92).
New cards: qual39-handbrake-gearbox-words, qual39-how-far. Still card-held: BUG-243, BUG-297, FEAT-189, FEAT-351 step 2, BUG-261.
Next candidates (scribe's list): FEAT-91 splitting yard (check against the arc trial FEAT-325 first), FEAT-281 last box, FEAT-336
pad-e2e check, FEAT-304 (needs an owner number). FEAT-337 can close (FEAT-353 landed).
Lesson: a worktree an agent makes without the node_modules symlink fails gates in bulk within a minute; say the symlink in every brief.

## State at 2026-12-02 14:05 (owner asleep; nothing pushed)

Landed since 11:25 (all test-only, play build still f77b277e): abs-rumble gate (BUG-92 chain proven, real pad unverified) · pad checks
for the diagnostics cursor and swap picker (FEAT-336) · FEAT-281 last measurement.
Built, default off, card-held: `land/bug-274-seed6-pair` (CarGame-bug274b, 42373635; `refitRadiusFloorM`; card
bug274-allow-tighter-reroute; loosens a bar DEC-576 names, so a new record on his answer).
New cards: bug274-allow-tighter-reroute, feat336-dpad-down-from-drawing. 26 cards open.
No lane running: every remaining candidate needs the owner first (FEAT-91 vs the arc trial, FEAT-304 number, T-node clearance pairs
touch junction promotion). On his answers, land in this order: BUG-243, BUG-297 (then prove toasts vs the story dock), BUG-274,
FEAT-351 step 2 (hand-merge with BUG-293's two rules in index.html), FEAT-189, BUG-261.

## State at 2026-12-02 16:40 (last tick of the overnight timer; nothing pushed)

No change since 14:05: no card answers, no new notes, no lane running, main and the play build (f77b277e game code) unchanged.
The hourly cron dc2902ff has fired its last slot; the orchestrator now acts only when the owner speaks or pings.
Owner asked 15:10 for a reusable brief of the lane tracker: `wip/lane-tracker-design.md`, published privately as an artifact.

## State at 2026-12-03 02:00 (owner asleep; hourly cron b02c1402 until ~13:00; nothing pushed)

Owner answered 20 cards at 00:27 (DEC-602..620, scribe commit 8a5aa007; cards moved to answered/).
Landed: BUG-243 bay entry, BUG-274 re-route floor on at 15 m. MAIN IS FULLY GREEN for the first time at 8a5aa007
(RUN-ALL all 154 gates green, smoke 47 steps, pad ALL OK). Play build = 8a5aa007. Memory note project_known_red_gates is now stale.
Checked and waiting on an owner look: `land/asset-95-wooden-barrel` (dac28ac4, smoke + pad passed; card asset95-wooden-barrel-look;
Vite :3896) · `land/feat-351-side-menu` (aac6f2c6, card feat351-job-card-left-edge-look, Vite :3911, full smoke owed on approval).
In the Chrome queue: `land/feat-352-throw-a` (b6c0cc35): land on a clean pass (DEC-616); card feat352-throw-a-which-layouts asks
the scope, then record which older RB-throw records it amends (DEC-431, 465, 496, 499) for that layout.
Running: BUG-297 proof (CarGame-bug297; a previous agent's `rm -rf` was DENIED: delete nothing there, new files go to
wip/bug-297/queued-2/) · FEAT-336 three navigation prototypes (Opus, CarGame-feat336b, `?diagnav=1|2|3`) · FEAT-189 finish (Opus,
CarGame-feat189b, DEC-608..611) · BUG-261 N1 as the built path, N2 deleted (Opus, CarGame-bug261, DEC-603/604).
Queued last: QUAL-39 comment sweep (DEC-619), after every open branch lands.

## State at 2026-12-03 05:00 (owner asleep; cron b02c1402 until ~13:00; nothing pushed)

Main checked green at 07bfb325 (throw with A); play build = 07bfb325. Merged after it, combined check RUNNING
(`wip/smoke/main-check.sh 07bfb325`, result in wip/smoke/night-1202.txt): FEAT-189 power mods · BUG-261 bore funnel N1 ·
BUG-297 queued toasts. REBUILD THE PLAY BUILD when it passes. Watch pad-e2e's two "DBL manual, assist OFF" shift checks: they
failed once then passed on the bug297 branch (suspected timing flake; if they fail on main twice it is real).
Owner looks open, each with a server on the tailnet address (NOT localhost; an agent's default Vite binds [::1] only, so always
start look servers with `--host 100.111.133.99` and verify with curl): barrel :3912 · side menu :3913 · diagnostics nav :3914
(`?diagnav=1|2|3`, card feat336-navigation-pick).
Next: QUAL-39 comment sweep (DEC-619) once the combined check is green and no branch is open except the three owner looks
(tell the sweep to skip src/damage-screen.js, index.html's HUD column and data/prop-models.js, or do those files after they land).
To ticket: BUG-261 follow-up, a 7.7 m step on a portal line where the approach rides on fill (seed 170475908 at -920,-1954).

## State at 2026-12-03 08:00 (owner asleep; cron b02c1402 until ~13:00; nothing pushed)

Main checked green at 9fc88e19 (FEAT-189, BUG-261, BUG-297 together: 174 gates, smoke 48 steps, pad ALL OK); play build = 9fc88e19.
Merged after it: QUAL-39 comment sweep (4c1bd7aa; built bundle byte-identical before/after, so no rebuild needed). Left of QUAL-39:
`node tools/spelling-sweep.mjs --apply --no-skip` for the seven skipped files once the three look branches land, and index.html by hand.
Running: BUG-299 portal step on fill (Opus, CarGame-bug299; diagnose, fix only if small).
Owner looks open (servers on 100.111.133.99): barrel :3912 (branch fully checked, land on OK) · side menu :3913 (full smoke owed on
OK) · diagnostics nav :3914 (pick 1/2/3, then build the pick for real and delete the `?diagnav` switch) · card
feat352-throw-a-which-layouts (then record which RB-throw records DEC-616 amends).

## State at 2026-12-03 10:00 (cron b02c1402 until ~13:00; nothing pushed)

BUG-299 merged (47aef38c); main's combined check running (gates 102 green at 09:45, smoke + pad pending in
wip/smoke/night-1202.txt). REBUILD THE PLAY BUILD when it shows MAIN CHECK DONE with both green (play build is still 9fc88e19).
Then close BUG-299 (move to completed/). No lane is building: nothing ratified is left that does not need the owner.
Not ticketed yet: small teeth along the crest of a portal mound (seen in wip/bug-299/ pictures, seed 170475908; present before the fix).

## State at 2026-12-03 13:00 (the hourly cron has run out; nothing pushed)

Main green at 8bf90d93 + docs (BUG-299 closed); play build = 8bf90d93. No lane running, no branch in checking.
Everything left waits on the owner: cards feat336-navigation-pick (:3914), asset95-wooden-barrel-look (:3912),
feat351-job-card-left-edge-look (:3913), feat352-throw-a-which-layouts, plus six listens/drives/text cards.
After the three look branches land: `node tools/spelling-sweep.mjs --apply --no-skip`, and index.html by hand (QUAL-39).

## State at 11:45 on 2026-12-04 (orchestrator)

Process: DEC-630 is in force (see "THE ORCHESTRATOR OWNS CHROME" above). Hourly watcher = CronCreate at :17, session-only: re-create it.
Do not overlap two full smokes (load flakes at 10:41); picture jobs may share the second slot.

Main = 0ae0661d, checked green (smoke 48 steps, pad ALL OK); 8002 play build rebuilt there; nothing pushed. 8003 spare = 9ba40bac, owner's, rebuild only on request.
Landed 12-04: FEAT-336 Systems tabs · BUG-302/303 shop sounds + synth break · BUG-304/305 FEAT-360 audio · FEAT-361 tip bar (DEC-626, DEC-628) ·
FEAT-362 hunger preview · BUG-303 heartbeat (DEC-627) · FEAT-355 UI percent slider (DEC-622) · BUG-300 skip hover · FEAT-364 cluster lights key off.
Tickets of the landed work are still in pending/: close them (owner look owed on most).

Open branches:
- `land/feat-359-map-mission-card` (CarGame-feat359, look :3920): pictures good; smoke chain running; land when green. Card `feat359-haul-card-cost-per-bundle-or-load`; also ask "17-14" vs "18-14" and the "generous" line.
- `land/feat-363-lap-circuit` (CarGame-feat363, drive :3924): green; HOLD for the owner's drive and name (card `feat363-little-loop-drive-and-name`; id is permanent).
- `land/feat-358-shop-lock-12h` (CarGame-feat358, tip f2bde6c3): green incl. a save-replay fix; HOLD for card `feat358-old-saves-under-new-shop-rows`; measure the owner's day-2 save under the new rows and add the number to the card.
- `land/bug-294-starter-timing` (CarGame-bug294b, listen :3928): gates green; HOLD for card `bug294-starter-too-quiet-pick`.
- `land/feat-356-top-right-block` (CarGame-feat356b, look :3926): DEC-629 real build, agent running (briefed before DEC-630, runs its own Chrome).
- Held, not to land, not to delete until FEAT-356 is on main: `land/feat-351-side-menu`.
Open owner questions not on a card: gear readout lit with key off (FEAT-364) · "on the clock" wording on Impatient offers · heartbeat on the tip bar too or hurried jobs only · menu hint overlaps the paper route blurb (unticketed).
Next ids: DEC-631, FEAT-365, BUG-306.

## State at 15:45 on 2026-12-04 (orchestrator)

Main = 95dd3d82, checked green (56 gates, smoke 48 steps, pad ALL OK); 8002 play build rebuilt there; the owner's day-2 save loads on it with no errors. Nothing pushed.
Landed since 11:45: FEAT-359 map mission card (DEC-632 per bundle) · FEAT-356 top-right status block (DEC-629) · FEAT-358 shop offers + save board-clock fix (DEC-625, DEC-631).
Open, both waiting on the owner:
- `land/bug-294-starter-timing` (CarGame-bug294b, tip 14138e6c, listen :3928): DEC-633 retrim built, gates green; card `bug294-starter-retrim-listen`. On landing: smoke chain first; delete the now unused head sample in `assets/audio/engine/` unless he wants it kept.
- `land/feat-363-lap-circuit` (CarGame-feat363, drive :3924): green; card `feat363-little-loop-drive-and-name` (id permanent).
Leftovers: retire `land/feat-351-side-menu` and the FEAT-356 prototype branch (ask before deleting) · close the tickets of today's landed work · FEAT-356 4K-at-60 % picture never taken (the shot script drops the CDP socket on a full 3840x2160 screenshot; crop it) · mission card "17-14" vs the owner's "18-14" and the "generous" line unanswered · menu hint overlaps the paper route blurb (unticketed) · QUAL-39 leftover sweep (`node tools/spelling-sweep.mjs --apply --no-skip`, index.html by hand) now unblocked since the look branches landed.
Next ids: DEC-634, FEAT-365, BUG-306.

## State at 19:45 on 2026-12-04 (orchestrator)

Main = 34097418 plus docs, checked green; 8002 play build rebuilt there. Nothing pushed. Landed since 15:45: QUAL-39 leftover sweep · BUG-306 menu hint.
BRANDING (owner, chat 12-04): DEC-634 one shared UI kit, a reskin per game · DEC-635 the menu goes paper, Autos branding dropped (working title "The Roamer") · DEC-636 alpha release steps (Steam page, official URL, marketing; in MILESTONES release cuts) · DEC-637 everything is paper, menu scene = pinned seed · DEC-638 the menu world may be baked (not needed: the live build won).
- `land/feat-365-paper-menu` (CarGame-feat365, tip 2bf26676, look m4air:3930/?menuplace=0|1|2): paper everywhere, the real world behind the menu at a pinned seed (data/menu-places.js), fixed camera; picture job `node test/feat365-shots.mjs` PASS; gates 12 green; NOT smoked. HOLD for card `feat365-menu-scene-pick`. NEXT after his pick: corner lift + bed rocks in the real scene, a daytime free roam HUD picture, check back-to-menu rebuild and a start racing it, fold `body.roamer X` rules, ~80 leftover dark hex values; then night-chain, land.
- Still held: `land/bug-294-starter-timing` (14138e6c, :3928, card `bug294-starter-retrim-listen`; on landing delete the unused head sample) · `land/feat-363-lap-circuit` (:3924, card `feat363-little-loop-drive-and-name`; it will conflict with FEAT-365's menu CSS, merge main into it after 365 lands).
Other open cards: `brand-story-game-name` (also decides the repo rename) · `brand-one-title-or-several`.
Rule learned: hold decision-record commits while main-check runs (the check logs the sha per step).
Next ids: DEC-639, FEAT-366, BUG-307.

## State at 03:00 on 2026-12-05 (orchestrator)

Main = 82f099bd (docs only since 34097418; BUG-306 and FEAT-356 tickets closed). Nothing pushed. Hourly watcher cron and ping watcher are session-only: re-create both in a new session.
- `land/feat-365-paper-menu` (CarGame-feat365, tip 59a10296, look m4air:3930/?menuplace=0|1|2). Since 69cbbb64: the `body.roamer` fold is DONE (class no longer set; ~250 rules folded; inventory paper values moved into src/inventory-screen.js). Proof at the tip's src (0151382a onward is test-only): cdp-smoke PASS 48 steps, pad-e2e ALL OK, `node test/feat365-style-diff.mjs after --compare=before` over 9 scenes (menu, free roam drive, pause, story run, offer small/big, inventory, camp card, damage picker) shows only wear-grade colours and #inv-tip position, the same set as the same-commit noise run. Dumps in wip/feat-365/style-diff/ (before = 69cbbb64). Not covered: hover/focus states, pseudo-elements, result cards, Quick Job. Optional leftover: dead dark declarations inside shared dark rule lists. STILL HELD for card `feat365-menu-scene-pick`; on the pick set the default row in data/menu-places.js, land, main-check, rebuild 8002.
- Lesson: the Edit tool trims a trailing space in replace_all; `html[data-ui-scale=big] body.roamer ` lost its space and glued four selectors (caught by smoke step "uiscale").
- Held as before: `land/bug-294-starter-timing` (:3928) · `land/feat-363-lap-circuit` (:3924).
Next ids: DEC-639, FEAT-366, BUG-307.
- 04:25: `land/feat-241-factory-colour` (CarGame-feat241, tip 1da1e430, no look server): a story run rolls one of seven paints (data/factory-paints.js), stored in the save. cdp-smoke PASS 48, pad-e2e ALL OK at 049102d1 (later commits are the sheet script only). Sheet: wip/feat-241/sheet.png via `node test/feat241-sheet.mjs`. HOLD for cards `feat241-paint-sheet` (lands it), `feat241-tutorial-colour`, `feat241-free-roam-colour`, `feat241-colour-follows-seed`. Paint names and codes are from memory, unchecked. Each answer becomes a decision record.
- Only other buildable-without-the-owner ticket found 12-05: QUAL-37 (display helpers out of sim modules), after the open branches land.

## Restart on 2026-12-06 (owner restarts the Mac; orchestrator)

Nothing was running at the restart: no lane, no check. Main = b24e61bc plus this note. Nothing pushed. On 12-05 the owner had 21 look servers of landed branches stopped.
AFTER THE RESTART, bring back (all session- or boot-lived, none survive):
- Tracker: `cd /Users/ledogen/CodeShit/CarGame && nohup node tools/dashboard/index.mjs > /tmp/dash.log 2>&1 &` (:8010).
- Play builds: `python3 -m http.server <port> --bind 100.111.133.99` in `CarGame/wip/play-build` (8002), `CarGame/wip/play-build-spare` (8003), `CarGame-arc/wip/play-build` (8005).
- Looks the open cards point at: `nohup npx vite --host 100.111.133.99 --port <port> --strictPort > /tmp/look-<port>.log 2>&1 &` in CarGame-feat365 (3930), CarGame-bug294b (3928), CarGame-feat363 (3924). Not needed: CarGame-feat351 (3911, 3913; branch to retire).
- The hourly watcher (CronCreate, prompt in this handoff's summary of the owner's 12-04 order) and the ping watcher (stat loop on ledorepo `projects/cargame/ping.json`).
- caffeinate is the owner's; never kill it, and it is the owner's to restart.
Held branches, all green, each on a card: land/feat-365-paper-menu (59a10296) · land/feat-241-factory-colour (1da1e430) · land/bug-294-starter-timing (14138e6c) · land/feat-363-lap-circuit (a3ef4c30).
Dirty worktrees seen at the restart, not this session's, left alone: CarGame-bug67 (1 file), CarGame-f180-preview (1), CarGame-run-shape (17).
- 00:25 on 12-06, after the restart: everything above is back (dashboard by its hook; 8002/8003/8005; looks 3930/3928/3924; ping watcher; hourly cron cb1f07c6 at :17). Inbox empty. The 12-03 `tutorial-test-drives` answer ("keep open", note "Not answered") filed to answered/; the card stays open. BUG-286's branch is merged on main but its ticket is still in pending/: close it.
- 00:40: tracker tweak landed (6aa0b889: owed card's expand arrow is a short wide centred button). FEAT-366 (scenario options screen with gearbox, owner inbox) RUNNING as lane s3, agent a9ad7a13, sonnet medium, worktree CarGame-feat366, branch land/feat-366-scenario-options cut from land/feat-365-paper-menu + main; lands after FEAT-365. Card `feat366-leaderboard-by-gearbox` (default built: one board, times tagged). Next ids: DEC-639, FEAT-367, BUG-307.
- 00:50: FEAT-366 slice 2 (board on the options page) done @ f6b4dfe1, look http://m4air:3887; browser check (smoke + bug306/feat365 shots) running in the background, logs in CarGame-feat366/wip/feat-366/. Lesson: a SendMessage to an agent that is about to finish RESUMES it; it and the next fresh agent then worked the same worktree at once (no damage this time, tree clean). Before spawning a follow-up, check no earlier agent was messaged.
- 01:00: FEAT-366 browser check GREEN (smoke failed once in "opening", passed alone: flake; bug306 + feat365 shots PASS); look card `feat366-options-page-look` on :3887; lands after FEAT-365 (re-merge 365's tip first). Owner on FEAT-365 in chat: picked place 1 (DEC-639), menu camera drags (DEC-640), try a dark wash, asked if load gets faster. Lane c agent a2cc0201 RUNNING on CarGame-feat365: drag camera, dark wash, test/feat365-menu-load.mjs timing script (browser job back to me). Card `feat365-menu-scene-pick` filed to answered/. Next ids: DEC-641, FEAT-367, BUG-307.
- 01:40: FEAT-365 round (DEC-641): wash A restored, bed slide + mouse parallax back (71470e52), wash B "the cut page" pass 1 (964d4f8a, `?menuwash=b`). Pass 1 review failed its own rules 2/5/6 + title spacing; pass 2 agent a2f094f9 RUNNING (lane c). After it: shoot `node test/feat365-wash-shots.mjs`, then a pick card A vs B. Load numbers: paper menu 5.1 s to scene (3.45 s synchronous spawn reseat), main 3.4 s to first frame (1.9 s cold road-network stream) — a menu-world cache ticket after FEAT-365 lands. :8000 main vite is up.
- 02:10 intake: DEC-642..645 recorded (paints stand; paint only in story, not from seed; one scenario board tagged; lap circuit = "hillside short circuit" + GPS to the next gate). FEAT-241 MERGED on main 5dd2198a; main-check (smoke + pad) running, logs wip/smoke/main-5dd2198a-*.log; on green: close FEAT-241 ticket, rebuild 8002, ff lanes. RUNNING: lane f363 agent ae022c33 (rename + GPS, CarGame-feat363), lane b294 agent a23aae09 (starter clip shifted by the sim's crank time, CarGame-bug294b). QUEUED (third agent, after one finishes): FEAT-366 slice 3, owner note "add Larry's customer account to the scenario option page" = read as the paper route's customer COUNT (size) picker moved onto the options page; card feat366-options-page-look answered, not yet filed. Card `feat365-wash-pick` up (A vs B; B covers the truck nose at 1280).
- 03:15: FEAT-241 LANDED + closed (main-check green, 8002 rebuilt). BUG-294 @ f71f7b57 green (smoke 48, pad clean on rerun) → card `bug294-catch-at-the-fire-listen`. FEAT-366 @ c8b389fe green (I fixed a misplaced smoke probe) → card `feat366-customers-row-look`; lands after FEAT-365 (card `feat365-wash-pick`). FEAT-363 @ 891b906e: renamed hillside-short-circuit, GPS to next gate + planner nearerEnd/tailM fix (touches mission.js waypoint planning), smoke + pad green; the GPS pictures were empty (shot at t=0) → agent a75f51e7 fixing test/feat363-shots.mjs; then shoot with http://100.111.133.99:3924 (look servers bind Tailscale only) and put up the drive card.
- 03:40: FEAT-363 @ 9df953aa: GPS pictures now prove the chevrons (6 placed, 92 m route to the next gate, both layouts; wip/feat-363/gps/). Card `feat363-hillside-gps-drive`. Everything buildable is now waiting on the owner: feat365-wash-pick (FEAT-365, then FEAT-366 behind it), feat366-customers-row-look, bug294-catch-at-the-fire-listen, feat363-hillside-gps-drive, plus the older cards. No agent running. Next ids: DEC-646, FEAT-367, BUG-307. Unticketed idea: menu-world cache/bake for load time (paper menu 5.1 s, 3.45 s synchronous spawn reseat) — ticket after FEAT-365 lands.

## Night queue, 2026-12-09 (owner: "make sure timers are set so we can run all night and lets build todays feedback queue")
Two lane slots. Each task is one fresh agent; the next starts when a slot frees. Land each green one the usual way (merge, gates,
smoke + pad-e2e through chrome-slot, 8002 rebuild, ff the lanes, close the ticket, update the inbox reply).
- **Running now:** FEAT-373 economy (Sonnet, CarGame-feat363 :3924) · BUG-315 station driveway (Opus, CarGame-feat365 :3930).
- **Slot A, main.js, serial, Sonnet:** FEAT-372 (time-skip preview + spoilage) → FEAT-377 (tire worn at 40 %) → FEAT-381 (the scenario's `storyRoads` field in main.js, once the owner answers owed feat381-finish + feat381-story-road-load; design in the ticket, branch land/feat-381-scenario @ 6b516430) → FEAT-380 (boss run card shows time left) → BUG-316 (camp card
  B/A, handbrake leak) → BUG-318 (menu truck after a win) → FEAT-374 (doze throttle roll-off) → FEAT-375 (doze vignette) →
  FEAT-376 (run log with the save). Worktree CarGame-feat363 (:3924) once FEAT-373 lands, a fresh land/<ticket> branch off main each time.
- **Slot B:** FEAT-378 stock by category and tier (Opus, after FEAT-373 lands: both edit data/shop-stock.js; CarGame-feat363) →
  BUG-317 prop-contact stutter (Opus, measure first; CarGame-feat365).
- **Started 12-09 (owner's direct ask):** FEAT-381 scenario, the long downhill left-hander (Opus, CarGame-feat366, land/feat-381-scenario); the owner names it before landing.
- 18:00 12-09: running: slot A BUG-315 census (Opus, CarGame-feat366, land/bug-315-station-driveway: owner 12-09 'coverage first; let set-backs pass at more sites', ranking reverted, census + screenshot sheets per earthwork cap) · slot B BUG-317 nose-corner blade (Opus, CarGame-feat365; owner said extend + land). NEXT free slot: FEAT-381 (owner answered: end at the valley 1.8 km; slower story-road load OK) on land/feat-381-scenario @ 6b516430. Landed since 11:00: FEAT-373/374/375/376/377/378/380, BUG-316/318/319 (8002 rebuilt).
- 12-09 late: LANDED BUG-317, BUG-319, BUG-315 (DEC-673, tutorial seed provisional 3086786342 = DEC-674 draft; 8002 rebuilt). Running: BUG-320 driveway reach (Opus, CarGame-feat363, land/bug-320-driveway-reach) · BUG-315 dive material (Opus, CarGame-feat366, land/bug-315-dive: cap re-measure + tutorial seed frames -> a deep dive in .planning/dives/). NEXT after BUG-320: FEAT-383 driveway edge blending (Opus, same code). FEAT-381 waits on card feat381-name.
- 12-10 morning: LANDED FEAT-381 (crest to valley), FEAT-384 (shop quick add + side cart + merged lines; d1f7a588 checkout closes the row), FEAT-385 (hold-B arrowhead), BUG-320 (driveway reach + shape rejection), FEAT-383 (driveway edge dither); 8002 rebuilt at e96a4864. BUG-321 (queryNearest tile-seam stick) merged ae316df9, main-check running. Deep dive BUG-315-cap-seed on owed card bug315-cap-seed-dive (cap 4 m? tutorial seed 3260616168?). Owed: feat383-band. Queue EMPTY: next work comes from the owner.
- 12-10 midday: LANDED BUG-321 (e3b19ab9 close; 8002 rebuilt). Its smoke's one error (story spawn seat 3.47 m off, seed 2196035950, pad step) is pre-existing (fails at e96a4864 too) → BUG-322 LANDED 795890a7 (stale rocks on the new spawn's road made the seat slide 3.5 m; _clearLanding now sweeps road props first). Queue EMPTY; CarGame-feat363 free. Verify with `SMOKE_STEPS=boot,pad SMOKE_PAD_SEED=2196035950 tools/chrome-slot.sh node test/cdp-smoke.mjs`.
- 12-10 09:30 OWNER PUSH (light week, spare usage, "go hard" until midnight): (1) stutter hunt under PERF-50/56: bench gained --vmax and the hitch-log dump; baseline `perf-runs/p58-base-v33` (3 seeds × 900 s at 33 m/s, ?hitch=33); lane Opus CarGame-feat363 perf/50-hitch-suspects builds ROAD-01, GAME-02, WORLD-01, WORLD-02 (one commit each) → A/B bench. Next perf slot: the steady-cost finds (MAIN-01/02/04/06, WORLD-03/05/06, GAME-03, ROAD-05, WORLD-07). (2) QUAL-40 ponytail audit done: reports .planning/audits/QUAL-40/, dive QUAL-40-ponytail-audit, cards qual40-audit + qual40-hostname-history. (3) FEAT-386 driver profiles (skill × disposition), Opus, CarGame-feat365 land/feat-386-driver-profiles; owner: today's driver = slow and careful; fix lane-splitting in tunnels and drifting wide in bends.
- 12-10 evening: LANDED the PERF-50/56 stack 9286b972 (8 hitch fixes + 10 steady costs; world+physics fingerprints identical), shader warm-up afad208f (tour PASS 3 seeds: no program compiles after warm-up), ribbon-pads 7478c0d7 (bore-shade skip), driveway dither 1 m a111994b (DEC-679); FEAT-386 merged, main-check running (m25). Owner chat rulings: DEC-675 cap 4 m, DEC-676 seed 3260616168, DEC-677 keep fill burst, DEC-678 default driver gets the fixes. Running: Opus CarGame-feat363 land/bug-315-cap4-seed (cap 4 m + verify the seed plays at 4 m; re-search if not). OWED tonight: rebuild 8002 after m25; the clean A/B (main@58065451 vs main) + Normal thermal soak on a quiet machine (the 11:41 A/B died with the battery 13:07-17:17); owed card feat386-watch. Owner: modest usage after midnight; Opus only.
- 12-11 00:05 OVERNIGHT (owner: modest tokens after midnight, Opus only; NO push, owner "wait"; lid stays open for autoplay):
  LANDED tonight on main: FEAT-386 driver profiles, MAIN-06 revert, F2/FEAT-389, BUG-315 cap 4 m + seed 3260616168 (merge 4604f88d; main-check m27 RUNNING), assets ASSET-10 (rework), 96, 75, 58, 16, 67 (squashes; owed art-board cards asset*-look). Rulings: DEC-680 rotten food, DEC-681 skill×pace (FEAT-388 waits for BUG-324), DEC-682 autoplay, DEC-683 QUAL-40 rulings, DEC-684 fix QUAL-41 PHYS-01, GAME-06 stays.
  TO LAND when green (in order): land/feat-387-rotten-food (CarGame-feat365; smoke PASS 00:xx) + ASSET-96 wiring (data/items.js drop thumb 'groceries'; data/prop-models.js rottenFood entry, in ASSET-96 ticket); land/qual-40-world (gates scratchpad/q40/gates.log, fingerprint rerun bx7wan3an); land/qual-40-phys (gates q40phys-lane/gates-final.log, smoke in bx7wan3an); land/qual-40-tests (chain scratchpad/q40/chain.sh → full.log FULLDONE; watcher b2pvc529z; browser job: cdp-smoke, pad-e2e + 9 converted scripts); land/qual-41-fixes-1 (agent running); land/bug-324-pedal-strobe (+PHYS-02/03; agent running). Then rebuild 8002.
  NEXT LANES: QUAL-40 road/main/game slices after batch 1 lands; QUAL-41 batch 2 (LIFE-01..06 + GAME-02) after batch 1; QUAL-41 PHYS-01 fix (DEC-684) after qual-40-phys lands (physics.js); FEAT-388 after BUG-324.
  AUTOPLAY: round-2 trial at 00:05 (bz0ilp20x) → send tails to the FEAT-390 agent → it sets --pace → run the 5-world baseline overnight, ONE session, caffeinate -i. Windows: card feat390-windows (owner: not tonight).
- 12-12 01:00 QUEUE (owner intake 12-12; pushed main + land/feat-390-autoplay at the owner's word 12-11 23:40):
  LANDED: BUG-328 free-roam seat (88770621; browser look 3 seeds OK); assets 10/58/75 closed (glbs already on main). Rulings DEC-686..690.
  RUNNING: slot A BUG-329 boss road loop (Opus, CarGame-b329) · slot B FEAT-388 steering + DEC-690 presets + DEC-685 S target (Opus, CarGame-p50pad).
  NEXT (in order, one per free slot): FEAT-393 Stage 1 autoplay loop tooling (Sonnet, test/ + tools/ only; DEC-691) · BUG-327 region-fence edge (after FEAT-388, same file) · BUG-326 router sees the apron (DEC-688, Opus)
  · BUG-330 joint under 15 % (DEC-689, Opus) · FEAT-392 stub turnarounds + roadblock signs (DEC-686, Opus) · ASSET-16 cabin rework (logs
  random rotation, plank deck + step) · ASSET-67 tractor trim to ~2500 tris (lugs 14 per side, boxes).
  Windows autoplay overnight running (card feat390-windows); copy its perf-runs folder back when it reports.
  AUTOPLAY LOOP (DEC-691, FEAT-393): the Mac runs autoplay ONLY when no lane runs (owner: 'once quiet'); hold new lanes while it drives.
  Each cycle: summary --compare, cycle REPORT.md, driver -> FEAT-388, logging -> autoplay-rec fixes, world -> one owner deep dive.
- 12-12 04:40: LANDED FEAT-388 steering + presets (gates, smoke PASS, pad OK; 8002 rebuilt; cards feat388-watch / -climb-allowance / -touge-s).
  BUG-326 built on land/bug-326-router-apron @ 96be3a89 (CarGame-b326), NOT landed: 5 red gates (scenario-route circuit gone, portal-clear
  real defect on 4076238903, road-overlap-join fixture gone, demolition-site 350 vs 417 m, stream-bed-drape) -> cards bug326-circuit /
  -residual / -bench; after the owner answers the circuit card, a lane clears the gates (mint the portal-clear defect then).
  Lanes HELD: the Mac runs the first autoplay loop cycle (CarGame-autoplay @ main merged): touge 2 h then default 2 h, seed pinned,
  output perf-runs/ in CarGame-autoplay. After it: --report/--compare, logging audit, world deep dive; then resume the queue at BUG-327.
- 12-12 10:05: autoplay CYCLE 1 done (numbers in FEAT-393's Log on land/feat-390-autoplay). Lanes resumed: BUG-327 (Opus,
  CarGame-b329, land/bug-327-fence-edge) · BUG-330 (Opus, CarGame-p50pad, land/bug-330-joint-grade). NEXT free slot: the cycle-1
  audit + world deep dive (Sonnet, CarGame-autoplay; reads perf-runs/cycle1-*/ shots, no Chrome; fills REPORT.md, 20-event audit per
  kind, dive .planning/dives/FEAT-393-cycle1-world.html + owed card) → FEAT-392 → ASSET-16 → ASSET-67. Windows folder: card feat390-windows.
- 12-12 ~10:30 OWNER: "hold autodrive" (out with the laptop: power and connectivity limits). NO autoplay runs on the Mac until the owner lifts it.
- 12-12 10:17 OWNER: "pause lanes". All stopped, trees clean. To RESUME: (a) BUG-327 is MERGED on main (117d991b) but its main-check was
  killed mid-gates: rerun gates (--changed=src/autopilot.js,test/bug327-fence-edge.mjs,test/gates.mjs), smoke, pad, 8002, ff, close.
  (b) BUG-330 (CarGame-p50pad, land/bug-330-joint-grade @ 18d16dfd): fix + census + gate pin committed; was running its gate set
  (bore-floor-clear) -> fresh Opus agent: rerun gates, report. (c) cycle-1 audit (CarGame-autoplay @ 7efd50a5): junction evidence
  fix + dive FEAT-393-cycle1-world.html committed; check the owed card + REPORT, then finish/report.
- 12-12 evening RESUMED: LANDED BUG-327 (dc94ecb9 close; 8002 rebuilt). BUG-330 merged 67009c23 (lane gates 50/50 on the identical tree),
  smoke + pad RUNNING -> then 8002, ff, close. ASSET-16 rework (land/asset-16-rework, CarGame-asset-cabin) and ASSET-67 trim 3560->2656
  (land/asset-67-trim, CarGame-asset-tractor): boards on main, cards asset16-look-v2 / asset67-look-v2; land the glb on "ships".
  FEAT-393 Stage 2 (--needs, off by default) built on land/feat-390-autoplay @ 3f397088, UNPROVEN: when the autodrive hold lifts and
  no lane runs: `cd CarGame-autoplay && node test/autoplay.mjs --minutes=20 --needs --fake-audio --out=wip/feat-393/needs-1`, then
  grep '"needs"' in its summary.json (meals/sleeps/refuels >= 1, km growing). Chores teleport like the tow (no drive to the pump yet: Stage 3).
  RUNNING: FEAT-392 (Opus, CarGame-b329). Queue after it: EMPTY (cards pending: bug326-*, feat388-*, feat393-cycle1-world, asset*-look-v2).
- 12-12 22:40 INTAKE (owner: "file and ping should intake all the stuff ive already answered … make sure all of it is always going away"):
  DEC-692 (alpha hints + beats; FEAT-395, FEAT-396), DEC-693 (BUG-326 keeps the fix; re-pick menu hillside + circuit: "water up against a
  hill"), DEC-694 (hints = System voice), DEC-695 (main beats every run, 1–3 short cards, skippable while driving), DEC-696 (cycle-1 dive:
  steep → BUG-326, sag fine, off-pavement = logging fix, junctions wait for cycle 2), DEC-697 (BUG-326 residual stays). FEAT-397 headers
  sound (inbox). Deferred brand ×2 + tutorial-test-drives parked in answered/ (answer-deferred). WATCHER: tools/ping-watch.sh (re-arm
  after every intake and after any compaction). RUNNING: BUG-326 finish (Opus, CarGame-b326) · FEAT-395 hints parts 2–3 (Sonnet,
  CarGame-b329, land/feat-395-hints). QUEUE: autoplay-rec off-pavement deck test at portals/bends (DEC-696, Sonnet, CarGame-autoplay) ·
  FEAT-397 headers (Sonnet) · FEAT-396 beats draft-lines deep dive (Sonnet) · FEAT-395 part 1 after card feat394-jobs-button.
- 12-12 23:10: DEC-698..701 taken (climb allowance kept; touge → S + power band + watch notes; Shop/Jobs chooser; hint wording r1).
  RUNNING: FEAT-395 round 2 (wording + remaining hooks, Sonnet, CarGame-b329) · FEAT-388 follow-up (Opus, CarGame-p50pad,
  land/feat-388-line-2: right-hander apex, tank slapper, line adherence, push harder, manual power band). BUG-326 @ 30e825b7
  (CarGame-b326): BUG-331 portal fix + demolition + stream-bed fixed, descent 2 finish re-extracted by the orchestrator; still red
  scenario-route (circuit) + road-overlap-join; 2 detached scans (wip/bug-326/b326b/scan2/3-branch.jsonl) → NEXT fresh b326 agent per
  ledorepo lanes/b326.handoff.md when they end. Cards: bug326-t-end (DEC-696 vs DEC-697 conflict), bug326-bench. Menu candidates
  (DEC-693) need screenshots once ranked. QUEUE after FEAT-395: FEAT-394 chooser (Sonnet) → FEAT-395 part 1 job lesson.
  Windows overnight merged (perf-runs/windows-2026-12-12 in CarGame-autoplay).
- 12-13 07:20: DEC-703 (T ends residual), DEC-704 (hints button-forward), DEC-705 (tutorial Larry's-pack job + B menu; camp passenger,
  mysterious). RUNNING: FEAT-388 follow-up (Opus, p50pad) · b326 finish (Opus: overlap-join, menu framing scan, gates, fingerprint).
  FEAT-395 on main, smoke rerun pending (a83fba1b fixed the pause-list expectation); FEAT-394 smoke rerun after main merge.
  QUEUE (next free slot, in order): FEAT-395 round 3 wording (Sonnet, DEC-704: inline keycaps, 4/5 anchored beside meter/timer) →
  DEC-705 story deep dive (Sonnet: tutorial beat order with the job + B-menu steps, run beat sheet, 2-3 passenger concepts on the
  mysterious reason, draft lines) → FEAT-395 part 1 job lesson after the dive is ruled.
- 12-13 09:30: LANDED FEAT-394 (898760f3; tutorial shop lessons allow the chooser), ASSET-16 + ASSET-67 (ship as is), FEAT-395 parts 2-3.
  BUG-326 @ 26e4ca2f: 106/107 gates green, red = only hillside-short-circuit (waits on card bug326-menu-pick, shots in main
  wip/bug-326/menu-pick/). After the pick: row → menu row 0, drop rows 4..9, re-seat the circuit in scenarios.js on the picked
  seed's loop, scenario-route, merge main, land. RUNNING: FEAT-388 follow-up (Opus, p50pad) · FEAT-395 round 3 wording (Sonnet,
  b329, land/feat-395-wording-3). QUEUE: DEC-705 story deep dive (Sonnet) → FEAT-395 part 1 job lesson.
- 12-13 midday: LANDED FEAT-395 r3 (c0d7f26c), FEAT-397 headers (owner listen pending), FEAT-388 DEC-699 follow-up (8002 rebuilt).
  HELD on cards: FEAT-388 engine-brake (CarGame-p50pad land/feat-388-engine-brake 5230f43f, green; card feat388-band-vs-grip) ·
  BUG-326 (menu pick-2 rows 4..9 @ 251d38db, CarGame-b326) · FEAT-393 Stage 3 --jobs (CarGame-autoplay 2c89624a + off-pavement fix
  c7e3ef55, local; trial needs the autodrive hold lifted or a push to the PC) · DEC-705 dive (card dec705-story-dive).
  Windows PC: 8 h --needs night run started 10:08 (perf-runs/autoplay-2026-12-13T10-08-14); expect a 'broke' fuel stop (no income).
  No lanes running; nothing unblocked in the queue.
- 12-14 02:00: DEC-718..725 taken. Merged on main, browser checks RUNNING: FEAT-401 LT tire (gates + smoke). Branches green on
  gates, smoke + pad RUNNING: land/feat-395-first-job (CarGame-run-shape, c27e89ed: DEC-719 $3 fill) · land/perf-58-menu-cache
  (CarGame-b326, 53886740: held menu frame; probe 0/3 cream). Card-held: land/feat-398-squeal (CarGame-b329, r3 Sonniss samples,
  card feat398-squeal-listen-3). RUNNING lanes: FEAT-388 tracking (Opus, p50pad) · FEAT-399 rigs (Sonnet, CarGame-machine,
  land/feat-399-rigs; card questions defaulted). PC: 60 min FEAT-400 playtest, package arrives by Taildrop -> 4 persona agents +
  synthesis. QUEUE: FEAT-379 rock slide sounds (UNBLOCKED: Part 5 sorted into wip/sonniss) · DEC-725 LT reward row (offers.js) ·
  FEAT-397 more distortion (DEC-722) · PERF-59 browser bench after the owner's pick (card perf59-far-draw).
- 12-14 evening: LANDED FEAT-388 tracking (83e4627b) + tach-reading manual (c83e57ea; touge manual 0.664 A), BUG-332 playtest text
  (off-the-books line, Wrong way parked; smoke step drives off per DEC-287 "going"; RUN_INTRO typos on card bug332-larry-typos), the
  autoplay branch twice (f60868cd + run 2–4 harness fixes; test-only). FEAT-400 runs 2–4 reviewed through the playtest-review skill
  (pages H5gV3RPbxdPzuNFGypqVDi, WVcQF6kHNPRq7TfuPtE1Sr, 9Ha9oprvwkzAMS44M1wvCc; logs on FEAT-400); GAME findings HELD for the owner's
  thoughts. PERF-59 far ring built + green on land/perf-59-far-draw (CarGame-content), card perf59-far-ring-look (shots page 4KM1Ahq5dXcnogHzL6YGCM).
  RUNNING: FEAT-388 f388j hairpin + automatic (Opus, CarGame-p50pad, land/feat-388-climb). PC: run-5 rerun at df3c55af (pump-loop fix +
  loop guard); its package → playtest-review skill. autoplay branch df3c55af not on main yet (lands after run 5 proves it).
- ~~Blocked~~ FEAT-379 (unblocked 12-14): rock slide sounds (re-download Sonniss GDC 2018 part 5 of 8).
- Cleanup 12-09 done: 84 worktrees retired (wip/ copied to wip/_retired/<name>/), 146 merged branches deleted, 32 unmerged
  archived as refs/archive/<branch>. 8003 = 9a211a8a (owner OK'd).
- 2026-12-09: owner killed the hourly inbox watcher ("I can manually ping or ask for intake"): do NOT re-create it. The ping watcher stays; the :47 night-queue runner (4af2da49) only starts queued lanes and lands green work. 2026-12-15: owner STOPPED the night-queue runner ("stop the runner", after asking about usage); do NOT re-create it unless asked.
- 11:00 12-09 state: LANDED on main FEAT-372 (8002 rebuilt). Merged, in main-check: FEAT-377, FEAT-380, BUG-316 (+ pad-e2e re-arm fix 746fb9b6), FEAT-373 (df5b903d). BUG-318 REVERTED (browser shows a 10 m roll; ticket Log has the evidence) → back in slot A after FEAT-374, on Opus. FEAT-374 built on land/feat-374-doze-throttle but stacked on the BUG-318 commits: rebase its 2 commits onto main (`git rebase --onto main bbe1233b`) once its run-all ends. Then slot A: BUG-318 → FEAT-375 → FEAT-376 (FEAT-381 waits on the owner's two cards). Slot B: FEAT-378 (FEAT-373 now merged) → BUG-317.
