// INFRA-19: rolledCount, moved verbatim from demolition.js so the offer board (which names the count on the card) does
// not import the whole site planner. It must keep drawing the stream demolition.js siteTargets sizes each group with
// (gated by test/demolition-site.mjs: the card count equals the targets that stand).
import { djb2, mulberry32 } from './seed.js'

/**
 * FEAT-256: how many targets a dressing rolls — the same first draw of each group's own stream that
 * siteTargets sizes the group with, so the offer card can say "10 old signs" before the route is planned.
 */
export function rolledCount (dressing, key) {
    return dressing.reduce((sum, grp, gi) => sum + grp.n[0] + Math.floor(mulberry32(djb2(`${key}:g${gi}`))() * (grp.n[1] - grp.n[0] + 1)), 0)
}
