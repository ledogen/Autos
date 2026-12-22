---
id: DEC-754
status: standing
decided: 2026-12-17
area: repo
governs: INFRA-23, .planning/local.json, tools/tracker-dir.mjs, test/privacy-scrub.mjs
supersedes:
---

# DEC-754: The public repo carries no host name, home path, private tracker name or page links

**Ruling.** Owner, 2026-12-17, on the privacy audit: "based on the security audit id like to fix 2-6. track it on a card". Items 2-6: the Mac's host name (m4air, any *.ts.net) becomes localhost; the home path /Users/<name> becomes ~ in docs and os.homedir() / $HOME / repo-relative paths in code; the private tracker repo's name, remote and folder layout become "the private tracker folder", read by code from `$TRACKER_DIR` or the git-ignored `.planning/local.json` (`trackerDir`); remote-access specifics are worded generically; claude.ai artifact and session links leave tracked files (the ones agents still need live in the git-ignored `.planning/local-links.md`, referenced by key). History stays as is: no rewrite, no force-push. Commit trailers are commit metadata and stay.

**Why.** The audit found no secrets, but main told an outsider the host name, the username, the private repo's name and layout, the remote-access setup and the account's page IDs.

**Replaces.** The owner's 2026-12-10 "no host names in the repo" rule as to scope only: that rule was a convention, this one is enforced by the `privacy-scrub` gate.

**Source.** Owner chat answer to the privacy-audit card, 2026-12-17; built by lane pv1217. The wording of earlier standing records was edited in place for these patterns only (host, path, tracker name, links): meaning unchanged.
