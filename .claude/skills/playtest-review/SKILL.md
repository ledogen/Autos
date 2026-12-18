---
name: playtest-review
description: Close an autoplay session with the blind playtest review (DEC-728, FEAT-400). Only for a session whose tutorial reached its end on its own. Give it the package path (wip/playtest/<stamp>/). Spawns two blind reader agents (sim fan, survival-sandbox fan; DEC-731) and one synthesis agent, publishes the result, files the findings. Use when an autoplay --playtest capture has landed, or the owner says "review the playtest".
---

# Playtest review (DEC-728)

**Gate (DEC-728, supersedes DEC-727):** review a session ONLY if its tutorial reached its end on its own (no skip, no M held).
Otherwise do not run this skill: the operator's report names the bot's stall, and a harness fix follows from it.

Input: a package folder `wip/playtest/<stamp>/` (frames/, timeline.jsonl, store.md, `_withheld/`) and, if one exists, the
previous run's `SYNTHESIS.md` (the last one is `wip/feat-400/SYNTHESIS.md`). Run from the repo root of a checkout that has `test/autoplay.mjs`.

1. **Prep** (copies only the persona-visible part to an isolated scratch folder, renders the prompts):
   `node tools/playtest-review-prep.mjs <package> [--previous=<older SYNTHESIS.md>]`
   It prints one JSON line: `{scratch, pkg, prompts: {blank, racing-fan, sim, open-world, synthesis}, out}`.
2. **Readers**: in ONE message spawn the reader agents (two: sim, sandbox) (Agent tool, `model: opus` per DEC-730 — never fable, `run_in_background: true`), one per
   `prompts.<id>` file. The prompt is "Read <that file> and do exactly what it says." Do not add context about the game. Each writes its report into `<pkg>/reports/`.
3. **Wait** until both report back, then `node tools/playtest-review-prep.mjs <package> --collect=<scratch>` (copies the reports into `<package>/reports/`).
   A reader that failed: rerun that one only.
4. **Synthesis**: spawn one agent (`model: opus`, DEC-730) with "Read <prompts.synthesis> and do exactly what it says." It writes `<package>/SYNTHESIS.md`.
5. **Publish** the synthesis as a page (Artifact tool, quickstart intent `other`). Run 1 is the run-1 review page (see local-links.md, key playtest-run-1); for a later run
   republish to that URL or make a new page, and say which. Give the owner the link and the headline.
6. **File the findings** (label on each finding: GAME / HARNESS / BOTH):
   - GAME findings and the game half of BOTH: add each to the ONE findings deep dive, `.planning/dives/FEAT-400-playtest-game-findings.html`
     (merge with an existing entry when it is the same problem, and bump its run count). Its owed card is `playtest-game-findings`. Never file separate cards or tickets until the owner answers.
   - HARNESS findings (and the harness half of BOTH): one harness-fix lane brief (a task for the autoplay lane, files named, symptom per line), not owner cards.
7. Log the run on the FEAT-400 ticket (package path, headline, link, tickets minted).

Hard rules: readers never get `_withheld/`, the run log, the repo, or any context beyond their prompt file. Never run Chrome here (DEC-630).
Self-check of the helper: `node tools/playtest-review-prep.mjs --check`. Prompt wording lives in `test/playtest-review/`.
