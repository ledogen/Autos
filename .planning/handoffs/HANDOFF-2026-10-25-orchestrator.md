# Handoff — the orchestrator agent (standing brief; trimmed to what is live, 2026-11-09)

Worktree: ~/CodeShit/CarGame (the main checkout)
Branch:   main — the INTEGRATION branch; lanes land into it, small fixes commit straight on it
Serve:    http://localhost:8000 (`npm run dev`), dashboard http://localhost:8010 (`npm run dash`)
History:  the dated "State …" logs were cut twice: 10-25..11-09 (read `git show 365e01ca:<this file>`) and 11-24..12-14 (read
          `git show ad8247ac:<this file>`). Only the newest state block lives here.

You are the **orchestrator**: the one session the owner talks to. You run the lanes as your own subagents,
land their work on main, and keep the tracker page current. Read this file, then `CLAUDE.md` § "Communicating
with the owner" (an engineer, not a programmer: gloss code and platform terms inline, never physics, maths,
git or design). Resume word: `orchestrator`. Window title `CarGame  :8000`.

## SHIP MODE state, 2026-12-22 morning (read this first; DEC-810)

The live list is `.planning/SHIP.md`. The name is **The Roamer** (DEC-812). Nothing is pushed (DEC-092).

### Morning summary: the night of 12-21 to 12-22 (owner asleep, "you're on your own")

**Landed on main, each with its gates green on the merge:**
- Lane A, a story run locks the debug panel and the map teleport out; `?debug=1` lifts both (a7d87666).
- Lane D, the menu loads straight into the finished scene, no void, no drop (7cac8d30). Lane G, a dragged view holds while
  parked (44a1871d). Lane H, the cockpit view, the wheel turns 17:1, the live cluster (1e02e3c0).
- Owner's notes from the try-out (DEC-816, 7dc71890): BUG-339 the D-pad walks the Shop / Jobs chooser; pad steering
  4.8 -> 2.0 rad/s at the road wheel; the screech starts at 2.5 m/s of slip and is full at 8.
- Polish P1 the road drawn to the fog (FEAT-421: 454-490 m, was ~175 m) and the built edge fades by alpha, not dots
  (ec2e32eb). P2 ground (56c8e317). P3 stream water (029fb3a7). P4 place pads planted, aspens varied (5b7b3eb0). P5 cockpit
  cab, brake pool by day, strands (69665fd5). P6 the drive-off prompt per UI-STYLE (c93ee559). P7 far billboards for rocks
  and bushes (FEAT-422, 49782757).
- Lane W, 33 shop descriptions cut to two lines (FEAT-167 closed); the job givers speak: the owner's 18 item lines and
  openers word for word, 76 more written; the offer board fills `[name]` (df11ba49).
- The lift rock is back under the menu truck's camera-side front tire (owner's inbox note; DEC-817 supersedes DEC-710).

**Rejected or dropped, and why:** P1's dusk retune (owner: dusk stands, DEC-814). Nothing else was rejected. Lane A's
two-hour full-smoke retry loop under load 30-58 was stopped: a lane runs only its own smoke steps.

**Checks on the final build:** PC full suite 233/233 green twice (bd9f635a, 6dd18ca0). On a quiet Mac: `cdp-smoke` PASS, 51
steps, zero console errors; `pad-e2e` ALL OK. An earlier pad run failed 2 checks (DBL layout, clutch assist off) while gate
runs shared the machine; the same code passed alone, so it is load, not a regression.

**Known leftovers (none blocks the alpha):** free roam on Normal can still end a road before the fog (network radius 320 m);
a few opaque materials keep the dot fade; P3 a ~4 m dark patch at some pond mouths; P5 the road is ~40 % of the cockpit frame;
P6 not seen against a tutorial card; P7 the stand-in swap not watched in motion, cost from one invalid bench drive (150 vs
137 draw calls median), High/Ultra unmeasured; P4 fps unmeasured; the new shop and giver text not yet seen on screen; the
menu shows cream for a while on a loaded PC (re-evaluate on a quiet one). Steering can be nudged: 1.6 = one third, 2.4 = half.

**Frames (main checkout, git-ignored):** `wip/polish/p1` .. `p7`, `wip/cockpit`, `wip/menu-rock`, the audit in
`wip/visual-audit/2026-12-22/`. The before/after page's link is in `.planning/local-links.md` (key `night-1222-sheet`).

