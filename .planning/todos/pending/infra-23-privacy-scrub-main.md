---
id: INFRA-23
type: infra
status: open
severity: major
opened: 2026-12-17
source: owner, 2026-12-17 — "based on the security audit id like to fix 2-6. track it on a card"
lane: Sonnet (lane pv1217)
---

# INFRA-23: Scrub personal and network detail from main (privacy audit items 2–6)

## Next steps
- Lane pv1217 builds it on land/infra-23-privacy; the orchestrator merges.

## Summary
The 2026-12-17 privacy audit (full list: wip/privacy-audit-2026-12-17.md, git-ignored) found no secrets, but main tells an
outsider the Mac's host name, the owner's home path, the private tracker repo's name and layout, the remote-access setup and
~85 claude.ai links. The owner chose to fix items 2–6 on main and leave history as is (a rewrite needs a force-push and cannot
recall forks or caches).

## Tracker
- [ ] 2. `m4air` host name (10 files) and its dev ports → localhost.
- [ ] 3. `/Users/ledogen` home paths (113 files) → `~` in docs; `os.homedir()` / `$HOME` / repo-relative paths in code.
- [ ] 4. The private tracker repo's name, remote URL and folder layout (~44 files) → "the private tracker folder"; functional paths read from a git-ignored local setting.
- [ ] 5. Remote-access specifics (Taildrop queue, mosh/WSL over the tailnet, the dashboard's "no login, tailnet-bound", caffeinate) → generic wording.
- [ ] 6. claude.ai artifact/session links (~57 files) → removed from public files; the ones agents still need move to a git-ignored local index.
- [ ] A pure-node gate fails on any of these patterns coming back.
- [ ] DEC record of the owner's ruling.

## Links
- Owed card privacy-audit (the audit's findings); memory feedback_no_host_names_in_repo (owner 12-10).

## Log
- 2026-12-17: minted from the owner's chat answer to the audit.
