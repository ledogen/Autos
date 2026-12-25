// test/menu-nav.mjs — FEAT-424: the shared focus mover (src/menu-nav.js nearest) goes where the stick points, across the screen.
// Rectangles only, no DOM: [x, y, w, h] in px, laid out as the cards are. The real shop, on the pad, is test/cdp-smoke.mjs's snack stop.
import { nearest } from '../src/menu-nav.js'
import { lineStep } from '../src/service-screen.js'
import { readFileSync } from 'node:fs'

let fails = 0
const ok = (c, msg) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${msg}`); if (!c) fails++ }
const DIR = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }
const menu = (rects) => {
  const items = Object.entries(rects).map(([name, [x, y, width, height]]) => ({ name, getBoundingClientRect: () => ({ x, y, width, height }) }))
  return (from, dir) => nearest(items, items.find(i => i.name === from), ...DIR[dir])?.name ?? null
}
const walks = (go, what, rows) => { for (const [from, dir, want] of rows) { const got = go(from, dir); ok(got === want, `${what}: ${dir} from ${from} is ${want} (${got})`) } }

// The gas station's shop with the peanuts in the cart: the list and back in one column; the cart's line (its ×), check out and discard in the other.
walks(menu({ peanuts: [20, 100, 420, 40], worms: [20, 140, 420, 40], chips: [20, 180, 420, 40], back: [380, 420, 60, 24],
  x: [760, 60, 24, 20], checkout: [640, 424, 80, 20], discard: [724, 424, 60, 20] }), 'the shop', [
  ['back', 'right', 'checkout'], ['checkout', 'left', 'back'], ['checkout', 'right', 'discard'], ['discard', 'left', 'checkout'], ['back', 'up', 'chips'], ['peanuts', 'right', 'x']])
// A short shelf: back stands well above check out, on no row of its own; still never the × over it, and there is a way back.
walks(menu({ peanuts: [20, 100, 420, 40], back: [380, 300, 60, 24], x: [760, 60, 24, 20], checkout: [640, 424, 80, 20], discard: [724, 424, 60, 20] }), 'a short shelf', [
  ['back', 'right', 'checkout'], ['checkout', 'left', 'back']])
// FEAT-327: two rows of buttons, the lower one longer. Sideways never drops a row; down does.
walks(menu({ a: [100, 100, 80, 24], b: [188, 100, 80, 24], c: [100, 132, 80, 24], d: [188, 132, 80, 24], e: [276, 132, 80, 24] }), 'two button rows', [
  ['a', 'right', 'b'], ['b', 'right', null], ['b', 'down', 'd'], ['e', 'left', 'd'], ['c', 'up', 'a'], ['e', 'up', 'b']])
// A wide row over two buttons at its ends, a wide one under them: down stops at the buttons, never skips them.
walks(menu({ row: [20, 100, 400, 40], l: [20, 150, 60, 24], r: [350, 150, 60, 24], under: [20, 200, 400, 40] }), 'a wide row', [
  ['row', 'down', 'r'], ['l', 'right', 'r'], ['r', 'down', 'under'], ['under', 'up', 'r']])
// A grid with a taller control beside it: down stays in the column.
walks(menu({ s1: [0, 0, 60, 60], s2: [64, 0, 60, 60], s3: [0, 64, 60, 60], s4: [64, 64, 60, 60], use: [128, 5, 80, 60] }), 'a grid', [
  ['s1', 'right', 's2'], ['s2', 'down', 's4'], ['s2', 'right', 'use'], ['s4', 'left', 's3'], ['s3', 'up', 's1'], ['s1', 'left', null]])
// The new-game page: one column of unequal widths, the seed field narrower and indented. Every row is a stop, down and up the same.
walks(menu({ start: [60, 100, 260, 34], back: [60, 160, 260, 34], mode: [60, 196, 380, 34], seed: [78, 262, 300, 32], difficulty: [60, 296, 380, 34], hills: [60, 332, 380, 34] }), 'the new-game page', [
  ['start', 'down', 'back'], ['back', 'down', 'mode'], ['mode', 'down', 'seed'], ['seed', 'down', 'difficulty'], ['difficulty', 'down', 'hills'],
  ['difficulty', 'up', 'seed'], ['seed', 'up', 'mode'], ['mode', 'up', 'back'], ['back', 'up', 'start']])
// Mom's card in a narrow window (the PC smoke's 684 px): the row wraps, open map under the rest. Sleep is right of leave; down is open map.
walks(menu({ leave: [199, 223, 96, 40], sleep: [303, 223, 70, 40], inventory: [381, 223, 104, 40], map: [294, 271, 96, 40] }), "mom's card, wrapped", [
  ['leave', 'right', 'sleep'], ['sleep', 'right', 'inventory'], ['leave', 'down', 'map'], ['sleep', 'down', 'map'], ['map', 'up', 'sleep']])
// One mover: the shop hands every sideways step to it, and check out stands on back's side of discard.
const svc = readFileSync(new URL('../src/service-screen.js', import.meta.url), 'utf8')
ok(svc.includes('if (!dy) return null') && !svc.includes('_mainIdx') && svc.indexOf("btn('checkout'") < svc.indexOf("btn('discard'"), 'the shop has no sideways hop of its own; check out comes before discard')
// BUG-346: an open tire row in the shop. FL FR RL RR stand side by side: up / down pass them as one line, left / right walk them.
{
  const rowOf = { fit: {}, stow: {} }, b = (name, x, y, w, row) => ({ name, closest: () => row ?? null, getBoundingClientRect: () => ({ x, y, width: w, height: 20 }) })
  const items = [b('tire', 20, 100, 420), b('FL', 280, 150, 34, rowOf.fit), b('FR', 320, 150, 34, rowOf.fit), b('RL', 360, 150, 34, rowOf.fit), b('RR', 400, 150, 34, rowOf.fit), b('stow', 340, 180, 94, rowOf.stow), b('next', 20, 220, 420)]
  const go = (from, dir) => { const el = items.find(i => i.name === from), [dx, dy] = DIR[dir]; return (dy ? lineStep(items, el, dy) : nearest(items, el, dx, dy))?.name ?? null }
  walks(go, 'the fit buttons', [['tire', 'down', 'FL'], ['FL', 'down', 'stow'], ['FR', 'down', 'stow'], ['RR', 'up', 'tire'], ['stow', 'up', 'RR'], ['stow', 'down', 'next'], ['tire', 'up', null], ['next', 'down', null],
    ['FL', 'right', 'FR'], ['FR', 'right', 'RL'], ['RL', 'right', 'RR'], ['RR', 'right', null], ['RR', 'left', 'RL'], ['FR', 'left', 'FL']])
}
if (fails) { console.error(`${fails} FAILED`); process.exit(1) }
console.log('menu-nav: all checks passed')
