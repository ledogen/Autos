# Plan: move the project to Claude Code Projects, keep the tracker

Drafted 2026-12-22 at the owner's request ("come up with a plan i can choose to execute tomorrow"). Nothing here is
started. Facts about Projects come from the Claude Code docs pages `claude-projects`, `cloud-environments`, `agents` and
`tools-reference`, read 2026-12-22; anything marked **unknown** is not documented and step 2's trial settles it.

## What a Project is

A **Project** is a cloud workspace in the Claude Code web app (also the desktop app's Code tab, and mobile). It has:

- one **coordinator** conversation: you talk to it, it plans and hands work out;
- **threads**: parallel Claude Code sessions that do the work. A cloud thread runs on its own rented Linux machine
  (4 CPU cores, 16 GB memory, its own Chrome), clones the repo from GitHub and works on its own branch;
- **instructions** (up to 16,000 characters, given to every new thread), a **project memory**, scheduled tasks, and a
  "Waiting on you" list.

It is a public beta that is still rolling out per account, and it does not run in the terminal.

## What it replaces, and what it does not

| Today (home-made) | In a Project |
|---|---|
| The orchestrator session | The coordinator |
| Lanes (background subagents in worktrees) | Threads, each on its own cloud machine |
| The handoff file, the lane brief, `tools/lanes.sh` | Project instructions + project memory |
| The local memory index (about 60 entries) | Project memory. It is separate: entries are re-entered, not imported |
| Worktree juggling, the stale-base trap, port numbers | Gone: every thread clones fresh |
| **One 10-core Mac shared by every lane** | **4 cores per thread.** This is the real win: tonight six lanes sat at load 40 |

Stays exactly as it is, because it lives in the repo: `CLAUDE.md`, decision records, tickets, the gates, `SHIP.md`.

Does **not** move to the cloud, because it lives on the Mac: the tracker dashboard, the private tracker folder (inbox,
cards), Blender, the Windows PC overflow, the play server on the tailnet, user-level settings and hooks.

## The three things to decide first

1. **Pushing.** Cloud threads only see what is on GitHub, and they push branches and open pull requests on their own.
   That ends "a push happens only at the owner's command" (DEC-092) for branches. Local main is 814 commits ahead of
   GitHub today.
2. **Publishing.** A push to main redeploys the public Pages site right now (`deploy.yml` runs on every push to main).
   So the first push would publish the current build. Fix before pushing: make the deploy manual-only (delete the
   `push:` trigger, keep `workflow_dispatch`, the button in GitHub's Actions tab). Then pushing main publishes nothing.
3. **Timing.** The move costs about half a day and the alpha is close. Recommended: run the one-hour trial (step 2)
   and decide from its result. If the smoke test cannot run in the cloud Chrome, the gain shrinks to the pure-node
   gates and the move can wait until after the alpha.

## Keeping what the tracker is good for

Owner, 2026-12-22: the pre-digestion is the part to keep; deep dives are probably better as artifacts; cards are optional,
with one possible advantage (answering an upcoming blocker before it blocks).

**Recommended: the light version. No sync, no new code.**

- **Tickets and decision records** stay in the repo. Threads read and write them as today. The dashboard on the Mac
  still browses them after a `git pull`.
- **Pre-digestion** becomes a standing rule in the Project instructions. The owner's definition (2026-12-22): "i
  ramble my thoughts into the void and the orchestrator or subagent responsible figures out what the best questions
  they can ask to maximize the value of the prompt (i.e. unblock and generate direction)". So the coordinator treats
  every owner message as raw material, not as a task list. It first sorts the ramble into what is already decided
  (file it: tickets, a decision record) and what is still open. Then it comes back with the FEW questions whose
  answers unblock the most work or set the most direction, each with a recommended answer, and it starts on
  everything that does not depend on them. It never answers a ramble with a wall of clarifying questions, and never
  asks one it could settle from the repo or the records. The coordinator conversation is the inbox.
- **Deep dives** become **artifacts**: a private web page Claude publishes, holding the explainer and the answer
  form. **Unknown** until tried: whether a Project thread can read the answers back from the page on its own, or the
  owner pastes them. The trial checks it.
- **Blocking questions** use the Project's own "Waiting on you" list.
- **Upcoming blockers** (the one thing cards do that "Waiting on you" does not) go in one file, `.planning/OWED.md`:
  a short ordered list of questions that are not blocking yet, with what each answer opens. The coordinator keeps it
  and shows the top of it whenever the owner asks "what do you need from me".

**Optional later, only if the light version feels worse:**

- A **mod** (a plugin that adds a panel beside the chat) could show `OWED.md` and the ticket counts. **Unknown**:
  whether mods load inside the web app's Project view, or only in the terminal and desktop app.
- The full tracker kept alive: add the private tracker repo (already on GitHub) to the Project as a second
  repository and give the dashboard a pull-and-push loop of about 30 lines. Inbox notes and cards then work exactly
  as today, with up to a minute of lag.

## Steps

1. **Check access (2 min, owner).** Open the Claude Code web app. If **Projects** is not in the sidebar, the rollout
   has not reached the account: join the waitlist and stop here.
2. **Trial (1 hour).** Make the deploy manual-only, then push main (owner's command). Connect GitHub and install the
   Claude GitHub App on the game repo. Create the Project, add the repo, set the environment's setup script to
   `npm ci`. Start one thread: "run `npm run test:all -- --browser` and report". This answers the two **unknowns**:
   does the smoke's WebGL page run in the cloud Chrome, and how long the full suite takes on 4 cores.
3. **Instructions (1 hour, agent drafts, owner skims).** Condense the lane brief, the ship-mode rules and the
   still-live memory entries into the 16,000-character instructions. Most entries are already decision records, so
   they shrink to "read the records that govern what you touch".
4. **Agents and settings (15 min).** Commit the `lane` agent type into the repo's `.claude/agents/` so threads have
   it. User-level hooks do not run in the cloud; none of them is needed there.
5. **Tracker (30 min).** Write the pre-digestion rule into the instructions, start `.planning/OWED.md` from the
   open cards, publish one deep dive as an artifact to see how answers come back.
6. **Mac-bound work.** Run `claude remote-control --spawn worktree` in the repo on the Mac. That makes the Mac a
   place the Project can start threads on, for Blender models, the playtest bench and anything that needs the real
   GPU. Those threads pause if the Mac sleeps.
7. **Cut over.** Move the open items from `SHIP.md` into the coordinator as its first message. Retire the handoff
   file, `LANE-AGENT-BRIEF.md`, `tools/lanes.sh` and `tools/ping-watch.sh` in one commit. Supersede DEC-092 and
   DEC-813 with a record of the new rules.

## Risks

- **Usage.** Many cloud threads at once reach the plan's limits sooner than one session does.
- **Idle machines pause** after a few minutes, and a foreground command is cut at 10 minutes by default. Long jobs
  (the 7-minute playtest bench, a 20-minute full suite) must run in the background or on the Mac.
- **Lost work.** If a paused cloud machine cannot resume, uncommitted work is gone. Threads must commit and push
  often, which they will do anyway.
- **One-way-ish.** The local setup keeps working after the move, so falling back is just not using the Project.
  Nothing is deleted until step 7.
