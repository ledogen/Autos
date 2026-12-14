---
name: playtest-review
description: Close an autoplay session with the blind playtest review (DEC-727, FEAT-400). Give it the package path (wip/playtest/<stamp>/). Spawns four blind reader agents and one synthesis agent, publishes the result, files the findings. Use when an autoplay --playtest capture has landed, or the owner says "review the playtest".
---

# Playtest review (DEC-727)

Input: a package folder `wip/playtest/<stamp>/` (frames/, timeline.jsonl, store.md, `_withheld/`) and, if one exists, the
previous run's `SYNTHESIS.md` (the last one is `wip/feat-400/SYNTHESIS.md`). Run from the repo root of a checkout that has `test/autoplay.mjs`.

1. **Prep** (copies only the persona-visible part to an isolated scratch folder, renders the prompts):
   `node tools/playtest-review-prep.mjs <package> [--previous=<older SYNTHESIS.md>]`
   It prints one JSON line: `{scratch, pkg, prompts: {blank, racing-fan, sim, open-world, synthesis}, out}`.
2. **Readers**: in ONE message spawn four agents (Agent tool, `model: fable`, `run_in_background: true`), one per
   `prompts.<id>` file. The prompt is "Read <that file> and do exactly what it says." Do not add context about the game. Each writes its report into `<pkg>/reports/`.
3. **Wait** until all four report back, then `node tools/playtest-review-prep.mjs <package> --collect=<scratch>` (copies the reports into `<package>/reports/`).
   A reader that failed: rerun that one only.
4. **Synthesis**: spawn one agent (`model: fable`) with "Read <prompts.synthesis> and do exactly what it says." It writes `<package>/SYNTHESIS.md`.
5. **Publish** the synthesis as a page (Artifact tool, quickstart intent `other`). Run 1 is https://claude.ai/artifact/K8oM3cstgrW6PVFa1m8h9F; for a later run
   republish to that URL or make a new page, and say which. Give the owner the link and the headline.
6. **File the findings** (label on each finding: GAME / HARNESS / BOTH):
   - GAME findings: one owed card per topic (`feedback_one_topic_per_owed_card`), or a ticket when it is plainly a bug or a quick win.
   - HARNESS findings (and the harness half of BOTH): one harness-fix lane brief (a task for the autoplay lane, files named, symptom per line), not owner cards.
7. Log the run on the FEAT-400 ticket (package path, headline, link, tickets minted).

Hard rules: readers never get `_withheld/`, the run log, the repo, or any context beyond their prompt file. Never run Chrome here (DEC-630).
Self-check of the helper: `node tools/playtest-review-prep.mjs --check`. Prompt wording lives in `test/playtest-review/`.
