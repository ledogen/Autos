# QUAL-41 bug-hunt brief (shared by all six slices)

You hunt CORRECTNESS bugs in ONE slice of the AUTOS repo (/Users/ledogen/CodeShit/CarGame, branch main). Read-only: the
ONE file you write is `.planning/audits/QUAL-41/<slice>.md`, plus throwaway repro scripts in
`/private/tmp/claude-501/s/776535502374/scratchpad/qual41-<slice>/`. Do not edit the repo, commit, run Chrome or Vite,
or run the gate suite. Light node repro scripts against the headless code (the way test/*.mjs import src/) are welcome,
one process at a time, `nice -n 19`. Never touch vendor/. Never write a machine host name anywhere.

## What counts
A bug is behaviour that is WRONG: it contradicts the code's own comment, its ticket, a standing decision record
(.planning/decisions/, they win), DESIGN.md's invariants, or plain physics/arithmetic. Hunt especially:
- races and ordering: work moved to a slower tick or a later frame that something reads too early (tonight's real
  example: food ageing moved to 10 Hz left the spoil time stale right after a time skip);
- stale caches and memo keys that miss an input; reuse after dispose; listeners or timers never removed;
- save / load / resume / reseed / mode-switch edge cases: state from the old world or run leaking into the new one;
- unit and sign errors, off-by-one at chunk or tile seams, NaN paths, division by a value that can reach 0;
- a guard that only one of several callers got (grep every caller).
NOT bugs: style, over-engineering (QUAL-40 did that), perf, wording, or "could be cleaner".

## Evidence (required)
Each finding needs ONE of: (a) a headless repro you ran, with its output; (b) an exact trace: file:line → file:line with
the values that go wrong and the input that sends them there. No evidence → drop it. Five proven bugs beat thirty maybes.
Check `.planning/todos/pending/` first: an already-ticketed bug is listed as "known: <ID>", not as new.

## Output: `.planning/audits/QUAL-41/<slice>.md`
Top: one paragraph, what you covered and how deep. Then findings, most severe first:

### <SLICE>-NN: <short title>
- severity: crash | wrong result a player sees | wrong result only tests/tools see | latent
- where: path:line
- what happens: plain sentences, the input that triggers it and what goes wrong
- evidence: the repro (command + output) or the trace
- fix sketch: one or two sentences; say if it touches gameplay or feel
- decisions: the DEC ids you checked

End with "Checked and fine" (one line each, so nobody re-hunts there) and "Known (already ticketed)".
Report back in ≤ 8 lines: file path, finding count by severity, the top 3.
