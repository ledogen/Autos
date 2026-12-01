---
id: BUG-288
type: bug
status: closed
severity: minor
opened: 2026-12-01
source: orchestrator, reading the owner's run log autos-run-3536081374-2026-12-01T09-30-42-125Z.jsonl
relates: FEAT-242, src/run-log.js, src/service-screen.js, tools/run-log-summary.mjs
---
lane: unplaced

# BUG-288: The service cart writes fit and grant events twice (on add and again at checkout)

## Next steps
Read where the service screen fits a part: find why a `fit` + `item grant (service:swap)` pair is logged when a part is
put in the cart and again for every cart line at checkout. FIRST settle whether only the log is doubled or the
inventory really receives two old parts per swap. Fix at the source (log once, at checkout), then add a case to the
service gate.

## Summary
One shop visit, four tires bought. The log holds 8 `fit tireStandard` events and 8 `tireOld` grants: one pair per tire
as it was chosen (play 1479–1570 s), then all four again in the same 10 ms at checkout (play 1592.4 s). It also holds
a `fit brakesFrontStd` with a `brakesFrontStd` grant at 1534 s though no brake purchase was made (most likely a cart
line that was added and removed). The summary tool therefore reports "tires changed: 8" and "tireOld granted 8,
gone 4".

## Tracker
- [x] Log or inventory: which one is doubled: the LOG only (owner 12-01)
- [x] One fit and one grant per purchased line, none for a line removed from the cart
- [x] Gate case (test/service.mjs, BUG-288 checks)

## Decisions
None.

## Open questions
- Answered, owner 2026-12-01: no extra tires. Only the LOG is doubled; the inventory is right.

## Log
- 2026-12-01: minted. Evidence at log lines 1565–1697 (copy in wip/run-logs/).
- 2026-12-01: fixed on fix/bug-288-service-log. Cause: queue() runs the job at once, so its `fit` and `item grant` events logged when added, again when remove() replayed the lines, and the purchase lines held none; fix: runLog.hold parks a line's events, checkout() emits them, a removed line drops them.
- 2026-12-01 — CLOSED. Merged into main (9aaf0a44); cart events are held and logged once at checkout.