**12-22, 11:30 to 16:30.** Done from the list below: (1) trailer v3 landed (469fb9b8), the owner has the 720p copy and has not
answered yet; (2) smoke and pad test passed on 07713f4e (pad test: one flaky first run); (3) two PC playtests, see `SHIP.md` § 1c.
The first skipped the tutorial on a bot fault (fixed, 8df53994). The second finished the tutorial, then the bot looped on a flat
tire it cannot fix. Running when this was written: the blind review on the copy cut at 1716 s
(`wip/playtest/pc-2026-12-22T23-00-38/trimmed-to-1716s/`, scratch `review-1222c` in the session scratchpad; collect, synthesise,
publish, log on FEAT-400); lane H3 (the bot fits a spare or buys a tire or limps on a flat, stops a loop after a few repeats,
and reports whether a player with a flat and no tire money is hard-locked); `cdp-smoke` + `pad-e2e` on 8df53994. Next after
H3 lands: one more 60-minute playtest (the PC is the owner's 18:00 to 02:00; the Mac's spare checkout can run it instead).
Still open from the list below: (4), (5) for the phone-call lines (Katie's lines were redrafted in 5656dfde), and the owner's
read on trailer v3 and on the piano sound.

**12-22, 08:00 to 11:30 (the owner awake, workshopping).** Everything below is on main; the list with shas is `SHIP.md` § 1c.
Owner rulings recorded: DEC-818 (trailer banners), DEC-819 (Steam, small wrapper), DEC-820 (piano sound), DEC-821 (playtest
answers), DEC-822 + DEC-823 (a fragile job ranks on time; damage docks 10 % of the pay per condition line), DEC-824 (trailer v3).
Still to do when this was written: (1) trailer v3 is filming in a lane (worktree branch `worktree-agent-a5775dd3dbd3e3241`);
on hand-back view its contact sheet, land the kit, send the 720p copy to the owner. (2) One full `cdp-smoke` + `pad-e2e` on the
final main, from the spare checkout `../CarGame-play` (detached at main, Vite :3940). (3) `tools/pc-test.sh main`, then ask the PC
session for one playtest: it proves the 13 bot fixes, the new fragile cards and the phone calls; review it only if the tutorial
ends on its own. (4) The wrapper's automatic check on the PC waits for the owner's yes in the PC session. (5) The owner edits the
phone-call lines and Katie's picnic line. (6) Another lane saw the Mac's audio clock stalled at about 10:20 (owner-only reset):
check any footage filmed with sound.

**After the morning summary (12-22, 06:45 to 08:00), all on main. Checked at d1f1d704 on a quiet Mac: `cdp-smoke` PASS, 51 steps, zero console errors (it now holds BUG-340's check in `opening`); `pad-e2e` ALL OK. The PC's 233-gate run is at 7e2029c2; the two fixes since passed their affected gates (19 and 5).**
- Trailer rough cut v1 (lane T, f515cf22): `wip/trailer/roamer-rough-v1.mp4` (45 s, 1080p60, game sound only), a 720p watch
  copy beside it, `SHOTS.md` (shot list, the guitar's timing map, re-film commands). Weakest shots: the roll at 39.0 s, the
  pond at 4.2 s, the valley at 0.0 s. The owner has the watch copy; music and the final cut are theirs.
- The PC's 60-minute playtest of 7e2029c2: the tutorial ended on its own (1652 s), 0 console errors. Reviewed (FEAT-400 log;
  page link under `playtest-run-1222` in `.planning/local-links.md`). Its two defects are fixed: BUG-340 (d1f1d704), a black
  screen at Mom's door while her cards were up (the tired blink's eyelids froze shut under a card that holds the sim), and
  the parked POI prompt wrapping one word a line at 960 px wide (70a7d1a7). The rest is design feedback, cut to Later.
- Steam capsule art, first pass, in `wip/capsule/` (five sizes, built from the trailer's stills by `shoot.sh`). No 3840 px
  library hero yet. The owner approves.

**Owner-only work left:** Steamworks signup (not started), a domain, social handles, the trailer's music (a friend records
dry blues/bluegrass guitar; the timing grid is in `wip/trailer/SHOTS.md`) and final cut, store copy, the go/no-go drive.
One owed card: `claude-projects-migration` (the plan: `PLAN-2026-12-22-claude-projects-migration.md`).

**Standing notes:**
- **Trap:** Agent `isolation: "worktree"` branches from `origin/main` (stale, 12-11: pushes are owner-only). Every lane brief
  starts with `git reset --hard main`, a `node_modules` symlink and a copy of `.planning/local.json`.
- **Browser jobs** go through `tools/chrome-slot.sh <cmd>`, one at a time, never while gates run.
- **Owner's play server:** worktree `~/CodeShit/CarGame-play`, DETACHED at main, Vite on the tailnet address port 3940
  (`node node_modules/.bin/vite --host <tailnet ip> --port 3940 --strictPort`; needs a copy of `.planning/local.json`). A
  snapshot, so a landing never reloads the owner mid-drive: after each landing batch run
  `git -C ../CarGame-play checkout --detach main` (not while a browser job runs from it) and tell the owner to reload.
- **Models (DEC-813):** the ORCHESTRATOR is **Fable**; every lane is **Opus 5.6** via `subagent_type: lane`. Never leave
  the model unset.

## Lanes are YOUR subagents (owner, 2026-11-09)
The owner no longer talks to lanes, pastes their prompts or clears them. **You run each lane as a background
subagent, one task per agent; the fresh agent IS the clear.** Their rules: `.planning/handoffs/LANE-AGENT-BRIEF.md`
(they read it themselves; never retype it). No context watching (owner: "no need to watch context like a hawk…
just spawn a new subagent for task").
- **Spawn** (Agent tool, `model: opus`, general-purpose, NO `isolation` — they use the lane worktrees below):
  `You are Lane <X> (lane id <id>). Read ~/CodeShit/CarGame/.planning/handoffs/LANE-AGENT-BRIEF.md
  and follow it. Worktree <path>, branch <branch>, port <port>. Your task: <ONE task>.` plus anything the page
  handoff doesn't have yet (an owner answer verbatim, a gate run still alive + its log). Size a task to be worth
  the ~48k an agent costs to start: bundle small items, and do one-liners yourself on main.
- **Model and effort (DEC-193, owner 11-14):** physics and world-gen tasks `model: opus`, default effort. Routine
  tasks (UI restyles, number changes, bookkeeping, tooling) `model: sonnet`, `effort: medium`. Pace: at most two
  lane agents at a time, tasks sized ~100k and grouped by code area; ask the owner for the meter reading between batches.
- **The page's "now" line** = the one-line file `$TRACKER_DIR/lanes/<id>.now`. At spawn write `running: <task> · since <HH:MM> · <agent id>`; the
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
- **Side work is a subagent too** (INFRA-14): a perf investigation, a tooling job (tracker), a one-off study. Spawn
  it like a lane, with its own `lanes/<id>.json` + `.now` line so the board shows it (e.g. `l` for tracker). The
  owner then needs one terminal. A separate window is the exception: work that needs a quiet machine (a PERF-40
  bench window) or days of its own context.

## On wake
0. **Arm the inbox ping** (the dashboard's *Ping orchestrator* button writes `ping.json` in the tracker's data folder).
   Run this with Bash `run_in_background` (detached; it re-invokes you when it exits, with no time limit):
   `f=$TRACKER_DIR/ping.json; t=$(stat -f %m "$f" 2>/dev/null || echo 0); until [ "$(stat -f %m "$f" 2>/dev/null || echo 0)" != "$t" ]; do sleep 5; done; echo "owner pinged: read the inbox"`
   When it exits, do step 2 now, then arm it again. Keep one armed at a time.
1. `bash tools/lanes.sh` — every worktree's branch, ahead/behind, uncommitted files (a lane's WIP: never discard).
   A `lanes/<id>.now` line that says `running:` for an agent you are not running is stale: overwrite it with
   `stopped (blocked): <one line> · <HH:MM>`.
2. The tracker's data folder `$TRACKER_DIR/` (§ The tracker). New owner input is a directory listing:
   `cd $TRACKER_DIR && ls inbox | sed 's/\.reply//' | sort | uniq -u` lists inbox items with no reply yet;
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
All worktrees are siblings of this checkout (`~/CodeShit/`); each `node_modules` is a symlink to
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
- Pass → fast-forward the lanes (`for s in run-shape machine content spare; do git -C ~/CodeShit/CarGame-$s merge -q --ff-only main; done`;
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
- **The data** is `$TRACKER_DIR/` — in the owner's PRIVATE repo, never in this one. One writer per file:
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
  pushed by the tracker backup hooks; you never commit it.
- **Item setup** (local-links.md, key item-setup) — Lane C's; answers in db `answers` (e.g.
  `answers/_rarity`); its handoff `wip/_items-setup/HANDOFF.md`.
- **Mission-feel review** (local-links.md, key mission-feel-review) — done; Q-6 (courier countdown digits) unruled.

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

## Current state (2026-12-23, 01:30; REWRITE this block, never append)

Read `.planning/SHIP.md` § 1d and § 1e first: they are the state. In short: playtest fixes no longer land on main. They land
on the branch `loop/playtest-fixes`, checked out in the sibling folder `CarGame-loop` (DEC-834): merge a lane there with
`git merge --no-ff`, run named gates there, then one `cdp-smoke` + `pad-e2e` from the spare checkout `CarGame-play` detached
at the branch tip, then `bash tools/pc-test.sh loop/playtest-fixes` from `CarGame-loop` to send the PC a build. Lanes for
the loop start from that branch (`git reset --hard loop/playtest-fixes`). At the batch's end the owner gets ONE page showing
the branch's diff finding by finding; main takes it after their look. The morning summary at the top of this file is 12-22's
and is history now.

**PC overflow (DEC-761):** the session there is named "Orchestrator instructions" (the earlier one is lost). It answers
cross-session messages, and holds anything new for the owner's yes in its own window: a word relayed by this session is not
that yes. Its hourly task runs the full suite on any bundle left in Downloads, so it moves bundles to `hold\`. A bundle's ref
is `refs/pc-test/<branch with / as ->`. Packages come back by Taildrop: `tailscale file get <new empty dir>`, check the
sha256, unpack under `wip/playtest/`. The PC is the owner's from 18:00 to 02:00 unless they free it.

**Housekeeping not done:** `land/feat-390-autoplay` to archive, stale branches and ~80 worktrees (copy each `wip/` out
before `git worktree remove`), `CarGame-f180-preview` holds an uncommitted `src/sky.js` (the owner's call).
