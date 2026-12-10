# QUAL-40 auditor brief (shared by all six slices)

You audit ONE slice of the AUTOS repo (/Users/ledogen/CodeShit/CarGame, branch main) for over-engineering. You are
read-only. The ONE file you write is `.planning/audits/QUAL-40/<slice>.md`. Do not edit, commit, run Chrome, start
Vite, or run gates. Keep any heavy process to 1. Never touch vendor/.

## How
1. Invoke the Skill tool with `ponytail:ponytail-audit` and follow its method, scoped to your slice's files.
2. Read CLAUDE.md first. It holds rules you must not recommend against: the physics adapter seam, "the vehicle model stays
   ours", the no-mirror worker fence, no diagnostics in src/'s frame loop, BUG-/DEC- tagged comments are KEPT on purpose
   (never recommend stripping them while their code lives), the ON-by-default run logger (FEAT-242/DEC-659).
3. Before you list a finding, check the standing decision records that govern it:
   `grep -l -e <file name> -e <subsystem word> .planning/decisions/*.md` and read the hits. A finding that conflicts with a
   standing record is dropped, or listed under "Conflicts" with the record id.
4. VERIFY every claim. "Unused" means you grepped the whole repo (src, data, test, tools, index.html, vite.config.js,
   workers) and show the command. "Duplicate" names both places. "Stdlib/native replaces it" names the replacement.
   Uncertain → drop it. Ten verified findings beat forty guesses.
5. Also flag real PERFORMANCE waste you see in passing (per-frame allocation, work redone every frame that could be cached,
   O(n²) where n is large). Give a cost estimate if you can derive one, and say it is unmeasured.

## Output: `.planning/audits/QUAL-40/<slice>.md`
Top: one paragraph, the slice's overall shape and the 3 biggest wins.
Then findings, ranked most valuable first, each exactly:

### <SLICE>-NN: <short title>
- kind: delete | simplify | stdlib/native | dedupe | perf
- where: path:line[-line]
- what: plain sentences: what is there now, what replaces it.
- saves: ~N lines (and/or the perf effect)
- risk: none | low | medium, and why
- gameplay/feel: no | YES (what a player would notice)
- decisions: the DEC ids you checked, "no conflict" or the conflict
- evidence: the grep(s)/reads that prove it

Last: a "Conflicts" section (findings dropped for a standing decision) and a "Not worth it" section (one line each:
things that look bloated but earn their keep, so nobody re-audits them).

Report back in ≤ 10 lines: the file path, the finding count, and the top 3.
